<script lang="ts">
	import { onMount, onDestroy } from 'svelte';
	import { FaceRecognitionService, type FaceDetection } from '$lib/services/face-recognition';
	import { logger } from '$lib/utils/logger';
	import { handleError, handleApiErrorResponse } from '$lib/utils/errorHandler';
	import { getPhotoRotationStyle } from '$lib/utils/photoUrl';
	import {
		FACE_BOX_EDGE_TOLERANCE_PX,
		cursorForEdge,
		hitTestFacesEdge,
		minSourceSizeForScale,
		resizeBoxByEdge,
		type BoxEdge,
		type FaceBox,
	} from '$lib/admin/faceBoxResize';

	export let imageUrl: string;
	export let photoId: string;
	/** Display-only rotation: 90, -90, or 180. Applied via CSS transform. */
	export let rotation: number | undefined = undefined;
	export let detectedFaces: Array<{
		box: { x: number; y: number; width: number; height: number };
		landmarks?: {
			leftEye: { x: number; y: number };
			rightEye: { x: number; y: number };
			nose: { x: number; y: number };
			mouth: { x: number; y: number };
		};
		matchedPersonId?: string;
		confidence?: number;
	}> = [];
	export let onFaceDetected: ((faces: FaceDetection[]) => void) | undefined = undefined;
	export let onFaceClick: ((faceIndex: number) => void) | undefined = undefined;
	export let onError: ((error: string) => void) | undefined = undefined;
	export let onSuccess: ((message: string) => void) | undefined = undefined;
	/** Optional: return display name for a face (e.g. assigned person name). If not provided, labels show "Face 1", "Face 2", ... */
	export let getFaceLabel: ((faceIndex: number, matchedPersonId?: string) => string) | undefined = undefined;
	/** People list for manual selection: draw a rectangle then assign a person. Optional. */
	export let people: Array<{ _id: string; fullName?: unknown; firstName?: unknown }> = [];
	/** Optional: get display name for a person ID (used in manual-assign dropdown). */
	export let getPersonName: ((personId: string) => string) | undefined = undefined;
	/** When true, run Detect Faces once models and the image are ready (album review wizard). */
	export let autoDetect: boolean = false;

	let isDetecting = false;
	let addingManual = false;
	let removingFace = false;
	let faces: FaceDetection[] = [];
	let modelsLoaded = false;
	let modelsError: string | null = null;
	let isManualMode = false;
	let isAdjustMode = false;
	let isDrawing = false;
	let drawStart: { x: number; y: number } | null = null;
	let currentRect: { x: number; y: number; width: number; height: number } | null = null;
	let selectedFaceIndex: number | null = null;
	let boxOverrides: Record<number, FaceBox> = {};
	let resizeSession: {
		faceIndex: number;
		edge: BoxEdge;
		startBox: FaceBox;
		startClientX: number;
		startClientY: number;
		scaleX: number;
		scaleY: number;
		sourceWidth: number;
		sourceHeight: number;
	} | null = null;
	let skipClickAfterResize = false;
	let canvasCursor = 'pointer';
	let faceDescriptors = new Map<number, number[]>();
	let manualFaces = new Set<number>();
	/** After user draws a rectangle in manual mode, we show person picker. Box in image coords. */
	let pendingManualBox: { x: number; y: number; width: number; height: number } | null = null;
	let canvas: HTMLCanvasElement;
	let image: HTMLImageElement;
	/** Track previous rotation to trigger re-detect when rotation changes. */
	let prevRotation: number | undefined = undefined;
	/** One-time: re-detect when photo has rotation + existing faces so boxes use rotated coords. */
	let didRedetectForRotation = false;
	let didAutoDetect = false;

	/**
	 * Create an offscreen canvas with the image drawn at the given display rotation.
	 * Face detection runs on this so box coordinates match the displayed orientation.
	 */
	function createRotatedCanvas(
		img: HTMLImageElement,
		rot: number
	): HTMLCanvasElement {
		const w = img.naturalWidth;
		const h = img.naturalHeight;
		const is90 = rot === 90 || rot === -90;
		const c = document.createElement('canvas');
		c.width = is90 ? h : w;
		c.height = is90 ? w : h;
		const ctx = c.getContext('2d');
		if (!ctx) return c;
		ctx.save();
		if (rot === 90) {
			ctx.translate(c.width, 0);
			ctx.rotate((90 * Math.PI) / 180);
			ctx.drawImage(img, 0, 0, w, h, 0, 0, w, h);
		} else if (rot === -90) {
			ctx.translate(0, c.height);
			ctx.rotate((-90 * Math.PI) / 180);
			ctx.drawImage(img, 0, 0, w, h, 0, 0, w, h);
		} else if (rot === 180) {
			ctx.translate(c.width, c.height);
			ctx.rotate(Math.PI);
			ctx.drawImage(img, 0, 0, w, h, 0, 0, w, h);
		}
		ctx.restore();
		return c;
	}

	async function loadFaceModels() {
		modelsError = null;
		try {
			await FaceRecognitionService.loadModels();
			modelsLoaded = true;
		} catch (error) {
			logger.error('Failed to load face detection models:', error);
			const message =
				error instanceof Error && error.message.trim()
					? error.message
					: 'Failed to load face recognition models';
			modelsError = message;
			onError?.(message);
		}
	}

	onMount(async () => {
		if (typeof window === 'undefined') return;

		window.addEventListener('keydown', handleKeydown);

		await loadFaceModels();
		maybeAutoDetect();
	});

	onDestroy(() => {
		if (typeof window !== 'undefined') {
			window.removeEventListener('keydown', handleKeydown);
			window.removeEventListener('mousemove', handleWindowMouseMove);
			window.removeEventListener('mouseup', handleWindowMouseUp);
		}
	});

	// Always keep the local `faces` array in sync with the detectedFaces prop, even when
	// it becomes empty (e.g. after the user removes the last face). Otherwise the canvas
	// keeps the stale rectangles drawn until the next manual refresh.
	// `boxOverrides` keeps a dragged rectangle until the parent reloads the photo.
	$: if (detectedFaces.length === 0 && Object.keys(boxOverrides).length > 0) {
		boxOverrides = {};
	}
	$: {
		const newFaces = detectedFaces.map((face, index) => ({
			descriptor: [] as number[],
			box: boxOverrides[index] ?? face.box,
			landmarks: face.landmarks,
		}));
		faces = newFaces;
		manualFaces = new Set();
		if (selectedFaceIndex !== null && selectedFaceIndex >= newFaces.length) {
			selectedFaceIndex = null;
		}
	}

	function drawFaces() {
		if (!canvas || !image || !image.complete) return;

		const ctx = canvas.getContext('2d');
		if (!ctx) return;

		// Get the displayed size of the image
		const rect = image.getBoundingClientRect();
		const displayWidth = rect.width;
		const displayHeight = rect.height;
		
		// Set canvas to match displayed size
		canvas.width = displayWidth;
		canvas.height = displayHeight;
		
		// Face boxes are in "source" coords: rotated canvas when rotation is set, else natural image
		const hasRotation = rotation === 90 || rotation === -90 || rotation === 180;
		const sourceWidth = hasRotation && (rotation === 90 || rotation === -90)
			? image.naturalHeight
			: image.naturalWidth;
		const sourceHeight = hasRotation && (rotation === 90 || rotation === -90)
			? image.naturalWidth
			: image.naturalHeight;
		const scaleX = displayWidth / sourceWidth;
		const scaleY = displayHeight / sourceHeight;

		// Clear canvas
		ctx.clearRect(0, 0, canvas.width, canvas.height);

		faces.forEach((face, index) => {
			const { box } = face;
			const isSelected = selectedFaceIndex === index;
			const isManual = manualFaces.has(index);

			let strokeColor = '#00ff00';
			if (isSelected) {
				strokeColor = '#ffff00';
			} else if (isManual) {
				strokeColor = '#ff8800';
			}

			// Scale box coordinates to match displayed image
			const scaledBox = {
				x: box.x * scaleX,
				y: box.y * scaleY,
				width: box.width * scaleX,
				height: box.height * scaleY,
			};

			ctx.strokeStyle = strokeColor;
			ctx.lineWidth = isSelected || isAdjustMode ? 3 : 2;
			ctx.strokeRect(scaledBox.x, scaledBox.y, scaledBox.width, scaledBox.height);

			if (isAdjustMode) {
				const hs = 4;
				const handles: Array<[number, number]> = [
					[scaledBox.x, scaledBox.y],
					[scaledBox.x + scaledBox.width / 2, scaledBox.y],
					[scaledBox.x + scaledBox.width, scaledBox.y],
					[scaledBox.x, scaledBox.y + scaledBox.height / 2],
					[scaledBox.x + scaledBox.width, scaledBox.y + scaledBox.height / 2],
					[scaledBox.x, scaledBox.y + scaledBox.height],
					[scaledBox.x + scaledBox.width / 2, scaledBox.y + scaledBox.height],
					[scaledBox.x + scaledBox.width, scaledBox.y + scaledBox.height],
				];
				ctx.fillStyle = strokeColor;
				handles.forEach(([hx, hy]) => {
					ctx.fillRect(hx - hs, hy - hs, hs * 2, hs * 2);
				});
			}

			if (face.landmarks) {
				ctx.fillStyle = '#ff0000';
				const landmarks = [
					face.landmarks.leftEye,
					face.landmarks.rightEye,
					face.landmarks.nose,
					face.landmarks.mouth,
				];

				landmarks.forEach((landmark) => {
					ctx.beginPath();
					ctx.arc(landmark.x * scaleX, landmark.y * scaleY, 3, 0, 2 * Math.PI);
					ctx.fill();
				});
			}

			ctx.fillStyle = strokeColor;
			ctx.font = `${Math.max(12, 16 * scaleX)}px Arial`;
			const baseLabel = getFaceLabel
				? getFaceLabel(index, detectedFaces[index]?.matchedPersonId)
				: `Face ${index + 1}`;
			const label = baseLabel + (isManual ? ' (Manual)' : '');
			ctx.fillText(label, scaledBox.x, scaledBox.y - 5);
		});

		// Draw current rectangle while user is dragging (manual mode)
		if (currentRect && isManualMode) {
			ctx.setLineDash([4, 4]);
			ctx.strokeStyle = '#ff8800';
			ctx.lineWidth = 2;
			ctx.strokeRect(currentRect.x, currentRect.y, currentRect.width, currentRect.height);
			ctx.setLineDash([]);
		}
	}

	// Redraw whenever faces or the in-progress manual rectangle change. The condition is
	// kept generic (no length check) so the canvas is also cleared when faces becomes empty.
	$: if (image?.complete) {
		// Reference reactive deps so Svelte re-runs this when they change
		void faces;
		void currentRect;
		void isAdjustMode;
		drawFaces();
	}

	// When rotation changes and we have existing faces, recalculate face detection so boxes match the new orientation
	$: if (
		prevRotation !== undefined &&
		rotation !== prevRotation &&
		(faces.length > 0 || detectedFaces.length > 0) &&
		!isDetecting
	) {
		prevRotation = rotation;
		didRedetectForRotation = true;
		handleDetectFaces({ silent: true });
	} else if (prevRotation === undefined) {
		prevRotation = rotation;
	}
	// One-time: photo already has rotation + faces from server; re-detect so boxes are in rotated coords.
	// Silent: do not show "Faces detected successfully" toast for the auto-run on mount.
	$: if (
		!didRedetectForRotation &&
		(rotation === 90 || rotation === -90 || rotation === 180) &&
		detectedFaces.length > 0 &&
		image?.complete &&
		modelsLoaded &&
		!isDetecting
	) {
		didRedetectForRotation = true;
		handleDetectFaces({ silent: true });
	}

	async function handleDetectFaces(opts: { silent?: boolean } = {}) {
		if (!image || !modelsLoaded) {
			onError?.('Image not loaded or models not ready');
			return;
		}
		if (isDetecting) return;

		isDetecting = true;
		try {
			// When rotation is set, run detection on a rotated canvas so box coords match display
			const hasRotation = rotation === 90 || rotation === -90 || rotation === 180;
			const input: HTMLImageElement | HTMLCanvasElement = hasRotation
				? createRotatedCanvas(image, rotation!)
				: image;
			// Hard timeout on the whole detection promise. face-api / TFJS have been known
			// to hang silently on certain inputs or partial model loads — without this the
			// button would sit at "Detecting…" forever with no way to recover.
			const DETECT_TIMEOUT_MS = 60_000;
			const withTimeout = <T,>(p: Promise<T>): Promise<T> =>
				Promise.race([
					p,
					new Promise<T>((_, reject) =>
						setTimeout(() => reject(new Error('Face detection timed out after 60s')), DETECT_TIMEOUT_MS)
					),
				]);
			// detectFaces already runs its own tiered fallback (0.3 primary → 0.2 multi-size
			// → SSD at 0.5); a second component-level call at 0.1 just added false positives.
			const detections = await withTimeout(FaceRecognitionService.detectFaces(input));

			if (detections.length === 0) {
				faces = [];
				if (!opts.silent) {
					onError?.('No faces detected in this image');
				}
				onFaceDetected?.([]);
				return;
			}

			faces = detections;
			detections.forEach((detection, index) => {
				faceDescriptors.set(index, Array.from(detection.descriptor));
			});

			// Save to backend
			const response = await fetch('/api/admin/face-recognition/detect', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					photoId,
					faces: detections.map((d) => ({
						descriptor: Array.from(d.descriptor),
						box: d.box,
						landmarks: d.landmarks,
					})),
				}),
			});

			if (response.ok) {
				if (!opts.silent) {
					onSuccess?.('Faces detected successfully');
				}
				boxOverrides = {};
				onFaceDetected?.(detections);
			} else {
				await handleApiErrorResponse(response);
			}
		} catch (error) {
			logger.error('Face detection failed:', error);
			onError?.(handleError(error, 'Face detection failed'));
		} finally {
			isDetecting = false;
		}
	}

	function getSourceSize(): { sourceWidth: number; sourceHeight: number } {
		const swap = rotation === 90 || rotation === -90;
		return {
			sourceWidth: swap ? image.naturalHeight : image.naturalWidth,
			sourceHeight: swap ? image.naturalWidth : image.naturalHeight,
		};
	}

	function getPointerMetrics(e: MouseEvent) {
		const el = image ?? canvas;
		const rect = el.getBoundingClientRect();
		const { sourceWidth, sourceHeight } = getSourceSize();
		const scaleX = rect.width / sourceWidth;
		const scaleY = rect.height / sourceHeight;
		return {
			displayX: e.clientX - rect.left,
			displayY: e.clientY - rect.top,
			clientX: e.clientX,
			clientY: e.clientY,
			scaleX,
			scaleY,
			sourceWidth,
			sourceHeight,
		};
	}

	function displayBoxes(): FaceBox[] {
		if (!image) return [];
		const rect = image.getBoundingClientRect();
		const { sourceWidth, sourceHeight } = getSourceSize();
		const scaleX = rect.width / sourceWidth;
		const scaleY = rect.height / sourceHeight;
		return faces.map((f) => ({
			x: f.box.x * scaleX,
			y: f.box.y * scaleY,
			width: f.box.width * scaleX,
			height: f.box.height * scaleY,
		}));
	}

	function endResizeSession() {
		if (!resizeSession) return;
		window.removeEventListener('mousemove', handleWindowMouseMove);
		window.removeEventListener('mouseup', handleWindowMouseUp);
		const { faceIndex, startBox } = resizeSession;
		const box = faces[faceIndex]?.box;
		resizeSession = null;
		canvasCursor = isAdjustMode ? 'default' : 'pointer';
		if (
			box &&
			(box.x !== startBox.x ||
				box.y !== startBox.y ||
				box.width !== startBox.width ||
				box.height !== startBox.height)
		) {
			void persistResizedBox(faceIndex, box);
		}
	}

	function handleWindowMouseMove(e: MouseEvent) {
		if (!resizeSession) return;
		const dx = (e.clientX - resizeSession.startClientX) / resizeSession.scaleX;
		const dy = (e.clientY - resizeSession.startClientY) / resizeSession.scaleY;
		const next = resizeBoxByEdge(
			resizeSession.startBox,
			resizeSession.edge,
			dx,
			dy,
			minSourceSizeForScale(resizeSession.scaleX),
			{ width: resizeSession.sourceWidth, height: resizeSession.sourceHeight },
			minSourceSizeForScale(resizeSession.scaleY),
		);
		boxOverrides = { ...boxOverrides, [resizeSession.faceIndex]: next };
	}

	function handleWindowMouseUp() {
		endResizeSession();
	}

	async function persistResizedBox(faceIndex: number, box: FaceBox) {
		try {
			let descriptor: number[] | undefined;
			if (modelsLoaded && image) {
				const detection = await FaceRecognitionService.detectFaceInRegion(image, box);
				if (detection?.descriptor) descriptor = Array.from(detection.descriptor);
			}
			const response = await fetch('/api/admin/face-recognition/update-face-box', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({ photoId, faceIndex, box, descriptor }),
			});
			if (!response.ok) {
				await handleApiErrorResponse(response);
			}
		} catch (error) {
			logger.error('Update face box failed:', error);
			onError?.(handleError(error, 'Failed to update face box'));
		}
	}

	function handleCanvasMouseDown(e: MouseEvent) {
		if (!canvas || !image) return;
		if (isManualMode) {
			const rect = canvas.getBoundingClientRect();
			const x = e.clientX - rect.left;
			const y = e.clientY - rect.top;
			drawStart = { x, y };
			currentRect = { x, y, width: 0, height: 0 };
			isDrawing = true;
			return;
		}
		if (!isAdjustMode || faces.length === 0) return;
		const hit = hitTestFacesEdge(
			getPointerMetrics(e).displayX,
			getPointerMetrics(e).displayY,
			displayBoxes(),
			FACE_BOX_EDGE_TOLERANCE_PX,
		);
		if (!hit) return;
		e.preventDefault();
		const metrics = getPointerMetrics(e);
		selectedFaceIndex = hit.faceIndex;
		skipClickAfterResize = true;
		resizeSession = {
			faceIndex: hit.faceIndex,
			edge: hit.edge,
			startBox: { ...faces[hit.faceIndex].box },
			startClientX: metrics.clientX,
			startClientY: metrics.clientY,
			scaleX: metrics.scaleX,
			scaleY: metrics.scaleY,
			sourceWidth: metrics.sourceWidth,
			sourceHeight: metrics.sourceHeight,
		};
		window.addEventListener('mousemove', handleWindowMouseMove);
		window.addEventListener('mouseup', handleWindowMouseUp);
	}

	function handleCanvasMouseMove(e: MouseEvent) {
		if (isManualMode) {
			if (!canvas || !isDrawing || !drawStart) return;
			const rect = canvas.getBoundingClientRect();
			const x = e.clientX - rect.left;
			const y = e.clientY - rect.top;
			const minX = Math.min(drawStart.x, x);
			const minY = Math.min(drawStart.y, y);
			const width = Math.abs(x - drawStart.x);
			const height = Math.abs(y - drawStart.y);
			currentRect = { x: minX, y: minY, width, height };
			drawFaces();
			return;
		}
		if (resizeSession) return;
		if (!isAdjustMode || !canvas || !image || faces.length === 0) {
			canvasCursor = isManualMode ? 'crosshair' : 'pointer';
			return;
		}
		const metrics = getPointerMetrics(e);
		const hit = hitTestFacesEdge(
			metrics.displayX,
			metrics.displayY,
			displayBoxes(),
			FACE_BOX_EDGE_TOLERANCE_PX,
		);
		canvasCursor = hit ? cursorForEdge(hit.edge) : 'default';
	}

	function handleCanvasMouseUp(e: MouseEvent) {
		if (!canvas || !image || !isDrawing || !drawStart) return;
		const rect = canvas.getBoundingClientRect();
		const x = e.clientX - rect.left;
		const y = e.clientY - rect.top;
		const minX = Math.min(drawStart.x, x);
		const minY = Math.min(drawStart.y, y);
		const width = Math.abs(x - drawStart.x);
		const height = Math.abs(y - drawStart.y);
		isDrawing = false;
		drawStart = null;
		currentRect = null;
		// Minimum size to avoid accidental tiny clicks
		if (width < 10 || height < 10) return;
		const scaleX = image.naturalWidth / rect.width;
		const scaleY = image.naturalHeight / rect.height;
		pendingManualBox = {
			x: minX * scaleX,
			y: minY * scaleY,
			width: width * scaleX,
			height: height * scaleY,
		};
		drawFaces();
	}

	function handleCanvasClick(e: MouseEvent) {
		if (skipClickAfterResize) {
			skipClickAfterResize = false;
			return;
		}
		if (!canvas || !image || isManualMode) return;

		const rect = canvas.getBoundingClientRect();
		const { sourceWidth, sourceHeight } = getSourceSize();
		const scaleX = sourceWidth / rect.width;
		const scaleY = sourceHeight / rect.height;
		const x = (e.clientX - rect.left) * scaleX;
		const y = (e.clientY - rect.top) * scaleY;

		for (let i = faces.length - 1; i >= 0; i--) {
			const face = faces[i];
			if (
				x >= face.box.x &&
				x <= face.box.x + face.box.width &&
				y >= face.box.y &&
				y <= face.box.y + face.box.height
			) {
				selectedFaceIndex = i;
				onFaceClick?.(i);
				drawFaces();
				return;
			}
		}

		selectedFaceIndex = null;
		drawFaces();
	}

	async function addManualFaceAndReload(personId: string | null) {
		if (!pendingManualBox) return;
		const box = pendingManualBox;
		pendingManualBox = null;
		addingManual = true;
		try {
			// Optionally try to get a descriptor from the region (for future matching)
			let descriptor: number[] | undefined;
			if (modelsLoaded && image) {
				const detection = await FaceRecognitionService.detectFaceInRegion(image, box);
				if (detection?.descriptor) descriptor = Array.from(detection.descriptor);
			}
			const response = await fetch('/api/admin/face-recognition/add-manual-face', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify({
					photoId,
					box,
					matchedPersonId: personId || undefined,
					descriptor,
				}),
			});
			if (response.ok) {
				onSuccess?.('Manual face added');
				onFaceDetected?.([]);
			} else {
				await handleApiErrorResponse(response);
			}
		} catch (error) {
			logger.error('Add manual face failed:', error);
			onError?.(handleError(error, 'Failed to add manual face'));
		} finally {
			addingManual = false;
		}
	}

	function cancelManualSelection() {
		pendingManualBox = null;
		drawFaces();
	}

	async function handleRemoveFace(faceIndex: number) {
		if (faceIndex < 0 || faceIndex >= faces.length || removingFace) return;
		removingFace = true;
		try {
			const response = await fetch('/api/admin/face-recognition/remove-face', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				credentials: 'include',
				body: JSON.stringify({ photoId, faceIndex }),
			});
			if (response.ok) {
				selectedFaceIndex = null;
				// Optimistic local update so the rectangle disappears immediately,
				// before the parent has finished reloading the photo.
				faces = faces.filter((_, i) => i !== faceIndex);
				manualFaces = new Set();
				boxOverrides = {};
				onSuccess?.('Face removed');
				// Reuse the parent's reload hook so detectedFaces + faces stay in sync
				onFaceDetected?.([]);
			} else {
				await handleApiErrorResponse(response);
			}
		} catch (error) {
			logger.error('Remove face failed:', error);
			onError?.(handleError(error, 'Failed to remove face'));
		} finally {
			removingFace = false;
		}
	}

	function handleKeydown(e: KeyboardEvent) {
		if (selectedFaceIndex === null || removingFace) return;
		// Avoid stealing keys when the user is typing in an input/textarea
		const target = e.target as HTMLElement | null;
		const tag = target?.tagName;
		const isEditable =
			tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || target?.isContentEditable;
		if (isEditable) return;
		if (e.key === 'Delete' || e.key === 'Backspace') {
			e.preventDefault();
			void handleRemoveFace(selectedFaceIndex);
		}
	}

	function maybeAutoDetect() {
		if (
			!autoDetect ||
			didAutoDetect ||
			detectedFaces.length > 0 ||
			!modelsLoaded ||
			isDetecting ||
			!image?.complete ||
			!image.naturalWidth
		) {
			return;
		}
		didAutoDetect = true;
		handleDetectFaces({ silent: true });
	}

	function handleImageLoad() {
		if (canvas && image) {
			drawFaces();
		}
		maybeAutoDetect();
	}
</script>

<div class="border rounded-lg p-4 bg-white">
	<div class="flex items-center justify-between mb-4">
		<h3 class="text-lg font-semibold">Face Detection</h3>
		<div class="flex gap-2 flex-wrap">
			<button
				type="button"
				on:click={handleDetectFaces}
				disabled={isDetecting || !modelsLoaded}
				class="px-4 py-2 bg-blue-600 text-white rounded hover:bg-blue-700 disabled:opacity-50 disabled:cursor-not-allowed"
			>
				{isDetecting ? 'Detecting...' : 'Detect Faces'}
			</button>
			<button
				type="button"
				on:click={() => {
					isManualMode = !isManualMode;
					pendingManualBox = null;
					if (isManualMode) {
						isAdjustMode = false;
						canvasCursor = 'crosshair';
					} else {
						canvasCursor = 'pointer';
					}
					drawFaces();
				}}
				class="px-4 py-2 rounded border {isManualMode ? 'bg-amber-100 border-amber-400 text-amber-800' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'}"
			>
				{isManualMode ? 'Cancel manual' : 'Manual selection'}
			</button>
			<button
				type="button"
				on:click={() => {
					isAdjustMode = !isAdjustMode;
					if (isAdjustMode) {
						isManualMode = false;
						pendingManualBox = null;
						canvasCursor = 'default';
					} else {
						canvasCursor = 'pointer';
					}
					drawFaces();
				}}
				disabled={faces.length === 0}
				class="px-4 py-2 rounded border {isAdjustMode ? 'bg-amber-100 border-amber-400 text-amber-800' : 'bg-white border-gray-300 text-gray-700 hover:bg-gray-50'} disabled:opacity-50 disabled:cursor-not-allowed"
			>
				{isAdjustMode ? 'Done adjusting' : 'Adjust boxes'}
			</button>
		</div>
	</div>
	{#if isManualMode}
		<p class="text-sm text-gray-600 mb-2">Draw a rectangle around a face, then choose a person to assign (or add without assigning).</p>
	{/if}
	{#if isAdjustMode}
		<p class="text-sm text-gray-600 mb-2">Click and hold a box border, then drag. Left/right edges move horizontally; top/bottom edges move vertically. Corners move both.</p>
	{/if}

	{#if modelsError}
		<div class="text-sm text-red-600 mb-4 flex flex-wrap items-center gap-2">
			<span>{modelsError}</span>
			<button
				type="button"
				on:click={loadFaceModels}
				class="px-2 py-1 text-xs rounded border border-red-300 text-red-700 hover:bg-red-50"
			>
				Retry
			</button>
		</div>
	{:else if !modelsLoaded}
		<div class="text-sm text-gray-500 mb-4">Loading face recognition models...</div>
	{/if}

	<div class="relative border-2 border-gray-300 rounded-lg overflow-hidden bg-gray-100" style="max-width: 100%;">
		<div class="relative inline-block max-w-full">
			<img
				bind:this={image}
				src={imageUrl}
				alt="Face detection source"
				crossorigin="anonymous"
				class="max-w-full h-auto block"
				style="max-height: 80vh; {getPhotoRotationStyle({ rotation })}"
				on:load={handleImageLoad}
			/>
			<canvas
				bind:this={canvas}
				class="absolute top-0 left-0"
				style="pointer-events: auto; cursor: {canvasCursor};"
				on:mousedown={handleCanvasMouseDown}
				on:mousemove={handleCanvasMouseMove}
				on:mouseup={handleCanvasMouseUp}
				on:mouseleave={() => {
					if (resizeSession) return;
					if (isDrawing) {
						isDrawing = false;
						drawStart = null;
						currentRect = null;
						drawFaces();
					}
				}}
				on:click={handleCanvasClick}
			></canvas>
		</div>
	</div>

	{#if faces.length > 0}
		<div class="mt-4 flex flex-wrap items-center justify-between gap-2">
			<div class="text-sm text-gray-600">
				Detected {faces.length} face{faces.length !== 1 ? 's' : ''}
				{#if selectedFaceIndex !== null}
					<span class="ml-2 text-gray-500">— click a face to select, then press <kbd class="px-1.5 py-0.5 bg-gray-100 border border-gray-300 rounded text-xs">Delete</kbd> to remove</span>
				{/if}
			</div>
			{#if selectedFaceIndex !== null}
				{@const idx = selectedFaceIndex}
				<div class="flex items-center gap-2 p-2 bg-yellow-50 border border-yellow-200 rounded-lg">
					<span class="text-sm font-medium text-yellow-900">
						Selected: {getFaceLabel ? getFaceLabel(idx, detectedFaces[idx]?.matchedPersonId) : `Face ${idx + 1}`}
					</span>
					<button
						type="button"
						on:click={() => handleRemoveFace(idx)}
						disabled={removingFace}
						class="px-3 py-1.5 text-sm font-medium text-white bg-red-600 rounded hover:bg-red-700 disabled:opacity-50 disabled:cursor-not-allowed"
						title="Remove this face (Delete)"
					>
						{removingFace ? 'Removing…' : 'Remove face'}
					</button>
					<button
						type="button"
						on:click={() => { selectedFaceIndex = null; drawFaces(); }}
						disabled={removingFace}
						class="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-800"
					>
						Cancel
					</button>
				</div>
			{/if}
		</div>
	{/if}

	{#if pendingManualBox}
		<div class="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-lg">
			<p class="text-sm font-medium text-amber-900 mb-2">Assign this area to a person</p>
			<div class="flex flex-wrap items-center gap-2">
				<select
					class="rounded border border-gray-300 px-3 py-1.5 text-sm bg-white"
					on:change={(e) => {
						const id = (e.currentTarget as HTMLSelectElement).value;
						if (id) addManualFaceAndReload(id);
					}}
					disabled={addingManual}
				>
					<option value="">— Select person —</option>
					{#each people as person}
						<option value={person._id}>
							{getPersonName ? getPersonName(person._id) : (person.fullName || person.firstName || person._id)}
						</option>
					{/each}
				</select>
				<button
					type="button"
					on:click={() => addManualFaceAndReload(null)}
					disabled={addingManual}
					class="px-3 py-1.5 text-sm border border-gray-300 rounded bg-white hover:bg-gray-50 disabled:opacity-50"
				>
					{addingManual ? 'Adding...' : 'Add without person'}
				</button>
				<button
					type="button"
					on:click={cancelManualSelection}
					disabled={addingManual}
					class="px-3 py-1.5 text-sm text-gray-600 hover:text-gray-800"
				>
					Cancel
				</button>
			</div>
		</div>
	{/if}
</div>
