/**
 * Face Detection Service
 * 
 * Provides face detection and recognition capabilities using face-api.js
 * Client-side only (browser) - must not be executed during SSR
 */

import { logger } from '$lib/utils/logger'
import { TFJS_WASM_PUBLIC_DIR } from '$lib/utils/tfjs-wasm-asset'

export const FACE_API_MODEL_BASE_URL = '/models/face-api'

const REQUIRED_MANIFESTS = [
	`${FACE_API_MODEL_BASE_URL}/tiny_face_detector/tiny_face_detector_model-weights_manifest.json`,
	`${FACE_API_MODEL_BASE_URL}/face_landmark_68/face_landmark_68_model-weights_manifest.json`,
	`${FACE_API_MODEL_BASE_URL}/face_recognition/face_recognition_model-weights_manifest.json`,
] as const

const SSD_MANIFEST_URL = `${FACE_API_MODEL_BASE_URL}/ssd_mobilenetv1/ssd_mobilenetv1_model-weights_manifest.json`

/** First-load of the recognition weights is ~6MB; keep this above typical 3G transfer. */
export const FACE_API_LOAD_TIMEOUT_MS = 45_000

// Dynamic import to avoid SSR issues
let faceapi: typeof import('@vladmandic/face-api') | null = null;

/**
 * TFJS `loadWeights` hangs instead of rejecting when it is fed an HTML body
 * (SvelteKit 404 page, Cloudflare challenge, password-change redirect). Probe
 * the manifest with GET and require real JSON before calling loadFromUri.
 */
export async function assertJsonManifest(url: string): Promise<void> {
	const res = await fetch(url, { method: 'GET' })
	if (!res.ok) {
		throw new Error(`Face model manifest ${url} returned HTTP ${res.status}`)
	}
	const contentType = res.headers.get('content-type') || ''
	const text = await res.text()
	const trimmed = text.trimStart()
	if (
		contentType.includes('text/html') ||
		trimmed.startsWith('<!') ||
		trimmed.startsWith('<html') ||
		trimmed.startsWith('<HTML')
	) {
		throw new Error(`Face model manifest ${url} returned HTML instead of JSON`)
	}
	try {
		JSON.parse(text)
	} catch {
		throw new Error(`Face model manifest ${url} is not valid JSON`)
	}
}

export function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
	return new Promise<T>((resolve, reject) => {
		const t = setTimeout(() => {
			reject(new Error(`${label} timed out after ${ms / 1000}s`))
		}, ms)
		promise.then(
			(value) => {
				clearTimeout(t)
				resolve(value)
			},
			(err) => {
				clearTimeout(t)
				reject(err)
			},
		)
	})
}

/** Minimal TFJS surface used to pick a backend before loadFromUri. */
export type TfBackendApi = {
	setBackend: (name: string) => Promise<boolean>
	ready: () => Promise<void>
	getBackend?: () => string
	setWasmPaths?: (prefix: string) => void
}

export function canCreateWebGlContext(): boolean {
	if (typeof document === 'undefined') return false
	try {
		const c = document.createElement('canvas')
		return Boolean(
			c.getContext('webgl2') || c.getContext('webgl') || c.getContext('experimental-webgl'),
		)
	} catch {
		return false
	}
}

/**
 * vladmandic registers WASM as highest-priority. Vite does not emit the `.wasm`
 * files next to the chunk, so TFJS fetches them relative to the current page
 * (`/admin/photos/:id/tfjs-backend-wasm-simd.wasm`) and 404s. Point wasm at
 * `/models/tfjs-wasm/` (copied at build), skip WebGL when the GPU context is
 * missing, then try wasm and CPU.
 */
export async function selectTfBackend(
	tf: TfBackendApi,
	opts?: { hasWebGl?: boolean },
): Promise<string> {
	tf.setWasmPaths?.(`${TFJS_WASM_PUBLIC_DIR}/`)
	const hasWebGl = opts?.hasWebGl ?? canCreateWebGlContext()
	const candidates = [...(hasWebGl ? ['webgl'] : []), 'wasm', 'cpu']
	const errors: string[] = []
	for (const name of candidates) {
		try {
			const ok = await tf.setBackend(name)
			if (ok) {
				await tf.ready()
				return tf.getBackend?.() ?? name
			}
			errors.push(`${name}: setBackend returned false`)
		} catch (e) {
			errors.push(`${name}: ${e instanceof Error ? e.message : String(e)}`)
		}
	}
	throw new Error(
		`Face detection could not start (tried ${candidates.join(', ')}: ${errors.join('; ')})`,
	)
}

async function getFaceApi() {
	if (typeof window === 'undefined') {
		throw new Error('Face detection service can only be used in the browser');
	}
	if (!faceapi) {
		faceapi = await import('@vladmandic/face-api');
	}
	return faceapi;
}

export interface FaceDetection {
  descriptor: Float32Array | number[] // 128D face descriptor
  box: {
    x: number
    y: number
    width: number
    height: number
  }
  landmarks?: {
    leftEye: { x: number; y: number }
    rightEye: { x: number; y: number }
    nose: { x: number; y: number }
    mouth: { x: number; y: number }
  }
}

export interface FaceMatch {
  personId: string
  confidence: number
  descriptor: number[]
}

/** IoU (intersection over union) for two boxes; 0 = no overlap, 1 = identical */
function boxIou(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): number {
  const ax2 = a.x + a.width
  const ay2 = a.y + a.height
  const bx2 = b.x + b.width
  const by2 = b.y + b.height
  const ix = Math.max(0, Math.min(ax2, bx2) - Math.max(a.x, b.x))
  const iy = Math.max(0, Math.min(ay2, by2) - Math.max(a.y, b.y))
  const inter = ix * iy
  const areaA = a.width * a.height
  const areaB = b.width * b.height
  const union = areaA + areaB - inter
  return union <= 0 ? 0 : inter / union
}

/** Map face-api detection to our FaceDetection format */
function mapDetection(detection: any): FaceDetection {
  return {
    descriptor: Array.from(detection.descriptor) as number[],
    box: {
      x: detection.detection.box.x,
      y: detection.detection.box.y,
      width: detection.detection.box.width,
      height: detection.detection.box.height
    },
    landmarks: detection.landmarks
      ? {
          leftEye: {
            x: detection.landmarks.getLeftEye()[0].x,
            y: detection.landmarks.getLeftEye()[0].y
          },
          rightEye: {
            x: detection.landmarks.getRightEye()[0].x,
            y: detection.landmarks.getRightEye()[0].y
          },
          nose: {
            x: detection.landmarks.getNose()[0].x,
            y: detection.landmarks.getNose()[0].y
          },
          mouth: {
            x: detection.landmarks.getMouth()[0].x,
            y: detection.landmarks.getMouth()[0].y
          }
        }
      : undefined
  }
}

export class FaceRecognitionService {
  private static modelsLoaded = false
  private static loadingPromise: Promise<void> | null = null
  private static ssdModelLoaded = false

  /**
   * Load face-api.js models
   * Should be called before using detection/recognition functions
   */
  static async loadModels(): Promise<void> {
    if (typeof window === 'undefined') {
      throw new Error('Face detection models can only be loaded in the browser');
    }

    if (this.modelsLoaded) {
      return Promise.resolve()
    }

    if (this.loadingPromise) {
      return this.loadingPromise
    }

    this.loadingPromise = (async () => {
      try {
        const load = this.loadModelsUncached().then(() => {
          this.modelsLoaded = true
          logger.info('Face detection models loaded successfully')
        })
        await withTimeout(load, FACE_API_LOAD_TIMEOUT_MS, 'Face recognition model load')
      } catch (error) {
        // Allow Retry: a rejected promise would otherwise stick forever.
        this.loadingPromise = null
        logger.error('Failed to load face detection models:', error)
        logger.error('Model base URL:', FACE_API_MODEL_BASE_URL)
        logger.error('Expected structure:')
        logger.error(`  ${REQUIRED_MANIFESTS[0]}`)
        logger.error(`  ${REQUIRED_MANIFESTS[1]}`)
        logger.error(`  ${REQUIRED_MANIFESTS[2]}`)
        throw error instanceof Error
          ? error
          : new Error('Failed to load face detection models')
      }
    })()

    return this.loadingPromise
  }

  private static async loadModelsUncached(): Promise<void> {
    const faceapi = await getFaceApi()
    const backend = await selectTfBackend(faceapi.tf as TfBackendApi)
    logger.info(`Face detection TFJS backend: ${backend}`)

    // Reject HTML/404 *before* TFJS sees the body — loadFromUri hangs on HTML.
    await Promise.all(REQUIRED_MANIFESTS.map((url) => assertJsonManifest(url)))

    await Promise.all([
      faceapi.nets.tinyFaceDetector.loadFromUri(`${FACE_API_MODEL_BASE_URL}/tiny_face_detector`),
      faceapi.nets.faceLandmark68Net.loadFromUri(`${FACE_API_MODEL_BASE_URL}/face_landmark_68`),
      faceapi.nets.faceRecognitionNet.loadFromUri(`${FACE_API_MODEL_BASE_URL}/face_recognition`),
    ])

    // Optional: SSD Mobilenetv1 helps with profile/side faces.
    try {
      await assertJsonManifest(SSD_MANIFEST_URL)
      await faceapi.nets.ssdMobilenetv1.loadFromUri(`${FACE_API_MODEL_BASE_URL}/ssd_mobilenetv1`)
      FaceRecognitionService.ssdModelLoaded = true
      logger.info('Face detection: SSD Mobilenetv1 loaded (profile/side faces)')
    } catch (e) {
      FaceRecognitionService.ssdModelLoaded = false
      logger.info(
        `Face detection: SSD Mobilenetv1 skipped: ${e instanceof Error ? e.message : String(e)}`,
      )
    }
  }

  /**
   * Detect faces in an image (client-side)
   * @param image HTMLImageElement, HTMLCanvasElement, or image URL
   * @returns Array of detected faces with descriptors
   */
  static async detectFaces(
    image: HTMLImageElement | HTMLCanvasElement | string,
    options?: { scoreThreshold?: number; inputSize?: number }
  ): Promise<FaceDetection[]> {
    if (typeof window === 'undefined') {
      throw new Error('Face detection can only be used in the browser');
    }

    await this.loadModels()
    const faceapi = await getFaceApi();

    let input: HTMLImageElement | HTMLCanvasElement

    if (typeof image === 'string') {
      // Load image from URL
      const img = new Image()
      img.crossOrigin = 'anonymous'
      await new Promise((resolve, reject) => {
        img.onload = resolve
        img.onerror = reject
        img.src = image
      })
      input = img
    } else {
      input = image
    }

    const scoreThreshold = options?.scoreThreshold ?? 0.3
    const inputSize = options?.inputSize ?? 416

    // First pass: TinyFaceDetector with given options
    let detections = await faceapi
      .detectAllFaces(input, new faceapi.TinyFaceDetectorOptions({ scoreThreshold, inputSize }))
      .withFaceLandmarks()
      .withFaceDescriptors()

    // If no faces at the primary threshold, re-run at an ALTERNATIVE INPUT SIZE — not
    // at a lower confidence. Lowering the threshold below primary just floods busy
    // backgrounds (temple carvings, brocade, foliage) with false positives; different
    // input sizes let the network see genuine faces the primary missed without inventing
    // them from textures.
    if (detections.length === 0) {
      const d = await faceapi
        .detectAllFaces(input, new faceapi.TinyFaceDetectorOptions({ scoreThreshold, inputSize: 512 }))
        .withFaceLandmarks()
        .withFaceDescriptors()
      if (d.length > 0) {
        detections = d
      }
    }

    // Last-resort SSD only if TinyFaceDetector at BOTH sizes returned nothing. Kept at
    // a strict 0.6 confidence and 8 results max — a busy photo with no face still
    // produces low-confidence SSD boxes across the frame at more permissive settings.
    if (detections.length === 0 && FaceRecognitionService.ssdModelLoaded) {
      try {
        detections = await faceapi
          .detectAllFaces(input, new faceapi.SsdMobilenetv1Options({ minConfidence: 0.6, maxResults: 8 }))
          .withFaceLandmarks()
          .withFaceDescriptors()
      } catch {
        // SSD failed; keep empty or previous result
      }
    }

    // Safety cap: sort by detection score and keep the top N. A busy background can
    // still push a handful of borderline detections above threshold; capping stops
    // photos with heavy texture from ever spraying 10+ boxes across the frame.
    const MAX_DETECTIONS = 8
    if (detections.length > MAX_DETECTIONS) {
      detections = detections
        .slice()
        .sort((a: any, b: any) => (b.detection?.score ?? 0) - (a.detection?.score ?? 0))
        .slice(0, MAX_DETECTIONS)
    }

    return detections.map((d) => mapDetection(d))
  }

  /**
   * Detect face in a specific region of an image
   * Useful for manual face selection when auto-detection misses faces
   * @param image HTMLImageElement or HTMLCanvasElement
   * @param box Region to search for face { x, y, width, height }
   * @returns Face detection if found, null otherwise
   */
  static async detectFaceInRegion(
    image: HTMLImageElement | HTMLCanvasElement,
    box: { x: number; y: number; width: number; height: number }
  ): Promise<FaceDetection | null> {
    if (typeof window === 'undefined') {
      throw new Error('Face detection can only be used in the browser');
    }

    await this.loadModels()
    const faceapi = await getFaceApi();

    // Create a canvas to crop the region
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d')
    if (!ctx) return null

    // Set canvas size to the region size
    canvas.width = box.width
    canvas.height = box.height

    // Draw the cropped region
    ctx.drawImage(
      image,
      box.x, box.y, box.width, box.height, // Source region
      0, 0, box.width, box.height // Destination
    )

    // Detect faces in the cropped region with very low threshold
    const detections = await faceapi
      .detectAllFaces(canvas, new faceapi.TinyFaceDetectorOptions({ 
        scoreThreshold: 0.1, // Very low threshold for manual selection
        inputSize: 416
      }))
      .withFaceLandmarks()
      .withFaceDescriptors()

    if (detections.length === 0) {
      return null
    }

    // Use the first (and likely only) detection
    // Adjust coordinates back to original image space
    const detection = detections[0]
    const adjustedBox = {
      x: box.x + detection.detection.box.x,
      y: box.y + detection.detection.box.y,
      width: detection.detection.box.width,
      height: detection.detection.box.height
    }

    return {
      descriptor: Array.from(detection.descriptor) as number[],
      box: adjustedBox,
      landmarks: detection.landmarks ? {
        leftEye: {
          x: box.x + detection.landmarks.getLeftEye()[0].x,
          y: box.y + detection.landmarks.getLeftEye()[0].y
        },
        rightEye: {
          x: box.x + detection.landmarks.getRightEye()[0].x,
          y: box.y + detection.landmarks.getRightEye()[0].y
        },
        nose: {
          x: box.x + detection.landmarks.getNose()[0].x,
          y: box.y + detection.landmarks.getNose()[0].y
        },
        mouth: {
          x: box.x + detection.landmarks.getMouth()[0].x,
          y: box.y + detection.landmarks.getMouth()[0].y
        }
      } : undefined
    }
  }

  /**
   * Match a face descriptor against known person descriptors
   * @param faceDescriptor 128D face descriptor to match
   * @param knownDescriptors Array of known person descriptors with IDs
   * @param threshold Distance threshold for matching (default: 0.6, lower = stricter)
   * @returns Best match if found, null otherwise
   */
  static findBestMatch(
    faceDescriptor: number[],
    knownDescriptors: Array<{ personId: string; descriptor: number[] }>,
    threshold: number = 0.6
  ): FaceMatch | null {
    if (knownDescriptors.length === 0) {
      return null
    }

    let bestMatch: FaceMatch | null = null
    let minDistance = Infinity

    for (const known of knownDescriptors) {
      const distance = this.euclideanDistance(faceDescriptor, known.descriptor)
      
      if (distance < threshold && distance < minDistance) {
        minDistance = distance
        bestMatch = {
          personId: known.personId,
          confidence: 1 - distance, // Convert distance to confidence (0-1)
          descriptor: known.descriptor
        }
      }
    }

    return bestMatch
  }

  /**
   * Calculate Euclidean distance between two face descriptors
   */
  private static euclideanDistance(descriptor1: number[], descriptor2: number[]): number {
    if (descriptor1.length !== descriptor2.length) {
      throw new Error('Descriptors must have the same length')
    }

    let sum = 0
    for (let i = 0; i < descriptor1.length; i++) {
      const diff = descriptor1[i] - descriptor2[i]
      sum += diff * diff
    }

    return Math.sqrt(sum)
  }

  /**
   * Check if models are loaded
   */
  static areModelsLoaded(): boolean {
    return this.modelsLoaded
  }

  /**
   * Reset models (useful for testing or reloading)
   */
  static reset(): void {
    this.modelsLoaded = false
    this.loadingPromise = null
  }
}
