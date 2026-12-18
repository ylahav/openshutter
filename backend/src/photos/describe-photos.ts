import { randomUUID } from 'crypto';
import sharp from 'sharp';
import mongoose, { Types } from 'mongoose';
import { connectDB } from '../config/db';
import { StorageManager } from '../services/storage/manager';
import { storageCtxForPhoto } from '../services/storage/photo-storage-context';
import { extractStorageServePath } from '../services/storage/storage-serve-url';
import { createImportedLocationAssigner } from './assign-imported-location';
import {
	resolveGeminiModel,
	GeminiPlacesError,
	textFromGeminiResponse,
} from './gemini-places';
import { parseDescribedPhotos, describePhotoPrompt, matchDescribedPhoto } from './describe-photo-text';
import type { PhotoLocationEntry } from './photo-locations-json';

const { ObjectId } = Types;

export const DESCRIBE_BATCH_SIZE = 4;

export interface DescribeJobView {
	jobId: string;
	albumId: string;
	status: 'running' | 'completed' | 'failed';
	progress: number;
	total: number;
	current?: string;
	updated: number;
	placesCreated: number;
	failed: number;
	error?: string;
}

const runners = new Set<string>();

function finiteCoord(value: unknown, min: number, max: number): number | null {
	const number = typeof value === 'number' ? value : NaN;
	if (!Number.isFinite(number) || number < min || number > max) return null;
	if (number === 0) return null;
	return number;
}

function photoFileName(photo: { originalFilename?: string; filename?: string }): string {
	const original = String(photo.originalFilename || '').trim();
	const name = original || String(photo.filename || '').trim();
	return name.split(/[/\\]/).pop() || name;
}

function exifCoordinates(photo: { exif?: { gps?: { latitude?: number; longitude?: number } } }): { latitude: number; longitude: number } | undefined {
	const lat = finiteCoord(photo.exif?.gps?.latitude, -90, 90);
	const lng = finiteCoord(photo.exif?.gps?.longitude, -180, 180);
	if (lat == null || lng == null) return undefined;
	return { latitude: lat, longitude: lng };
}

function recentlyUpdated(job: Record<string, unknown>): boolean {
	const raw = job.updatedAt;
	const at = raw instanceof Date ? raw.getTime() : new Date(String(raw || '')).getTime();
	return Number.isFinite(at) && Date.now() - at < 3 * 60 * 1000;
}

/** A status read must not mark a live job failed. Another request can land while this process is still working. */
function jobStillRunning(job: Record<string, unknown>): boolean {
	if (job.status !== 'running') return false;
	if (runners.has(String(job.jobId || ''))) return true;
	return recentlyUpdated(job);
}

function viewOf(job: Record<string, unknown>): DescribeJobView {
	return {
		jobId: String(job.jobId || ''),
		albumId: String(job.albumId || ''),
		status: job.status === 'completed' || job.status === 'failed' ? job.status : 'running',
		progress: Number(job.progress) || 0,
		total: Number(job.total) || 0,
		current: typeof job.current === 'string' ? job.current : undefined,
		updated: Number(job.updated) || 0,
		placesCreated: Number(job.placesCreated) || 0,
		failed: Number(job.failed) || 0,
		error: typeof job.error === 'string' ? job.error : undefined,
	};
}

async function saveJob(db: mongoose.mongo.Db, job: DescribeJobView): Promise<void> {
	await db.collection('describe_photo_jobs').updateOne(
		{ jobId: job.jobId },
		{ $set: { ...job, updatedAt: new Date() } },
		{ upsert: true },
	);
}

async function describeBatch(apiKey: string, model: string, files: Array<{ name: string; jpeg: Buffer }>): Promise<PhotoLocationEntry[]> {
	const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
	const parts: Array<Record<string, unknown>> = [{ text: describePhotoPrompt(files.map((file) => file.name)) }];
	for (const file of files) {
		parts.push({ text: `Filename: ${file.name}` });
		parts.push({ inlineData: { mimeType: 'image/jpeg', data: file.jpeg.toString('base64') } });
	}
	const response = await fetch(url, {
		method: 'POST',
		headers: { 'Content-Type': 'application/json', 'x-goog-api-key': apiKey },
		body: JSON.stringify({
			contents: [{ role: 'user', parts }],
			generationConfig: {
				temperature: 0.4,
				maxOutputTokens: 8192,
				responseMimeType: 'application/json',
				responseSchema: {
					type: 'OBJECT',
					properties: {
						photos: {
							type: 'ARRAY',
							items: {
								type: 'OBJECT',
								properties: {
									file: { type: 'STRING' },
									location: { type: 'STRING' },
									landmark: { type: 'STRING' },
									description_en: { type: 'STRING' },
									description_he: { type: 'STRING' },
									lat: { type: 'NUMBER' },
									lng: { type: 'NUMBER' },
								},
								required: ['file', 'location', 'landmark', 'description_en', 'description_he'],
							},
						},
					},
					required: ['photos'],
				},
			},
		}),
		signal: AbortSignal.timeout(120_000),
	});
	const raw = await response.text();
	let json: unknown = null;
	try {
		json = raw ? JSON.parse(raw) : null;
	} catch {
		json = null;
	}
	if (!response.ok) {
		const error = json && typeof json === 'object' ? (json as { error?: { message?: string } | string }).error : undefined;
		const message = typeof error === 'string' ? error : error?.message;
		const text = message ? `Google Gemini: ${message}` : `Google Gemini answered ${response.status}.`;
		const quota = response.status === 429 || /quota|rate limit|resource.?exhausted|too many requests|exceeded your current/i.test(text);
		const err = new GeminiPlacesError(text) as GeminiPlacesError & { retryable?: boolean; quota?: boolean };
		err.quota = quota;
		err.retryable = !quota && response.status === 503;
		throw err;
	}
	return parseDescribedPhotos(textFromGeminiResponse(json));
}

async function jpegForPhoto(photo: Record<string, any>): Promise<Buffer | null> {
	const storage = photo.storage || {};
	const provider = storage.provider || 'local';
	let resolvedPath = '';
	if (typeof storage.path === 'string' && storage.path.trim()) resolvedPath = storage.path.trim();
	else if (typeof storage.url === 'string') resolvedPath = extractStorageServePath(storage.url) ?? '';
	if (!resolvedPath) return null;
	const db = mongoose.connection.db;
	if (!db) return null;
	const ctx = await storageCtxForPhoto(db, photo);
	const fileBuffer = await StorageManager.getInstance().getPhotoBuffer(provider as any, resolvedPath, ctx);
	if (!fileBuffer) return null;
	return sharp(fileBuffer)
		.rotate()
		.resize({ width: 1024, height: 1024, fit: 'inside', withoutEnlargement: true })
		.jpeg({ quality: 80 })
		.toBuffer();
}

async function runDescribeJob(job: DescribeJobView, photoIds: string[], userId: string): Promise<void> {
	const apiKey = process.env.GEMINI_API_KEY?.trim() || '';
	const model = resolveGeminiModel();
	await connectDB();
	const db = mongoose.connection.db;
	if (!db) throw new Error('Database connection not established');
	const objectIds = photoIds.filter((id) => ObjectId.isValid(id)).map((id) => new ObjectId(id));
	const found = await db.collection('photos').find({ _id: { $in: objectIds } }).toArray();
	const byId = new Map(found.map((photo) => [String(photo._id), photo]));
	const photos = photoIds.map((id) => byId.get(id)).filter((photo) => !!photo);
	const missing = photoIds.length - photos.length;
	if (missing > 0) {
		job.failed += missing;
		job.progress += missing;
		await saveJob(db, job);
	}
	const assigner = createImportedLocationAssigner(db, userId);

	for (let index = 0; index < photos.length; index += DESCRIBE_BATCH_SIZE) {
		const batch = photos.slice(index, index + DESCRIBE_BATCH_SIZE);
		const ready: Array<{ photo: Record<string, any>; name: string; jpeg: Buffer }> = [];
		for (const photo of batch) {
			const name = photoFileName(photo as any);
			job.current = name;
			await saveJob(db, job);
			try {
				const jpeg = await jpegForPhoto(photo as any);
				if (!jpeg) {
					job.failed += 1;
					job.progress += 1;
					job.error = `Could not read ${name} from storage.`;
					await saveJob(db, job);
				} else ready.push({ photo: photo as any, name, jpeg });
			} catch (error) {
				job.failed += 1;
				job.progress += 1;
				job.error = error instanceof Error ? error.message : `Could not read ${name} from storage.`;
				await saveJob(db, job);
			}
		}
		if (ready.length > 0) {
			let rows: PhotoLocationEntry[] = [];
			const stopBecauseGeminiFailed = async (error: unknown): Promise<void> => {
				const message = error instanceof Error ? error.message : 'Google Gemini could not describe these photos';
				const quota = Boolean((error as { quota?: boolean }).quota) || /quota|rate limit|resource.?exhausted|too many requests|exceeded your current/i.test(message);
				job.status = 'failed';
				job.current = undefined;
				job.error = quota
					? 'Google Gemini limit was reached. Photos already described are saved. Start again later for the rest.'
					: message;
				await saveJob(db, job);
			};
			try {
				rows = await describeBatch(apiKey, model, ready.map((item) => ({ name: item.name, jpeg: item.jpeg })));
			} catch (error) {
				const retryable = Boolean((error as { retryable?: boolean }).retryable);
				if (retryable) {
					await new Promise((resolve) => setTimeout(resolve, 8000));
					try {
						rows = await describeBatch(apiKey, model, ready.map((item) => ({ name: item.name, jpeg: item.jpeg })));
					} catch (retryError) {
						await stopBecauseGeminiFailed(retryError);
						return;
					}
				} else {
					await stopBecauseGeminiFailed(error);
					return;
				}
			}
			const used = new Set<number>();
			for (const item of ready) {
				let rowIndex = matchDescribedPhoto(item.name, rows);
				if (rowIndex >= 0 && used.has(rowIndex)) rowIndex = -1;
				if (rowIndex >= 0) used.add(rowIndex);
				const row = rowIndex >= 0 ? rows[rowIndex] : undefined;
				job.current = item.name;
				job.progress += 1;
				if (!row || (!row.location && !row.landmark && !row.descriptionEn && !row.descriptionHe)) {
					job.failed += 1;
					job.error = `Gemini did not describe ${item.name}.`;
					await saveJob(db, job);
					continue;
				}
				const gps = exifCoordinates(item.photo);
				if (gps) row.coordinates = gps;
				const outcome = await assigner.assign(item.photo._id, row, { writeDescriptions: true });
				if (outcome.assigned || outcome.createdPlace) job.updated += 1;
				else job.failed += 1;
				if (outcome.createdPlace) job.placesCreated += 1;
				await saveJob(db, job);
			}
		}
		if (index + DESCRIBE_BATCH_SIZE < photos.length) {
			await new Promise((resolve) => setTimeout(resolve, 1500));
		}
	}
	job.status = 'completed';
	job.current = undefined;
	if (job.failed === 0) job.error = undefined;
	await saveJob(db, job);
}

export async function startDescribePhotosJob(options: {
	albumId: string;
	userId: string;
	photoIds: string[];
}): Promise<DescribeJobView> {
	await connectDB();
	const db = mongoose.connection.db;
	if (!db) throw new Error('Database connection not established');
	const running = await db.collection('describe_photo_jobs').findOne({ albumId: options.albumId, status: 'running' });
	if (running) {
		if (runners.has(String(running.jobId))) return viewOf(running);
		await saveJob(db, { ...viewOf(running), status: 'failed', error: 'The server stopped before this finished. Start it again.' });
	}
	const job: DescribeJobView = {
		jobId: randomUUID(),
		albumId: options.albumId,
		status: 'running',
		progress: 0,
		total: options.photoIds.length,
		updated: 0,
		placesCreated: 0,
		failed: 0,
	};
	runners.add(job.jobId);
	await saveJob(db, job);
	void runDescribeJob(job, options.photoIds, options.userId)
		.catch(async (error) => {
			job.status = 'failed';
			job.error = error instanceof Error ? error.message : 'Could not describe these photos';
			const live = mongoose.connection.db;
			if (live) await saveJob(live, job);
		})
		.finally(() => {
			runners.delete(job.jobId);
		});
	return job;
}

export async function readDescribeJob(jobId: string): Promise<DescribeJobView | null> {
	await connectDB();
	const db = mongoose.connection.db;
	if (!db) return null;
	const job = await db.collection('describe_photo_jobs').findOne({ jobId });
	if (!job) return null;
	if (job.status === 'running' && !jobStillRunning(job)) {
		const failed = { ...viewOf(job), status: 'failed' as const, error: 'The server stopped before this finished. Start it again.' };
		await saveJob(db, failed);
		return failed;
	}
	return viewOf(job);
}

export async function readAlbumDescribeJob(albumId: string): Promise<DescribeJobView | null> {
	await connectDB();
	const db = mongoose.connection.db;
	if (!db) return null;
	const jobs = await db.collection('describe_photo_jobs').find({ albumId }).sort({ updatedAt: -1 }).limit(1).toArray();
	const job = jobs[0];
	if (!job) return null;
	if (job.status === 'running' && !jobStillRunning(job)) {
		const failed = { ...viewOf(job), status: 'failed' as const, error: 'The server stopped before this finished. Start it again.' };
		await saveJob(db, failed);
		return failed;
	}
	return viewOf(job);
}
