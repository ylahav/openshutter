import { Types } from 'mongoose';
import { escapeRegex } from '../utils/regex';
import { parseLocationName, type PhotoLocationEntry } from './photo-locations-json';

const { ObjectId } = Types;

type DocId = Types.ObjectId;

interface LocationDoc {
	_id: DocId;
	coordinates?: { latitude?: number; longitude?: number };
}

interface PhotoDoc {
	_id: DocId;
	location?: DocId | string | null;
	description?: { en?: string; he?: string } | string | null;
}

/** Minimal collection surface so the assigner can run against the native driver. */
interface LocationsDb {
	collection(name: string): {
		findOne(filter: Record<string, unknown>, options?: Record<string, unknown>): Promise<any>;
		insertOne(doc: Record<string, unknown>): Promise<{ insertedId: DocId }>;
		updateOne(filter: Record<string, unknown>, update: Record<string, unknown>): Promise<unknown>;
	};
}

export interface AssignImportedLocationResult {
	createdPlace: boolean;
	assigned: boolean;
}

function sameId(a: unknown, b: unknown): boolean {
	if (a == null || b == null) return false;
	return String(a) === String(b);
}

function englishDescription(description: PhotoDoc['description']): string {
	if (!description) return '';
	if (typeof description === 'string') return description.trim();
	return typeof description.en === 'string' ? description.en.trim() : '';
}

/**
 * Finds or creates the place named in a locations.json row, then sets it on the photo.
 * The same location string is one place. Coordinates are stored on that place.
 * The landmark is the photo description when the photo does not already have one.
 */
export function createImportedLocationAssigner(db: LocationsDb, createdBy: string) {
	const places = new Map<string, DocId>();
	const countries = new Map<string, DocId>();
	const createdById = new ObjectId(createdBy);

	async function findByEnglishName(collection: string, name: string, extra: Record<string, unknown> = {}): Promise<LocationDoc | null> {
		return db.collection(collection).findOne({
			...extra,
			'name.en': { $regex: `^${escapeRegex(name)}$`, $options: 'i' },
		});
	}

	async function countryId(country: string): Promise<DocId> {
		const key = country.toLowerCase();
		const cached = countries.get(key);
		if (cached) return cached;
		const existing = await findByEnglishName('locations', country, { geoLevel: 'country' });
		if (existing?._id) {
			countries.set(key, existing._id);
			return existing._id;
		}
		const inserted = await db.collection('locations').insertOne({
			name: { en: country },
			geoLevel: 'country',
			locationKind: 'area',
			parentId: null,
			category: 'custom',
			isActive: true,
			usageCount: 0,
			createdBy: createdById,
			createdAt: new Date(),
			updatedAt: new Date(),
		});
		countries.set(key, inserted.insertedId);
		return inserted.insertedId;
	}

	async function placeId(entry: PhotoLocationEntry): Promise<{ id: DocId; created: boolean }> {
		const parsed = parseLocationName(entry.location);
		const key = parsed.name.toLowerCase();
		const cached = places.get(key);
		if (cached) return { id: cached, created: false };

		const existing = await findByEnglishName('locations', parsed.name);
		if (existing?._id) {
			if (entry.coordinates && (existing.coordinates?.latitude == null || existing.coordinates?.longitude == null)) {
				await db.collection('locations').updateOne(
					{ _id: existing._id },
					{
						$set: {
							coordinates: {
								latitude: entry.coordinates.latitude,
								longitude: entry.coordinates.longitude,
							},
							updatedAt: new Date(),
						},
					},
				);
			}
			places.set(key, existing._id);
			return { id: existing._id, created: false };
		}

		const parentId = parsed.country ? await countryId(parsed.country) : null;
		const inserted = await db.collection('locations').insertOne({
			name: { en: parsed.name },
			...(parsed.place && parsed.place !== parsed.name ? { description: { en: parsed.place } } : {}),
			...(parsed.city ? { city: parsed.city } : {}),
			...(parsed.country ? { country: parsed.country } : {}),
			...(entry.coordinates
				? {
						coordinates: {
							latitude: entry.coordinates.latitude,
							longitude: entry.coordinates.longitude,
						},
					}
				: {}),
			geoLevel: 'name',
			locationKind: 'place',
			parentId,
			category: 'landmark',
			isActive: true,
			usageCount: 0,
			createdBy: createdById,
			createdAt: new Date(),
			updatedAt: new Date(),
		});
		places.set(key, inserted.insertedId);
		return { id: inserted.insertedId, created: true };
	}

	return {
		async assign(photoId: DocId | string, entry: PhotoLocationEntry): Promise<AssignImportedLocationResult> {
			const photo = (await db.collection('photos').findOne(
				{ _id: typeof photoId === 'string' ? new ObjectId(photoId) : photoId },
				{ projection: { location: 1, description: 1 } },
			)) as PhotoDoc | null;
			if (!photo) return { createdPlace: false, assigned: false };

			const { id, created } = await placeId(entry);
			const already = sameId(photo.location, id);
			const landmark = entry.landmark?.trim() || '';
			const needsDescription = Boolean(landmark) && !englishDescription(photo.description);
			if (already && !needsDescription) return { createdPlace: created, assigned: false };

			const $set: Record<string, unknown> = { updatedAt: new Date() };
			if (!already) $set.location = id;
			if (needsDescription) {
				const description = photo.description && typeof photo.description === 'object' ? { ...photo.description } : {};
				$set.description = { ...description, en: landmark };
			}
			await db.collection('photos').updateOne({ _id: photo._id }, { $set });
			if (!already) {
				await db.collection('locations').updateOne({ _id: id }, { $inc: { usageCount: 1 } });
				if (photo.location) {
					await db.collection('locations').updateOne(
						{ _id: photo.location, usageCount: { $gt: 0 } },
						{ $inc: { usageCount: -1 } },
					);
				}
			}
			return { createdPlace: created, assigned: !already };
		},
	};
}
