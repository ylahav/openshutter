import {
	Controller,
	Post,
	Body,
	Req,
	UseGuards,
	BadRequestException,
	ForbiddenException,
	NotFoundException,
	Logger,
	InternalServerErrorException,
} from '@nestjs/common';
import { Request } from 'express';
import { AdminOrOwnerGuard } from '../common/guards/admin-or-owner.guard';
import { FaceDetectionService } from './face-detection.service';
import { connectDB } from '../config/db';
import mongoose, { Types } from 'mongoose';

@Controller('admin/face-recognition')
@UseGuards(AdminOrOwnerGuard)
export class FaceDetectionController {
	private readonly logger = new Logger(FaceDetectionController.name);
	constructor(private readonly faceDetectionService: FaceDetectionService) {}

	/**
	 * Owners may only detect/match/assign faces on photos they created (via album ownership).
	 * Admins bypass the check. Called after the photo has been loaded so we can read
	 * photo.albumId → albums.createdBy without a second round-trip through Mongoose.
	 */
	private async enforcePhotoOwnership(
		db: mongoose.mongo.Db,
		photo: any,
		req: Request,
	): Promise<void> {
		const user = (req as any).user as { id?: string; role?: string } | undefined;
		if (!user || user.role !== 'owner' || !user.id) return; // admins & unknown roles fall through to the guard
		if (!photo?.albumId) {
			throw new ForbiddenException('You can only modify faces on photos in albums you created');
		}
		const album = await db.collection('albums').findOne({ _id: photo.albumId });
		const createdBy = album?.createdBy?.toString?.() ?? album?.createdBy;
		if (createdBy !== user.id) {
			throw new ForbiddenException('You can only modify faces on photos in albums you created');
		}
	}

	/**
	 * Detect faces in a photo
	 * Path: POST /api/admin/face-recognition/detect
	 * Note: Face detection is done client-side, this endpoint stores the results
	 */
	@Post('detect')
	async detectFaces(
		@Req() req: Request,
		@Body() body: { photoId: string; faces: any[]; onlyMatched?: boolean }
	) {
		try {
			const { photoId, faces, onlyMatched } = body;

			if (!photoId) {
				throw new BadRequestException('Photo ID is required');
			}

			if (!faces || !Array.isArray(faces)) {
				throw new BadRequestException('Face detection results are required');
			}

			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(photoId);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) {
				throw new NotFoundException('Photo not found');
			}
			await this.enforcePhotoOwnership(db, photo, req);

			// Preserve existing matches if face count matches
			const existingFaces = photo.faceRecognition?.faces || [];
			let updatedFaces = faces.map((face: any, index: number) => {
				const existingFace = existingFaces[index];
				return {
					descriptor: face.descriptor, // 128D vector from client-side detection
					box: face.box,
					landmarks: face.landmarks,
					detectedAt: new Date(),
					// Use provided match or preserve existing match if available
					matchedPersonId:
						face.matchedPersonId || existingFace?.matchedPersonId
							? new Types.ObjectId(face.matchedPersonId || existingFace.matchedPersonId)
							: null,
					confidence: face.confidence || existingFace?.confidence || null,
				};
			});

			// If onlyMatched flag is set, filter to only matched faces
			if (onlyMatched) {
				updatedFaces = updatedFaces.filter((face: any) => face.matchedPersonId);
			}

			// Collect all matched person IDs
			const matchedPersonIds = updatedFaces
				.filter((face: any) => face.matchedPersonId)
				.map((face: any) => face.matchedPersonId);

			// Update photo's people array with matched people
			const currentPeople = (photo.people || []).map((p: any) =>
				p instanceof Types.ObjectId ? p.toString() : String(p)
			);
			const matchedPersonIdStrings = matchedPersonIds.map((id) => id.toString());
			const updatedPeople = [
				...new Set([...currentPeople, ...matchedPersonIdStrings]),
			].map((id) => new Types.ObjectId(id));

			await db.collection('photos').updateOne(
				{ _id: objectId },
				{
					$set: {
						'faceRecognition.faces': updatedFaces,
						'faceRecognition.processedAt': new Date(),
						'faceRecognition.modelVersion': '1.0',
						people: updatedPeople, // Ensure matched people are in the people array
					},
				}
			);

			return {
				success: true,
				data: {
					photoId,
					facesDetected: faces.length,
					faces: faces.map((face: any) => ({
						box: face.box,
						landmarks: face.landmarks,
						// Don't send descriptor back to client (too large)
					})),
				},
			};
		} catch (error) {
			this.logger.error(`Failed to detect faces: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof BadRequestException || error instanceof NotFoundException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to detect faces: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Match detected faces with people in the database
	 * Path: POST /api/admin/face-recognition/match
	 */
	@Post('match')
	async matchFaces(@Req() req: Request, @Body() body: { photoId: string; threshold?: number }) {
		try {
			const { photoId, threshold = 0.6 } = body;

			if (!photoId) {
				throw new BadRequestException('Photo ID is required');
			}

			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(photoId);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) {
				throw new NotFoundException('Photo not found');
			}
			await this.enforcePhotoOwnership(db, photo, req);

			if (!photo.faceRecognition?.faces || photo.faceRecognition.faces.length === 0) {
				throw new BadRequestException('No faces detected in this photo');
			}

			// Get all people with face descriptors
			const people = await db
				.collection('people')
				.find({
					'faceRecognition.descriptor': { $exists: true, $ne: null },
				})
				.toArray();

			// Match faces
			const matches = await this.faceDetectionService.matchFaces(
				photo.faceRecognition.faces,
				people,
				threshold
			);

			// Update photo with matched faces
			const updatedFaces = photo.faceRecognition.faces.map((face: any, index: number) => {
				const match = matches.find((m) => m.faceIndex === index);
				return {
					...face,
					matchedPersonId: match?.personId ? new Types.ObjectId(match.personId) : null,
					confidence: match?.confidence || null,
				};
			});

			// Collect matched person IDs
			const matchedPersonIds = matches
				.filter((m) => m.personId)
				.map((m) => new Types.ObjectId(m.personId!));

			// Update photo's people array
			const currentPeople = (photo.people || []).map((p: any) =>
				p instanceof Types.ObjectId ? p.toString() : String(p)
			);
			const matchedPersonIdStrings = matchedPersonIds.map((id) => id.toString());
			const updatedPeople = [
				...new Set([...currentPeople, ...matchedPersonIdStrings]),
			].map((id) => new Types.ObjectId(id));

			await db.collection('photos').updateOne(
				{ _id: objectId },
				{
					$set: {
						'faceRecognition.faces': updatedFaces,
						'faceRecognition.matchedAt': new Date(),
						people: updatedPeople,
					},
				}
			);

			return {
				success: true,
				data: {
					matches: matches.map((m) => ({
						faceIndex: m.faceIndex,
						personId: m.personId,
						confidence: m.confidence,
					})),
				},
			};
		} catch (error) {
			this.logger.error(`Failed to match faces: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof BadRequestException || error instanceof NotFoundException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to match faces: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Assign a face to a person
	 * Path: POST /api/admin/face-recognition/assign
	 */
	@Post('assign')
	async assignFace(
		@Req() req: Request,
		@Body() body: { photoId: string; faceIndex: number; personId: string | null }
	) {
		try {
			const { photoId, faceIndex, personId } = body;

			if (!photoId) {
				throw new BadRequestException('Photo ID is required');
			}

			if (faceIndex === undefined || faceIndex === null) {
				throw new BadRequestException('Face index is required');
			}

			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(photoId);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) {
				throw new NotFoundException('Photo not found');
			}
			await this.enforcePhotoOwnership(db, photo, req);

			if (!photo.faceRecognition?.faces || faceIndex >= photo.faceRecognition.faces.length) {
				throw new BadRequestException('Invalid face index');
			}

			// Verify person exists if assigning
			if (personId) {
				const personObjectId = new Types.ObjectId(personId);
				const person = await db.collection('people').findOne({ _id: personObjectId });
				if (!person) {
					throw new NotFoundException('Person not found');
				}
			}

			// Update the specific face
			const updatedFaces = [...photo.faceRecognition.faces];
			updatedFaces[faceIndex] = {
				...updatedFaces[faceIndex],
				matchedPersonId: personId ? new Types.ObjectId(personId) : null,
				confidence: personId ? 1.0 : null, // Manual assignment gets 100% confidence
			};

			// Update photo's people array
			const currentPeople = (photo.people || []).map((p: any) =>
				p instanceof Types.ObjectId ? p.toString() : String(p)
			);
			let updatedPeople = [...currentPeople];
			if (personId) {
				updatedPeople = [...new Set([...updatedPeople, personId])];
			} else {
				// If unassigning, we don't remove from people array (photo might have other references)
			}
			const updatedPeopleObjectIds = updatedPeople.map((id) => new Types.ObjectId(id));

			await db.collection('photos').updateOne(
				{ _id: objectId },
				{
					$set: {
						'faceRecognition.faces': updatedFaces,
						people: updatedPeopleObjectIds,
					},
				}
			);

			// If assigning to a person, also update the person's descriptor if this face has one
			if (personId && updatedFaces[faceIndex].descriptor) {
				const personObjectId = new Types.ObjectId(personId);
				const person = await db.collection('people').findOne({ _id: personObjectId });
				if (person && !person.faceRecognition?.descriptor) {
					// Only update if person doesn't have a descriptor yet
					await db.collection('people').updateOne(
						{ _id: personObjectId },
						{
							$set: {
								'faceRecognition.descriptor': updatedFaces[faceIndex].descriptor,
							},
						}
					);
				}
			}

			return {
				success: true,
				data: {
					faceIndex,
					personId,
				},
			};
		} catch (error) {
			this.logger.error(`Failed to assign face: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof BadRequestException || error instanceof NotFoundException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to assign face: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Add a manually selected face region (rectangle) and optionally assign a person
	 * Path: POST /api/admin/face-recognition/add-manual-face
	 */
	@Post('add-manual-face')
	async addManualFace(
		@Req() req: Request,
		@Body()
		body: {
			photoId: string;
			box: { x: number; y: number; width: number; height: number };
			matchedPersonId?: string;
			descriptor?: number[];
		},
	) {
		try {
			const { photoId, box, matchedPersonId, descriptor } = body;

			if (!photoId) {
				throw new BadRequestException('Photo ID is required');
			}
			if (!box || typeof box.x !== 'number' || typeof box.y !== 'number' || typeof box.width !== 'number' || typeof box.height !== 'number') {
				throw new BadRequestException('Valid box (x, y, width, height) is required');
			}

			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(photoId);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) {
				throw new NotFoundException('Photo not found');
			}
			await this.enforcePhotoOwnership(db, photo, req);

			if (matchedPersonId) {
				try {
					const personObjectId = new Types.ObjectId(matchedPersonId);
					const person = await db.collection('people').findOne({ _id: personObjectId });
					if (!person) {
						throw new NotFoundException('Person not found');
					}
				} catch (e) {
					if (e instanceof NotFoundException) throw e;
					throw new BadRequestException('Invalid person ID format');
				}
			}

			const existingFaces = photo.faceRecognition?.faces || [];
			const newFace = {
				descriptor: descriptor && Array.isArray(descriptor) ? descriptor : null,
				box,
				landmarks: null,
				detectedAt: new Date(),
				matchedPersonId: matchedPersonId ? new Types.ObjectId(matchedPersonId) : null,
				confidence: matchedPersonId ? 1.0 : null,
			};
			const updatedFaces = [...existingFaces, newFace];

			const currentPeople = (photo.people || []).map((p: any) =>
				p instanceof Types.ObjectId ? p.toString() : String(p),
			);
			let updatedPeople = [...currentPeople];
			if (matchedPersonId) {
				updatedPeople = [...new Set([...updatedPeople, matchedPersonId])];
			}
			const updatedPeopleObjectIds = updatedPeople.map((id) => new Types.ObjectId(id));

			// If the photo has been cropped, also mirror this face into the original-space
			// backup so that restoring the original preserves the face at the correct position.
			const updatePayload: Record<string, unknown> = {
				'faceRecognition.faces': updatedFaces,
				'faceRecognition.processedAt': new Date(),
				people: updatedPeopleObjectIds,
			};
			const cropOffset = photo.cumulativeCropOffset as { x: number; y: number } | undefined;
			if (photo.originalBackupPath && cropOffset) {
				const faceInOriginalSpace = {
					...newFace,
					box: {
						x: Math.round(box.x + cropOffset.x),
						y: Math.round(box.y + cropOffset.y),
						width: box.width,
						height: box.height,
					},
				};
				const backupFr = photo.originalBackupFaceRecognition as { faces?: any[] } | undefined;
				const backupFaces = Array.isArray(backupFr?.faces)
					? [...backupFr.faces, faceInOriginalSpace]
					: [faceInOriginalSpace];
				updatePayload['originalBackupFaceRecognition.faces'] = backupFaces;
			}

			await db.collection('photos').updateOne(
				{ _id: objectId },
				{ $set: updatePayload },
			);

			return {
				success: true,
				data: {
					photoId,
					faceIndex: existingFaces.length,
					box,
				},
			};
		} catch (error) {
			this.logger.error(
				`Failed to add manual face: ${error instanceof Error ? error.message : String(error)}`,
			);
			if (error instanceof BadRequestException || error instanceof NotFoundException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to add manual face: ${error instanceof Error ? error.message : 'Unknown error'}`,
			);
		}
	}

	/**
	 * Move one face rectangle (after the editor drags a border).
	 * Path: POST /api/admin/face-recognition/update-face-box
	 */
	@Post('update-face-box')
	async updateFaceBox(
		@Req() req: Request,
		@Body()
		body: {
			photoId: string;
			faceIndex: number;
			box: { x: number; y: number; width: number; height: number };
			descriptor?: number[];
		},
	) {
		try {
			const { photoId, faceIndex, box, descriptor } = body;

			if (!photoId) {
				throw new BadRequestException('Photo ID is required');
			}
			if (typeof faceIndex !== 'number' || faceIndex < 0 || !Number.isInteger(faceIndex)) {
				throw new BadRequestException('Valid faceIndex is required');
			}
			if (
				!box ||
				typeof box.x !== 'number' ||
				typeof box.y !== 'number' ||
				typeof box.width !== 'number' ||
				typeof box.height !== 'number' ||
				!Number.isFinite(box.x) ||
				!Number.isFinite(box.y) ||
				!Number.isFinite(box.width) ||
				!Number.isFinite(box.height) ||
				box.width < 1 ||
				box.height < 1
			) {
				throw new BadRequestException('Valid box (x, y, width, height) is required');
			}

			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(photoId);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) {
				throw new NotFoundException('Photo not found');
			}
			await this.enforcePhotoOwnership(db, photo, req);

			const existingFaces = (photo.faceRecognition?.faces || []) as any[];
			if (faceIndex >= existingFaces.length) {
				throw new BadRequestException('Invalid face index');
			}

			const updatedFaces = [...existingFaces];
			updatedFaces[faceIndex] = {
				...updatedFaces[faceIndex],
				box: {
					x: box.x,
					y: box.y,
					width: box.width,
					height: box.height,
				},
				...(Array.isArray(descriptor) && descriptor.length === 128
					? { descriptor }
					: {}),
			};

			await db.collection('photos').updateOne(
				{ _id: objectId },
				{
					$set: {
						'faceRecognition.faces': updatedFaces,
						'faceRecognition.processedAt': new Date(),
						updatedAt: new Date(),
					},
				},
			);

			return {
				success: true,
				data: {
					photoId,
					faceIndex,
					box: updatedFaces[faceIndex].box,
				},
			};
		} catch (error) {
			this.logger.error(
				`Failed to update face box: ${error instanceof Error ? error.message : String(error)}`,
			);
			if (error instanceof BadRequestException || error instanceof NotFoundException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to update face box: ${error instanceof Error ? error.message : 'Unknown error'}`,
			);
		}
	}

	/**
	 * Remove a face rectangle from a photo by index.
	 * Path: POST /api/admin/face-recognition/remove-face
	 */
	@Post('remove-face')
	async removeFace(
		@Req() req: Request,
		@Body() body: { photoId: string; faceIndex: number },
	) {
		try {
			const { photoId, faceIndex } = body;

			if (!photoId) {
				throw new BadRequestException('Photo ID is required');
			}
			if (typeof faceIndex !== 'number' || faceIndex < 0) {
				throw new BadRequestException('Valid faceIndex is required');
			}

			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(photoId);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) {
				throw new NotFoundException('Photo not found');
			}
			await this.enforcePhotoOwnership(db, photo, req);

			const existingFaces = (photo.faceRecognition?.faces || []) as any[];
			if (faceIndex >= existingFaces.length) {
				throw new BadRequestException('Invalid face index');
			}

			const removed = existingFaces[faceIndex];
			const updatedFaces = existingFaces.filter((_f, i) => i !== faceIndex);

			// If the removed face was the only reference to a person on this photo,
			// drop that person from photo.people too. Other photo metadata stays as-is.
			const removedPersonId = removed?.matchedPersonId
				? (removed.matchedPersonId instanceof Types.ObjectId
					? removed.matchedPersonId.toString()
					: String(removed.matchedPersonId))
				: null;

			let updatedPeopleObjectIds = photo.people as any[] | undefined;
			if (removedPersonId) {
				const stillReferenced = updatedFaces.some((f: any) => {
					if (!f?.matchedPersonId) return false;
					const id = f.matchedPersonId instanceof Types.ObjectId
						? f.matchedPersonId.toString()
						: String(f.matchedPersonId);
					return id === removedPersonId;
				});
				if (!stillReferenced && Array.isArray(photo.people)) {
					updatedPeopleObjectIds = photo.people.filter((p: any) => {
						const id = p instanceof Types.ObjectId ? p.toString() : String(p);
						return id !== removedPersonId;
					});
				}
			}

			const setUpdate: Record<string, unknown> = {
				'faceRecognition.faces': updatedFaces,
				'faceRecognition.processedAt': new Date(),
				updatedAt: new Date(),
			};
			if (updatedPeopleObjectIds && updatedPeopleObjectIds !== photo.people) {
				setUpdate.people = updatedPeopleObjectIds;
			}

			await db.collection('photos').updateOne(
				{ _id: objectId },
				{ $set: setUpdate },
			);

			return {
				success: true,
				data: {
					photoId,
					removedIndex: faceIndex,
					remainingFaces: updatedFaces.length,
				},
			};
		} catch (error) {
			this.logger.error(
				`Failed to remove face: ${error instanceof Error ? error.message : String(error)}`,
			);
			if (error instanceof BadRequestException || error instanceof NotFoundException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to remove face: ${error instanceof Error ? error.message : 'Unknown error'}`,
			);
		}
	}
}
