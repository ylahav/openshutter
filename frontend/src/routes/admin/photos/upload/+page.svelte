<script lang="ts">
	import { onDestroy, onMount } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { MultiLangUtils } from '$lib/utils/multiLang';
	import { currentLanguage } from '$stores/language';
	import type { UploadReport } from '$types';
	import { adminToast } from '$lib/admin/adminToast';
	import { adminBtnPrimarySm, adminBtnSecondary, adminRingPrimary } from '$lib/admin/admin-cerberus';
	import { logger } from '$lib/utils/logger';
	import { handleError } from '$lib/utils/errorHandler';
	import {
		formatUploadHttpError,
		isRetryableUploadHttpError
	} from '$lib/utils/upload-http-error';
	import { uploadApiUrl as uploadApiUrlWithOrigin } from '$lib/utils/upload-api-url';
	import { PUBLIC_UPLOAD_ORIGIN } from '$app/env/public';
	import type { PageData } from './$types';

	function uploadApiUrl(apiPath: string): string {
		return uploadApiUrlWithOrigin(apiPath, PUBLIC_UPLOAD_ORIGIN);
	}

	function setWebkitDirectory(node: HTMLInputElement) {
		(node as any).webkitdirectory = true;
		return {
			destroy() {}
		};
	}

	let { data }: { data: PageData } = $props();

	interface UploadProgress {
		file: File;
		progress: number;
		// 'processing' = uploaded successfully, backend worker is running EXIF/thumbnails.
		status: 'uploading' | 'success' | 'error' | 'skipped' | 'processing';
		error?: string;
		reason?: string;
		photoId?: string;
		progress100Timestamp?: number; // Timestamp when progress reached 100%
	}

	let albumId: string | null = $state(null);
	let returnTo: string | null = $state(null);
	let albumName = $state('');
	let uploads: UploadProgress[] = $state([]);
	let isUploading = $state(false);
	let error: string | null = $state(null);
	let isDragActive = $state(false);
	let fileInput: HTMLInputElement | null = $state(null);
	let fileUploadReport: UploadReport | null = $state(null);
	let replaceIfExists = $state(false); // Option to replace existing files
	
	// Folder upload state
	let uploadMode: 'files' | 'folder' | 'drive' = $state('files');
	let folderInput: HTMLInputElement | null = $state(null);
	let selectedFolderName = $state('');
	let folderUploadReport: UploadReport | null = $state(null);
	let isUploadingFolder = $state(false);
	let folderError: string | null = $state(null);

	let importFolderPath = $state('');
	/** Why the path field was filled: last import, or the album’s Drive folder. */
	let importFolderHint: 'import' | 'album' | null = $state(null);
	let albumStoragePath = $state('');
	let isImporting = $state(false);
	let importError: string | null = $state(null);
	let importJob: {
		jobId: string;
		status: 'running' | 'completed' | 'failed';
		progress: number;
		total: number;
		current?: string;
		error?: string;
		report: UploadReport;
		locationSummary?: {
			fileFound: boolean;
			entries: number;
			created: number;
			assigned: number;
			unmatched: number;
			error?: string;
		};
	} | null = $state(null);
	let importPollTimer: ReturnType<typeof setTimeout> | null = null;
	let importPollGeneration = 0;

	function apiErrorMessage(data: unknown, fallback: string): string {
		if (!data || typeof data !== 'object') return fallback;
		const record = data as Record<string, unknown>;
		if (typeof record.message === 'string' && record.message.trim()) return record.message;
		if (Array.isArray(record.message)) {
			const joined = record.message.map(String).filter(Boolean).join('; ');
			if (joined) return joined;
		}
		if (typeof record.error === 'string' && record.error.trim() && record.error !== 'Bad Request') {
			return record.error;
		}
		return fallback;
	}

	function stopImportPoll() {
		if (importPollTimer) clearTimeout(importPollTimer);
		importPollTimer = null;
	}

	async function pollDriveImport(jobId: string, generation: number) {
		try {
			const response = await fetch(`/api/photos/import-from-drive/${encodeURIComponent(jobId)}`);
			const data = await response.json().catch(() => null);
			if (generation !== importPollGeneration) return;
			if (!response.ok) {
				importError = apiErrorMessage(data, 'Could not read import progress');
				isImporting = false;
				return;
			}
			importJob = data;
			if (data.status === 'running') {
				importPollTimer = setTimeout(() => void pollDriveImport(jobId, generation), 1500);
				return;
			}
			isImporting = false;
			if (data.status === 'failed') {
				importError = data.error || 'Import failed';
				adminToast.error({ title: 'Import failed', description: importError });
				return;
			}
			const report = data.report as UploadReport | undefined;
			if (report && report.total > 0) {
				const description = `${report.successful} imported, ${report.skipped} skipped, ${report.failed} failed (of ${report.total}).`;
				if (report.failed > 0 && report.successful === 0) {
					adminToast.error({ title: 'Import failed', description });
				} else if (report.failed > 0) {
					adminToast.info({ title: 'Import finished with issues', description });
				} else {
					adminToast.success({ title: 'Import complete', description });
				}
			}
		} catch (err) {
			logger.error('Drive import poll failed:', err);
			importError = 'Could not read import progress';
			isImporting = false;
		}
	}

	async function startDriveImport() {
		if (!albumId) {
			showError('No Album Selected', 'Open this page from an album, then import photos into it.');
			return;
		}
		const folderPath = importFolderPath.trim() || albumStoragePath.trim();
		if (!folderPath) {
			importError = 'Enter a folder path relative to the Drive root, or open an album that has a Drive folder.';
			return;
		}
		stopImportPoll();
		const generation = ++importPollGeneration;
		isImporting = true;
		importError = null;
		importJob = null;
		try {
			const response = await fetch('/api/photos/import-from-drive', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					folderPath,
					albumId,
					replaceIfExists
				})
			});
			const data = await response.json().catch(() => null);
			if (!response.ok || !data?.jobId) {
				importError = apiErrorMessage(data, 'Could not start the import');
				isImporting = false;
				return;
			}
			importJob = {
				jobId: data.jobId,
				status: 'running',
				progress: 0,
				total: 0,
				report: {
					total: 0,
					successful: 0,
					skipped: 0,
					failed: 0,
					successes: [],
					skippedItems: [],
					failures: []
				}
			};
			void pollDriveImport(data.jobId, generation);
		} catch (err) {
			logger.error('Drive import failed to start:', err);
			importError = handleError(err, 'Could not start the import');
			isImporting = false;
		}
	}

	onDestroy(() => stopImportPoll());

	onMount(() => {
		albumId = page.url.searchParams.get('albumId');
		returnTo = page.url.searchParams.get('returnTo');
		if (albumId) {
			fetchAlbumName();
		}
	});

	async function fetchAlbumName() {
		if (!albumId) return;
		try {
			// Owners use /api/albums/:id (access control); admins use /api/admin/albums/:id
			const apiUrl = data?.user?.role === 'owner'
				? `/api/albums/${albumId}`
				: `/api/admin/albums/${albumId}`;
			const response = await fetch(apiUrl);
			if (response.ok) {
				const result = await response.json();
				// Handle both wrapped {success, data} and direct album formats
				const album = result.data || result;
				const name = album.name;
				const nameText =
					typeof name === 'string'
						? name
						: MultiLangUtils.getTextValue(name, $currentLanguage) || 'Album';
				albumName = nameText;
				albumStoragePath =
					typeof album.storagePath === 'string' ? album.storagePath.trim() : '';
				const savedFolder =
					typeof album.importSourcePath === 'string' ? album.importSourcePath.trim() : '';
				if (!importFolderPath.trim()) {
					if (savedFolder) {
						importFolderPath = savedFolder;
						importFolderHint = 'import';
					} else if (albumStoragePath) {
						importFolderPath = albumStoragePath;
						importFolderHint = 'album';
					}
				}
			}
		} catch (error) {
			logger.error('Failed to fetch album name:', error);
		}
	}

	function showError(title: string, message: string) {
		adminToast.error({ title, description: message });
	}

	function toastUploadBatchSummary(r: UploadReport) {
		const { successful, skipped, failed, total } = r;
		if (failed > 0 && successful === 0 && skipped === 0) {
			adminToast.error({
				title: 'Upload failed',
				description: `All ${failed} file(s) failed (of ${total}).`,
			});
		} else if (failed > 0) {
			adminToast.info({
				title: 'Upload finished with issues',
				description: `${successful} uploaded, ${skipped} skipped, ${failed} failed (of ${total}).`,
			});
		} else if (successful > 0 || skipped > 0) {
			adminToast.success({
				title: 'Upload complete',
				description:
					skipped > 0
						? `${successful} uploaded, ${skipped} skipped (of ${total}).`
						: `${successful} file(s) uploaded (of ${total}).`,
			});
		}
	}

	/** Max simultaneous buffered uploads (Google Drive etc.). Lower avoids CDN/proxy connection limits. */
	const MAX_CONCURRENT_UPLOADS = 2;
	const MAX_UPLOAD_ATTEMPTS = 3;

	function uploadRetryDelayMs(attempt: number): number {
		return 1500 * (attempt + 1);
	}

	function scheduleBufferedUploadRetry(
		file: File,
		uploadIndex: number,
		attempt: number,
		status: number,
		responseText: string
	): boolean {
		if (attempt + 1 >= MAX_UPLOAD_ATTEMPTS || !isRetryableUploadHttpError(status, responseText)) {
			return false;
		}
		const nextAttempt = attempt + 1;
		logger.warn(
			`[Photo Upload] Retrying ${file.name} after HTTP ${status} (attempt ${nextAttempt + 1}/${MAX_UPLOAD_ATTEMPTS})`
		);
		uploads = uploads.map((upload, index) =>
			index === uploadIndex
				? { ...upload, status: 'uploading', progress: 0, error: undefined, progress100Timestamp: undefined }
				: upload
		);
		setTimeout(() => void uploadFile(file, uploadIndex, nextAttempt), uploadRetryDelayMs(attempt));
		return true;
	}

	async function runWithConcurrencyLimit(
		tasks: Array<() => Promise<void>>,
		limit: number
	): Promise<void> {
		const queue = tasks.slice();
		const runners = Array.from({ length: Math.min(limit, queue.length) }, async () => {
			while (queue.length) {
				const next = queue.shift();
				if (next) await next();
			}
		});
		await Promise.all(runners);
	}

	function handleFilesSelected(files: FileList | null) {
		if (!files || files.length === 0) return;
		if (!albumId) {
			showError('No Album Selected', 'Please select an album first before uploading photos.');
			return;
		}

		const newUploads: UploadProgress[] = Array.from(files).map((file) => ({
			file,
			progress: 0,
			status: 'uploading' as const
		}));

		const baseIndex = uploads.length;
		uploads = [...uploads, ...newUploads];
		isUploading = true;
		error = null;
		fileUploadReport = null; // Reset report

		// Concurrency-limited queue: without this a 150-file drop fires 150 finalizes in
		// parallel, which even with async processing hammers Cloudflare's connection cap.
		const tasks = Array.from(files).map((file, index) => () => uploadFile(file, baseIndex + index));
		void runWithConcurrencyLimit(tasks, MAX_CONCURRENT_UPLOADS);
	}

	/** Read intrinsic width/height/duration from an MP4 via a hidden `<video>`. Non-blocking. */
	function extractVideoMetadata(
		file: File
	): Promise<{ duration?: number; width?: number; height?: number }> {
		return new Promise((resolve) => {
			const url = URL.createObjectURL(file);
			const v = document.createElement('video');
			v.preload = 'metadata';
			const cleanup = () => {
				URL.revokeObjectURL(url);
				v.remove();
			};
			v.onloadedmetadata = () => {
				const out = {
					duration: Number.isFinite(v.duration) ? Math.round(v.duration) : undefined,
					width: v.videoWidth || undefined,
					height: v.videoHeight || undefined
				};
				cleanup();
				resolve(out);
			};
			v.onerror = () => {
				cleanup();
				resolve({});
			};
			v.src = url;
		});
	}

	function setVideoError(uploadIndex: number, error: string) {
		uploads = uploads.map((upload, i) =>
			i === uploadIndex ? { ...upload, status: 'error', error, progress: 100 } : upload
		);
		checkAllComplete();
	}

	function putVideoToStorage(
		file: File,
		uploadUrl: string,
		requiredHeaders: Record<string, string> | undefined,
		uploadIndex: number
	): Promise<void> {
		return new Promise((resolve, reject) => {
			const xhr = new XMLHttpRequest();
			xhr.upload.addEventListener('progress', (e) => {
				if (e.lengthComputable) {
					const progress = Math.round((e.loaded / e.total) * 100);
					uploads = uploads.map((upload, i) =>
						i === uploadIndex ? { ...upload, progress } : upload
					);
				}
			});
			xhr.addEventListener('load', () => {
				if (xhr.status >= 200 && xhr.status < 300) resolve();
				else reject(new Error(`Storage PUT failed (${xhr.status})`));
			});
			xhr.addEventListener('error', () => reject(new Error('Network error during storage PUT')));
			xhr.addEventListener('abort', () => reject(new Error('Storage PUT aborted')));
			xhr.open('PUT', uploadUrl);
			if (requiredHeaders) {
				for (const [k, v] of Object.entries(requiredHeaders)) {
					xhr.setRequestHeader(k, v);
				}
			}
			xhr.send(file);
		});
	}

	/**
	 * Direct-to-storage video upload (bypasses Cloudflare/nginx/SvelteKit body limits):
	 *   1. POST /api/videos/upload-init → { uploadUrl, key, … }
	 *   2. PUT file body directly to `uploadUrl`
	 *   3. POST /api/videos/upload-finalize → creates the video document
	 */
	async function uploadVideoFile(file: File, uploadIndex: number) {
		if (!albumId) return;
		try {
			const metadata = await extractVideoMetadata(file);

			const initRes = await fetch(uploadApiUrl('/api/videos/upload-init'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({
					albumId,
					originalFilename: file.name,
					mimeType: file.type || 'video/mp4',
					size: file.size
				})
			});
			const initBody = await initRes.json().catch(() => ({}));
			if (!initRes.ok) {
				setVideoError(
					uploadIndex,
					initBody?.message || initBody?.error || `Upload init failed (${initRes.status})`
				);
				return;
			}
			const { uploadUrl, key, requiredHeaders } = initBody as {
				uploadUrl: string;
				key: string;
				requiredHeaders?: Record<string, string>;
			};

			try {
				await putVideoToStorage(file, uploadUrl, requiredHeaders, uploadIndex);
			} catch (err) {
				const msg = err instanceof Error ? err.message : String(err);
				setVideoError(uploadIndex, msg);
				return;
			}

			const finalizeRes = await fetch(uploadApiUrl('/api/videos/upload-finalize'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({
					key,
					albumId,
					originalFilename: file.name,
					mimeType: file.type || 'video/mp4',
					size: file.size,
					duration: metadata.duration,
					width: metadata.width,
					height: metadata.height
				})
			});
			const finalizeBody = await finalizeRes.json().catch(() => ({}));
			if (!finalizeRes.ok) {
				setVideoError(
					uploadIndex,
					finalizeBody?.message || finalizeBody?.error || `Finalize failed (${finalizeRes.status})`
				);
				return;
			}
			uploads = uploads.map((upload, i) =>
				i === uploadIndex
					? {
							...upload,
							status: finalizeBody?.skipped ? 'skipped' : 'success',
							progress: 100,
							reason: finalizeBody?.reason,
							photoId: finalizeBody?._id
						}
					: upload
			);
			checkAllComplete();
		} catch (err) {
			logger.error(`[Video Upload] Exception for ${file.name}:`, err);
			const errorMessage = err instanceof Error ? err.message : String(err);
			setVideoError(uploadIndex, `Upload failed: ${errorMessage}`);
		}
	}

	/** SHA-256 of a File → lowercase hex. Uses Web Crypto (no polyfill needed). */
	async function sha256Hex(file: File): Promise<string> {
		const buf = await file.arrayBuffer();
		const digest = await crypto.subtle.digest('SHA-256', buf);
		return Array.from(new Uint8Array(digest))
			.map((b) => b.toString(16).padStart(2, '0'))
			.join('');
	}

	function putPhotoToStorage(
		file: File,
		uploadUrl: string,
		requiredHeaders: Record<string, string> | undefined,
		uploadIndex: number
	): Promise<void> {
		return new Promise((resolve, reject) => {
			const xhr = new XMLHttpRequest();
			xhr.upload.addEventListener('progress', (e) => {
				if (e.lengthComputable) {
					const progress = Math.round((e.loaded / e.total) * 100);
					uploads = uploads.map((upload, i) =>
						i === uploadIndex ? { ...upload, progress } : upload
					);
				}
			});
			xhr.addEventListener('load', () => {
				if (xhr.status >= 200 && xhr.status < 300) resolve();
				else reject(new Error(`Storage PUT failed (${xhr.status})`));
			});
			xhr.addEventListener('error', () => reject(new Error('Network error during storage PUT')));
			xhr.addEventListener('abort', () => reject(new Error('Storage PUT aborted')));
			xhr.open('PUT', uploadUrl);
			if (requiredHeaders) {
				for (const [k, v] of Object.entries(requiredHeaders)) {
					xhr.setRequestHeader(k, v);
				}
			}
			xhr.send(file);
		});
	}

	/**
	 * Try the direct-to-storage flow for a photo. Returns true if it fully handled
	 * the upload (success, skipped, or captured error). Returns false when the
	 * storage provider does not support presigned uploads and we should fall
	 * back to the buffered `/api/photos/upload` path.
	 *
	 * `replaceIfExists` currently forces the buffered path since finalize doesn't
	 * yet handle replacement.
	 */
	async function tryDirectPhotoUpload(file: File, uploadIndex: number): Promise<boolean> {
		if (!albumId) return false;
		if (replaceIfExists) return false; // buffered path handles replace
		try {
			const hash = await sha256Hex(file);
			const initRes = await fetch(uploadApiUrl('/api/photos/upload-init'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({
					albumId,
					originalFilename: file.name,
					mimeType: file.type || 'image/jpeg',
					size: file.size,
					hash
				})
			});
			const initBody = await initRes.json().catch(() => ({}));
			if (!initRes.ok) {
				uploads = uploads.map((u, i) =>
					i === uploadIndex
						? {
								...u,
								status: 'error',
								error: initBody?.message || initBody?.error || `Init failed (${initRes.status})`,
								progress: 100
							}
						: u
				);
				checkAllComplete();
				return true;
			}
			// Provider doesn't support presign → fall back to buffered.
			if (initBody?.supported === false) return false;
			// Server-side dedupe → mark skipped, no upload.
			if (initBody?.skipped === true) {
				uploads = uploads.map((u, i) =>
					i === uploadIndex
						? {
								...u,
								status: 'skipped',
								progress: 100,
								reason: initBody?.reason || 'Photo already exists'
							}
						: u
				);
				checkAllComplete();
				return true;
			}
			const { uploadUrl, key, requiredHeaders } = initBody as {
				uploadUrl?: string;
				key?: string;
				requiredHeaders?: Record<string, string>;
			};
			if (!uploadUrl || !key) return false;

			await putPhotoToStorage(file, uploadUrl, requiredHeaders, uploadIndex);

			const finalizeRes = await fetch(uploadApiUrl('/api/photos/upload-finalize'), {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({
					key,
					albumId,
					originalFilename: file.name,
					mimeType: file.type || 'image/jpeg',
					size: file.size
				})
			});
			const finalizeBody = await finalizeRes.json().catch(() => ({}));
			if (!finalizeRes.ok) {
				uploads = uploads.map((u, i) =>
					i === uploadIndex
						? {
								...u,
								status: 'error',
								error:
									finalizeBody?.message ||
									finalizeBody?.error ||
									`Finalize failed (${finalizeRes.status})`,
								progress: 100
							}
						: u
				);
				checkAllComplete();
				return true;
			}
			// Pending status means the browser upload succeeded and the backend worker
			// will finish the heavy work (EXIF, thumbnails, dimensions) asynchronously.
			const nextStatus: UploadProgress['status'] = finalizeBody?.skipped
				? 'skipped'
				: finalizeBody?.processingStatus === 'pending'
					? 'processing'
					: 'success';
			uploads = uploads.map((u, i) =>
				i === uploadIndex
					? {
							...u,
							status: nextStatus,
							progress: 100,
							reason: finalizeBody?.reason,
							photoId: finalizeBody?._id
						}
					: u
			);
			checkAllComplete();
			return true;
		} catch (err) {
			logger.warn(`[Direct Photo Upload] failed, falling back to buffered:`, err);
			return false;
		}
	}

	async function uploadFile(file: File, uploadIndex: number, attempt = 0) {
		if (!albumId) return;

		// Videos (MP4): delegate to the video endpoint; the photos endpoint rejects video/*.
		if (file.type.startsWith('video/') && attempt === 0) {
			await uploadVideoFile(file, uploadIndex);
			return;
		}

		// Photos: try direct-to-storage (bypass Cloudflare/nginx/SvelteKit body limits).
		// Falls back to the buffered path if the provider doesn't support presign.
		if (attempt === 0 && (await tryDirectPhotoUpload(file, uploadIndex))) {
			return;
		}

		const formData = new FormData();
		formData.append('file', file);
		formData.append('albumId', albumId);
		if (replaceIfExists) {
			formData.append('replaceIfExists', 'true');
		}

		try {
			const xhr = new XMLHttpRequest();
			let completionTimeout: ReturnType<typeof setTimeout> | null = $state(null);
			let hasCompleted = $state(false);

			// Track upload progress
			xhr.upload.addEventListener('progress', (event) => {
				if (event.lengthComputable) {
					const progress = Math.round((event.loaded / event.total) * 100);
					uploads = uploads.map((upload, index) =>
						index === uploadIndex ? { ...upload, progress } : upload
					);
					
					// If progress reaches 100%, set up a timeout fallback
					if (progress >= 100 && !hasCompleted) {
						// Mark timestamp when progress reached 100%
						uploads = uploads.map((upload, idx) =>
							idx === uploadIndex && !upload.progress100Timestamp
								? { ...upload, progress100Timestamp: Date.now() }
								: upload
						);
						
						// Clear any existing timeout
						if (completionTimeout) {
							clearTimeout(completionTimeout);
						}
						
						// Set a timeout to check if response hasn't arrived
						completionTimeout = setTimeout(() => {
							const currentUpload = uploads[uploadIndex];
							if (currentUpload && currentUpload.status === 'uploading') {
								logger.warn(`[Photo Upload] Timeout fallback for ${file.name} - checking XHR state:`, {
									readyState: xhr.readyState,
									status: xhr.status,
									statusText: xhr.statusText
								});
								
								// Check XHR readyState (4 = DONE)
								if (xhr.readyState === 4) {
									// Request is done, but we haven't received the load event
									// Try to process the response manually
									if (xhr.status >= 200 && xhr.status < 300) {
										try {
											const responseText = xhr.responseText || '';
											if (responseText) {
												const response = JSON.parse(responseText);
												if (response.success || response._id || response.photo?._id || !response.error) {
													uploads = uploads.map((upload, idx) =>
														idx === uploadIndex
															? {
																	...upload,
																	status: 'success',
																	progress: 100,
																	photoId: response._id || response.photo?._id
																}
															: upload
													);
													hasCompleted = true;
													checkAllComplete();
													return;
												}
											}
										} catch (e) {
											logger.error(`[Photo Upload] Timeout fallback parse error for ${file.name}:`, e);
										}
									}
									// If we can't parse or it's an error, mark as success anyway (upload completed)
									logger.warn(`[Photo Upload] Timeout fallback: marking ${file.name} as success (upload completed)`);
									uploads = uploads.map((upload, idx) =>
										idx === uploadIndex
											? { ...upload, status: 'success', progress: 100 }
											: upload
									);
									hasCompleted = true;
									checkAllComplete();
								} else {
									// Request not done yet, wait a bit more
									logger.debug(`[Photo Upload] ${file.name} still processing (readyState: ${xhr.readyState}), waiting...`);
								}
							}
						}, 5000); // 5 second timeout after 100% progress
					}
				}
			});

			// Handle upload completion
			xhr.addEventListener('load', () => {
				// Clear timeout if it exists
				if (completionTimeout) {
					clearTimeout(completionTimeout);
					completionTimeout = null;
				}
				
				// Prevent duplicate processing - but allow load event to always process (it's the primary handler)
				if (hasCompleted) {
					logger.debug(`[Photo Upload] Load event for ${file.name} already processed by readystatechange, but processing anyway to ensure completion`);
					// Don't return - process anyway to ensure status is set correctly
				}
				hasCompleted = true;
				
				if (xhr.status >= 200 && xhr.status < 300) {
					try {
						// Handle empty response
						if (!xhr.responseText || xhr.responseText.trim() === '') {
							logger.warn(`[Photo Upload] Empty response for ${file.name}, treating as success (status ${xhr.status})`);
							uploads = uploads.map((upload, index) =>
								index === uploadIndex
									? {
											...upload,
											status: 'success',
											progress: 100
										}
									: upload
							);
							checkAllComplete();
							return;
						}

						const response = JSON.parse(xhr.responseText);
						logger.debug(`[Photo Upload] Response for ${file.name}:`, {
							status: xhr.status,
							hasSuccess: !!response.success,
							hasId: !!response._id,
							hasSkipped: !!response.skipped,
							responseKeys: Object.keys(response)
						});

						// Check if photo was skipped (duplicate)
						if (response.skipped) {
							logger.debug(`[Photo Upload] Marking ${file.name} as skipped`);
							const updatedUploads = uploads.map((upload, index) =>
								index === uploadIndex
									? {
											...upload,
											status: 'skipped' as const,
											progress: 100,
											reason: response.reason || response.message || 'Photo already exists'
										}
									: upload
							);
							uploads = updatedUploads;
							logger.debug(`[Photo Upload] Status updated. Upload ${uploadIndex} status:`, updatedUploads[uploadIndex]?.status);
							checkAllComplete();
						} else if (response.success || response._id || response.photo?._id) {
							// Success: response has success flag, _id at root, or _id nested in photo
							logger.debug(`[Photo Upload] Marking ${file.name} as success`);
							const updatedUploads = uploads.map((upload, index) =>
								index === uploadIndex
									? {
											...upload,
											status: 'success' as const,
											progress: 100,
											photoId: response._id || response.photo?._id || response.id
										}
									: upload
							);
							uploads = updatedUploads;
							logger.debug(`[Photo Upload] Status updated. Upload ${uploadIndex} status:`, updatedUploads[uploadIndex]?.status);
							checkAllComplete();
						} else {
							// If we got a 2xx response but no clear success indicator, check if it's an error
							const errorMsg = response.error || response.message || 'Upload completed but response format unexpected';
							logger.warn(`[Photo Upload] Unexpected response format for ${file.name}:`, response);
							
							// If there's an explicit error, mark as error; otherwise treat as success (2xx = success)
							if (response.error) {
								uploads = uploads.map((upload, index) =>
									index === uploadIndex
										? { ...upload, status: 'error', error: errorMsg, progress: 100 }
										: upload
								);
							} else {
								// 2xx status without error - treat as success
								logger.debug(`[Photo Upload] Treating 2xx response as success for ${file.name}`);
								uploads = uploads.map((upload, index) =>
									index === uploadIndex
										? {
												...upload,
												status: 'success',
												progress: 100
											}
										: upload
								);
							}
						}
					} catch (parseError) {
						logger.error(`[Photo Upload] Failed to parse response for ${file.name}:`, {
							error: parseError,
							status: xhr.status,
							responseText: xhr.responseText?.substring(0, 200)
						});
						// If we got a 2xx status but can't parse, treat as success (upload likely completed)
						if (xhr.status >= 200 && xhr.status < 300) {
							logger.warn(`[Photo Upload] 2xx status with unparseable response for ${file.name}, treating as success`);
							uploads = uploads.map((upload, index) =>
								index === uploadIndex
									? { ...upload, status: 'success', progress: 100 }
									: upload
							);
						} else {
							uploads = uploads.map((upload, index) =>
								index === uploadIndex
									? { ...upload, status: 'error', error: 'Invalid server response', progress: 100 }
									: upload
							);
						}
					}
				} else {
					const responseText = xhr.responseText || '';
					const errorMsg = formatUploadHttpError(xhr.status, responseText, xhr.statusText);

					logger.error(`[Photo Upload] Upload failed for ${file.name}:`, {
						status: xhr.status,
						statusText: xhr.statusText,
						responseText: responseText.substring(0, 500),
						url: xhr.responseURL || '/api/photos/upload'
					});

					if (scheduleBufferedUploadRetry(file, uploadIndex, attempt, xhr.status, responseText)) {
						checkAllComplete();
						return;
					}

					uploads = uploads.map((upload, index) =>
						index === uploadIndex ? { ...upload, status: 'error', error: errorMsg } : upload
					);
				}
				checkAllComplete();
			});

			// Handle upload error (network errors, CORS, etc.)
			xhr.addEventListener('error', (event) => {
				// Clear timeout if it exists
				if (completionTimeout) {
					clearTimeout(completionTimeout);
					completionTimeout = null;
				}
				hasCompleted = true;
				
				logger.error(`[Photo Upload] Network error for ${file.name}:`, {
					event: event,
					readyState: xhr.readyState,
					status: xhr.status,
					statusText: xhr.statusText,
					url: xhr.responseURL || '/api/photos/upload'
				});
				if (scheduleBufferedUploadRetry(file, uploadIndex, attempt, xhr.status, '')) {
					checkAllComplete();
					return;
				}
				uploads = uploads.map((upload, index) =>
					index === uploadIndex
						? {
								...upload,
								status: 'error',
								error: 'Network error while uploading (connection dropped). Try again or upload in smaller batches.',
								progress: 100
							}
						: upload
				);
				checkAllComplete();
			});

			// Handle upload abort
			xhr.addEventListener('abort', () => {
				// Clear timeout if it exists
				if (completionTimeout) {
					clearTimeout(completionTimeout);
					completionTimeout = null;
				}
				hasCompleted = true;
				
				logger.warn(`[Photo Upload] Upload aborted for ${file.name}`);
				uploads = uploads.map((upload, index) =>
					index === uploadIndex ? { ...upload, status: 'error', error: 'Upload cancelled', progress: 100 } : upload
				);
				checkAllComplete();
			});

			// Backup: Handle readystatechange as fallback (in case load event doesn't fire)
			// Note: This should only run if load event doesn't fire within a reasonable time
			let readystatechangeProcessed = $state(false);
			xhr.addEventListener('readystatechange', () => {
				if (xhr.readyState === 4 && !hasCompleted && !readystatechangeProcessed) {
					// Wait a bit to see if load event fires first
					setTimeout(() => {
						if (!hasCompleted && !readystatechangeProcessed) {
							readystatechangeProcessed = true;
							// Request is complete, but load event hasn't fired
							logger.warn(`[Photo Upload] readystatechange fallback for ${file.name} (status: ${xhr.status})`);
							
							// Clear timeout
							if (completionTimeout) {
								clearTimeout(completionTimeout);
								completionTimeout = null;
							}
							
							hasCompleted = true;
							if (xhr.status >= 200 && xhr.status < 300) {
								try {
									const responseText = xhr.responseText || '';
									if (responseText) {
										const response = JSON.parse(responseText);
										if (response.skipped) {
											logger.debug(`[Photo Upload] readystatechange: Marking ${file.name} as skipped`);
											uploads = uploads.map((upload, idx) =>
												idx === uploadIndex
													? {
															...upload,
															status: 'skipped',
															progress: 100,
															reason: response.reason || response.message || 'Photo already exists'
														}
													: upload
											);
											checkAllComplete();
										} else if (response.success || response._id || response.photo?._id || !response.error) {
											logger.debug(`[Photo Upload] readystatechange: Marking ${file.name} as success`);
											uploads = uploads.map((upload, idx) =>
												idx === uploadIndex
													? {
															...upload,
															status: 'success',
															progress: 100,
															photoId: response._id || response.photo?._id
														}
													: upload
											);
											checkAllComplete();
										} else {
											uploads = uploads.map((upload, idx) =>
												idx === uploadIndex
													? { ...upload, status: 'error', error: response.error || 'Upload failed', progress: 100 }
													: upload
											);
										}
									} else {
										// Empty response but 2xx status - treat as success
										uploads = uploads.map((upload, idx) =>
											idx === uploadIndex
												? { ...upload, status: 'success', progress: 100 }
												: upload
										);
									}
								} catch (e) {
									// Parse error but 2xx status - treat as success
									logger.warn(`[Photo Upload] readystatechange fallback: parse error for ${file.name}, treating as success`);
									uploads = uploads.map((upload, idx) =>
										idx === uploadIndex
											? { ...upload, status: 'success', progress: 100 }
											: upload
									);
								}
							} else {
								// Non-2xx status
								uploads = uploads.map((upload, idx) =>
									idx === uploadIndex
										? { ...upload, status: 'error', error: `Upload failed (${xhr.status})`, progress: 100 }
										: upload
								);
							}
							checkAllComplete();
						}
					}, 200); // Wait 200ms to let load event fire first if it's going to
				}
			});

			xhr.open('POST', uploadApiUrl('/api/photos/upload'));
			// Required when PUBLIC_UPLOAD_ORIGIN is a sibling host (cookies are cross-origin).
			xhr.withCredentials = true;
			logger.debug(`[Photo Upload] Starting upload for ${file.name} (${(file.size / 1024 / 1024).toFixed(2)} MB) to album ${albumId}`);
			xhr.send(formData);
		} catch (error) {
			logger.error(`[Photo Upload] Exception during upload setup for ${file.name}:`, error);
			const errorMessage = error instanceof Error ? error.message : String(error);
			uploads = uploads.map((upload, index) =>
				index === uploadIndex ? { ...upload, status: 'error', error: `Upload failed: ${errorMessage}` } : upload
			);
			checkAllComplete();
		}
	}

	function checkAllComplete() {
		logger.debug(`[Photo Upload] checkAllComplete called. Uploads:`, uploads.map(u => ({ name: u.file.name, status: u.status, progress: u.progress })));
		
		// Check for stuck uploads (100% progress but still 'uploading' status for > 10 seconds)
		const now = Date.now();
		let hasStuckUploads = false;
		uploads = uploads.map((upload) => {
			if (upload.status === 'uploading' && upload.progress >= 100 && upload.progress100Timestamp) {
				const stuckDuration = now - upload.progress100Timestamp;
				if (stuckDuration > 10000) { // 10 seconds
					logger.warn(`[Photo Upload] Detected stuck upload: ${upload.file.name} (stuck for ${stuckDuration}ms), marking as success`);
					hasStuckUploads = true;
					return { ...upload, status: 'success' as const };
				}
			}
			return upload;
		});
		
		// 'processing' means the browser upload finished; the backend worker is still
		// doing EXIF/thumbnails, which is fine — we don't wait for it.
		const allComplete = uploads.length > 0 && uploads.every((upload) => upload.status !== 'uploading');
		const allCompleteReactive = uploads.length > 0 && uploads.every((upload) => upload.status !== 'uploading');
		logger.debug(`[Photo Upload] checkAllComplete: allComplete=${allComplete}, uploads.length=${uploads.length}, allCompleteReactive=${allCompleteReactive}`);
		logger.debug(`[Photo Upload] Upload statuses:`, uploads.map(u => ({ name: u.file.name, status: u.status })));
		
		if (allComplete) {
			logger.debug(`[Photo Upload] All uploads complete! Setting isUploading=false and generating report`);
			isUploading = false;
			generateFileUploadReport();
			logger.debug(`[Photo Upload] After generateFileUploadReport: fileUploadReport=`, fileUploadReport);
			logger.debug(`[Photo Upload] allUploadsComplete reactive value:`, allUploadsComplete);
			// If we're in folder mode and uploading, generate folder report too
			if (uploadMode === 'folder' && isUploadingFolder) {
				handleFolderUploadComplete();
			}
		} else if (hasStuckUploads) {
			// If we fixed stuck uploads, check again
			setTimeout(() => checkAllComplete(), 100);
		}
	}

	function generateFileUploadReport() {
		logger.debug(`[Photo Upload] generateFileUploadReport called. uploads.length=${uploads.length}`);
		if (uploads.length === 0) {
			fileUploadReport = null;
			logger.debug(`[Photo Upload] No uploads, setting report to null`);
			return;
		}

		// 'processing' counts as successful from the browser's perspective — the file
		// landed and the backend worker will finish EXIF/thumbnails asynchronously.
		const successes = uploads.filter((u) => u.status === 'success' || u.status === 'processing');
		const skipped = uploads.filter((u) => u.status === 'skipped');
		const failures = uploads.filter((u) => u.status === 'error');

		logger.debug(`[Photo Upload] Report stats: successes=${successes.length}, skipped=${skipped.length}, failures=${failures.length}`);

		fileUploadReport = {
			total: uploads.length,
			successful: successes.length,
			skipped: skipped.length,
			failed: failures.length,
			successes: successes.map((u) => ({
				filename: u.file.name,
				photoId: u.photoId,
				message: u.status === 'processing' ? 'Uploaded; processing…' : 'Uploaded successfully'
			})),
			skippedItems: skipped.map((u) => ({
				filename: u.file.name,
				reason: u.reason || 'Photo already exists'
			})),
			failures: failures.map((u) => ({
				filename: u.file.name,
				error: u.error || 'Upload failed'
			}))
		};
		logger.debug(`[Photo Upload] Report generated:`, fileUploadReport);
		if (!(uploadMode === 'folder' && isUploadingFolder)) {
			toastUploadBatchSummary(fileUploadReport);
		}
	}

	function handleDragOver(e: DragEvent) {
		e.preventDefault();
		e.stopPropagation();
		isDragActive = true;
	}

	function handleDragLeave(e: DragEvent) {
		e.preventDefault();
		e.stopPropagation();
		isDragActive = false;
	}

	function handleDrop(e: DragEvent) {
		e.preventDefault();
		e.stopPropagation();
		isDragActive = false;

		const files = e.dataTransfer?.files;
		if (files) {
			handleFilesSelected(files);
		}
	}

	function handleFinish() {
		if (returnTo) {
			goto(returnTo);
		} else if (albumId) {
			// Owner: go to owner album; admin: go to admin album
			goto(`/admin/albums/${albumId}`);
		} else {
			goto('/admin/albums');
		}
	}

	const allUploadsComplete = $derived(uploads.length > 0 && uploads.every((upload) => upload.status !== 'uploading'));
	const hasErrors = $derived(uploads.some((upload) => upload.status === 'error'));

	function handleFolderSelected(files: FileList | null) {
		if (!files || files.length === 0) {
			selectedFolderName = '';
			return;
		}
		
		// Get folder name from the first file's path
		if (files.length > 0) {
			const firstFile = files[0];
			// Extract folder name from webkitRelativePath (e.g., "folder/file.jpg" -> "folder")
			const webkitPath = (firstFile as any).webkitRelativePath || '';
			const pathParts = webkitPath.split('/');
			selectedFolderName = pathParts.length > 1 ? pathParts[0] : 'Selected Folder';
		}
		
		if (!albumId) {
			showError('No Album Selected', 'Please select an album first before uploading photos from a folder.');
			return;
		}

		// Filter to image and MP4 video files (MP4s are routed to the videos endpoint in uploadFile).
		const imageFiles = Array.from(files).filter(file => {
			const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/gif', 'image/bmp', 'image/webp', 'image/tiff', 'video/mp4'];
			const ext = file.name.toLowerCase().split('.').pop();
			const validExts = ['jpg', 'jpeg', 'png', 'gif', 'bmp', 'webp', 'tiff', 'tif', 'mp4'];
			return validTypes.includes(file.type) || (ext && validExts.includes(ext));
		});

		if (imageFiles.length === 0) {
			showError('No Media Files Found', 'The selected folder does not contain any valid photos or MP4 videos.');
			return;
		}

		folderError = null;
		folderUploadReport = null;
		isUploadingFolder = true;

		// Create upload progress entries for all files
		const newUploads: UploadProgress[] = imageFiles.map((file) => ({
			file,
			progress: 0,
			status: 'uploading' as const
		}));

		const baseIndex = uploads.length;
		uploads = [...uploads, ...newUploads];
		isUploading = true;
		error = null;
		fileUploadReport = null;

		// Same concurrency-limited queue as file drop path (see runWithConcurrencyLimit).
		const tasks = imageFiles.map((file, index) => () => uploadFile(file, baseIndex + index));
		void runWithConcurrencyLimit(tasks, MAX_CONCURRENT_UPLOADS);
	}

	function handleFolderUploadComplete() {
		isUploadingFolder = false;
		// Generate folder upload report from the uploads
		if (uploads.length > 0) {
		const folderUploads = uploads.filter(u => {
			// Check if this upload is from the folder (has webkitRelativePath)
			const webkitPath = (u.file as any).webkitRelativePath || '';
			return webkitPath && webkitPath.includes(selectedFolderName);
		});

			if (folderUploads.length > 0) {
				const successes = folderUploads.filter((u) => u.status === 'success');
				const skipped = folderUploads.filter((u) => u.status === 'skipped');
				const failures = folderUploads.filter((u) => u.status === 'error');

				folderUploadReport = {
					total: folderUploads.length,
					successful: successes.length,
					skipped: skipped.length,
					failed: failures.length,
					successes: successes.map((u) => ({
						filename: u.file.name,
						photoId: u.photoId,
						message: 'Uploaded successfully'
					})),
					skippedItems: skipped.map((u) => ({
						filename: u.file.name,
						reason: u.reason || 'Photo already exists'
					})),
					failures: failures.map((u) => ({
						filename: u.file.name,
						error: u.error || 'Upload failed'
					}))
				};
				toastUploadBatchSummary(folderUploadReport);
			}
		}
	}
</script>

<svelte:head>
	<title>{albumName ? `Upload Media - ${albumName}` : 'Upload Media'} - Admin</title>
</svelte:head>

<div class="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
		<!-- Header -->
		<div class="flex items-center justify-between mb-8">
			<div>
				<h1 class="text-3xl font-bold text-(--color-surface-950-50)">
					Upload Media
					{#if albumName}
						<span class="text-2xl font-semibold text-(--color-surface-800-200)"> - {albumName}</span>
					{/if}
				</h1>
				{#if albumName}
					<p class="mt-2 text-(--color-surface-600-400)">
						Uploading to album: <span class="font-medium">{albumName}</span>
					</p>
				{:else if albumId}
					<p class="mt-2 text-sm text-(--color-surface-600-400)">Loading album information...</p>
				{/if}
			</div>
			<div class="flex space-x-3">
				<button
					type="button"
					onclick={() => {
						if (returnTo) goto(returnTo);
						else if (albumId) goto(`/admin/albums/${albumId}`);
						else goto('/admin/albums');
					}}
					class="{adminBtnSecondary} {adminRingPrimary}"
				>
					{albumId ? 'Back to Album' : 'Back to Photos'}
				</button>
			</div>
		</div>

		{#if isUploading && uploads.length > 0}
			<div
				class="mb-6 rounded-lg border border-[color-mix(in_oklab,var(--color-primary-500)_22%,transparent)] bg-[color-mix(in_oklab,var(--color-primary-500)_12%,transparent)] p-4"
				role="status"
				aria-live="polite"
			>
				<div class="flex items-center gap-3">
					<svg
						class="h-6 w-6 shrink-0 animate-spin text-(--color-primary-600)"
						fill="none"
						stroke="currentColor"
						viewBox="0 0 24 24"
					>
						<path
							stroke-linecap="round"
							stroke-linejoin="round"
							stroke-width="2"
							d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
						/>
					</svg>
					<div class="min-w-0 flex-1">
						<p class="text-sm font-medium text-(--color-surface-950-50)">
							Upload in progress — {uploads.filter((u) => u.status === 'success' || u.status === 'skipped' || u.status === 'error' || u.status === 'processing').length} of {uploads.length} complete
						</p>
						<p class="text-xs text-(--color-surface-600-400)">Please keep this page open until uploads finish.</p>
					</div>
				</div>
			</div>
		{/if}

		<!-- Upload Mode Tabs -->
		<div class="mb-6 card preset-outlined-surface-200-800 bg-surface-50-950 p-1">
			<div class="flex flex-col gap-1 sm:flex-row">
				<button
					type="button"
					onclick={() => (uploadMode = 'files')}
					class="flex-1 rounded-md px-4 py-2 text-sm font-medium transition-colors {uploadMode === 'files'
						? `${adminBtnPrimarySm} ${adminRingPrimary}`
						: `${adminBtnSecondary} ${adminRingPrimary}`}"
				>
					Upload Files
				</button>
				<button
					type="button"
					onclick={() => (uploadMode = 'folder')}
					class="flex-1 rounded-md px-4 py-2 text-sm font-medium transition-colors {uploadMode === 'folder'
						? `${adminBtnPrimarySm} ${adminRingPrimary}`
						: `${adminBtnSecondary} ${adminRingPrimary}`}"
				>
					Upload from Folder
				</button>
				<button
					type="button"
					onclick={() => (uploadMode = 'drive')}
					class="flex-1 rounded-md px-4 py-2 text-sm font-medium transition-colors {uploadMode === 'drive'
						? `${adminBtnPrimarySm} ${adminRingPrimary}`
						: `${adminBtnSecondary} ${adminRingPrimary}`}"
				>
					Import from Drive
				</button>
			</div>
		</div>

		<!-- Replace Existing Files Option -->
		<div class="mb-6 card preset-outlined-surface-200-800 bg-surface-50-950 p-4">
			<label class="flex items-center space-x-3 cursor-pointer">
				<input
					type="checkbox"
					bind:checked={replaceIfExists}
					class="w-4 h-4 text-(--color-primary-600) border-surface-300-700 rounded focus:ring-(--color-primary-500)"
				/>
				<div>
					<span class="text-sm font-medium text-(--color-surface-950-50)">Replace existing files</span>
					<p class="text-xs text-(--color-surface-600-400) mt-1">
						Same album + same file name: a new export overwrites the existing photo. Identical bytes are skipped.
					</p>
				</div>
			</label>
		</div>

		<!-- Folder Upload Section -->
		{#if uploadMode === 'folder'}
			<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-8 mb-8">
				<h2 class="text-xl font-semibold text-(--color-surface-950-50) mb-4">Upload from Local Folder</h2>
				<p class="text-sm text-(--color-surface-600-400) mb-6">
					Select a folder from your computer containing photos and videos to upload. The system will automatically detect duplicates and skip them.
				</p>

				<div class="space-y-4">
					<div>
						<label for="folderInput" class="block text-sm font-medium text-(--color-surface-800-200) mb-2">
							Select Folder
						</label>
						<input
							bind:this={folderInput}
							id="folderInput"
							type="file"
							multiple
							accept="image/*,video/mp4"
							class="hidden"
							use:setWebkitDirectory
							onchange={(e) => handleFolderSelected((e.currentTarget as HTMLInputElement).files)}
						/>
						<button
							type="button"
							onclick={() => folderInput?.click()}
							disabled={isUploadingFolder || !albumId}
							class="{adminBtnPrimarySm} {adminRingPrimary} w-full flex items-center justify-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed"
						>
							<svg class="w-5 h-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z" />
							</svg>
							{selectedFolderName ? `Selected: ${selectedFolderName}` : 'Choose Folder'}
						</button>
						{#if selectedFolderName}
							<p class="mt-2 text-sm text-(--color-surface-600-400)">
								Folder: <span class="font-medium">{selectedFolderName}</span>
							</p>
						{/if}
						<p class="mt-2 text-xs text-(--color-surface-600-400)">
							Click the button above to select a folder from your computer. All images in the folder will be uploaded.
						</p>
					</div>

				</div>

				<!-- Upload Progress (shown during upload) -->
				{#if isUploadingFolder && uploads.length > 0 && isUploading}
					{@const folderUploads = uploads.filter(u => {
						const webkitPath = (u.file as any).webkitRelativePath || '';
						return webkitPath && webkitPath.includes(selectedFolderName);
					})}
					{@const totalFiles = folderUploads.length}
					{@const completedFiles = folderUploads.filter(u => u.status === 'success' || u.status === 'skipped' || u.status === 'error' || u.status === 'processing').length}
					{@const uploadingFiles = folderUploads.filter(u => u.status === 'uploading').length}
					{@const overallProgress = totalFiles > 0 ? Math.round((completedFiles / totalFiles) * 100) : 0}
					{@const currentFileIndex = completedFiles + 1}
					
					<div class="mt-8 border-t border-surface-200-800 pt-6">
						<h3 class="text-lg font-semibold text-(--color-surface-950-50) mb-4">Upload Progress</h3>
						<div class="bg-[color-mix(in_oklab,var(--color-primary-500)_14%,transparent)] border border-[color-mix(in_oklab,var(--color-primary-500)_18%,transparent)] rounded-lg p-6">
							<div class="flex items-center justify-between mb-4">
								<div class="flex items-center gap-3">
									<svg class="w-6 h-6 text-(--color-primary-600) animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
										<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
									</svg>
									<div>
										<p class="text-sm font-medium text-(--color-surface-950-50)">
											{#if uploadingFiles > 0}
												Uploading {currentFileIndex} of {totalFiles} photos
											{:else}
												Processing {completedFiles} of {totalFiles} photos
											{/if}
										</p>
										<p class="text-sm text-(--color-surface-600-400) mt-1">
											Uploaded {completedFiles} of {totalFiles} photos ({overallProgress}%)
										</p>
									</div>
								</div>
								<div class="text-right">
									<span class="text-2xl font-bold text-(--color-primary-600)">{overallProgress}%</span>
								</div>
							</div>
							<div class="w-full bg-(--color-surface-200-800) rounded-full h-3">
								<div
									class="h-3 rounded-full bg-(--color-primary-600) transition-all duration-300"
									style="width: {overallProgress}%"
								></div>
							</div>
						</div>
					</div>
				{/if}

				<!-- Upload Report -->
				{#if folderUploadReport}
					<div class="mt-8 border-t border-surface-200-800 pt-6">
						<h3 class="text-lg font-semibold text-(--color-surface-950-50) mb-4">Upload Report</h3>
						
						<!-- Summary -->
						<div class="grid grid-cols-4 gap-4 mb-6">
							<div class="rounded-lg border border-surface-200-800 bg-(--color-surface-50-950) p-4">
								<div class="text-2xl font-bold text-(--color-surface-950-50)">{folderUploadReport.total}</div>
								<div class="text-sm text-(--color-surface-600-400)">Total Files</div>
							</div>
							<div
								class="rounded-lg border border-surface-200-800 bg-[color-mix(in_oklab,var(--color-primary-500)_10%,transparent)] p-4 dark:bg-[color-mix(in_oklab,var(--color-primary-500)_16%,transparent)]"
							>
								<div class="text-2xl font-bold text-(--color-primary-700) dark:text-(--color-primary-300)">
									{folderUploadReport.successful}
								</div>
								<div class="text-sm text-(--color-surface-600-400)">Successful</div>
							</div>
							<div
								class="rounded-lg border border-surface-200-800 bg-[color-mix(in_oklab,var(--color-warning-500)_12%,transparent)] p-4 dark:bg-[color-mix(in_oklab,var(--color-warning-500)_18%,transparent)]"
							>
								<div class="text-2xl font-bold text-amber-800 dark:text-amber-200">{folderUploadReport.skipped}</div>
								<div class="text-sm text-(--color-surface-600-400)">Skipped</div>
							</div>
							<div
								class="rounded-lg border border-red-300/80 bg-[color-mix(in_oklab,var(--color-error-500)_10%,transparent)] p-4 dark:border-red-800/60 dark:bg-[color-mix(in_oklab,var(--color-error-500)_16%,transparent)]"
							>
								<div class="text-2xl font-bold text-red-700 dark:text-red-300">{folderUploadReport.failed}</div>
								<div class="text-sm text-(--color-surface-600-400)">Failed</div>
							</div>
						</div>

						<!-- Successful Uploads -->
						{#if folderUploadReport.successes.length > 0}
							<div class="mb-6">
								<h4 class="mb-2 text-sm font-semibold text-(--color-surface-800-200)">
									✓ Successful ({folderUploadReport.successes.length})
								</h4>
								<div
									class="max-h-48 overflow-y-auto rounded-md border border-surface-200-800 bg-[color-mix(in_oklab,var(--color-surface-950)_4%,transparent)] p-4 dark:bg-[color-mix(in_oklab,var(--color-surface-50)_5%,transparent)]"
								>
									<ul class="space-y-1">
										{#each folderUploadReport.successes as item}
											<li class="text-sm text-(--color-surface-800-200)">
												{item.filename}
												{#if item.photoId}
													<span class="text-(--color-surface-600-400)"> (ID: {item.photoId.substring(0, 8)}...)</span>
												{/if}
											</li>
										{/each}
									</ul>
								</div>
							</div>
						{/if}

						<!-- Skipped Files -->
						{#if folderUploadReport.skippedItems.length > 0}
							<div class="mb-6">
								<h4 class="mb-2 text-sm font-semibold text-(--color-surface-800-200)">
									⊘ Skipped ({folderUploadReport.skippedItems.length})
								</h4>
								<div
									class="max-h-48 overflow-y-auto rounded-md border border-surface-200-800 bg-[color-mix(in_oklab,var(--color-warning-500)_10%,transparent)] p-4 dark:bg-[color-mix(in_oklab,var(--color-warning-500)_14%,transparent)]"
								>
									<ul class="space-y-1">
										{#each folderUploadReport.skippedItems as item}
											<li class="text-sm text-(--color-surface-800-200)">
												{item.filename}
												<span class="text-(--color-surface-600-400)"> - {item.reason}</span>
											</li>
										{/each}
									</ul>
								</div>
							</div>
						{/if}

						<!-- Failed Uploads -->
						{#if folderUploadReport.failures.length > 0}
							<div class="mb-6">
								<h4 class="mb-2 text-sm font-semibold text-(--color-surface-800-200)">
									✗ Failed ({folderUploadReport.failures.length})
								</h4>
								<div
									class="max-h-48 overflow-y-auto rounded-md border border-red-300/70 bg-[color-mix(in_oklab,var(--color-error-500)_8%,transparent)] p-4 dark:border-red-800/60 dark:bg-[color-mix(in_oklab,var(--color-error-500)_14%,transparent)]"
								>
									<ul class="space-y-1">
										{#each folderUploadReport.failures as item}
											<li class="text-sm text-red-900 dark:text-red-100">
												{item.filename}
												<span class="text-red-700 dark:text-red-300"> - {item.error}</span>
											</li>
										{/each}
									</ul>
								</div>
							</div>
						{/if}
					</div>
				{/if}
			</div>
		{/if}

		{#if uploadMode === 'drive'}
			<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-8 mb-8">
				<h2 class="text-xl font-semibold text-(--color-surface-950-50) mb-4">Import from Drive</h2>
				<p class="text-sm text-(--color-surface-600-400) mb-6">
					Put this album’s photos in a folder inside the Google Drive folder from Admin → Storage.
					The path is inside that folder, for example <span class="font-medium">2024/italy</span>.
					Leave out the Admin → Storage folder’s own name.
					Leave the path empty to use this album’s Drive folder
					{#if albumStoragePath}
						(<span class="font-medium">{albumStoragePath}</span>)
					{/if}.
					Import reads each photo in the folder and adds it to this album the same way an upload does: duplicate check, thumbnails, EXIF, and a database record.
					The original file stays in that Drive folder. Photos in subfolders are not included.
					If that folder also contains <span class="font-medium">locations.json</span>, each photo is matched by filename.
					A place that is not already in Locations is added, with its coordinates, and the photo’s location is set to it.
					The landmark is saved as the photo description when the photo does not already have one.
				</p>
				<div class="space-y-4">
					<div>
						<label for="driveFolderPath" class="block text-sm font-medium text-(--color-surface-800-200) mb-2">
							Folder path
						</label>
						<input
							id="driveFolderPath"
							type="text"
							bind:value={importFolderPath}
							disabled={isImporting || !albumId}
							placeholder={albumStoragePath || '2024/italy'}
							oninput={() => (importFolderHint = null)}
							class="w-full rounded-md border border-surface-300-700 bg-surface-50-950 px-3 py-2 text-sm text-(--color-surface-950-50) disabled:opacity-50"
						/>
						{#if importFolderHint === 'import'}
							<p class="mt-2 text-xs text-(--color-surface-600-400)">
								This is the folder used the last time this album was imported.
							</p>
						{:else if importFolderHint === 'album'}
							<p class="mt-2 text-xs text-(--color-surface-600-400)">
								This is the album’s folder on Drive.
							</p>
						{:else if albumStoragePath}
							<p class="mt-2 text-xs text-(--color-surface-600-400)">
								Leave empty to import from the album’s Drive folder ({albumStoragePath}).
							</p>
						{/if}
					</div>
					<button
						type="button"
						onclick={() => void startDriveImport()}
						disabled={isImporting || !albumId || !(importFolderPath.trim() || albumStoragePath)}
						class="{adminBtnPrimarySm} {adminRingPrimary} disabled:opacity-50 disabled:cursor-not-allowed"
					>
						{isImporting ? 'Importing…' : 'Import photos'}
					</button>
					{#if !albumId}
						<p class="text-sm text-(--color-surface-600-400)">Open this page from an album before importing.</p>
					{/if}
				</div>

				{#if importError}
					<p class="mt-4 text-sm text-red-700 dark:text-red-300" role="alert">{importError}</p>
				{/if}

				{#if importJob && (isImporting || importJob.status === 'running')}
					{@const totalFiles = importJob.total}
					{@const completedFiles = importJob.progress}
					{@const overallProgress = totalFiles > 0 ? Math.round((completedFiles / totalFiles) * 100) : 0}
					<div class="mt-8 border-t border-surface-200-800 pt-6">
						<h3 class="text-lg font-semibold text-(--color-surface-950-50) mb-4">Import progress</h3>
						<div class="bg-[color-mix(in_oklab,var(--color-primary-500)_14%,transparent)] border border-[color-mix(in_oklab,var(--color-primary-500)_18%,transparent)] rounded-lg p-6">
							<p class="text-sm font-medium text-(--color-surface-950-50)">
								{#if totalFiles === 0}
									Reading the Drive folder…
								{:else if importJob.current}
									Importing {importJob.current} ({completedFiles} of {totalFiles})
								{:else}
									Imported {completedFiles} of {totalFiles} photos
								{/if}
							</p>
							<p class="mt-1 text-xs text-(--color-surface-600-400)">Keep this page open until the import finishes.</p>
							{#if totalFiles > 0}
								<div class="mt-4 w-full bg-(--color-surface-200-800) rounded-full h-3">
									<div
										class="h-3 rounded-full bg-(--color-primary-600) transition-all duration-300"
										style="width: {overallProgress}%"
									></div>
								</div>
							{/if}
						</div>
					</div>
				{/if}

				{#if importJob && importJob.status !== 'running'}
					<div class="mt-8 border-t border-surface-200-800 pt-6">
						{#if importJob.status === 'completed' && importJob.total === 0}
							<p class="text-sm text-(--color-surface-600-400)">That folder has no photos to import.</p>
						{:else}
							<div class="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
								<div>
									<div class="text-sm text-(--color-surface-600-400)">Total</div>
									<div class="text-2xl font-bold text-(--color-surface-950-50)">{importJob.report.total}</div>
								</div>
								<div>
									<div class="text-sm text-(--color-surface-600-400)">Imported</div>
									<div class="text-2xl font-bold text-(--color-surface-950-50)">{importJob.report.successful}</div>
								</div>
								<div>
									<div class="text-sm text-(--color-surface-600-400)">Skipped</div>
									<div class="text-2xl font-bold text-amber-800 dark:text-amber-200">{importJob.report.skipped}</div>
								</div>
								<div>
									<div class="text-sm text-(--color-surface-600-400)">Failed</div>
									<div class="text-2xl font-bold text-red-700 dark:text-red-300">{importJob.report.failed}</div>
								</div>
							</div>
							{#if importJob.report.skippedItems.length > 0}
								<div class="mb-4">
									<h4 class="text-sm font-semibold text-amber-800 dark:text-amber-200 mb-2">Skipped ({importJob.report.skippedItems.length})</h4>
									<ul class="max-h-48 overflow-y-auto space-y-1 text-sm">
										{#each importJob.report.skippedItems as item}
											<li>{item.filename} <span class="text-(--color-surface-600-400)">— {item.reason}</span></li>
										{/each}
									</ul>
								</div>
							{/if}
							{#if importJob.report.failures.length > 0}
								<div class="mb-4">
									<h4 class="text-sm font-semibold text-red-700 dark:text-red-300 mb-2">Failed ({importJob.report.failures.length})</h4>
									<ul class="max-h-48 overflow-y-auto space-y-1 text-sm">
										{#each importJob.report.failures as item}
											<li>{item.filename} <span class="text-red-700 dark:text-red-300">— {item.error}</span></li>
										{/each}
									</ul>
								</div>
							{/if}
						{/if}
						<div class="mt-6 flex justify-end">
							<button type="button" onclick={handleFinish} class="{adminBtnPrimarySm} {adminRingPrimary}">
								{albumId ? 'Go to Album' : 'Go to Photos'}
							</button>
						</div>
					</div>
				{/if}
				{#if importJob?.locationSummary?.fileFound}
					<p class="mt-4 text-sm text-(--color-surface-600-400)" role="status">
						{#if importJob.locationSummary.error}
							locations.json could not be read: {importJob.locationSummary.error}
						{:else}
							Locations: {importJob.locationSummary.assigned} photos updated, {importJob.locationSummary.created} new places.
							{#if importJob.locationSummary.unmatched > 0}
								{importJob.locationSummary.unmatched} rows did not match a photo in this folder.
							{/if}
						{/if}
					</p>
				{/if}
			</div>
		{/if}

		<!-- File Upload Area -->
		{#if uploadMode === 'files'}
		<div class="card preset-outlined-surface-200-800 bg-surface-50-950 p-8">
			<div
				role="button"
				tabindex="0"
				class="border-2 border-dashed rounded-lg p-12 text-center cursor-pointer transition-colors {isDragActive
					? 'border-[color-mix(in_oklab,var(--color-primary-500)_30%,transparent)] bg-[color-mix(in_oklab,var(--color-primary-500)_14%,transparent)]'
					: 'border-surface-300-700 hover:border-[color-mix(in_oklab,var(--color-primary-500)_30%,transparent)] hover:bg-(--color-surface-50-950)'}"
				ondragover={handleDragOver}
				ondragleave={handleDragLeave}
				ondrop={handleDrop}
				onclick={() => fileInput?.click()}
				onkeydown={(e) => {
					if (e.key === 'Enter' || e.key === ' ') {
						e.preventDefault();
						fileInput?.click();
					}
				}}
			>
				<input
					bind:this={fileInput}
					type="file"
					accept="image/*,video/mp4"
					multiple
					class="hidden"
					onchange={(e) => handleFilesSelected((e.currentTarget as HTMLInputElement).files)}
				/>

				<div class="space-y-4">
					<div class="mx-auto w-16 h-16 bg-(--color-surface-100-900) rounded-full flex items-center justify-center">
						<svg class="w-8 h-8 text-(--color-surface-400-600)" fill="none" stroke="currentColor" viewBox="0 0 24 24">
							<path
								stroke-linecap="round"
								stroke-linejoin="round"
								stroke-width="2"
								d="M7 16a4 4 0 01-.88-7.903A5 5 0 1115.9 6L16 6a5 5 0 011 9.9M15 13l-3-3m0 0l-3 3m3-3v12"
							/>
						</svg>
					</div>

					<div>
						<p class="text-lg font-medium text-(--color-surface-950-50)">
							{isDragActive ? 'Drop photos here' : 'Drag & drop photos here'}
						</p>
						<p class="text-sm text-(--color-surface-600-400) mt-1">or click to select files</p>
					</div>

					<div class="text-xs text-(--color-surface-400-600)">Supports: JPEG, PNG, GIF, BMP, WebP</div>
				</div>
			</div>
		</div>

		<!-- Upload Progress -->
		{#if uploads.length > 0 && !isUploadingFolder && isUploading}
			{@const totalFiles = uploads.length}
			{@const completedFiles = uploads.filter(u => u.status === 'success' || u.status === 'skipped' || u.status === 'error' || u.status === 'processing').length}
			{@const uploadingFiles = uploads.filter(u => u.status === 'uploading').length}
			{@const overallProgress = totalFiles > 0 ? Math.round((completedFiles / totalFiles) * 100) : 0}
			{@const currentFileIndex = completedFiles + 1}
			
			<div class="mt-8 card preset-outlined-surface-200-800 bg-surface-50-950 p-6">
				<h3 class="text-lg font-semibold text-(--color-surface-950-50) mb-4">Upload Progress</h3>
				<div class="bg-[color-mix(in_oklab,var(--color-primary-500)_14%,transparent)] border border-[color-mix(in_oklab,var(--color-primary-500)_18%,transparent)] rounded-lg p-6">
					<div class="flex items-center justify-between mb-4">
						<div class="flex items-center gap-3">
							<svg class="w-6 h-6 text-(--color-primary-600) animate-spin" fill="none" stroke="currentColor" viewBox="0 0 24 24">
								<path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
							</svg>
							<div>
								<p class="text-sm font-medium text-(--color-surface-950-50)">
									{#if uploadingFiles > 0}
										Uploading {currentFileIndex} of {totalFiles} photos
									{:else}
										Processing {completedFiles} of {totalFiles} photos
									{/if}
								</p>
								<p class="text-sm text-(--color-surface-600-400) mt-1">
									Uploaded {completedFiles} of {totalFiles} photos ({overallProgress}%)
								</p>
							</div>
						</div>
						<div class="text-right">
							<span class="text-2xl font-bold text-(--color-primary-600)">{overallProgress}%</span>
						</div>
					</div>
					<div class="w-full bg-(--color-surface-200-800) rounded-full h-3">
						<div
							class="h-3 rounded-full bg-(--color-primary-600) transition-all duration-300"
							style="width: {overallProgress}%"
						></div>
					</div>
				</div>

				{#if hasErrors}
					<div
						class="mt-4 rounded-md border border-red-300 bg-red-50 p-3 dark:border-red-800/80 dark:bg-red-950/40"
						role="alert"
					>
						<p class="text-sm text-red-700 dark:text-red-200">Some uploads failed. Please try again.</p>
					</div>
				{/if}
			</div>
		{/if}

		<!-- File Upload Report -->
		{#if fileUploadReport}
			<div class="mt-8 card preset-outlined-surface-200-800 bg-surface-50-950 p-6">
				<h3 class="text-lg font-semibold text-(--color-surface-950-50) mb-4">Upload Report</h3>
				
				<!-- Summary -->
				<div class="grid grid-cols-4 gap-4 mb-6">
					<div class="rounded-lg border border-surface-200-800 bg-(--color-surface-50-950) p-4">
						<div class="text-2xl font-bold text-(--color-surface-950-50)">{fileUploadReport.total}</div>
						<div class="text-sm text-(--color-surface-600-400)">Total Files</div>
					</div>
					<div
						class="rounded-lg border border-surface-200-800 bg-[color-mix(in_oklab,var(--color-primary-500)_10%,transparent)] p-4 dark:bg-[color-mix(in_oklab,var(--color-primary-500)_16%,transparent)]"
					>
						<div class="text-2xl font-bold text-(--color-primary-700) dark:text-(--color-primary-300)">
							{fileUploadReport.successful}
						</div>
						<div class="text-sm text-(--color-surface-600-400)">Successful</div>
					</div>
					<div
						class="rounded-lg border border-surface-200-800 bg-[color-mix(in_oklab,var(--color-warning-500)_12%,transparent)] p-4 dark:bg-[color-mix(in_oklab,var(--color-warning-500)_18%,transparent)]"
					>
						<div class="text-2xl font-bold text-amber-800 dark:text-amber-200">{fileUploadReport.skipped}</div>
						<div class="text-sm text-(--color-surface-600-400)">Skipped</div>
					</div>
					<div
						class="rounded-lg border border-red-300/80 bg-[color-mix(in_oklab,var(--color-error-500)_10%,transparent)] p-4 dark:border-red-800/60 dark:bg-[color-mix(in_oklab,var(--color-error-500)_16%,transparent)]"
					>
						<div class="text-2xl font-bold text-red-700 dark:text-red-300">{fileUploadReport.failed}</div>
						<div class="text-sm text-(--color-surface-600-400)">Failed</div>
					</div>
				</div>

				<!-- Successful Uploads -->
				{#if fileUploadReport.successes.length > 0}
					<div class="mb-6">
						<h4 class="mb-2 text-sm font-semibold text-(--color-surface-800-200)">
							✓ Successful ({fileUploadReport.successes.length})
						</h4>
						<div
							class="max-h-48 overflow-y-auto rounded-md border border-surface-200-800 bg-[color-mix(in_oklab,var(--color-surface-950)_4%,transparent)] p-4 dark:bg-[color-mix(in_oklab,var(--color-surface-50)_5%,transparent)]"
						>
							<ul class="space-y-1">
								{#each fileUploadReport.successes as item}
									<li class="text-sm text-(--color-surface-800-200)">
										{item.filename}
										{#if item.photoId}
											<span class="text-(--color-surface-600-400)"> (ID: {item.photoId.substring(0, 8)}...)</span>
										{/if}
									</li>
								{/each}
							</ul>
						</div>
					</div>
				{/if}

				<!-- Skipped Files -->
				{#if fileUploadReport.skippedItems.length > 0}
					<div class="mb-6">
						<h4 class="mb-2 text-sm font-semibold text-(--color-surface-800-200)">
							⊘ Skipped ({fileUploadReport.skippedItems.length})
						</h4>
						<div
							class="max-h-48 overflow-y-auto rounded-md border border-surface-200-800 bg-[color-mix(in_oklab,var(--color-warning-500)_10%,transparent)] p-4 dark:bg-[color-mix(in_oklab,var(--color-warning-500)_14%,transparent)]"
						>
							<ul class="space-y-1">
								{#each fileUploadReport.skippedItems as item}
									<li class="text-sm text-(--color-surface-800-200)">
										{item.filename}
										<span class="text-(--color-surface-600-400)"> - {item.reason}</span>
									</li>
								{/each}
							</ul>
						</div>
					</div>
				{/if}

				<!-- Failed Uploads -->
				{#if fileUploadReport.failures.length > 0}
					<div class="mb-6">
						<h4 class="mb-2 text-sm font-semibold text-(--color-surface-800-200)">
							✗ Failed ({fileUploadReport.failures.length})
						</h4>
						<div
							class="max-h-48 overflow-y-auto rounded-md border border-red-300/70 bg-[color-mix(in_oklab,var(--color-error-500)_8%,transparent)] p-4 dark:border-red-800/60 dark:bg-[color-mix(in_oklab,var(--color-error-500)_14%,transparent)]"
						>
							<ul class="space-y-1">
								{#each fileUploadReport.failures as item}
									<li class="text-sm text-red-900 dark:text-red-100">
										{item.filename}
										<span class="text-red-700 dark:text-red-300"> - {item.error}</span>
									</li>
								{/each}
							</ul>
						</div>
					</div>
				{/if}
			</div>
		{/if}
		{/if}

		<!-- Action Buttons -->
		{#if allUploadsComplete}
			<div class="mt-8 flex justify-end space-x-3">
				<button
					type="button"
					onclick={() => {
						if (returnTo) goto(returnTo);
						else if (albumId) goto(`/admin/albums/${albumId}`);
						else goto('/admin/albums');
					}}
					class="{adminBtnSecondary} {adminRingPrimary}"
				>
					{albumId ? 'Back to Album' : 'Upload More Photos'}
				</button>
				<button type="button" onclick={handleFinish} class="{adminBtnPrimarySm} {adminRingPrimary}">
					{albumId ? 'Go to Album' : 'Go to Photos'}
				</button>
			</div>
		{/if}
	</div>
