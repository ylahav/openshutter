import {
	Controller,
	Get,
	Put,
	Post,
	Delete,
	Param,
	Body,
	Query,
	Req,
	Res,
	UseGuards,
	UseInterceptors,
	UploadedFile,
	BadRequestException,
	NotFoundException,
	ForbiddenException,
	Logger,
	InternalServerErrorException,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { MulterIncomingFile } from '../common/types/multer-incoming-file';
import { Request, Response } from 'express';
import { AdminOrOwnerGuard } from '../common/guards/admin-or-owner.guard';
import { connectDB } from '../config/db';
import mongoose, { Types } from 'mongoose';
import { StorageManager } from '../services/storage/manager';
import { storageCtxForPhoto } from '../services/storage/photo-storage-context';
import { resolveOwnerStorageContext } from '../services/storage/owner-storage-context';
import { TagFeedbackService } from '../services/tag-feedback';

/** Native MongoDB Db-like (mongoose.connection.db); avoids depending on mongoose.mongodb which may not exist in all mongoose versions. */
type MongoDb = NonNullable<typeof mongoose.connection.db>;
import { ThumbnailGenerator } from '../services/thumbnail-generator';
import { ExifExtractor } from '../services/exif-extractor';
import { UpdatePhotoDto } from './dto/update-photo.dto';
import { CropPhotoDto } from './dto/crop-photo.dto';
import sharp from 'sharp';
import { ImageCompressionService } from '../services/image-compression';
import { buildPublicUrl, extractStorageServePath } from '../services/storage/storage-serve-url';
import { XmpSidecarService } from '../services/stag/xmp-sidecar.service';
import { samplePhotoIds, votePlaces, type PlaceHit } from './find-place';
import { estimatePlacesWithGemini, GeminiPlacesError } from './gemini-places';
import { readAlbumDescribeJob, readDescribeJob, startDescribePhotosJob } from './describe-photos';

/**
 * Build the URL stored in `Photo.storage.url` (and thumbnail map values) for admin
 * re-upload flows (replace, crop, batch ops). Reads `publicBaseUrl` off the active
 * storage service config — when set on B2, emits a direct CDN URL; otherwise the
 * existing `/api/storage/serve/...` proxy URL. Owner-dedicated storage's
 * `storageOwnerId` is carried over from the photo doc for the proxy path.
 */
function publicUrlFor(args: {
	provider: string;
	key: string;
	photo: unknown;
	storageService: { getConfig?: () => Record<string, unknown> } | null | undefined;
}): string {
	const cfg = args.storageService?.getConfig?.() ?? {};
	const publicBaseUrl =
		args.provider === 'backblaze' && typeof cfg.publicBaseUrl === 'string'
			? cfg.publicBaseUrl.trim()
			: '';
	const ownerUserId = (args.photo as { storage?: { storageOwnerId?: string } } | null | undefined)
		?.storage?.storageOwnerId;
	return buildPublicUrl({
		providerId: args.provider,
		key: args.key,
		publicBaseUrl,
		ownerUserId,
	});
}

@Controller('admin/photos')
@UseGuards(AdminOrOwnerGuard)
export class PhotosAdminController {
	private readonly logger = new Logger(PhotosAdminController.name);

	private async assertOwnerCanAccessPhoto(req: Request, photo: any, db: MongoDb): Promise<void> {
		const user = (req as any).user;
		if (user?.role === 'admin') return;
		if (user?.role !== 'owner' || !user?.id) {
			throw new ForbiddenException('Access denied');
		}
		const albumId = photo.albumId;
		if (!albumId) throw new ForbiddenException('Photo has no album');
		const album = await db.collection('albums').findOne({ _id: albumId });
		if (!album) throw new NotFoundException('Album not found');
		const createdBy = album.createdBy?.toString?.() ?? album.createdBy;
		if (createdBy !== user.id) {
			throw new ForbiddenException('You can only manage photos in albums you created');
		}
	}

	/**
	 * Batched ownership gate for bulk endpoints. Admins bypass. For an owner, every
	 * referenced photo must belong to an album the owner created; otherwise throws
	 * ForbiddenException (fail-closed — one foreign photo rejects the whole request).
	 * Resolves album ownership in a single query instead of once per photo.
	 */
	private async assertOwnerCanAccessPhotos(
		req: Request,
		photos: any[],
		db: MongoDb,
	): Promise<void> {
		const user = (req as any).user;
		if (user?.role === 'admin') return;
		if (user?.role !== 'owner' || !user?.id) {
			throw new ForbiddenException('Access denied');
		}
		if (photos.some((p) => !p.albumId)) {
			throw new ForbiddenException('One or more photos have no album');
		}
		const albumIds = [...new Set(photos.map((p) => String(p.albumId)))];
		const objectAlbumIds = albumIds
			.filter((a) => Types.ObjectId.isValid(a))
			.map((a) => new Types.ObjectId(a));
		const albums = await db
			.collection('albums')
			.find({ _id: { $in: objectAlbumIds } })
			.project({ _id: 1, createdBy: 1 })
			.toArray();
		const ownedAlbumIds = new Set<string>();
		for (const album of albums) {
			const createdBy = album.createdBy?.toString?.() ?? album.createdBy;
			if (createdBy === user.id) ownedAlbumIds.add(String(album._id));
		}
		// Any referenced album that is missing or not owned rejects the request.
		if (albumIds.some((a) => !ownedAlbumIds.has(a))) {
			throw new ForbiddenException('You can only manage photos in albums you created');
		}
	}

	/**
	 * Translate stored face detection rectangles and landmarks from the original-image
	 * coordinate system into the cropped-image coordinate system.
	 *
	 * Faces whose bounding box has no overlap with the crop area, or whose remaining
	 * overlap is less than 25% of the original face area, are dropped. Partially
	 * overlapping faces are clipped to the new image bounds. Landmark points are
	 * translated and kept only when all four (eyes/nose/mouth) remain inside the new
	 * image; otherwise landmarks are removed but the face entry (with descriptor and
	 * matched person) is preserved.
	 */
	private transformFacesForCrop(
		faces: any[] | undefined,
		crop: { x: number; y: number; width: number; height: number }
	): any[] {
		if (!Array.isArray(faces) || faces.length === 0) return [];
		const cropRight = crop.x + crop.width;
		const cropBottom = crop.y + crop.height;
		const transformed: any[] = [];
		for (const face of faces) {
			if (!face || !face.box || typeof face.box.x !== 'number') continue;
			const ox = face.box.x;
			const oy = face.box.y;
			const ow = face.box.width;
			const oh = face.box.height;
			const interLeft = Math.max(ox, crop.x);
			const interTop = Math.max(oy, crop.y);
			const interRight = Math.min(ox + ow, cropRight);
			const interBottom = Math.min(oy + oh, cropBottom);
			const interW = interRight - interLeft;
			const interH = interBottom - interTop;
			if (interW <= 0 || interH <= 0) continue;
			const origArea = Math.max(1, ow * oh);
			if ((interW * interH) / origArea < 0.25) continue;
			const newBox = {
				x: Math.round(interLeft - crop.x),
				y: Math.round(interTop - crop.y),
				width: Math.round(interW),
				height: Math.round(interH),
			};
			const translatePoint = (p: { x: number; y: number } | undefined) => {
				if (!p || typeof p.x !== 'number' || typeof p.y !== 'number') return undefined;
				const nx = Math.round(p.x - crop.x);
				const ny = Math.round(p.y - crop.y);
				if (nx < 0 || ny < 0 || nx >= crop.width || ny >= crop.height) return undefined;
				return { x: nx, y: ny };
			};
			let newLandmarks: any | undefined;
			if (face.landmarks) {
				const leftEye = translatePoint(face.landmarks.leftEye);
				const rightEye = translatePoint(face.landmarks.rightEye);
				const nose = translatePoint(face.landmarks.nose);
				const mouth = translatePoint(face.landmarks.mouth);
				if (leftEye && rightEye && nose && mouth) {
					newLandmarks = { leftEye, rightEye, nose, mouth };
				}
			}
			const next: any = { ...face, box: newBox };
			if (newLandmarks) {
				next.landmarks = newLandmarks;
			} else {
				delete next.landmarks;
			}
			transformed.push(next);
		}
		return transformed;
	}

	/**
	 * Get a photo by ID (admin or owner of the photo's album - includes unpublished)
	 * Path: GET /api/admin/photos/:id
	 */
	@Get(':id')
	async getPhoto(@Param('id') id: string, @Req() req: Request) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });

			if (!photo) {
				throw new NotFoundException('Photo not found');
			}

			if ((req as any).user?.role === 'owner') {
				await this.assertOwnerCanAccessPhoto(req, photo, db);
			}

			// Serialize ObjectIds
			const serialized: any = {
				...photo,
				_id: photo._id.toString(),
				albumId: photo.albumId ? photo.albumId.toString() : null,
				tags: photo.tags
					? photo.tags.map((tag: any) => (tag._id ? tag._id.toString() : tag.toString()))
					: [],
				people: photo.people
					? photo.people.map((person: any) =>
							person._id ? person._id.toString() : person.toString()
						)
					: [],
				location: photo.location
					? photo.location._id
						? photo.location._id.toString()
						: photo.location.toString()
					: null,
				uploadedBy: photo.uploadedBy ? photo.uploadedBy.toString() : null,
				canRestoreOriginal:
					!!(photo as any).originalBackupPath ||
					(typeof (photo as any).rotation === 'number' && (photo as any).rotation !== 0),
			};

			// Ensure storage object is properly preserved
			if (photo.storage) {
				serialized.storage = {
					provider: photo.storage.provider || 'local',
					fileId: photo.storage.fileId || '',
					url: photo.storage.url || '',
					path: photo.storage.path || '',
					thumbnailPath: photo.storage.thumbnailPath || photo.storage.url || '',
					thumbnails: photo.storage.thumbnails || {},
					blurDataURL: photo.storage.blurDataURL,
					bucket: photo.storage.bucket,
					folderId: photo.storage.folderId,
				};
			}

			// Explicitly serialize faceRecognition so clients always get faces array and string IDs (omit descriptor)
			if (photo.faceRecognition && Array.isArray(photo.faceRecognition.faces)) {
				serialized.faceRecognition = {
					faces: photo.faceRecognition.faces.map((face: any) => ({
						box: face.box,
						matchedPersonId: face.matchedPersonId
							? (face.matchedPersonId._id ? face.matchedPersonId._id : face.matchedPersonId).toString()
							: undefined,
						confidence: face.confidence,
					})),
					processedAt: photo.faceRecognition.processedAt,
					modelVersion: photo.faceRecognition.modelVersion,
				};
			}

			return serialized;
		} catch (error) {
			this.logger.error(`Failed to get photo: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof NotFoundException || error instanceof BadRequestException || error instanceof ForbiddenException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to get photo: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Update a photo (admin or owner of the photo's album)
	 * Path: PUT /api/admin/photos/:id
	 */
	@Put(':id')
	async updatePhoto(@Param('id') id: string, @Body() updateData: UpdatePhotoDto, @Req() req: Request) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			// Check if photo exists
			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) {
				throw new NotFoundException('Photo not found');
			}
			if ((req as any).user?.role === 'owner') {
				await this.assertOwnerCanAccessPhoto(req, photo, db);
			}

			// Prepare update object
			const update: any = {
				updatedAt: new Date(),
			};

			// Update title if provided (handle both string and multilingual formats)
			if (updateData.title !== undefined) {
				if (typeof updateData.title === 'string') {
					update.title = updateData.title;
				} else if (typeof updateData.title === 'object' && updateData.title !== null) {
					update.title = updateData.title;
				}
			}

			if (updateData.landmark !== undefined) {
				update.landmark = typeof updateData.landmark === 'string' ? updateData.landmark.trim() : '';
			}

			// Update description if provided
			if (updateData.description !== undefined) {
				if (typeof updateData.description === 'string') {
					update.description = updateData.description;
				} else if (
					typeof updateData.description === 'object' &&
					updateData.description !== null
				) {
					update.description = updateData.description;
				} else if (updateData.description === null || updateData.description === '') {
					update.description = '';
				}
			}

			// Update boolean flags
			if (updateData.isPublished !== undefined) {
				update.isPublished = updateData.isPublished;
			}
			if (updateData.isLeading !== undefined) {
				update.isLeading = updateData.isLeading;
			}
			if (updateData.isGalleryLeading !== undefined) {
				update.isGalleryLeading = updateData.isGalleryLeading;
			}

			// Update tags if provided (convert string IDs to ObjectIds)
			// Performance: Combine filter+map into single reduce to avoid two passes
			if (updateData.tags !== undefined && Array.isArray(updateData.tags)) {
				update.tags = updateData.tags.reduce((acc: Types.ObjectId[], tagId: any) => {
					if (tagId && Types.ObjectId.isValid(tagId)) {
						acc.push(new Types.ObjectId(tagId));
					}
					return acc;
				}, []);
			}

			// Update people if provided
			// Performance: Combine filter+map into single reduce to avoid two passes
			if (updateData.people !== undefined && Array.isArray(updateData.people)) {
				update.people = updateData.people.reduce((acc: Types.ObjectId[], personId: any) => {
					if (personId && Types.ObjectId.isValid(personId)) {
						acc.push(new Types.ObjectId(personId));
					}
					return acc;
				}, []);
			}

			// Update location if provided
			if (updateData.location !== undefined) {
				if (updateData.location === null || updateData.location === '') {
					update.location = null;
				} else if (Types.ObjectId.isValid(updateData.location)) {
					update.location = new Types.ObjectId(updateData.location);
				} else if (
					typeof updateData.location === 'object' &&
					updateData.location &&
					(updateData.location as { _id?: string })._id
				) {
					update.location = new Types.ObjectId((updateData.location as { _id: string })._id);
				}
			}

			// Update EXIF data if provided (merge into existing so overrides don't wipe other fields)
			if (updateData.exif !== undefined && typeof updateData.exif === 'object' && updateData.exif !== null) {
				for (const [key, value] of Object.entries(updateData.exif)) {
					if (key && value !== undefined && value !== null && value !== '') {
						// Store date fields as Date for MongoDB
						if ((key === 'dateTime' || key === 'dateTimeOriginal' || key === 'dateTimeDigitized') && typeof value === 'string') {
							update[`exif.${key}`] = new Date(value);
						} else {
							update[`exif.${key}`] = value;
						}
					}
				}
			}

			// Update metadata if provided
			if (updateData.metadata !== undefined) {
				update.metadata = updateData.metadata;
			}

			// Update IPTC/XMP if provided (full replace)
			if (updateData.iptcXmp !== undefined && typeof updateData.iptcXmp === 'object') {
				update.iptcXmp = updateData.iptcXmp;
			}

			// Update display rotation if provided (0, 90, -90, 180; applied on display only)
			if (updateData.rotation !== undefined) {
				const r = Number(updateData.rotation);
				if (r === 0 || r === 90 || r === -90 || r === 180) {
					update.rotation = r;
				}
			}

			// Perform update
			const result = await db
				.collection('photos')
				.updateOne({ _id: objectId }, { $set: update });

			if (result.matchedCount === 0) {
				throw new NotFoundException('Photo not found');
			}

			// Fetch updated photo
			const updatedPhoto = await db.collection('photos').findOne({ _id: objectId });

			if (!updatedPhoto) {
				throw new NotFoundException('Photo not found after update');
			}

			// Serialize ObjectIds
			const serialized: any = {
				...updatedPhoto,
				_id: updatedPhoto._id.toString(),
				albumId: updatedPhoto.albumId ? updatedPhoto.albumId.toString() : null,
				tags: updatedPhoto.tags
					? updatedPhoto.tags.map((tag: any) =>
							tag._id ? tag._id.toString() : tag.toString()
						)
					: [],
				people: updatedPhoto.people
					? updatedPhoto.people.map((person: any) =>
							person._id ? person._id.toString() : person.toString()
						)
					: [],
				location: updatedPhoto.location
					? updatedPhoto.location._id
						? updatedPhoto.location._id.toString()
						: updatedPhoto.location.toString()
					: null,
				uploadedBy: updatedPhoto.uploadedBy ? updatedPhoto.uploadedBy.toString() : null,
			};

			// Ensure storage object is properly preserved
			if (updatedPhoto.storage) {
				serialized.storage = {
					provider: updatedPhoto.storage.provider || 'local',
					fileId: updatedPhoto.storage.fileId || '',
					url: updatedPhoto.storage.url || '',
					path: updatedPhoto.storage.path || '',
					thumbnailPath:
						updatedPhoto.storage.thumbnailPath || updatedPhoto.storage.url || '',
					thumbnails: updatedPhoto.storage.thumbnails || {},
					blurDataURL: updatedPhoto.storage.blurDataURL,
					bucket: updatedPhoto.storage.bucket,
					folderId: updatedPhoto.storage.folderId,
				};
			}

			return serialized;
		} catch (error) {
			this.logger.error('Failed to update photo:', error);
			if (error instanceof NotFoundException || error instanceof BadRequestException || error instanceof ForbiddenException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to update photo: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Delete a photo (admin or owner of the photo's album)
	 * Path: DELETE /api/admin/photos/:id
	 */
	@Delete(':id')
	async deletePhoto(@Param('id') id: string, @Req() req: Request) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) {
				throw new NotFoundException('Photo not found');
			}
			if ((req as any).user?.role === 'owner') {
				await this.assertOwnerCanAccessPhoto(req, photo, db);
			}

			// Delete the photo file from storage if storage info exists
			if (photo.storage && photo.storage.provider && photo.storage.path) {
				try {
					const storageManager = StorageManager.getInstance();
					const provider = photo.storage.provider as any;
					const pctx = await storageCtxForPhoto(db, photo);
					this.logger.debug(`Deleting photo file from storage: provider=${provider}, path=${photo.storage.path}`);

					// Delete main photo file
					await storageManager.deletePhoto(photo.storage.path, provider, pctx);
					this.logger.debug(`Successfully deleted main photo file: ${photo.storage.path}`);
					
					// Delete thumbnails if they exist
					if (photo.storage.thumbnails && typeof photo.storage.thumbnails === 'object') {
						for (const [size, thumbnailUrl] of Object.entries(photo.storage.thumbnails)) {
							try {
								const thumbnailPath = extractStorageServePath(thumbnailUrl as string);
								if (thumbnailPath && thumbnailPath !== photo.storage.path) {
									this.logger.debug(`Deleting ${size} thumbnail: ${thumbnailPath}`);
									await storageManager.deletePhoto(thumbnailPath, provider, pctx);
									this.logger.debug(`Successfully deleted ${size} thumbnail`);
								}
							} catch (thumbError) {
								this.logger.warn(`Failed to delete ${size} thumbnail:`, thumbError);
								// Continue with other thumbnails even if one fails
							}
						}
					}
					
					// Also try to delete thumbnailPath if it's different from main path
					if (photo.storage.thumbnailPath) {
						try {
							const thumbPath = extractStorageServePath(photo.storage.thumbnailPath);
							if (thumbPath && thumbPath !== photo.storage.path) {
								// Check if we already deleted this path (might be in thumbnails object)
								const alreadyDeleted = photo.storage.thumbnails && 
									Object.values(photo.storage.thumbnails).some(url => {
										const path = extractStorageServePath(url as string);
										return path === thumbPath;
									});
								
								if (!alreadyDeleted) {
									this.logger.debug(`Deleting thumbnail path: ${thumbPath}`);
									await storageManager.deletePhoto(thumbPath, provider, pctx);
									this.logger.debug(`Successfully deleted thumbnail path`);
								}
							}
						} catch (thumbError) {
							this.logger.warn(`Failed to delete thumbnail path:`, thumbError);
							// Continue even if thumbnail deletion fails
						}
					}
					
					this.logger.debug(`Successfully deleted all photo files from ${provider}`);
				} catch (storageError) {
					this.logger.error('Failed to delete photo from storage:', storageError);
					this.logger.error('Storage error details:', {
						provider: photo.storage?.provider,
						path: photo.storage?.path,
						error: storageError instanceof Error ? storageError.message : String(storageError)
					});
					// Log error but continue with database deletion
					// This ensures the database stays consistent even if storage deletion fails
				}
			} else {
				this.logger.warn('Photo has no storage information, skipping storage deletion');
			}

			// Delete the photo from database
			const result = await db.collection('photos').deleteOne({ _id: objectId });

			if (result.deletedCount === 0) {
				throw new NotFoundException('Photo not found');
			}

			// Update album photo count if album exists
			if (photo.albumId) {
				await db.collection('albums').updateOne(
					{ _id: photo.albumId },
					{ $inc: { photoCount: -1 } }
				);
			}

			return { success: true, message: 'Photo deleted successfully' };
		} catch (error) {
			this.logger.error('Failed to delete photo:', error);
			if (error instanceof NotFoundException || error instanceof BadRequestException || error instanceof ForbiddenException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to delete photo: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Bulk update photos (admin only)
	 * Path: POST /api/admin/photos/bulk-update
	 */
	@Post('bulk-update')
	async bulkUpdatePhotos(@Body() body: { photoIds: string[]; updates: any }, @Req() req: Request) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			const { photoIds, updates } = body;

			if (!Array.isArray(photoIds) || photoIds.length === 0) {
				throw new BadRequestException('photoIds must be a non-empty array');
			}

			// Validate all photo IDs
			const objectIds = photoIds.map((id) => {
				if (!Types.ObjectId.isValid(id)) {
					throw new BadRequestException(`Invalid photo ID format: ${id}`);
				}
				return new Types.ObjectId(id);
			});

			// Ownership gate: owners may only update photos in albums they created (admins bypass).
			const photosForAcl = await db
				.collection('photos')
				.find({ _id: { $in: objectIds } })
				.project({ _id: 1, albumId: 1 })
				.toArray();
			await this.assertOwnerCanAccessPhotos(req, photosForAcl, db);

			// Prepare update object
			const update: any = {
				updatedAt: new Date(),
			};

			// Update isPublished if provided
			if (updates.isPublished !== undefined) {
				update.isPublished = updates.isPublished;
			}

			// Update location if provided
			if (updates.location !== undefined) {
				if (updates.location === null || updates.location === '') {
					update.location = null;
				} else if (Types.ObjectId.isValid(updates.location)) {
					update.location = new Types.ObjectId(updates.location);
				} else if (
					typeof updates.location === 'object' &&
					updates.location._id
				) {
					update.location = new Types.ObjectId(updates.location._id);
				}
			}

			// Update tags if provided (replace with provided tag IDs)
			if (updates.tags !== undefined && Array.isArray(updates.tags)) {
				update.tags = updates.tags
					.filter((id: any) => id != null && Types.ObjectId.isValid(String(id)))
					.map((id: any) => new Types.ObjectId(String(id)));
			}

			// Update people if provided (replace with provided person IDs)
			if (updates.people !== undefined && Array.isArray(updates.people)) {
				update.people = updates.people
					.filter((id: any) => id != null && Types.ObjectId.isValid(String(id)))
					.map((id: any) => new Types.ObjectId(String(id)));
			}

			// Update metadata if provided (merge into existing: rating, category, or custom keys)
			if (updates.metadata !== undefined && typeof updates.metadata === 'object') {
				for (const [key, value] of Object.entries(updates.metadata)) {
					if (key && value !== undefined) {
						update[`metadata.${key}`] = value;
					}
				}
			}

			// Update EXIF overrides if provided (merge into existing: dateTime, make, model, etc.)
			if (updates.exif !== undefined && typeof updates.exif === 'object' && updates.exif !== null) {
				for (const [key, value] of Object.entries(updates.exif)) {
					if (key && value !== undefined && value !== null && value !== '') {
						if ((key === 'dateTime' || key === 'dateTimeOriginal' || key === 'dateTimeDigitized') && typeof value === 'string') {
							update[`exif.${key}`] = new Date(value);
						} else {
							update[`exif.${key}`] = value;
						}
					}
				}
			}

			// Update IPTC/XMP if provided (full replace per photo)
			if (updates.iptcXmp !== undefined && typeof updates.iptcXmp === 'object') {
				update.iptcXmp = updates.iptcXmp;
			}

			// Perform bulk update
			const result = await db
				.collection('photos')
				.updateMany({ _id: { $in: objectIds } }, { $set: update });

			return {
				success: true,
				matchedCount: result.matchedCount,
				modifiedCount: result.modifiedCount,
				message: `Updated ${result.modifiedCount} photo(s)`,
			};
		} catch (error) {
			this.logger.error('Failed to bulk update photos:', error);
			if (error instanceof BadRequestException || error instanceof ForbiddenException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to bulk update photos: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Look at a few of the selected photos (no GPS) and suggest a place name.
	 * Path: POST /api/admin/photos/find-place
	 */
	@Post('find-place')
	async findPlace(@Body() body: { photoIds?: string[] }, @Req() req: Request) {
		const photoIds = Array.isArray(body?.photoIds) ? body.photoIds.map((id) => String(id)) : [];
		if (photoIds.length === 0) {
			throw new BadRequestException('photoIds must be a non-empty array');
		}
		if (photoIds.length > 200) {
			throw new BadRequestException('Select at most 200 photos');
		}

		await connectDB();
		const db = mongoose.connection.db;
		if (!db) throw new InternalServerErrorException('Database connection not established');

		const sampled = samplePhotoIds(photoIds, 5);
		const objectIds = sampled.map((id) => {
			if (!Types.ObjectId.isValid(id)) {
				throw new BadRequestException(`Invalid photo ID format: ${id}`);
			}
			return new Types.ObjectId(id);
		});
		const photos = await db.collection('photos').find({ _id: { $in: objectIds } }).toArray();
		await this.assertOwnerCanAccessPhotos(req, photos, db);

		const { GoogleVisionProvider } = await import('../services/ai-tagging/providers/google-vision.provider');
		const vision = new GoogleVisionProvider();
		if (!(await vision.isAvailable())) {
			throw new BadRequestException(
				'Google Cloud Vision is not configured. Set GOOGLE_CLOUD_VISION_API_KEY on the backend.',
			);
		}

		const path = require('path');
		const fs = require('fs').promises;
		const os = require('os');
		const storageManager = StorageManager.getInstance();
		const perPhoto: PlaceHit[][] = [];
		let failed = 0;
		let lastError = '';

		for (const photo of photos) {
			const storage = photo.storage || {};
			const provider = storage.provider || 'local';
			let resolvedPath = '';
			if (typeof storage.path === 'string' && storage.path.trim()) {
				resolvedPath = storage.path.trim();
			} else if (typeof storage.url === 'string') {
				resolvedPath = extractStorageServePath(storage.url) ?? '';
			}
			if (!resolvedPath) {
				failed++;
				continue;
			}
			let tempFilePath: string | null = null;
			try {
				const pctx = await storageCtxForPhoto(db, photo);
				const fileBuffer = await storageManager.getPhotoBuffer(provider as any, resolvedPath, pctx);
				if (!fileBuffer) {
					failed++;
					continue;
				}
				const ext = path.extname(resolvedPath) || '.jpg';
				const writtenPath = String(
					path.join(os.tmpdir(), `find-place-${Date.now()}-${Math.random().toString(36).slice(2)}${ext}`),
				);
				tempFilePath = writtenPath;
				await fs.writeFile(writtenPath, fileBuffer);
				perPhoto.push(await vision.detectPlaces(writtenPath));
			} catch (err) {
				failed++;
				lastError = err instanceof Error ? err.message : String(err);
				this.logger.warn(`find-place skipped ${photo._id}: ${lastError}`);
			} finally {
				if (tempFilePath) {
					await fs.unlink(tempFilePath).catch(() => undefined);
				}
			}
		}

		return {
			success: true,
			data: {
				suggestions: votePlaces(perPhoto),
				examined: perPhoto.length,
				failed,
				selected: photoIds.length,
				error: perPhoto.length === 0 ? lastError : '',
			},
		};
	}

	/**
	 * Describe the selected photos in the background: place, landmark, and
	 * English and Hebrew descriptions. The work continues after the page is closed.
	 * Path: POST /api/admin/photos/describe
	 */
	@Post('describe')
	async describePhotos(
		@Body() body: { albumId?: string; photoIds?: string[] },
		@Req() req: Request,
	) {
		const apiKey = process.env.GEMINI_API_KEY?.trim();
		if (!apiKey) {
			throw new BadRequestException(
				'Google Gemini is not configured. Set GEMINI_API_KEY on the backend. A free key is at https://aistudio.google.com/apikey.',
			);
		}
		const albumId = String(body?.albumId || '');
		const photoIds = Array.isArray(body?.photoIds) ? [...new Set(body.photoIds.map((id) => String(id)))] : [];
		if (!Types.ObjectId.isValid(albumId)) throw new BadRequestException('Choose an album before describing photos.');
		if (photoIds.length === 0) throw new BadRequestException('Select at least one photo.');
		if (photoIds.length > 200) throw new BadRequestException('Select at most 200 photos.');
		const userId = (req as any).user?.id as string | undefined;
		if (!userId) throw new BadRequestException('Authentication required');

		await connectDB();
		const db = mongoose.connection.db;
		if (!db) throw new InternalServerErrorException('Database connection not established');
		const objectIds = photoIds.filter((id) => Types.ObjectId.isValid(id)).map((id) => new Types.ObjectId(id));
		if (objectIds.length !== photoIds.length) throw new BadRequestException('One or more photos were not found.');
		const photos = await db.collection('photos').find({ _id: { $in: objectIds } }).toArray();
		if (photos.length !== photoIds.length) throw new BadRequestException('One or more photos were not found.');
		if (photos.some((photo) => String(photo.albumId) !== albumId)) {
			throw new BadRequestException('Describe photos from one album at a time.');
		}
		await this.assertOwnerCanAccessPhotos(req, photos, db);
		const job = await startDescribePhotosJob({ albumId, userId, photoIds });
		return { success: true, data: job };
	}

	/** Latest describe job for an album, so the page can show it again after a reload. */
	@Get('describe/album/:albumId')
	async describeAlbumStatus(@Param('albumId') albumId: string, @Req() req: Request) {
		if (!Types.ObjectId.isValid(albumId)) throw new BadRequestException('Album not found');
		await connectDB();
		const db = mongoose.connection.db;
		if (!db) throw new InternalServerErrorException('Database connection not established');
		const album = await db.collection('albums').findOne({ _id: new Types.ObjectId(albumId) });
		if (!album) throw new NotFoundException('Album not found');
		await this.assertOwnerCanAccessPhotos(req, [{ albumId: album._id }], db);
		const job = await readAlbumDescribeJob(albumId);
		return { success: true, data: job };
	}

	/** Progress for one describe job. */
	@Get('describe/job/:jobId')
	async describeJobStatus(@Param('jobId') jobId: string, @Req() req: Request) {
		const job = await readDescribeJob(jobId);
		if (!job) throw new NotFoundException('Describe job not found');
		await connectDB();
		const db = mongoose.connection.db;
		if (!db) throw new InternalServerErrorException('Database connection not established');
		await this.assertOwnerCanAccessPhotos(req, [{ albumId: job.albumId }], db);
		return { success: true, data: job };
	}

	/**
	 * Ask Gemini where a group's photos were taken. The photos are shrunk and
	 * sent together, the same way a trip album estimates a place.
	 * Path: POST /api/admin/photos/estimate-place
	 */
	@Post('estimate-place')
	async estimatePlace(
		@Body() body: { photoIds?: string[]; title?: string; known?: string[] },
		@Req() req: Request,
	) {
		const apiKey = process.env.GEMINI_API_KEY?.trim();
		if (!apiKey) {
			throw new BadRequestException(
				'Google Gemini is not configured. Set GEMINI_API_KEY on the backend. A free key is at https://aistudio.google.com/apikey.',
			);
		}
		const photoIds = Array.isArray(body?.photoIds) ? body.photoIds.map((id) => String(id)) : [];
		if (photoIds.length === 0) {
			throw new BadRequestException('photoIds must be a non-empty array');
		}
		if (photoIds.length > 200) {
			throw new BadRequestException('Select at most 200 photos');
		}

		await connectDB();
		const db = mongoose.connection.db;
		if (!db) throw new InternalServerErrorException('Database connection not established');

		const sampled = samplePhotoIds(photoIds, 8);
		const objectIds = sampled.map((id) => {
			if (!Types.ObjectId.isValid(id)) {
				throw new BadRequestException(`Invalid photo ID format: ${id}`);
			}
			return new Types.ObjectId(id);
		});
		const found = await db.collection('photos').find({ _id: { $in: objectIds } }).toArray();
		await this.assertOwnerCanAccessPhotos(req, found, db);
		const byId = new Map(found.map((photo) => [String(photo._id), photo]));
		const photos = sampled.map((id) => byId.get(id)).filter((photo) => !!photo);

		const storageManager = StorageManager.getInstance();
		const jpegs: Buffer[] = [];
		let failed = 0;
		let lastError = '';
		for (const photo of photos) {
			const storage = photo.storage || {};
			const provider = storage.provider || 'local';
			let resolvedPath = '';
			if (typeof storage.path === 'string' && storage.path.trim()) {
				resolvedPath = storage.path.trim();
			} else if (typeof storage.url === 'string') {
				resolvedPath = extractStorageServePath(storage.url) ?? '';
			}
			if (!resolvedPath) {
				failed++;
				continue;
			}
			try {
				const pctx = await storageCtxForPhoto(db, photo);
				const fileBuffer = await storageManager.getPhotoBuffer(provider as any, resolvedPath, pctx);
				if (!fileBuffer) {
					failed++;
					continue;
				}
				jpegs.push(
					await sharp(fileBuffer)
						.rotate()
						.resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
						.jpeg({ quality: 85 })
						.toBuffer(),
				);
			} catch (err) {
				failed++;
				lastError = err instanceof Error ? err.message : String(err);
				this.logger.warn(`estimate-place skipped ${photo._id}: ${lastError}`);
			}
		}

		let names: string[] = [];
		let area = '';
		if (jpegs.length > 0) {
			try {
				const guess = await estimatePlacesWithGemini({
					apiKey,
					model: process.env.GEMINI_MODEL,
					jpegs,
					title: typeof body?.title === 'string' ? body.title : '',
					known: Array.isArray(body?.known) ? body.known.map((name) => String(name)) : [],
				});
				names = guess.names;
				area = guess.area;
			} catch (err) {
				const message = err instanceof GeminiPlacesError ? err.message : err instanceof Error ? err.message : String(err);
				throw new BadRequestException(message);
			}
		}

		return {
			success: true,
			data: {
				suggestions: names.map((name) => ({ name, source: 'gemini', area })),
				examined: jpegs.length,
				failed,
				selected: photoIds.length,
				area,
				error: jpegs.length === 0 ? lastError : '',
			},
		};
	}

	/**
	 * Bulk re-extract EXIF from photo files (admin only)
	 * Path: POST /api/admin/photos/bulk/re-extract-exif
	 */
	@Post('bulk/re-extract-exif')
	async bulkReExtractExif(@Body() body: { photoIds: string[] }, @Req() req: Request) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			const { photoIds } = body;
			if (!Array.isArray(photoIds) || photoIds.length === 0) {
				throw new BadRequestException('photoIds must be a non-empty array');
			}

			const objectIds = photoIds.map((id) => {
				if (!Types.ObjectId.isValid(id)) {
					throw new BadRequestException(`Invalid photo ID: ${id}`);
				}
				return new Types.ObjectId(id);
			});

			const photos = await db.collection('photos').find({ _id: { $in: objectIds } }).toArray();
			await this.assertOwnerCanAccessPhotos(req, photos, db);
			let processedCount = 0;
			let failedCount = 0;
			const errors: { photoId: string; error: string }[] = [];

			for (const photo of photos) {
				try {
					await ExifExtractor.extractAndUpdateExif(photo, { force: true });
					processedCount++;
				} catch (err) {
					failedCount++;
					errors.push({
						photoId: photo._id.toString(),
						error: err instanceof Error ? err.message : String(err),
					});
				}
			}

			return {
				success: true,
				processedCount,
				failedCount,
				totalRequested: photoIds.length,
				...(errors.length > 0 && { errors }),
				message: `Re-extracted EXIF for ${processedCount} photo(s)` + (failedCount > 0 ? `; ${failedCount} failed.` : ''),
			};
		} catch (error) {
			this.logger.error(`Bulk re-extract EXIF failed: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof BadRequestException || error instanceof ForbiddenException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Bulk re-extract EXIF failed: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Bulk regenerate thumbnails for photos (corrects orientation in small, medium, large, etc.)
	 * Path: POST /api/admin/photos/bulk/regenerate-thumbnails
	 */
	@Post('bulk/regenerate-thumbnails')
	async bulkRegenerateThumbnails(@Body() body: { photoIds: string[] }, @Req() req: Request) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			const { photoIds } = body;
			if (!Array.isArray(photoIds) || photoIds.length === 0) {
				throw new BadRequestException('photoIds must be a non-empty array');
			}

			const objectIds = photoIds.map((id) => {
				if (!Types.ObjectId.isValid(id)) {
					throw new BadRequestException(`Invalid photo ID: ${id}`);
				}
				return new Types.ObjectId(id);
			});

			const photos = await db.collection('photos').find({ _id: { $in: objectIds } }).toArray();
			await this.assertOwnerCanAccessPhotos(req, photos, db);
			let processedCount = 0;
			let failedCount = 0;
			const errors: { photoId: string; error: string }[] = [];
			const storageManager = StorageManager.getInstance();
			const extractPathFromUrl = (url: string): string | null => extractStorageServePath(url);

			for (const photo of photos) {
				try {
					if (!photo.storage?.path || !photo.storage?.provider) {
						throw new Error('Photo has no storage path or provider');
					}
					const provider = photo.storage.provider as any;
					const pctx = await storageCtxForPhoto(db, photo);
					const storageService = await storageManager.getProvider(provider, pctx);
					const fileBuffer = await storageService.getFileBuffer(photo.storage.path);
					if (!fileBuffer) {
						throw new Error('Failed to download original image from storage');
					}

					let albumPath = '';
					if (photo.albumId) {
						const album = await db.collection('albums').findOne({ _id: photo.albumId });
						if (album?.storagePath) albumPath = album.storagePath;
					}

					const thumbnailBuffers = await ThumbnailGenerator.generateAllThumbnails(fileBuffer, photo.filename);
					const thumbnails: Record<string, string> = {};

					if (photo.storage.thumbnails && typeof photo.storage.thumbnails === 'object') {
						for (const [size, thumbnailUrl] of Object.entries(photo.storage.thumbnails)) {
							try {
								const thumbnailPath = extractPathFromUrl(thumbnailUrl as string);
								if (thumbnailPath && thumbnailPath !== photo.storage.path) {
									await storageManager.deletePhoto(thumbnailPath, provider, pctx);
								}
							} catch (_e) {
								// continue
							}
						}
					}

					for (const [sizeName, buffer] of Object.entries(thumbnailBuffers)) {
						try {
							const sizeConfig = ThumbnailGenerator.getThumbnailSize(sizeName as any);
							const thumbnailFilename = `${sizeName}-${photo.filename}`;
							const sizeFolderPath = albumPath ? `${albumPath}/${sizeConfig.folder}` : sizeConfig.folder;
							const thumbnailResult = await storageService.uploadFile(
								buffer,
								thumbnailFilename,
								'image/jpeg',
								sizeFolderPath,
								{ originalFile: photo.filename, thumbnailSize: sizeName }
							);
							thumbnails[sizeName] = publicUrlFor({ provider, key: thumbnailResult.path, photo, storageService });
						} catch (err) {
							this.logger.warn(`Failed to upload ${sizeName} thumbnail for ${photo.filename}: ${err}`);
						}
					}

					const blurDataURL = await ThumbnailGenerator.generateBlurPlaceholder(fileBuffer);
					const mediumThumbnail = thumbnails.medium || thumbnails.small || Object.values(thumbnails)[0];

					await db.collection('photos').updateOne(
						{ _id: photo._id },
						{
							$set: {
								'storage.thumbnails': thumbnails,
								'storage.thumbnailPath': mediumThumbnail,
								'storage.blurDataURL': blurDataURL,
								updatedAt: new Date()
							}
						}
					);
					processedCount++;
				} catch (err) {
					failedCount++;
					errors.push({
						photoId: photo._id.toString(),
						error: err instanceof Error ? err.message : String(err)
					});
				}
			}

			return {
				success: true,
				processedCount,
				failedCount,
				totalRequested: photoIds.length,
				...(errors.length > 0 && { errors }),
				message: `Regenerated thumbnails for ${processedCount} photo(s)` + (failedCount > 0 ? `; ${failedCount} failed.` : '')
			};
		} catch (error) {
			this.logger.error(`Bulk regenerate thumbnails failed: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof BadRequestException || error instanceof ForbiddenException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Bulk regenerate thumbnails failed: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Bulk regenerate thumbnails with streaming progress (NDJSON).
	 * Path: POST /api/admin/photos/bulk/regenerate-thumbnails-stream
	 */
	@Post('bulk/regenerate-thumbnails-stream')
	async bulkRegenerateThumbnailsStream(
		@Body() body: { photoIds: string[] },
		@Res({ passthrough: false }) res: Response,
		@Req() req: Request,
	) {
		const send = (obj: object) => {
			res.write(JSON.stringify(obj) + '\n');
		};
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) {
				res.status(500).json({ success: false, error: 'Database connection not established' });
				return;
			}
			const { photoIds } = body;
			if (!Array.isArray(photoIds) || photoIds.length === 0) {
				res.status(400).json({ success: false, error: 'photoIds must be a non-empty array' });
				return;
			}
			const objectIds = photoIds.map((id) => {
				if (!Types.ObjectId.isValid(id)) {
					throw new BadRequestException(`Invalid photo ID: ${id}`);
				}
				return new Types.ObjectId(id);
			});
			const photos = await db.collection('photos').find({ _id: { $in: objectIds } }).toArray();
			// Ownership gate BEFORE streaming headers are flushed, so a rejection returns a
			// clean JSON status instead of a 200 NDJSON error line (owners: own-album photos only).
			try {
				await this.assertOwnerCanAccessPhotos(req, photos, db);
			} catch (aclErr) {
				const status = aclErr instanceof ForbiddenException ? 403 : 500;
				res.status(status).json({
					success: false,
					error: aclErr instanceof Error ? aclErr.message : 'Access denied',
				});
				return;
			}
			const total = photos.length;
			let processedCount = 0;
			let failedCount = 0;
			const storageManager = StorageManager.getInstance();
			const extractPathFromUrl = (url: string): string | null => extractStorageServePath(url);

			res.setHeader('Content-Type', 'application/x-ndjson');
			res.setHeader('Cache-Control', 'no-store');
			res.flushHeaders();

			for (const photo of photos) {
				try {
					if (!photo.storage?.path || !photo.storage?.provider) {
						throw new Error('Photo has no storage path or provider');
					}
					const provider = photo.storage.provider as any;
					const pctx = await storageCtxForPhoto(db, photo);
					const storageService = await storageManager.getProvider(provider, pctx);
					const fileBuffer = await storageService.getFileBuffer(photo.storage.path);
					if (!fileBuffer) {
						throw new Error('Failed to download original image from storage');
					}
					let albumPath = '';
					if (photo.albumId) {
						const album = await db.collection('albums').findOne({ _id: photo.albumId });
						if (album?.storagePath) albumPath = album.storagePath;
					}
					const thumbnailBuffers = await ThumbnailGenerator.generateAllThumbnails(fileBuffer, photo.filename);
					const thumbnails: Record<string, string> = {};
					if (photo.storage.thumbnails && typeof photo.storage.thumbnails === 'object') {
						for (const [size, thumbnailUrl] of Object.entries(photo.storage.thumbnails)) {
							try {
								const thumbnailPath = extractPathFromUrl(thumbnailUrl as string);
								if (thumbnailPath && thumbnailPath !== photo.storage.path) {
									await storageManager.deletePhoto(thumbnailPath, provider, pctx);
								}
							} catch (_e) {
								// continue
							}
						}
					}
					for (const [sizeName, buffer] of Object.entries(thumbnailBuffers)) {
						try {
							const sizeConfig = ThumbnailGenerator.getThumbnailSize(sizeName as any);
							const thumbnailFilename = `${sizeName}-${photo.filename}`;
							const sizeFolderPath = albumPath ? `${albumPath}/${sizeConfig.folder}` : sizeConfig.folder;
							const thumbnailResult = await storageService.uploadFile(
								buffer,
								thumbnailFilename,
								'image/jpeg',
								sizeFolderPath,
								{ originalFile: photo.filename, thumbnailSize: sizeName }
							);
							thumbnails[sizeName] = publicUrlFor({ provider, key: thumbnailResult.path, photo, storageService });
						} catch (err) {
							this.logger.warn(`Failed to upload ${sizeName} thumbnail for ${photo.filename}: ${err}`);
						}
					}
					const blurDataURL = await ThumbnailGenerator.generateBlurPlaceholder(fileBuffer);
					const mediumThumbnail = thumbnails.medium || thumbnails.small || Object.values(thumbnails)[0];
					await db.collection('photos').updateOne(
						{ _id: photo._id },
						{
							$set: {
								'storage.thumbnails': thumbnails,
								'storage.thumbnailPath': mediumThumbnail,
								'storage.blurDataURL': blurDataURL,
								updatedAt: new Date()
							}
						}
					);
					processedCount++;
					send({ event: 'progress', processed: processedCount + failedCount, total, processedCount, failedCount, success: true, photoId: photo._id.toString() });
				} catch (err) {
					failedCount++;
					send({
						event: 'progress',
						processed: processedCount + failedCount,
						total,
						processedCount,
						failedCount,
						success: false,
						photoId: photo._id.toString(),
						error: err instanceof Error ? err.message : String(err)
					});
				}
			}
			const message = `Regenerated thumbnails for ${processedCount} photo(s)` + (failedCount > 0 ? `; ${failedCount} failed.` : '');
			send({ event: 'done', success: true, processedCount, failedCount, totalRequested: photoIds.length, message });
		} catch (error) {
			this.logger.error(`Bulk regenerate thumbnails stream failed: ${error instanceof Error ? error.message : String(error)}`);
			send({
				event: 'done',
				success: false,
				error: error instanceof BadRequestException ? (error as any).message : 'Bulk regenerate thumbnails failed'
			});
		} finally {
			res.end();
		}
	}

	/**
	 * Set display rotation for a photo (90° CW, 90° CCW, or 180°). Display-only; file and thumbnails unchanged.
	 * Path: POST /api/admin/photos/:id/rotate
	 */
	@Post(':id/rotate')
	async rotatePhoto(
		@Param('id') id: string,
		@Body() body: { angle: 90 | -90 | 180 },
		@Req() req: Request,
	) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) throw new NotFoundException('Photo not found');
			await this.assertOwnerCanAccessPhoto(req, photo, db);

			const angle = body?.angle;
			if (angle !== 90 && angle !== -90 && angle !== 180) {
				throw new BadRequestException('angle must be 90, -90, or 180');
			}

			// Accumulate rotation: combine current display rotation with the requested delta.
			// Normalize the result into (-180, 180]; canonical values are 0, 90, 180, -90.
			// When the accumulated rotation is 0, unset the field so the photo has no rotation override.
			const current = Number((photo as any).rotation) || 0;
			let accumulated = (current + angle) % 360;
			accumulated = ((accumulated % 360) + 360) % 360; // [0, 360)
			if (accumulated > 180) accumulated -= 360; // (-180, 180]

			if (accumulated === 0) {
				await db.collection('photos').updateOne(
					{ _id: objectId },
					{ $set: { updatedAt: new Date() }, $unset: { rotation: '' } }
				);
			} else {
				await db.collection('photos').updateOne(
					{ _id: objectId },
					{ $set: { rotation: accumulated, updatedAt: new Date() } }
				);
			}

			const updatedPhoto = await db.collection('photos').findOne({ _id: objectId });
			if (!updatedPhoto) throw new NotFoundException('Photo not found after rotate');

			const serialized: any = {
				...updatedPhoto,
				_id: updatedPhoto._id.toString(),
				albumId: updatedPhoto.albumId ? updatedPhoto.albumId.toString() : null,
				tags: updatedPhoto.tags ? updatedPhoto.tags.map((t: any) => (t._id ? t._id.toString() : t.toString())) : [],
				people: updatedPhoto.people ? updatedPhoto.people.map((p: any) => (p._id ? p._id.toString() : p.toString())) : [],
				location: updatedPhoto.location ? (updatedPhoto.location._id ? updatedPhoto.location._id.toString() : updatedPhoto.location.toString()) : null,
				uploadedBy: updatedPhoto.uploadedBy ? updatedPhoto.uploadedBy.toString() : null,
				canRestoreOriginal:
					!!(updatedPhoto as any).originalBackupPath ||
					(typeof (updatedPhoto as any).rotation === 'number' && (updatedPhoto as any).rotation !== 0),
			};
			if (updatedPhoto.storage) {
				serialized.storage = {
					provider: updatedPhoto.storage.provider || 'local',
					fileId: updatedPhoto.storage.fileId || '',
					url: updatedPhoto.storage.url || '',
					path: updatedPhoto.storage.path || '',
					thumbnailPath: updatedPhoto.storage.thumbnailPath || updatedPhoto.storage.url || '',
					thumbnails: updatedPhoto.storage.thumbnails || {},
					blurDataURL: updatedPhoto.storage.blurDataURL,
					bucket: updatedPhoto.storage.bucket,
					folderId: updatedPhoto.storage.folderId,
				};
			}

			return { success: true, message: 'Rotation updated (display only)', data: serialized };
		} catch (error) {
			this.logger.error(`Rotate photo failed: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof NotFoundException || error instanceof BadRequestException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Rotate photo failed: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Crop a photo
	 * Path: POST /api/admin/photos/:id/crop
	 */
	@Post(':id/crop')
	async cropPhoto(
		@Param('id') id: string,
		@Body() body: CropPhotoDto,
		@Req() req: Request,
	) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) throw new NotFoundException('Photo not found');
			await this.assertOwnerCanAccessPhoto(req, photo, db);

			if (!photo.storage || !photo.storage.path || !photo.storage.provider) {
				throw new BadRequestException('Photo does not have valid storage information');
			}

			const { x, y, width, height } = body;
			if (!x && x !== 0 || !y && y !== 0 || !width || !height) {
				throw new BadRequestException('Crop coordinates (x, y, width, height) are required');
			}

			// Get image dimensions to validate crop coordinates
			const storageManager = StorageManager.getInstance();
			const provider = photo.storage.provider as any;
			const filePath = photo.storage.path;
			const pctx = await storageCtxForPhoto(db, photo);

			// Download original image
			const storageService = await storageManager.getProvider(provider, pctx);
			const fileBuffer = await storageService.getFileBuffer(filePath);

			if (!fileBuffer) {
				throw new InternalServerErrorException('Failed to download original image from storage');
			}

			// Get image metadata to validate crop coordinates
			const metadata = await sharp(fileBuffer).metadata();
			const imageWidth = metadata.width || 0;
			const imageHeight = metadata.height || 0;

			// Validate and clamp crop coordinates to image bounds
			const clampedX = Math.max(0, Math.min(imageWidth - 1, Math.round(x)));
			const clampedY = Math.max(0, Math.min(imageHeight - 1, Math.round(y)));
			const clampedWidth = Math.max(1, Math.min(imageWidth - clampedX, Math.round(width)));
			const clampedHeight = Math.max(1, Math.min(imageHeight - clampedY, Math.round(height)));

			// Log if coordinates were adjusted
			if (clampedX !== Math.round(x) || clampedY !== Math.round(y) || 
			    clampedWidth !== Math.round(width) || clampedHeight !== Math.round(height)) {
				this.logger.warn(
					`Crop coordinates adjusted: Image: ${imageWidth}x${imageHeight}, ` +
					`Requested: x=${x}, y=${y}, width=${width}, height=${height}, ` +
					`Adjusted: x=${clampedX}, y=${clampedY}, width=${clampedWidth}, height=${clampedHeight}`
				);
			}

			// Use clamped coordinates
			const finalX = clampedX;
			const finalY = clampedY;
			const finalWidth = clampedWidth;
			const finalHeight = clampedHeight;

			// Crop the image using Sharp
			const croppedBuffer = await sharp(fileBuffer)
				.extract({ left: finalX, top: finalY, width: finalWidth, height: finalHeight })
				.withMetadata() // Preserve EXIF metadata
				.toBuffer();

			// Get album path for file structure
			let albumPath = '';
			if (photo.albumId) {
				const album = await db.collection('albums').findOne({ _id: photo.albumId });
				if (album && album.storagePath) {
					albumPath = album.storagePath;
				}
			}

			// Backup current file as "original" before first edit (so admin can restore later).
			// Also snapshot the current faceRecognition so face boxes (in pre-crop coords)
			// can be restored together with the file.
			if (!photo.originalBackupPath) {
				const ext = (photo.mimeType || 'image/jpeg').split('/')[1] || 'jpg';
				const backupFolder = albumPath ? `${albumPath}/.originals` : '.originals';
				const backupFilename = `${objectId.toString()}.${ext}`;
				try {
					const backupResult = await storageService.uploadFile(
						fileBuffer,
						backupFilename,
						photo.mimeType || 'image/jpeg',
						backupFolder,
						{ originalPhotoId: objectId.toString(), reason: 'pre-crop' }
					);
					const backupSet: Record<string, unknown> = {
						originalBackupPath: backupResult.path,
						originalBackupFilename: photo.filename,
						updatedAt: new Date(),
					};
					if (photo.faceRecognition) {
						backupSet.originalBackupFaceRecognition = photo.faceRecognition;
					}
					await db.collection('photos').updateOne(
						{ _id: objectId },
						{ $set: backupSet }
					);
					this.logger.debug(`Backed up original for restore: ${backupResult.path}`);
				} catch (backupErr) {
					this.logger.warn(`Failed to backup original before crop:`, backupErr);
					// Continue with crop; restore will not be available
				}
			}

			// Delete old photo file
			try {
				await storageService.deleteFile(filePath);
				this.logger.debug(`Deleted old photo file: ${filePath}`);
			} catch (deleteError) {
				this.logger.warn(`Failed to delete old photo file:`, deleteError);
				// Continue anyway - new file will be uploaded
			}

			// Use a new filename so the URL changes and browsers/proxies don't serve cached original
			const baseName = photo.originalFilename || photo.filename;
			const ext = baseName.includes('.') ? baseName.replace(/^.*\./, '') : 'jpg';
			const nameWithoutExt = baseName.replace(/\.[^.]+$/, '') || baseName;
			const newFilename = `${Date.now()}-${nameWithoutExt}.${ext}`;

			// Upload cropped image with new filename (new URL = no cache, album shows cropped photo)
			const uploadResult = await storageService.uploadFile(
				croppedBuffer,
				newFilename,
				photo.mimeType || 'image/jpeg',
				albumPath,
				{
					originalFilename: photo.originalFilename || photo.filename,
					albumId: photo.albumId?.toString(),
				}
			);

			// Delete old thumbnails
			const extractPathFromUrl = (url: string): string | null => extractStorageServePath(url);

			if (photo.storage.thumbnails && typeof photo.storage.thumbnails === 'object') {
				for (const [size, thumbnailUrl] of Object.entries(photo.storage.thumbnails)) {
					try {
						const thumbnailPath = extractPathFromUrl(thumbnailUrl as string);
						if (thumbnailPath && thumbnailPath !== photo.storage.path) {
							this.logger.debug(`Deleting old ${size} thumbnail: ${thumbnailPath}`);
							await storageService.deleteFile(thumbnailPath);
						}
					} catch (thumbError) {
						this.logger.warn(`Failed to delete ${size} thumbnail:`, thumbError);
					}
				}
			}

			// Generate new thumbnails from cropped image
			const thumbnailBuffers = await ThumbnailGenerator.generateAllThumbnails(croppedBuffer, newFilename);
			const thumbnails: Record<string, string> = {};

			// Upload new thumbnails
			for (const [sizeName, buffer] of Object.entries(thumbnailBuffers)) {
				try {
					const sizeConfig = ThumbnailGenerator.getThumbnailSize(sizeName as any);
					const thumbnailFilename = `${sizeName}-${newFilename}`;
					const sizeFolderPath = albumPath ? `${albumPath}/${sizeConfig.folder}` : sizeConfig.folder;

					const thumbnailResult = await storageService.uploadFile(
						buffer,
						thumbnailFilename,
						'image/jpeg',
						sizeFolderPath,
						{
							originalFile: newFilename,
							thumbnailSize: sizeName
						}
					);

					thumbnails[sizeName] = publicUrlFor({ provider, key: thumbnailResult.path, photo, storageService });
					this.logger.debug(`Successfully regenerated ${sizeName} thumbnail`);
				} catch (error) {
					this.logger.error(`Failed to upload ${sizeName} thumbnail:`, error);
				}
			}

			// Generate new blur placeholder
			const blurDataURL = await ThumbnailGenerator.generateBlurPlaceholder(croppedBuffer);
			const mediumThumbnail = thumbnails.medium || thumbnails.small || Object.values(thumbnails)[0];

			// Get new image dimensions
			const newMetadata = await sharp(croppedBuffer).metadata();
			const newDimensions = {
				width: newMetadata.width || finalWidth,
				height: newMetadata.height || finalHeight
			};

			// Re-extract EXIF from cropped image
			const exifData = await ExifExtractor.extractExifData(croppedBuffer);

			// Calculate new file size
			const compressionResult = await ImageCompressionService.compressImage(croppedBuffer, 'gallery');

			// Track cumulative offset so that faces drawn on a cropped image can be
			// back-projected to original-image coordinates (used by addManualFace).
			const prevOffset = (photo as any).cumulativeCropOffset as { x: number; y: number } | undefined;
			const newCumulativeOffset = {
				x: (prevOffset?.x ?? 0) + finalX,
				y: (prevOffset?.y ?? 0) + finalY,
			};

			// Translate stored face-detection rectangles into the new (cropped) image's
			// coordinate system. Faces fully outside the crop area are dropped; partial
			// overlaps are clipped. Descriptors and matched person ids are preserved so
			// existing person assignments survive the crop.
			const fr = (photo as any).faceRecognition;
			let faceUpdate: Record<string, unknown> | undefined;
			if (fr && Array.isArray(fr.faces) && fr.faces.length > 0) {
				const newFaces = this.transformFacesForCrop(fr.faces, {
					x: finalX,
					y: finalY,
					width: finalWidth,
					height: finalHeight,
				});
				faceUpdate = {
					...fr,
					faces: newFaces,
				};
			}

			// Update photo document (new filename so storage URLs change and album shows cropped image)
			const updateSet: Record<string, unknown> = {
				filename: newFilename,
				'storage.path': uploadResult.path,
				'storage.fileId': uploadResult.fileId,
				'storage.url': publicUrlFor({ provider, key: uploadResult.path, photo, storageService }),
				'storage.thumbnails': thumbnails,
				'storage.thumbnailPath': mediumThumbnail,
				'storage.blurDataURL': blurDataURL,
				dimensions: newDimensions,
				size: compressionResult.compressed.length,
				compressionRatio: compressionResult.compressionRatio,
				exif: exifData,
				updatedAt: new Date(),
			};
			if (faceUpdate !== undefined) {
				updateSet.faceRecognition = faceUpdate;
			}
			updateSet.cumulativeCropOffset = newCumulativeOffset;
			const updateResult = await db.collection('photos').updateOne(
				{ _id: objectId },
				{ $set: updateSet }
			);

			if (updateResult.modifiedCount === 0) {
				throw new InternalServerErrorException('Failed to update photo after crop');
			}

			// Fetch updated photo
			const updatedPhoto = await db.collection('photos').findOne({ _id: objectId });

			if (!updatedPhoto) {
				throw new NotFoundException('Photo not found after crop');
			}

			// Serialize ObjectIds
			const serialized: any = {
				...updatedPhoto,
				_id: updatedPhoto._id.toString(),
				albumId: updatedPhoto.albumId ? updatedPhoto.albumId.toString() : null,
				tags: updatedPhoto.tags
					? updatedPhoto.tags.map((tag: any) => (tag._id ? tag._id.toString() : tag.toString()))
					: [],
				people: updatedPhoto.people
					? updatedPhoto.people.map((person: any) =>
							person._id ? person._id.toString() : person.toString()
						)
					: [],
				location: updatedPhoto.location
					? updatedPhoto.location._id
						? updatedPhoto.location._id.toString()
						: updatedPhoto.location.toString()
					: null,
				uploadedBy: updatedPhoto.uploadedBy ? updatedPhoto.uploadedBy.toString() : null,
				canRestoreOriginal: !!(updatedPhoto as any).originalBackupPath,
			};

			// Ensure storage object is properly preserved
			if (updatedPhoto.storage) {
				serialized.storage = {
					provider: updatedPhoto.storage.provider || 'local',
					fileId: updatedPhoto.storage.fileId || '',
					url: updatedPhoto.storage.url || '',
					path: updatedPhoto.storage.path || '',
					thumbnailPath: updatedPhoto.storage.thumbnailPath || updatedPhoto.storage.url || '',
					thumbnails: updatedPhoto.storage.thumbnails || {},
					blurDataURL: updatedPhoto.storage.blurDataURL,
					bucket: updatedPhoto.storage.bucket,
					folderId: updatedPhoto.storage.folderId,
				};
			}

			return { success: true, message: 'Photo cropped successfully', data: serialized };
		} catch (error) {
			this.logger.error(`Crop photo failed: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof NotFoundException || error instanceof BadRequestException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Crop photo failed: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Replace the photo file behind a photo document. Preserves the photo `_id`,
	 * album placement, title/description, tags, isPublished, comments, gallery-leading
	 * flags, etc. — only the underlying image binary, its thumbnails, dimensions and
	 * EXIF are swapped. Face boxes from the old image are dropped (meaningless on a
	 * new photo); any pre-edit "original" backup is also cleared since the restore
	 * target no longer matches the live file.
	 *
	 * Path: POST /api/admin/photos/:id/replace
	 * Body: multipart/form-data with `file` field (image/*, up to 100MB)
	 */
	@Post(':id/replace')
	@UseInterceptors(
		FileInterceptor('file', {
			limits: { fileSize: 100 * 1024 * 1024 },
		}),
	)
	async replacePhoto(
		@Param('id') id: string,
		@UploadedFile() file: MulterIncomingFile,
		@Req() req: Request,
	) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			if (!file) throw new BadRequestException('No file provided');
			const fileBuffer = file.buffer;
			if (!fileBuffer) throw new BadRequestException('File has no in-memory buffer');
			if (typeof file.mimetype !== 'string' || !file.mimetype.startsWith('image/')) {
				throw new BadRequestException('Replacement file must be an image (image/*)');
			}

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) throw new NotFoundException('Photo not found');
			await this.assertOwnerCanAccessPhoto(req, photo, db);

			if (!photo.storage || !photo.storage.path || !photo.storage.provider) {
				throw new BadRequestException('Photo does not have valid storage information');
			}

			const storageManager = StorageManager.getInstance();
			const provider = photo.storage.provider as any;
			// IMPORTANT: use the SAME storage context the public serve URL will resolve to.
			// `storageCtxForPhoto` falls back to album.createdBy when the photo has no
			// stored `storageOwnerId`, which can route the upload to a DIFFERENT bucket
			// from the one `/api/storage/serve/...` will read (the serve only consults the
			// `?storageOwnerId=` query, which mirrors `photo.storage.storageOwnerId`). The
			// strict reader matches that exactly so the new file lands in the same bucket
			// the visitor URL will look in.
			const storedOwnerId =
				typeof photo.storage.storageOwnerId === 'string' && photo.storage.storageOwnerId.trim()
					? String(photo.storage.storageOwnerId).trim()
					: undefined;
			const pctx = storedOwnerId
				? await resolveOwnerStorageContext(storedOwnerId)
				: undefined;
			const storageService = await storageManager.getProvider(provider, pctx);
			const extractPathFromUrl = (url: string): string | null => extractStorageServePath(url);

			// Resolve album folder (replacement file lives next to other album photos).
			let albumPath = '';
			if (photo.albumId) {
				const album = await db.collection('albums').findOne({ _id: photo.albumId });
				if (!album) {
					throw new BadRequestException('Original album no longer exists; cannot replace photo');
				}
				if (album.storagePath) albumPath = album.storagePath;
			}

			// Pick a fresh filename derived from the uploaded file so URLs change and
			// browsers don't serve a cached version of the replaced image.
			const uploadedName = (file.originalname || 'photo').replace(/[\\/]/g, '_');
			const uploadedExt = uploadedName.includes('.')
				? uploadedName.replace(/^.*\./, '').toLowerCase()
				: ((file.mimetype.split('/')[1] || 'jpg').toLowerCase());
			const uploadedBaseRaw = uploadedName.replace(/\.[^.]+$/, '') || uploadedName;
			const uploadedBase = uploadedBaseRaw.slice(0, 80); // keep filenames sane
			const newFilename = `${Date.now()}-${uploadedBase}.${uploadedExt}`;

			// Phase 1 CDN: when emitting direct CDN URLs we bypass the serve endpoint
			// (storage.controller.ts) that normally bakes EXIF orientation per request,
			// so apply the rotation once here and reset the orientation tag.
			const replaceCfg = storageService.getConfig?.() ?? {};
			const replacePublicBaseUrl =
				provider === 'backblaze' && typeof replaceCfg.publicBaseUrl === 'string'
					? replaceCfg.publicBaseUrl.trim()
					: '';
			let uploadBuffer = fileBuffer;
			if (replacePublicBaseUrl) {
				try {
					let pipeline = sharp(fileBuffer).rotate();
					if (file.mimetype === 'image/png') pipeline = pipeline.png();
					else if (file.mimetype === 'image/webp') pipeline = pipeline.webp();
					else pipeline = pipeline.jpeg({ quality: 95 });
					uploadBuffer = await pipeline.withMetadata({ orientation: 1 }).toBuffer();
				} catch (e) {
					this.logger.warn(
						`Replace photo ${id}: EXIF orientation pre-bake failed, uploading original: ${e instanceof Error ? e.message : String(e)}`
					);
					uploadBuffer = fileBuffer;
				}
			}

			this.logger.debug(
				`Replace photo ${id}: uploading new file "${newFilename}" (${(uploadBuffer.length / 1024).toFixed(1)} KB, ${file.mimetype}) to ` +
					`provider=${provider} bucket-ctx=${storedOwnerId ?? 'global'} albumPath=${albumPath || '<root>'}`
			);

			// Upload the new original first — old file/thumbnails/backup are only removed
			// AFTER the DB row is rewritten to point at the new path, so any earlier failure
			// leaves the original photo intact and the user can simply retry.
			const uploadResult = await storageService.uploadFile(
				uploadBuffer,
				newFilename,
				file.mimetype,
				albumPath,
				{
					originalFilename: file.originalname,
					albumId: photo.albumId?.toString(),
					reason: 'replace-photo',
				}
			);
			this.logger.debug(
				`Replace photo ${id}: upload returned path="${uploadResult.path}" fileId="${uploadResult.fileId}"`
			);

			// Sanity check: confirm the new file is actually readable at the path the upload
			// reported AND that its size matches the buffer we uploaded. Catches a storage
			// context mismatch that routes the upload to a different bucket than the serve
			// URL will read, plus silent partial / 0-byte uploads.
			if (typeof (storageService as any).getFileInfo === 'function') {
				try {
					const info = await (storageService as any).getFileInfo(uploadResult.path);
					const reportedSize =
						info && typeof info === 'object' && 'size' in info
							? Number((info as { size?: unknown }).size ?? 0)
							: NaN;
					if (Number.isFinite(reportedSize) && reportedSize > 0 && reportedSize !== uploadBuffer.length) {
						throw new Error(
							`Uploaded ${uploadBuffer.length} bytes but storage reports ${reportedSize} bytes at ${uploadResult.path}`
						);
					}
				} catch (verifyErr) {
					this.logger.error(
						`Replace photo ${id}: post-upload verify failed for ${uploadResult.path}: ${verifyErr instanceof Error ? verifyErr.message : String(verifyErr)}`
					);
					try {
						await storageService.deleteFile(uploadResult.path);
					} catch {
						/* best-effort orphan cleanup */
					}
					throw new InternalServerErrorException(
						'Replacement upload completed but the file is not retrievable. ' +
							'No changes were made to the existing photo. Please retry; if this persists check the storage provider config.'
					);
				}
			}

			// Generate fresh thumbnails (all 5 sizes) + blur placeholder.
			const thumbnailBuffers = await ThumbnailGenerator.generateAllThumbnails(fileBuffer, newFilename);
			const thumbnails: Record<string, string> = {};
			for (const [sizeName, buffer] of Object.entries(thumbnailBuffers)) {
				try {
					const sizeConfig = ThumbnailGenerator.getThumbnailSize(sizeName as any);
					const thumbnailFilename = `${sizeName}-${newFilename}`;
					const sizeFolderPath = albumPath ? `${albumPath}/${sizeConfig.folder}` : sizeConfig.folder;
					const thumbnailResult = await storageService.uploadFile(
						buffer,
						thumbnailFilename,
						'image/jpeg',
						sizeFolderPath,
						{ originalFile: newFilename, thumbnailSize: sizeName }
					);
					thumbnails[sizeName] = publicUrlFor({ provider, key: thumbnailResult.path, photo, storageService });
				} catch (err) {
					this.logger.warn(`Failed to upload ${sizeName} thumbnail for replaced photo ${photo.filename}: ${err instanceof Error ? err.message : String(err)}`);
				}
			}
			const blurDataURL = await ThumbnailGenerator.generateBlurPlaceholder(fileBuffer);
			const mediumThumbnail = thumbnails.medium || thumbnails.small || Object.values(thumbnails)[0];

			// Re-read dimensions, EXIF and size from the new file.
			const newMetadata = await sharp(fileBuffer).metadata();
			const newDimensions = {
				width: newMetadata.width || 0,
				height: newMetadata.height || 0,
			};
			const exifData = await ExifExtractor.extractExifData(fileBuffer);
			const compressionResult = await ImageCompressionService.compressImage(fileBuffer, 'gallery');

			// Drop face data (positions are tied to the old image). User can re-run Detect Faces.
			// Drop pre-edit backup pointers too (we deleted the backup file above).
			// Reset cumulativeCropOffset since the image binary changed entirely.
			const updateSet: Record<string, unknown> = {
				filename: newFilename,
				originalFilename: file.originalname || newFilename,
				mimeType: file.mimetype,
				'storage.path': uploadResult.path,
				'storage.fileId': uploadResult.fileId,
				'storage.url': publicUrlFor({ provider, key: uploadResult.path, photo, storageService }),
				'storage.thumbnails': thumbnails,
				'storage.thumbnailPath': mediumThumbnail,
				'storage.blurDataURL': blurDataURL,
				dimensions: newDimensions,
				size: compressionResult.compressed.length,
				compressionRatio: compressionResult.compressionRatio,
				exif: exifData,
				updatedAt: new Date(),
			};
			const updateUnset: Record<string, unknown> = {
				faceRecognition: '',
				cumulativeCropOffset: '',
				originalBackupPath: '',
				originalBackupFilename: '',
				originalBackupFaceRecognition: '',
			};

			const updateResult = await db.collection('photos').updateOne(
				{ _id: objectId },
				{ $set: updateSet, $unset: updateUnset }
			);
			if (updateResult.modifiedCount === 0) {
				throw new InternalServerErrorException('Failed to update photo after replace');
			}

			// DB now points at the new file. Tear down the previous file / thumbnails /
			// backup AFTER the rewrite so a delete-then-fail can't strand the user with
			// nothing displayable. Every delete here is best-effort; orphaned objects
			// only cost storage. The OLD original/thumbnails are intentionally never the
			// same key as the new upload (newFilename has a fresh `Date.now()` prefix), so
			// these deletes can't accidentally remove the just-uploaded file.
			if (photo.storage.path && photo.storage.path !== uploadResult.path) {
				try {
					await storageService.deleteFile(photo.storage.path);
				} catch (delErr) {
					this.logger.warn(
						`Replace photo ${id}: failed to delete old original ${photo.storage.path}: ${delErr instanceof Error ? delErr.message : String(delErr)}`
					);
				}
			}
			if (photo.storage.thumbnails && typeof photo.storage.thumbnails === 'object') {
				for (const [size, thumbnailUrl] of Object.entries(photo.storage.thumbnails)) {
					try {
						const thumbnailPath = extractPathFromUrl(thumbnailUrl as string);
						if (
							thumbnailPath &&
							thumbnailPath !== photo.storage.path &&
							thumbnailPath !== uploadResult.path
						) {
							await storageService.deleteFile(thumbnailPath);
						}
					} catch (thumbErr) {
						this.logger.warn(
							`Replace photo ${id}: failed to delete old ${size} thumbnail: ${thumbErr instanceof Error ? thumbErr.message : String(thumbErr)}`
						);
					}
				}
			}
			const backupPath = (photo as any).originalBackupPath as string | undefined;
			if (backupPath && backupPath !== uploadResult.path) {
				try {
					await storageService.deleteFile(backupPath);
				} catch (backupDelErr) {
					this.logger.warn(
						`Replace photo ${id}: failed to delete pre-edit backup ${backupPath}: ${backupDelErr instanceof Error ? backupDelErr.message : String(backupDelErr)}`
					);
				}
			}

			const updatedPhoto = await db.collection('photos').findOne({ _id: objectId });
			if (!updatedPhoto) throw new NotFoundException('Photo not found after replace');

			const serialized: any = {
				...updatedPhoto,
				_id: updatedPhoto._id.toString(),
				albumId: updatedPhoto.albumId ? updatedPhoto.albumId.toString() : null,
				tags: updatedPhoto.tags
					? updatedPhoto.tags.map((tag: any) => (tag._id ? tag._id.toString() : tag.toString()))
					: [],
				people: updatedPhoto.people
					? updatedPhoto.people.map((person: any) =>
							person._id ? person._id.toString() : person.toString()
						)
					: [],
				location: updatedPhoto.location
					? updatedPhoto.location._id
						? updatedPhoto.location._id.toString()
						: updatedPhoto.location.toString()
					: null,
				uploadedBy: updatedPhoto.uploadedBy ? updatedPhoto.uploadedBy.toString() : null,
				canRestoreOriginal: false,
			};
			if (updatedPhoto.storage) {
				serialized.storage = {
					provider: updatedPhoto.storage.provider || 'local',
					fileId: updatedPhoto.storage.fileId || '',
					url: updatedPhoto.storage.url || '',
					path: updatedPhoto.storage.path || '',
					thumbnailPath: updatedPhoto.storage.thumbnailPath || updatedPhoto.storage.url || '',
					thumbnails: updatedPhoto.storage.thumbnails || {},
					blurDataURL: updatedPhoto.storage.blurDataURL,
					bucket: updatedPhoto.storage.bucket,
					folderId: updatedPhoto.storage.folderId,
				};
			}

			return { success: true, message: 'Photo replaced successfully', data: serialized };
		} catch (error) {
			this.logger.error(`Replace photo failed: ${error instanceof Error ? error.message : String(error)}`);
			if (
				error instanceof NotFoundException ||
				error instanceof BadRequestException ||
				error instanceof ForbiddenException
			) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Replace photo failed: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Restore photo to the original file (before crop or other edits).
	 * Path: POST /api/admin/photos/:id/restore-original
	 */
	@Post(':id/restore-original')
	async restoreOriginal(@Param('id') id: string, @Req() req: Request) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) throw new NotFoundException('Photo not found');
			await this.assertOwnerCanAccessPhoto(req, photo, db);

			const backupPath = photo.originalBackupPath;
			const hasRotation = typeof (photo as any).rotation === 'number' && (photo as any).rotation !== 0;

			// Rotation-only restore: no file backup exists, but the photo has a display rotation.
			// Just clear the rotation field so the photo displays in its native orientation again.
			if ((!backupPath || typeof backupPath !== 'string') && hasRotation) {
				await db.collection('photos').updateOne(
					{ _id: objectId },
					{ $set: { updatedAt: new Date() }, $unset: { rotation: '' } }
				);

				const updatedRotPhoto = await db.collection('photos').findOne({ _id: objectId });
				if (!updatedRotPhoto) throw new NotFoundException('Photo not found after rotation reset');

				const rotSerialized: any = {
					...updatedRotPhoto,
					_id: updatedRotPhoto._id.toString(),
					albumId: updatedRotPhoto.albumId ? updatedRotPhoto.albumId.toString() : null,
					tags: updatedRotPhoto.tags ? updatedRotPhoto.tags.map((t: any) => (t._id ? t._id.toString() : t.toString())) : [],
					people: updatedRotPhoto.people ? updatedRotPhoto.people.map((p: any) => (p._id ? p._id.toString() : p.toString())) : [],
					location: updatedRotPhoto.location ? (updatedRotPhoto.location._id ? updatedRotPhoto.location._id.toString() : updatedRotPhoto.location.toString()) : null,
					uploadedBy: updatedRotPhoto.uploadedBy ? updatedRotPhoto.uploadedBy.toString() : null,
					canRestoreOriginal: false,
				};
				if (updatedRotPhoto.storage) {
					rotSerialized.storage = {
						provider: updatedRotPhoto.storage.provider || 'local',
						fileId: updatedRotPhoto.storage.fileId || '',
						url: updatedRotPhoto.storage.url || '',
						path: updatedRotPhoto.storage.path || '',
						thumbnailPath: updatedRotPhoto.storage.thumbnailPath || updatedRotPhoto.storage.url || '',
						thumbnails: updatedRotPhoto.storage.thumbnails || {},
						blurDataURL: updatedRotPhoto.storage.blurDataURL,
						bucket: updatedRotPhoto.storage.bucket,
						folderId: updatedRotPhoto.storage.folderId,
					};
				}

				return { success: true, message: 'Rotation cleared', data: rotSerialized };
			}

			if (!backupPath || typeof backupPath !== 'string') {
				throw new BadRequestException('No original backup available for this photo');
			}

			const provider = photo.storage?.provider as any;
			if (!provider || !photo.storage?.path) {
				throw new BadRequestException('Photo does not have valid storage information');
			}

			const storageManager = StorageManager.getInstance();
			const pctx = await storageCtxForPhoto(db, photo);
			const storageService = await storageManager.getProvider(provider, pctx);

			// Load backup file
			const originalBuffer = await storageService.getFileBuffer(backupPath);
			if (!originalBuffer) {
				throw new InternalServerErrorException('Could not read original backup from storage');
			}

			let albumPath = '';
			if (photo.albumId) {
				const album = await db.collection('albums').findOne({ _id: photo.albumId });
				if (album?.storagePath) albumPath = album.storagePath;
			}

			const extractPathFromUrl = (url: string): string | null => extractStorageServePath(url);

			// Delete current main file
			try {
				await storageService.deleteFile(photo.storage.path);
			} catch (e) {
				this.logger.warn('Failed to delete current file before restore:', e);
			}

			// Delete current thumbnails
			if (photo.storage.thumbnails && typeof photo.storage.thumbnails === 'object') {
				for (const thumbnailUrl of Object.values(photo.storage.thumbnails)) {
					try {
						const thumbnailPath = extractPathFromUrl(thumbnailUrl as string);
						if (thumbnailPath && thumbnailPath !== photo.storage.path) {
							await storageService.deleteFile(thumbnailPath);
						}
					} catch (_e) {
						// continue
					}
				}
			}

			// Restore: upload backup as main file (use a new filename so URLs change)
			const restoredFilename = photo.originalBackupFilename || photo.filename;
			const baseName = (restoredFilename || 'restored').replace(/\.[^.]+$/, '') || restoredFilename;
			const ext = (photo.mimeType || 'image/jpeg').split('/')[1] || 'jpg';
			const newFilename = `${Date.now()}-${baseName}.${ext}`;

			// Phase 1 CDN: same gated EXIF orientation bake as the upload pipeline —
			// the backup may carry orientation since it wasn't necessarily produced
			// during a CDN-enabled upload.
			const restoreCfg = storageService.getConfig?.() ?? {};
			const restorePublicBaseUrl =
				provider === 'backblaze' && typeof restoreCfg.publicBaseUrl === 'string'
					? restoreCfg.publicBaseUrl.trim()
					: '';
			const restoreMime = photo.mimeType || 'image/jpeg';
			let restoreBuffer = originalBuffer;
			if (restorePublicBaseUrl) {
				try {
					let pipeline = sharp(originalBuffer).rotate();
					if (restoreMime === 'image/png') pipeline = pipeline.png();
					else if (restoreMime === 'image/webp') pipeline = pipeline.webp();
					else pipeline = pipeline.jpeg({ quality: 95 });
					restoreBuffer = await pipeline.withMetadata({ orientation: 1 }).toBuffer();
				} catch (e) {
					this.logger.warn(
						`Restore original ${id}: EXIF orientation pre-bake failed, uploading backup as-is: ${e instanceof Error ? e.message : String(e)}`
					);
					restoreBuffer = originalBuffer;
				}
			}

			const uploadResult = await storageService.uploadFile(
				restoreBuffer,
				newFilename,
				restoreMime,
				albumPath,
				{ originalFilename: restoredFilename, reason: 'restore-original' }
			);

			// Regenerate thumbnails from restored image
			const thumbnailBuffers = await ThumbnailGenerator.generateAllThumbnails(originalBuffer, newFilename);
			const thumbnails: Record<string, string> = {};
			for (const [sizeName, buffer] of Object.entries(thumbnailBuffers)) {
				try {
					const sizeConfig = ThumbnailGenerator.getThumbnailSize(sizeName as any);
					const thumbnailFilename = `${sizeName}-${newFilename}`;
					const sizeFolderPath = albumPath ? `${albumPath}/${sizeConfig.folder}` : sizeConfig.folder;
					const thumbnailResult = await storageService.uploadFile(
						buffer,
						thumbnailFilename,
						'image/jpeg',
						sizeFolderPath,
						{ originalFile: newFilename, thumbnailSize: sizeName }
					);
					thumbnails[sizeName] = publicUrlFor({ provider, key: thumbnailResult.path, photo, storageService });
				} catch (err) {
					this.logger.warn(`Failed to upload ${sizeName} thumbnail:`, err);
				}
			}

			const blurDataURL = await ThumbnailGenerator.generateBlurPlaceholder(originalBuffer);
			const mediumThumbnail = thumbnails.medium || thumbnails.small || Object.values(thumbnails)[0];

			const metadata = await sharp(originalBuffer).metadata();
			const dimensions = { width: metadata.width || 0, height: metadata.height || 0 };
			const exifData = await ExifExtractor.extractExifData(originalBuffer);
			const compressionResult = await ImageCompressionService.compressImage(originalBuffer, 'gallery');

			// Update photo and clear backup fields. Restore the pre-crop faceRecognition
			// snapshot (if one was taken) so face rectangles match the original image
			// again; if no snapshot exists we leave faceRecognition untouched (next
			// "Detect faces" run on the edit page will refresh it).
			const restoredFaceRecognition = (photo as any).originalBackupFaceRecognition;
			const restoreSet: Record<string, unknown> = {
				filename: newFilename,
				'storage.path': uploadResult.path,
				'storage.fileId': uploadResult.fileId,
				'storage.url': publicUrlFor({ provider, key: uploadResult.path, photo, storageService }),
				'storage.thumbnails': thumbnails,
				'storage.thumbnailPath': mediumThumbnail,
				'storage.blurDataURL': blurDataURL,
				dimensions,
				size: compressionResult.compressed.length,
				compressionRatio: compressionResult.compressionRatio,
				exif: exifData,
				updatedAt: new Date(),
			};
			if (restoredFaceRecognition !== undefined && restoredFaceRecognition !== null) {
				restoreSet.faceRecognition = restoredFaceRecognition;
			}
			await db.collection('photos').updateOne(
				{ _id: objectId },
				{
					$set: restoreSet,
					$unset: {
						originalBackupPath: '',
						originalBackupFilename: '',
						originalBackupFaceRecognition: '',
						cumulativeCropOffset: '',
						rotation: '',
					},
				}
			);

			// Delete backup file (optional; frees space)
			try {
				await storageService.deleteFile(backupPath);
			} catch (e) {
				this.logger.warn('Failed to delete backup after restore:', e);
			}

			const updatedPhoto = await db.collection('photos').findOne({ _id: objectId });
			if (!updatedPhoto) throw new NotFoundException('Photo not found after restore');

			const serialized: any = {
				...updatedPhoto,
				_id: updatedPhoto._id.toString(),
				albumId: updatedPhoto.albumId ? updatedPhoto.albumId.toString() : null,
				tags: updatedPhoto.tags ? updatedPhoto.tags.map((t: any) => (t._id ? t._id.toString() : t.toString())) : [],
				people: updatedPhoto.people ? updatedPhoto.people.map((p: any) => (p._id ? p._id.toString() : p.toString())) : [],
				location: updatedPhoto.location ? (updatedPhoto.location._id ? updatedPhoto.location._id.toString() : updatedPhoto.location.toString()) : null,
				uploadedBy: updatedPhoto.uploadedBy ? updatedPhoto.uploadedBy.toString() : null,
				canRestoreOriginal: false
			};
			if (updatedPhoto.storage) {
				serialized.storage = {
					provider: updatedPhoto.storage.provider || 'local',
					fileId: updatedPhoto.storage.fileId || '',
					url: updatedPhoto.storage.url || '',
					path: updatedPhoto.storage.path || '',
					thumbnailPath: updatedPhoto.storage.thumbnailPath || updatedPhoto.storage.url || '',
					thumbnails: updatedPhoto.storage.thumbnails || {},
					blurDataURL: updatedPhoto.storage.blurDataURL,
					bucket: updatedPhoto.storage.bucket,
					folderId: updatedPhoto.storage.folderId,
				};
			}

			return { success: true, message: 'Photo restored to original', data: serialized };
		} catch (error) {
			this.logger.error(`Restore original failed: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof NotFoundException || error instanceof BadRequestException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Restore original failed: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Regenerate thumbnails for a photo
	 * Path: POST /api/admin/photos/:id/regenerate-thumbnails
	 */
	@Post(':id/regenerate-thumbnails')
	async regenerateThumbnails(@Param('id') id: string, @Req() req: Request) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });

			if (!photo) {
				throw new NotFoundException('Photo not found');
			}

			await this.assertOwnerCanAccessPhoto(req, photo, db);

			if (!photo.storage || !photo.storage.path || !photo.storage.provider) {
				throw new BadRequestException('Photo does not have valid storage information');
			}

			const storageManager = StorageManager.getInstance();
			const provider = photo.storage.provider as any;
			const filePath = photo.storage.path;
			const pctx = await storageCtxForPhoto(db, photo);

			// Get the original image file buffer
			const storageService = await storageManager.getProvider(provider, pctx);
			const fileBuffer = await storageService.getFileBuffer(filePath);

			if (!fileBuffer) {
				throw new InternalServerErrorException('Failed to download original image from storage');
			}

			// Get album path for thumbnail folder structure
			let albumPath = '';
			if (photo.albumId) {
				const album = await db.collection('albums').findOne({ _id: photo.albumId });
				if (album && album.storagePath) {
					albumPath = album.storagePath;
				}
			}

			// Generate new thumbnails with correct orientation
			const thumbnailBuffers = await ThumbnailGenerator.generateAllThumbnails(fileBuffer, photo.filename);
			const thumbnails: Record<string, string> = {};

			// Delete old thumbnails first
			const extractPathFromUrl = (url: string): string | null => extractStorageServePath(url);

			if (photo.storage.thumbnails && typeof photo.storage.thumbnails === 'object') {
				for (const [size, thumbnailUrl] of Object.entries(photo.storage.thumbnails)) {
					try {
						const thumbnailPath = extractPathFromUrl(thumbnailUrl as string);
						if (thumbnailPath && thumbnailPath !== photo.storage.path) {
							this.logger.debug(`Deleting old ${size} thumbnail: ${thumbnailPath}`);
							await storageManager.deletePhoto(thumbnailPath, provider, pctx);
						}
					} catch (thumbError) {
						this.logger.warn(`Failed to delete ${size} thumbnail:`, thumbError);
					}
				}
			}

			// Upload new thumbnails
			for (const [sizeName, buffer] of Object.entries(thumbnailBuffers)) {
				try {
					const sizeConfig = ThumbnailGenerator.getThumbnailSize(sizeName as any);
					const thumbnailFilename = `${sizeName}-${photo.filename}`;
					const sizeFolderPath = albumPath ? `${albumPath}/${sizeConfig.folder}` : sizeConfig.folder;

					const thumbnailResult = await storageService.uploadFile(
						buffer,
						thumbnailFilename,
						'image/jpeg',
						sizeFolderPath,
						{
							originalFile: photo.filename,
							thumbnailSize: sizeName
						}
					);

					thumbnails[sizeName] = publicUrlFor({ provider, key: thumbnailResult.path, photo, storageService });
					this.logger.debug(`Successfully regenerated ${sizeName} thumbnail`);
				} catch (error) {
					this.logger.error(`Failed to upload ${sizeName} thumbnail:`, error);
				}
			}

			// Generate new blur placeholder
			const blurDataURL = await ThumbnailGenerator.generateBlurPlaceholder(fileBuffer);
			const mediumThumbnail = thumbnails.medium || thumbnails.small || Object.values(thumbnails)[0];

			// Update photo document with new thumbnails
			const updateResult = await db.collection('photos').updateOne(
				{ _id: objectId },
				{
					$set: {
						'storage.thumbnails': thumbnails,
						'storage.thumbnailPath': mediumThumbnail,
						'storage.blurDataURL': blurDataURL,
						updatedAt: new Date()
					}
				}
			);

			if (updateResult.modifiedCount === 0) {
				throw new InternalServerErrorException('Failed to update photo with new thumbnails');
			}

			// Fetch updated photo
			const updatedPhoto = await db.collection('photos').findOne({ _id: objectId });

			if (!updatedPhoto) {
				throw new NotFoundException('Photo not found after thumbnail regeneration');
			}

			// Serialize ObjectIds
			const serialized: any = {
				...updatedPhoto,
				_id: updatedPhoto._id.toString(),
				albumId: updatedPhoto.albumId ? updatedPhoto.albumId.toString() : null,
				tags: updatedPhoto.tags
					? updatedPhoto.tags.map((tag: any) => (tag._id ? tag._id.toString() : tag.toString()))
					: [],
				people: updatedPhoto.people
					? updatedPhoto.people.map((person: any) =>
							person._id ? person._id.toString() : person.toString()
						)
					: [],
				location: updatedPhoto.location
					? updatedPhoto.location._id
						? updatedPhoto.location._id.toString()
						: updatedPhoto.location.toString()
					: null,
				uploadedBy: updatedPhoto.uploadedBy ? updatedPhoto.uploadedBy.toString() : null,
			};

			// Ensure storage object is properly preserved
			if (updatedPhoto.storage) {
				serialized.storage = {
					provider: updatedPhoto.storage.provider || 'local',
					fileId: updatedPhoto.storage.fileId || '',
					url: updatedPhoto.storage.url || '',
					path: updatedPhoto.storage.path || '',
					thumbnailPath: updatedPhoto.storage.thumbnailPath || updatedPhoto.storage.url || '',
					thumbnails: updatedPhoto.storage.thumbnails || {},
					blurDataURL: updatedPhoto.storage.blurDataURL,
					bucket: updatedPhoto.storage.bucket,
					folderId: updatedPhoto.storage.folderId,
				};
			}

			return {
				success: true,
				message: 'Thumbnails regenerated successfully',
				data: serialized
			};
		} catch (error) {
			this.logger.error('Failed to regenerate thumbnails:', error);
			if (error instanceof NotFoundException || error instanceof BadRequestException || error instanceof ForbiddenException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to regenerate thumbnails: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Re-extract EXIF from the photo file and update the database
	 * Path: POST /api/admin/photos/:id/re-extract-exif
	 */
	@Post(':id/re-extract-exif')
	async reExtractExif(@Param('id') id: string, @Req() req: Request) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) {
				throw new NotFoundException('Photo not found');
			}
			await this.assertOwnerCanAccessPhoto(req, photo, db);
			if (!photo.storage?.path) {
				throw new BadRequestException('Photo does not have storage path');
			}

			const updatedPhoto = await ExifExtractor.extractAndUpdateExif(photo, { force: true });
			const serialized: any = {
				...updatedPhoto,
				_id: updatedPhoto._id.toString(),
				albumId: updatedPhoto.albumId ? updatedPhoto.albumId.toString() : null,
				tags: updatedPhoto.tags
					? updatedPhoto.tags.map((tag: any) => (tag._id ? tag._id.toString() : tag.toString()))
					: [],
				people: updatedPhoto.people
					? updatedPhoto.people.map((person: any) =>
							person._id ? person._id.toString() : person.toString()
						)
					: [],
				location: updatedPhoto.location
					? (updatedPhoto.location._id
						? updatedPhoto.location._id.toString()
						: updatedPhoto.location.toString())
					: null,
				uploadedBy: updatedPhoto.uploadedBy ? updatedPhoto.uploadedBy.toString() : null,
			};
			if (updatedPhoto.storage) {
				serialized.storage = {
					provider: updatedPhoto.storage.provider || 'local',
					fileId: updatedPhoto.storage.fileId || '',
					url: updatedPhoto.storage.url || '',
					path: updatedPhoto.storage.path || '',
					thumbnailPath: updatedPhoto.storage.thumbnailPath || updatedPhoto.storage.url || '',
					thumbnails: updatedPhoto.storage.thumbnails || {},
					blurDataURL: updatedPhoto.storage.blurDataURL,
					bucket: updatedPhoto.storage.bucket,
					folderId: updatedPhoto.storage.folderId,
				};
			}
			return {
				success: true,
				message: 'EXIF data re-extracted successfully',
				data: serialized,
			};
		} catch (error) {
			this.logger.error(`Failed to re-extract EXIF: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof NotFoundException || error instanceof BadRequestException || error instanceof ForbiddenException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to re-extract EXIF: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Suggest tags for a photo using AI
	 * Path: POST /api/admin/photos/:id/suggest-tags
	 */
	@Post(':id/suggest-tags')
	async suggestTags(
		@Param('id') id: string,
		@Body() body: {
			provider?: 'local' | 'google-vision' | 'clip' | 'auto';
			minConfidence?: number;
			maxSuggestions?: number;
			createNewTags?: boolean;
		},
		@Req() req: Request
	) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) throw new NotFoundException('Photo not found');

			if ((req as any).user?.role === 'owner') {
				await this.assertOwnerCanAccessPhoto(req, photo, db);
			}

			// Get photo file path for AI processing (dedicated owner storage uses StorageManager + ctx)
			const storage = photo.storage || {};
			const provider = storage.provider || 'local';
			let resolvedPath = '';
			if (typeof storage.path === 'string' && storage.path.trim()) {
				resolvedPath = storage.path.trim();
			} else if (typeof storage.url === 'string') {
				resolvedPath = extractStorageServePath(storage.url) ?? '';
			}
			if (!resolvedPath) {
				throw new BadRequestException('Photo has no file path');
			}

			// Import AI tagging service dynamically to avoid circular dependencies
			const { AITaggingService } = await import('../services/ai-tagging/ai-tagging.service');
			const { TagMappingService } = await import('../services/ai-tagging/tag-mapping.service');
			const { LocalAIProvider } = await import('../services/ai-tagging/providers/local.provider');
			const { GoogleVisionProvider } = await import('../services/ai-tagging/providers/google-vision.provider');
			const { ClipAIProvider } = await import('../services/ai-tagging/providers/clip.provider');
			
			const tagMappingService = new TagMappingService();
			const localProvider = new LocalAIProvider();
			const googleVisionProvider = new GoogleVisionProvider();
			const clipProvider = new ClipAIProvider();
			const aiTaggingService = new AITaggingService(localProvider, googleVisionProvider, clipProvider, tagMappingService);

			const path = require('path');
			const fs = require('fs').promises;
			const os = require('os');
			let tempFilePath: string | null = null;

			try {
				const pctx = await storageCtxForPhoto(db, photo);
				const storageManager = StorageManager.getInstance();
				this.logger.debug(`AI tagging: loading buffer provider=${provider} path=${resolvedPath}`);
				const fileBuffer = await storageManager.getPhotoBuffer(provider as any, resolvedPath, pctx);
				if (!fileBuffer) {
					throw new BadRequestException(
						`Failed to load photo file from ${provider} storage. File may not exist or access may be denied.`,
					);
				}
				const tempDir = os.tmpdir();
				const fileExtension = path.extname(resolvedPath) || '.jpg';
				const tempFileName = `ai-tagging-${Date.now()}-${Math.random().toString(36).substring(7)}${fileExtension}`;
				const writtenPath = path.join(tempDir, tempFileName);
				tempFilePath = writtenPath;
				await fs.writeFile(writtenPath, fileBuffer);
				this.logger.debug(`AI tagging: temp file ${writtenPath} (${fileBuffer.length} bytes)`);

				const result = await aiTaggingService.suggestTags(writtenPath, {
					provider: body.provider,
					minConfidence: body.minConfidence,
					maxSuggestions: body.maxSuggestions,
					createNewTags: body.createNewTags,
				});

				return {
					success: true,
					data: result,
				};
			} finally {
				if (tempFilePath) {
					try {
						await fs.unlink(tempFilePath);
						this.logger.debug(`Cleaned up temporary file: ${tempFilePath}`);
					} catch (cleanupError) {
						this.logger.warn(`Failed to clean up temporary file ${tempFilePath}: ${cleanupError instanceof Error ? cleanupError.message : String(cleanupError)}`);
					}
				}
			}
		} catch (error) {
			const message = error instanceof Error ? error.message : String(error);
			this.logger.error(`Failed to suggest tags: ${message}`);

			// Pass through known 4xx errors unchanged
			if (error instanceof NotFoundException || error instanceof BadRequestException) {
				throw error;
			}
			if (error instanceof ForbiddenException) {
				throw error;
			}

			// Admin-only: return 200 + { success: false, error } so operators always see the reason.
			// Nest often omits exception messages on 500 in production, which produced opaque failures.
			return {
				success: false,
				error: message || 'Unknown error',
			};
		}
	}

	/**
	 * Suggest tags from context (similar photos, IPTC keywords, location, co-occurrence)
	 * Path: GET /api/admin/photos/:id/suggest-tags-from-context
	 * Must be defined before the :id route to avoid route conflicts
	 */
	@Get(':id/suggest-tags-from-context')
	async suggestTagsFromContext(
		@Param('id') id: string,
		@Req() req: Request,
		@Query('maxSuggestions') maxSuggestions?: string,
		@Query('sources') sourcesParam?: string
	) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) throw new NotFoundException('Photo not found');

			if ((req as any).user?.role === 'owner') {
				await this.assertOwnerCanAccessPhoto(req, photo, db);
			}

			// Import tag suggestions service dynamically
			const { TagSuggestionsService } = await import('../services/tag-suggestions/tag-suggestions.service');
			const tagSuggestionsService = new TagSuggestionsService();

			// Parse query parameters
			const maxSuggestionsNum = maxSuggestions ? parseInt(maxSuggestions, 10) : undefined;
			const sources = sourcesParam ? sourcesParam.split(',') as ('similar' | 'iptc' | 'location' | 'cooccurrence')[] : undefined;

			const result = await tagSuggestionsService.suggestTagsFromContext(id, {
				maxSuggestions: maxSuggestionsNum,
				sources,
			});

			return {
				success: true,
				data: result,
			};
		} catch (error) {
			this.logger.error(`Failed to suggest tags from context: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof NotFoundException || error instanceof BadRequestException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to suggest tags from context: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Get related tags for a photo using feedback co-occurrence with fallback to photos.tags.
	 * Path: GET /api/admin/photos/:id/related-tags?limit=15&tagIds=id1,id2
	 */
	@Get(':id/related-tags')
	async getRelatedTagsForPhoto(
		@Param('id') id: string,
		@Query('limit') limitParam?: string,
		@Query('tagIds') tagIdsParam?: string,
		@Req() req?: Request
	) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) throw new NotFoundException('Photo not found');

			if (req && (req as any).user?.role === 'owner') {
				await this.assertOwnerCanAccessPhoto(req, photo, db);
			}

			const limitRaw = limitParam ? parseInt(limitParam, 10) : 15;
			const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(limitRaw, 1), 30) : 15;
			const selectedTagIds = tagIdsParam
				? [...new Set(tagIdsParam.split(',').map((s) => s.trim()).filter(Boolean))]
				: [...new Set((photo.tags || []).map((tag: any) => String(tag).trim()).filter(Boolean))];

			if (selectedTagIds.length === 0) {
				return {
					success: true,
					data: [],
					total: 0,
				};
			}

			const selectedSet = new Set(selectedTagIds);
			const feedbackCounts = new Map<string, number>();
			const fallbackCounts = new Map<string, number>();

			const feedbackCollection = db.collection('tag_feedback');
			const seedPhotoRows = await feedbackCollection
				.find({ action: 'applied', tagId: { $in: selectedTagIds } })
				.project({ photoId: 1 })
				.toArray();
			const seedPhotoIds = [...new Set(seedPhotoRows.map((row: any) => String(row.photoId || '').trim()).filter(Boolean))];
			if (seedPhotoIds.length > 0) {
				const coTags = await feedbackCollection
					.find({ action: 'applied', photoId: { $in: seedPhotoIds } })
					.project({ tagId: 1 })
					.toArray();
				for (const row of coTags) {
					const tagId = String((row as any).tagId || '').trim();
					if (!tagId || selectedSet.has(tagId)) continue;
					feedbackCounts.set(tagId, (feedbackCounts.get(tagId) || 0) + 1);
				}
			}

			const fallbackCriteria: any = { _id: { $ne: objectId } };
			const fallbackOr: any[] = [];
			if (photo.albumId) fallbackOr.push({ albumId: photo.albumId });
			if (photo.location) fallbackOr.push({ location: photo.location });
			if (fallbackOr.length > 0) {
				fallbackCriteria.$or = fallbackOr;
			}

			const fallbackPhotos = await db
				.collection('photos')
				.find(fallbackCriteria)
				.project({ tags: 1 })
				.limit(400)
				.toArray();
			for (const fallbackPhoto of fallbackPhotos) {
				const tags = Array.isArray((fallbackPhoto as any).tags) ? (fallbackPhoto as any).tags : [];
				for (const rawTagId of tags) {
					const tagId = String(rawTagId || '').trim();
					if (!tagId || selectedSet.has(tagId)) continue;
					fallbackCounts.set(tagId, (fallbackCounts.get(tagId) || 0) + 1);
				}
			}

			const mergedTagIds = [...new Set([...feedbackCounts.keys(), ...fallbackCounts.keys()])];
			if (mergedTagIds.length === 0) {
				return {
					success: true,
					data: [],
					total: 0,
				};
			}

			const scoreByTagId = new Map<string, number>();
			for (const tagId of mergedTagIds) {
				const feedbackScore = feedbackCounts.get(tagId) || 0;
				const fallbackScore = fallbackCounts.get(tagId) || 0;
				scoreByTagId.set(tagId, feedbackScore * 2 + fallbackScore);
			}

			const sortedTagIds = mergedTagIds
				.sort((a, b) => (scoreByTagId.get(b) || 0) - (scoreByTagId.get(a) || 0))
				.slice(0, limit);

			const tagObjectIds: Types.ObjectId[] = [];
			const validTagIdSet = new Set<string>();
			for (const tagId of sortedTagIds) {
				try {
					tagObjectIds.push(new Types.ObjectId(tagId));
					validTagIdSet.add(tagId);
				} catch (_error) {
					// Skip non-ObjectId values safely.
				}
			}

			if (tagObjectIds.length === 0) {
				return {
					success: true,
					data: [],
					total: 0,
				};
			}

			const tags = await db
				.collection('tags')
				.find({ _id: { $in: tagObjectIds } })
				.project({ name: 1, category: 1, color: 1 })
				.toArray();
			const tagMap = new Map<string, any>();
			for (const tag of tags) {
				tagMap.set(String((tag as any)._id), tag);
			}

			const data = sortedTagIds
				.filter((tagId) => validTagIdSet.has(tagId) && tagMap.has(tagId))
				.map((tagId) => {
					const tag = tagMap.get(tagId);
					const feedbackCount = feedbackCounts.get(tagId) || 0;
					const fallbackCount = fallbackCounts.get(tagId) || 0;
					return {
						tagId,
						count: feedbackCount + fallbackCount,
						feedbackCount,
						fallbackCount,
						name: tag?.name,
						category: tag?.category,
						color: tag?.color,
					};
				});

			return {
				success: true,
				data,
				total: data.length,
			};
		} catch (error) {
			this.logger.error(`Failed to get related tags for photo: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof NotFoundException || error instanceof BadRequestException || error instanceof ForbiddenException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to get related tags for photo: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Bulk suggest tags for multiple photos
	 * Path: POST /api/admin/photos/bulk-suggest-tags
	 */
	@Post('bulk-suggest-tags')
	async bulkSuggestTags(
		@Body() body: {
			photoIds: string[];
			provider?: 'local' | 'google-vision' | 'clip' | 'auto';
			minConfidence?: number;
			maxSuggestions?: number;
			createNewTags?: boolean;
		},
		@Req() req: Request
	) {
		try {
			if (!body.photoIds || !Array.isArray(body.photoIds) || body.photoIds.length === 0) {
				throw new BadRequestException('photoIds array is required');
			}

			const { randomUUID } = await import('crypto');
			const jobId = randomUUID();

			// Import job store
			const { setAITaggingJob, updateAITaggingJob } = await import('../services/ai-tagging/job-store');
			
			// Initialize job
			setAITaggingJob({
				jobId,
				type: 'bulk-suggest-tags',
				status: 'pending',
				progress: {
					processed: 0,
					total: body.photoIds.length,
				},
				results: [],
				createdAt: new Date(),
				updatedAt: new Date(),
			});

			// Process asynchronously
			this.processBulkSuggestTags(jobId, body.photoIds, body, req).catch((err) => {
				this.logger.error(`Bulk suggest tags job ${jobId} failed: ${err instanceof Error ? err.message : String(err)}`);
				updateAITaggingJob(jobId, {
					status: 'failed',
					error: err instanceof Error ? err.message : String(err),
				});
			});

			return {
				success: true,
				data: {
					jobId,
					status: 'queued',
					totalPhotos: body.photoIds.length,
				},
			};
		} catch (error) {
			this.logger.error(`Failed to start bulk suggest tags: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof BadRequestException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to start bulk suggest tags: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Get status of bulk suggest tags job
	 * Path: GET /api/admin/photos/bulk-suggest-tags/:jobId
	 */
	@Get('bulk-suggest-tags/:jobId')
	async getBulkSuggestTagsStatus(@Param('jobId') jobId: string) {
		try {
			const { getAITaggingJob } = await import('../services/ai-tagging/job-store');
			const job = getAITaggingJob(jobId);

			if (!job) {
				throw new NotFoundException(`Job ${jobId} not found`);
			}

			return {
				success: true,
				data: {
					jobId: job.jobId,
					status: job.status,
					progress: job.progress,
					results: job.results,
					error: job.error,
				},
			};
		} catch (error) {
			this.logger.error(`Failed to get bulk suggest tags status: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof NotFoundException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to get bulk suggest tags status: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Record user feedback for tag suggestions (e.g. dismissed suggestions)
	 * Path: POST /api/admin/photos/:id/tag-suggestion-feedback
	 */
	@Post(':id/tag-suggestion-feedback')
	async recordTagSuggestionFeedback(
		@Param('id') id: string,
		@Body() body: {
			tagIds?: string[];
			source?: 'ai' | 'context' | 'manual';
			action?: 'dismissed' | 'removed';
		},
		@Req() req: Request
	) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) throw new NotFoundException('Photo not found');

			if ((req as any).user?.role === 'owner') {
				await this.assertOwnerCanAccessPhoto(req, photo, db);
			}

			const tagIds = Array.isArray(body.tagIds)
				? [...new Set(body.tagIds.map((t) => String(t).trim()).filter(Boolean))]
				: [];
			if (tagIds.length === 0) {
				throw new BadRequestException('tagIds array is required');
			}

			const source = body.source ?? 'manual';
			if (!['ai', 'context', 'manual'].includes(source)) {
				throw new BadRequestException('Invalid tag feedback source');
			}

			const action = body.action ?? 'dismissed';
			if (!['dismissed', 'removed'].includes(action)) {
				throw new BadRequestException('Invalid tag feedback action');
			}

			const userId = (req as any).user?.id as string | undefined;
			await TagFeedbackService.recordTagEvents({
				photoId: id,
				tagIds,
				userId,
				source,
				action,
			});

			return {
				success: true,
				data: {
					recorded: tagIds.length,
					source,
					action,
				},
			};
		} catch (error) {
			this.logger.error(
				`Failed to record tag suggestion feedback: ${error instanceof Error ? error.message : String(error)}`
			);
			if (error instanceof NotFoundException || error instanceof BadRequestException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to record tag suggestion feedback: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Apply suggested tags to a photo
	 * Path: POST /api/admin/photos/:id/apply-tags
	 */
	@Post(':id/apply-tags')
	async applyTags(
		@Param('id') id: string,
		@Body() body: {
			tagIds?: string[];
			createNewTags?: Array<{
				name: string;
				category?: string;
			}>;
			source?: 'ai' | 'context' | 'manual';
		},
		@Req() req: Request
	) {
		try {
			await connectDB();
			const db = mongoose.connection.db;
			if (!db) throw new InternalServerErrorException('Database connection not established');

			let objectId: Types.ObjectId;
			try {
				objectId = new Types.ObjectId(id);
			} catch (_error) {
				throw new BadRequestException('Invalid photo ID format');
			}

			const photo = await db.collection('photos').findOne({ _id: objectId });
			if (!photo) throw new NotFoundException('Photo not found');

			if ((req as any).user?.role === 'owner') {
				await this.assertOwnerCanAccessPhoto(req, photo, db);
			}

			const existingTags = photo.tags || [];
			const tagIdsToAdd: Types.ObjectId[] = [];
			const createdTagIds: string[] = [];
			const feedbackSource = body.source ?? 'manual';
			if (!['ai', 'context', 'manual'].includes(feedbackSource)) {
				throw new BadRequestException('Invalid tag feedback source');
			}

			// Add existing tag IDs
			if (body.tagIds && body.tagIds.length > 0) {
				for (const tagId of body.tagIds) {
					try {
						tagIdsToAdd.push(new Types.ObjectId(tagId));
					} catch (_error) {
						throw new BadRequestException(`Invalid tag ID: ${tagId}`);
					}
				}
			}

			// Create new tags if requested
			if (body.createNewTags && body.createNewTags.length > 0) {
				const userId = (req as any).user?.id;
				if (!userId) {
					throw new BadRequestException('User ID is required to create tags');
				}
				const seenEnglishNames = new Set<string>();

				for (const newTag of body.createNewTags) {
					const normalizedName =
						typeof newTag.name === 'string' ? newTag.name.trim() : '';
					if (!normalizedName) {
						continue;
					}
					const toEnglishTitleCase = (value: string): string =>
						value
							.toLowerCase()
							.replace(/\b[a-z]/g, (char) => char.toUpperCase());
					const englishName = toEnglishTitleCase(normalizedName);
					const englishNameKey = englishName.toLowerCase();
					if (seenEnglishNames.has(englishNameKey)) {
						continue;
					}
					seenEnglishNames.add(englishNameKey);
					const escapedEnglishName = englishName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
					// Check if tag already exists by English value (case-insensitive).
					// Keep legacy string-name support for older rows.
					const existingTag = await db.collection('tags').findOne({
						$or: [
							{ name: { $regex: new RegExp(`^${escapedEnglishName}$`, 'i') } },
							{ 'name.en': { $regex: new RegExp(`^${escapedEnglishName}$`, 'i') } },
						],
					});

					if (existingTag) {
						tagIdsToAdd.push(existingTag._id);
					} else {
						// Create new tag
						const tagDoc = {
							name: { en: englishName },
							category: newTag.category || 'general',
							isActive: true,
							usageCount: 0,
							createdBy: new Types.ObjectId(userId),
							createdAt: new Date(),
							updatedAt: new Date(),
						};

						const result = await db.collection('tags').insertOne(tagDoc);
						tagIdsToAdd.push(result.insertedId);
						createdTagIds.push(result.insertedId.toString());
					}
				}
			}

			// Merge with existing tags (avoid duplicates)
			const existingTagIdStrings = existingTags.map((t: any) => t.toString());
			const allTagIds = [
				...new Set([...existingTagIdStrings, ...tagIdsToAdd.map((id) => id.toString())]),
			];

			// Determine which tags are newly applied in this operation (for feedback logging)
			const newlyAppliedTagIds = allTagIds.filter(
				(tagId) => !existingTagIdStrings.includes(tagId)
			);

			// Update photo
			await db.collection('photos').updateOne(
				{ _id: objectId },
				{
					$set: {
						tags: allTagIds.map(id => new Types.ObjectId(id)),
						updatedAt: new Date(),
					},
				}
			);

			// Record tag feedback for newly applied tags (used later for ML optimization)
			const userId = (req as any).user?.id as string | undefined;
			if (newlyAppliedTagIds.length > 0) {
				await TagFeedbackService.recordAppliedTags({
					photoId: id,
					tagIds: newlyAppliedTagIds,
					userId,
					source: feedbackSource,
				});
			}

			// Update tag usage counts
			for (const tagId of tagIdsToAdd) {
				await db.collection('tags').updateOne(
					{ _id: tagId },
					{ $inc: { usageCount: 1 } }
				);
			}

			// Write/update XMP sidecar for local-storage photos.
			try {
				const xmpRes = await XmpSidecarService.writePhotoTagsSidecar({
					db,
					photo,
					tagIds: allTagIds,
				});
				if (!xmpRes.written) {
					this.logger.debug(`XMP sidecar skipped for photo ${id}: ${xmpRes.reason}`);
				}
			} catch (xmpError) {
				this.logger.warn(
					`Failed writing XMP sidecar for photo ${id}: ${xmpError instanceof Error ? xmpError.message : String(xmpError)}`,
				);
			}

			return {
				success: true,
				data: {
					appliedTags: allTagIds,
					createdTags: createdTagIds,
				},
			};
		} catch (error) {
			this.logger.error(`Failed to apply tags: ${error instanceof Error ? error.message : String(error)}`);
			if (error instanceof NotFoundException || error instanceof BadRequestException) {
				throw error;
			}
			throw new InternalServerErrorException(
				`Failed to apply tags: ${error instanceof Error ? error.message : 'Unknown error'}`
			);
		}
	}

	/**
	 * Process bulk suggest tags job (async)
	 */
	private async processBulkSuggestTags(
		jobId: string,
		photoIds: string[],
		options: {
			provider?: 'local' | 'google-vision' | 'clip' | 'auto';
			minConfidence?: number;
			maxSuggestions?: number;
			createNewTags?: boolean;
		},
		req: Request
	): Promise<void> {
		const { updateAITaggingJob, getAITaggingJob } = await import('../services/ai-tagging/job-store');
		
		updateAITaggingJob(jobId, { status: 'running' });

		await connectDB();
		const db = mongoose.connection.db;
		if (!db) throw new InternalServerErrorException('Database connection not established');

		const results: Array<{ photoId: string; suggestions: any[]; error?: string }> = [];

		for (let i = 0; i < photoIds.length; i++) {
			const photoId = photoIds[i];
			
			// Check if job was cancelled
			const job = getAITaggingJob(jobId);
			if (job?.cancelled) {
				updateAITaggingJob(jobId, { status: 'cancelled' });
				return;
			}

			try {
				updateAITaggingJob(jobId, {
					progress: {
						processed: i,
						total: photoIds.length,
						current: photoId,
					},
				});

				// Get photo
				const photo = await db.collection('photos').findOne({ _id: new Types.ObjectId(photoId) });
				if (!photo) {
					results.push({
						photoId,
						suggestions: [],
						error: 'Photo not found',
					});
					continue;
				}

				const storage = photo.storage || {};
				const provider = storage.provider || 'local';
				let resolvedPath = '';
				if (typeof storage.path === 'string' && storage.path.trim()) {
					resolvedPath = storage.path.trim();
				} else if (typeof storage.url === 'string') {
					resolvedPath = extractStorageServePath(storage.url) ?? '';
				}

				if (!resolvedPath) {
					results.push({
						photoId,
						suggestions: [],
						error: 'Photo has no file path',
					});
					continue;
				}

				const path = require('path');
				const fs = require('fs').promises;
				const os = require('os');
				let tempFilePath: string | null = null;

				try {
					const pctx = await storageCtxForPhoto(db, photo);
					const storageManager = StorageManager.getInstance();
					const fileBuffer = await storageManager.getPhotoBuffer(provider as any, resolvedPath, pctx);
					if (!fileBuffer) {
						throw new Error(`Failed to load photo file from ${provider} storage`);
					}
					const tempDir = os.tmpdir();
					const fileExtension = path.extname(resolvedPath) || '.jpg';
					const tempFileName = `ai-tagging-${Date.now()}-${Math.random().toString(36).substring(7)}${fileExtension}`;
					const writtenPath = path.join(tempDir, tempFileName);
					tempFilePath = writtenPath;
					await fs.writeFile(writtenPath, fileBuffer);

					// Import and use AI tagging service
					const { AITaggingService } = await import('../services/ai-tagging/ai-tagging.service');
					const { TagMappingService } = await import('../services/ai-tagging/tag-mapping.service');
					const { LocalAIProvider } = await import('../services/ai-tagging/providers/local.provider');
					const { GoogleVisionProvider } = await import('../services/ai-tagging/providers/google-vision.provider');
					const { ClipAIProvider } = await import('../services/ai-tagging/providers/clip.provider');
					
					const tagMappingService = new TagMappingService();
					const localProvider = new LocalAIProvider();
					const googleVisionProvider = new GoogleVisionProvider();
					const clipProvider = new ClipAIProvider();
					const aiTaggingService = new AITaggingService(localProvider, googleVisionProvider, clipProvider, tagMappingService);

					const result = await aiTaggingService.suggestTags(writtenPath, options);
					
					results.push({
						photoId,
						suggestions: result.suggestions,
					});
				} catch (error) {
					results.push({
						photoId,
						suggestions: [],
						error: error instanceof Error ? error.message : String(error),
					});
				} finally {
					// Clean up temporary file if it was created
					if (tempFilePath) {
						try {
							await fs.unlink(tempFilePath).catch(() => {
								// Ignore cleanup errors
							});
						} catch {
							// Ignore cleanup errors
						}
					}
				}
			} catch (error) {
				// Outer catch for any errors in photo processing (shouldn't happen as inner catch handles it)
				results.push({
					photoId,
					suggestions: [],
					error: error instanceof Error ? error.message : String(error),
				});
			}
		}

		updateAITaggingJob(jobId, {
			status: 'completed',
			progress: {
				processed: photoIds.length,
				total: photoIds.length,
			},
			results,
		});
	}
}
