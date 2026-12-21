import { Injectable, Logger } from '@nestjs/common';
import sharp from 'sharp'
import { storageManager } from './storage'
import { resolveOwnerStorageContext } from './storage/owner-storage-context'
import { buildPublicUrl, extractStorageServePath } from './storage/storage-serve-url'
import mongoose, { Types } from 'mongoose'
import { ThumbnailGenerator } from './thumbnail-generator'
import { ImageCompressionService } from './image-compression'
import { createHash, randomUUID } from 'crypto'
import {
  isImportableImageFile,
  mimeTypeForImport,
  normalizeStorageFolderPath,
} from '../photos/drive-folder-import'
import { indexPhotoLocations, parsePhotoLocationsJson, type PhotoLocationEntry } from '../photos/photo-locations-json'
import { createImportedLocationAssigner } from '../photos/assign-imported-location'
import * as fs from 'fs/promises'
import * as path from 'path'
import { escapeRegex } from '../utils/regex'
// Models imported for type references but not directly used
// import { PhotoModel } from '../models/Photo'
// import { AlbumModel } from '../models/Album'
// import { UserModel } from '../models/User'

const { ObjectId } = Types;

export interface PhotoUploadOptions {
  albumId?: string
  title?: string
  description?: string
  tags?: string[]
  storageProvider?: string
  replaceIfExists?: boolean // If true, replace existing photo instead of skipping
  /** Original is already stored. Skip uploading it again; still build thumbnails and the photo document. */
  alreadyInStorage?: {
    path: string
    fileId?: string
    folderId?: string
    /** Keep the generated unique filename. The bytes stay at `path` (Drive folder import). */
    keepGeneratedFilename?: boolean
  }
}

export interface DriveImportLocationSummary {
  fileFound: boolean
  entries: number
  created: number
  assigned: number
  unmatched: number
  error?: string
}

export interface DriveImportJobView {
  jobId: string
  status: 'running' | 'completed' | 'failed'
  progress: number
  total: number
  current?: string
  error?: string
  report: UploadReport
  locationSummary?: DriveImportLocationSummary
}

interface DriveImportJobInternal extends DriveImportJobView {
  userId: string
}

export type DriveImportStart =
  | { ok: true; jobId: string }
  | { ok: false; status: number; error: string }

export interface PhotoUploadResult {
  success: boolean
  photo?: any
  error?: string
  thumbnailPath?: string
  thumbnails?: Record<string, string>
  blurDataURL?: string
  exifData?: any
  skipped?: boolean
  reason?: string
}

export interface UploadReport {
  total: number
  successful: number
  skipped: number
  failed: number
  successes: Array<{
    filename: string
    photoId?: string
    message?: string
  }>
  skippedItems: Array<{
    filename: string
    reason: string
  }>
  failures: Array<{
    filename: string
    error: string
  }>
}

@Injectable()
export class PhotoUploadService {
  private readonly logger = new Logger(PhotoUploadService.name)
  private static readonly logger = new Logger(PhotoUploadService.name)
  private readonly driveImportJobs = new Map<string, DriveImportJobInternal>()
  private static readonly THUMBNAIL_WIDTH = 300
  private static readonly THUMBNAIL_HEIGHT = 300
  private static readonly THUMBNAIL_QUALITY = 80

  /**
   * Calculate SHA-256 hash of file buffer
   */
  private calculateHash(fileBuffer: Buffer): string {
    return createHash('sha256').update(fileBuffer).digest('hex')
  }

  /** Match albumId stored as ObjectId or as a string. */
  private albumIdClause(albumId?: string): Record<string, unknown> {
    if (!albumId) return {}
    const ids: unknown[] = [albumId]
    if (ObjectId.isValid(albumId)) ids.push(new ObjectId(albumId))
    return { albumId: { $in: ids } }
  }

  private originalBasename(originalFilename: string): string {
    return path.basename(String(originalFilename || '').replace(/\\/g, '/'))
  }

  /** User-facing skip reason when bytes already exist in the library. */
  private sameHashAlreadyExistsReason(existing: {
    _id?: unknown
    albumId?: unknown
  }): string {
    const photoId = existing?._id != null ? String(existing._id) : 'unknown'
    const albumId = existing?.albumId != null ? String(existing.albumId) : 'none'
    return `Photo with same hash already exists (photoId=${photoId}, albumId=${albumId})`
  }

  private async findInAlbumByBasename(albumId: string, originalFilename: string): Promise<any | null> {
    const db = mongoose.connection.db
    if (!db) return null
    const base = this.originalBasename(originalFilename)
    if (!base) return null
    return db.collection('photos').findOne({
      ...this.albumIdClause(albumId),
      originalFilename: { $regex: `^${escapeRegex(base)}$`, $options: 'i' },
    })
  }

  /**
   * Same album + same original filename.
   * Identical bytes → skip. A new export (different hash) → overwrite that photo.
   */
  async checkPhotoExists(
    fileBuffer: Buffer,
    originalFilename: string,
    albumId?: string
  ): Promise<{ exists: boolean; existingPhoto?: any; reason?: string; shouldReplace?: boolean }> {
    try {
      const db = mongoose.connection.db
      if (!db) {
        return { exists: false }
      }

      const hash = this.calculateHash(fileBuffer)

      if (albumId) {
        const existing = await this.findInAlbumByBasename(albumId, originalFilename)
        if (!existing) return { exists: false }
        if (existing.hash && existing.hash === hash) {
          return {
            exists: true,
            existingPhoto: existing,
            reason: this.sameHashAlreadyExistsReason(existing),
          }
        }
        return {
          exists: true,
          existingPhoto: existing,
          shouldReplace: true,
          reason: 'Newer version of existing photo',
        }
      }

      const existingByHash = await db.collection('photos').findOne({ hash })
      if (existingByHash) {
        return {
          exists: true,
          existingPhoto: existingByHash,
          reason: this.sameHashAlreadyExistsReason(existingByHash),
        }
      }

      return { exists: false }
    } catch (error) {
      this.logger.error(`Error checking photo existence: ${error instanceof Error ? error.message : String(error)}`)
      return { exists: false }
    }
  }

  private async deleteStoredPhotoFiles(existingPhoto: any, keepPath?: string): Promise<void> {
    if (!existingPhoto?.storage?.provider || !existingPhoto.storage.path) return
    const db = mongoose.connection.db
    try {
      let replaceCtx: Awaited<ReturnType<typeof resolveOwnerStorageContext>> = undefined
      if (existingPhoto.albumId && db) {
        try {
          const alb = await db.collection('albums').findOne({ _id: new ObjectId(String(existingPhoto.albumId)) })
          replaceCtx = await resolveOwnerStorageContext(
            alb?.createdBy ? String(alb.createdBy) : undefined,
          )
        } catch {
          replaceCtx = undefined
        }
      }
      const storageService = await storageManager.getProvider(
        existingPhoto.storage.provider as any,
        replaceCtx,
      )
      if (!keepPath || existingPhoto.storage.path !== keepPath) {
        await storageService.deleteFile(existingPhoto.storage.path)
      }
      if (existingPhoto.storage.thumbnails && typeof existingPhoto.storage.thumbnails === 'object') {
        for (const [size, thumbnailUrl] of Object.entries(existingPhoto.storage.thumbnails)) {
          try {
            const thumbnailPath = extractStorageServePath(thumbnailUrl as string)
            if (thumbnailPath && thumbnailPath !== existingPhoto.storage.path) {
              await storageService.deleteFile(thumbnailPath)
            }
          } catch (thumbError) {
            this.logger.warn(`PhotoUploadService: Failed to delete ${size} thumbnail:`, thumbError)
          }
        }
      }
      if (existingPhoto.storage.thumbnailPath) {
        const thumbPath = extractStorageServePath(existingPhoto.storage.thumbnailPath)
        if (thumbPath && thumbPath !== existingPhoto.storage.path) {
          const alreadyDeleted =
            existingPhoto.storage.thumbnails &&
            Object.values(existingPhoto.storage.thumbnails).some((url) => {
              return extractStorageServePath(url as string) === thumbPath
            })
          if (!alreadyDeleted) {
            await storageService.deleteFile(thumbPath)
          }
        }
      }
    } catch (storageError) {
      this.logger.error(`PhotoUploadService: Failed to delete old photo files from storage:`, storageError)
    }
  }

  /**
   * Direct-to-storage upload — INIT step.
   *
   * Bypasses SvelteKit / nginx / Cloudflare body limits by minting a presigned
   * PUT URL the browser writes directly to storage. Only providers that
   * implement `IStorageService.getPresignedUploadUrl` are eligible (all three
   * S3-compatible providers: Backblaze, AWS S3, Wasabi). For unsupported
   * providers (Google Drive, local) the endpoint returns `{ supported: false }`
   * so the client can fall back to the buffered `/api/photos/upload` path.
   *
   * The client sends a SHA-256 hash it computed before uploading; we use that
   * for dedupe without needing the buffer. On dupe we short-circuit with
   * `skipped: true` and the client never uploads.
   */
  async initPresignedUpload(options: {
    albumId?: string
    originalFilename: string
    mimeType: string
    size: number
    hash: string
    uploadedBy?: string
  }): Promise<
    | { supported: true; uploadUrl: string; key: string; storageProvider: string; expiresAt: Date; requiredHeaders?: Record<string, string> }
    | { supported: false; reason: string }
    | { skipped: true; reason: string }
  > {
    const db = mongoose.connection.db
    if (!db) return { supported: false, reason: 'Database connection not established' }

    // Same album + same basename + identical bytes → skip.
    // Same album + same basename + different hash → continue; finalize overwrites.
    if (options.albumId) {
      const existing = await this.findInAlbumByBasename(options.albumId, options.originalFilename)
      if (existing?.hash && existing.hash === options.hash) {
        return { skipped: true, reason: this.sameHashAlreadyExistsReason(existing) }
      }
    } else {
      const existingByHash = await db.collection('photos').findOne({ hash: options.hash })
      if (existingByHash) {
        return {
          skipped: true,
          reason: this.sameHashAlreadyExistsReason(existingByHash),
        }
      }
    }

    // Resolve album + storage provider.
    let album: any = null
    let storageProvider = 'local'
    if (options.albumId) {
      try {
        album = await db.collection('albums').findOne({ _id: new ObjectId(options.albumId) })
      } catch {
        album = null
      }
      if (album?.storageProvider) storageProvider = album.storageProvider
    }

    const storageCtx = await resolveOwnerStorageContext(
      album?.createdBy ? String(album.createdBy) : undefined,
    )
    const storageService = await storageManager.getProvider(
      storageProvider as 'local' | 'google-drive' | 'aws-s3' | 'backblaze' | 'wasabi',
      storageCtx,
    )

    if (typeof storageService.getPresignedUploadUrl !== 'function') {
      return {
        supported: false,
        reason: `Storage provider ${storageProvider} does not support direct upload; use the buffered path.`,
      }
    }

    const timestamp = Date.now()
    const safeName = options.originalFilename.replace(/[^\w.\-]+/g, '_')
    const filename = `${timestamp}-${safeName}`
    const albumPath = (album?.storagePath as string) || ''
    const key = albumPath ? `${albumPath}/${filename}` : filename

    const presigned = await storageService.getPresignedUploadUrl(key, options.mimeType, {
      expiresInSeconds: 3600,
      contentLength: options.size,
    })

    return {
      supported: true,
      uploadUrl: presigned.url,
      key,
      storageProvider,
      expiresAt: presigned.expiresAt,
      requiredHeaders: presigned.requiredHeaders,
    }
  }

  /**
   * Direct-to-storage upload — FINALIZE step.
   *
   * Client has PUT the original to `key` in storage. We:
   *   1. Verify the object exists (HEAD).
   *   2. Download the buffer so we can run EXIF + thumbnail generation on it.
   *   3. Delegate to `uploadPhoto` with `alreadyInStorage` set — that path
   *      skips the storage.uploadFile for the original and reuses everything
   *      else (thumbnails, EXIF, dimensions, doc creation).
   */
  /**
   * Finalize a direct-to-storage upload. Verifies the object landed, inserts a
   * lightweight photo doc with `processingStatus: 'pending'`, and returns
   * immediately. The `PhotoProcessingWorker` picks up the doc and runs the heavy
   * pipeline (EXIF, thumbnails, dimensions, IPTC/XMP, tag suggestions, face
   * detection) off the request path — this is what keeps big bulk uploads from
   * saturating the backend and tripping Cloudflare's ~100s edge timeout.
   */
  async finalizePresignedUpload(options: {
    key: string
    albumId?: string
    originalFilename: string
    mimeType: string
    size: number
    uploadedBy?: string
    title?: string
    description?: string
  }): Promise<PhotoUploadResult> {
    try {
      const db = mongoose.connection.db
      if (!db) throw new Error('Database connection not established')

      let album: any = null
      let storageProvider = 'local'
      if (options.albumId) {
        try {
          album = await db.collection('albums').findOne({ _id: new ObjectId(options.albumId) })
        } catch {
          album = null
        }
        if (album?.storageProvider) storageProvider = album.storageProvider
      }
      const storageCtx = await resolveOwnerStorageContext(
        album?.createdBy ? String(album.createdBy) : undefined,
      )
      const storageService = await storageManager.getProvider(
        storageProvider as 'local' | 'google-drive' | 'aws-s3' | 'backblaze' | 'wasabi',
        storageCtx,
      )

      // Verify the browser PUT actually landed.
      const exists = await storageService.fileExists(options.key)
      if (!exists) {
        return { success: false, error: 'Uploaded object not found in storage' }
      }
      const info = await storageService.getFileInfo(options.key)
      if (info.size !== options.size) {
        this.logger.warn(
          `finalizePresignedUpload: size mismatch (storage=${info.size}, client=${options.size}) for ${options.key}`,
        )
      }

      // Filename is the leaf of the storage key so serve/CDN URLs and thumbnails align.
      const filename = options.key.split('/').pop() || options.key

      // publicBaseUrl handling matches uploadPhoto() so URLs are consistent whether
      // the doc came through the sync buffered path or the async pending path.
      const providerCfg = storageService.getConfig?.() ?? {}
      const publicBaseUrl =
        storageProvider === 'backblaze' && typeof providerCfg.publicBaseUrl === 'string'
          ? providerCfg.publicBaseUrl.trim()
          : ''

      // Resolve uploader ObjectId (fallback to system user).
      let uploaderObjectId: Types.ObjectId
      if (options.uploadedBy) {
        uploaderObjectId = new ObjectId(options.uploadedBy)
      } else {
        try {
          const systemUser = await db.collection('users').findOne({ username: 'system' })
          uploaderObjectId = systemUser?._id || new ObjectId('000000000000000000000000')
        } catch {
          uploaderObjectId = new ObjectId('000000000000000000000000')
        }
      }

      const now = new Date()
      const pendingDoc: Record<string, any> = {
        title: { en: options.title || options.originalFilename },
        description: { en: options.description || '' },
        filename,
        originalFilename: options.originalFilename,
        mimeType: options.mimeType,
        size: options.size,
        // dimensions filled in by the worker once it reads the buffer.
        dimensions: { width: 0, height: 0 },
        storage: {
          provider: storageProvider,
          fileId: info.fileId || options.key,
          url: buildPublicUrl({
            providerId: storageProvider,
            key: options.key,
            publicBaseUrl,
            // no hash yet (worker computes it); URL cache-bust will be updated then.
            hash: '',
            ownerUserId: storageCtx?.ownerUserId,
          }),
          path: options.key,
          // thumbnailPath filled in by the worker.
          thumbnailPath: '',
          folderId: info.folderId,
          ...(storageCtx ? { storageOwnerId: storageCtx.ownerUserId } : {}),
        },
        albumId: options.albumId ? new ObjectId(options.albumId) : null,
        tags: [],
        isPublished: true,
        isLeading: false,
        uploadedBy: uploaderObjectId,
        uploadedAt: now,
        updatedAt: now,
        processingStatus: 'pending',
      }

      const photosCollection = db.collection('photos')
      const existing =
        options.albumId
          ? await this.findInAlbumByBasename(options.albumId, options.originalFilename)
          : null

      let savedPhoto: any
      if (existing?._id) {
        await this.deleteStoredPhotoFiles(existing)
        await photosCollection.updateOne(
          { _id: existing._id },
          {
            $set: {
              filename: pendingDoc.filename,
              originalFilename: pendingDoc.originalFilename,
              mimeType: pendingDoc.mimeType,
              size: pendingDoc.size,
              dimensions: pendingDoc.dimensions,
              storage: pendingDoc.storage,
              hash: '',
              processingStatus: 'pending',
              updatedAt: now,
            },
            $unset: { processingError: '', faceRecognition: '', exif: '', iptcXmp: '' },
          },
        )
        savedPhoto = await photosCollection.findOne({ _id: existing._id })
        this.logger.debug(
          `finalizePresignedUpload: replaced photo ${existing._id} with key ${options.key}`,
        )
      } else {
        const insertResult = await photosCollection.insertOne(pendingDoc)
        savedPhoto = { _id: insertResult.insertedId, ...pendingDoc }

        if (options.albumId) {
          try {
            await db
              .collection('albums')
              .updateOne({ _id: new ObjectId(options.albumId) }, { $inc: { photoCount: 1 } })
          } catch (e) {
            this.logger.warn(
              `Failed to update album photo count: ${e instanceof Error ? e.message : String(e)}`,
            )
          }
        }

        this.logger.debug(
          `finalizePresignedUpload: inserted pending photo ${savedPhoto._id} for key ${options.key}`,
        )
      }

      return { success: true, photo: savedPhoto }
    } catch (error) {
      this.logger.error(
        `finalizePresignedUpload failed: ${error instanceof Error ? error.message : String(error)}`,
      )
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Finalize failed',
      }
    }
  }

  /**
   * Worker entry point: process a pending photo doc.
   *
   * Reads the photo, downloads its buffer from storage, generates thumbnails,
   * extracts EXIF and IPTC/XMP, computes dimensions, and updates the doc to
   * `processingStatus: 'ready'`. On failure, sets `'failed'` with the error
   * message so the worker doesn't loop on a poison record.
   *
   * The heavy pipeline mirrors the second half of `uploadPhoto`, but the
   * original was already uploaded via presigned PUT so we skip that step.
   */
  async processPhotoAfterUpload(photoId: string | Types.ObjectId): Promise<void> {
    const db = mongoose.connection.db
    if (!db) throw new Error('Database connection not established')

    const photosCollection = db.collection('photos')
    const _id = typeof photoId === 'string' ? new ObjectId(photoId) : photoId
    const photo = await photosCollection.findOne({ _id })
    if (!photo) {
      throw new Error(`processPhotoAfterUpload: photo ${_id.toString()} not found`)
    }

    try {
      const storageProvider = photo.storage?.provider as
        | 'local'
        | 'google-drive'
        | 'aws-s3'
        | 'backblaze'
        | 'wasabi'
      const storageKey = photo.storage?.path
      if (!storageProvider || !storageKey) {
        throw new Error('Photo has no storage.provider or storage.path')
      }

      // Resolve the owner storage context via album.createdBy (same rule uploadPhoto uses).
      let album: any = null
      if (photo.albumId) {
        try {
          album = await db.collection('albums').findOne({ _id: photo.albumId })
        } catch {
          album = null
        }
      }
      const storageCtx = await resolveOwnerStorageContext(
        album?.createdBy ? String(album.createdBy) : undefined,
      )
      const storageService = await storageManager.getProvider(storageProvider, storageCtx)

      const providerCfg = storageService.getConfig?.() ?? {}
      const publicBaseUrl =
        storageProvider === 'backblaze' && typeof providerCfg.publicBaseUrl === 'string'
          ? providerCfg.publicBaseUrl.trim()
          : ''

      const fileBuffer = await storageService.getFileBuffer(storageKey)
      if (!fileBuffer) {
        throw new Error(`Failed to download original from storage: ${storageKey}`)
      }

      const hash = this.calculateHash(fileBuffer)
      const filename = photo.filename as string

      // Thumbnails.
      const albumPath = album?.storagePath || ''
      const thumbnailBuffers = await ThumbnailGenerator.generateAllThumbnails(fileBuffer, filename)
      const thumbnails: Record<string, string> = {}
      for (const [sizeName, buffer] of Object.entries(thumbnailBuffers)) {
        const sizeConfig = ThumbnailGenerator.getThumbnailSize(sizeName as any)
        const thumbnailFilename = `${sizeName}-${filename}`
        const sizeFolderPath = albumPath ? `${albumPath}/${sizeConfig.folder}` : sizeConfig.folder
        try {
          const thumbnailResult = await storageService.uploadFile(
            buffer,
            thumbnailFilename,
            'image/jpeg',
            sizeFolderPath,
            { originalFile: filename, thumbnailSize: sizeName },
          )
          thumbnails[sizeName] = buildPublicUrl({
            providerId: storageProvider,
            key: thumbnailResult.path,
            publicBaseUrl,
            hash,
            ownerUserId: storageCtx?.ownerUserId,
          })
        } catch (e) {
          this.logger.error(
            `processPhotoAfterUpload: failed to upload ${sizeName} thumbnail for ${filename}: ${e instanceof Error ? e.message : String(e)}`,
          )
          // Continue — other thumbnails still generate.
        }
      }
      const blurDataURL = await ThumbnailGenerator.generateBlurPlaceholder(fileBuffer)
      const mediumThumbnail = thumbnails.medium || thumbnails.small || Object.values(thumbnails)[0] || ''

      // EXIF + IPTC/XMP.
      const { ExifExtractor } = await import('./exif-extractor')
      const exifData = await ExifExtractor.extractExifData(fileBuffer)
      const { IptcXmpExtractor } = await import('./iptc-xmp-extractor')
      const iptcXmpData = await IptcXmpExtractor.extractIptcXmpData(fileBuffer)

      // Dimensions with EXIF orientation compensation (same math as uploadPhoto).
      const imageInfo = await sharp(fileBuffer).metadata()
      let width = imageInfo.width || 0
      let height = imageInfo.height || 0
      if (imageInfo.orientation === 6 || imageInfo.orientation === 8) {
        ;[width, height] = [height, width]
      }

      // Rebuild the public URL with the hash cache-buster now that we have it.
      const finalUrl = buildPublicUrl({
        providerId: storageProvider,
        key: storageKey,
        publicBaseUrl,
        hash,
        ownerUserId: storageCtx?.ownerUserId,
      })

      await photosCollection.updateOne(
        { _id },
        {
          $set: {
            hash,
            dimensions: { width, height },
            'storage.url': finalUrl,
            'storage.thumbnailPath': mediumThumbnail,
            'storage.thumbnails': thumbnails,
            'storage.blurDataURL': blurDataURL,
            exif: exifData,
            iptcXmp: iptcXmpData ?? undefined,
            processingStatus: 'ready',
            updatedAt: new Date(),
          },
          $unset: { processingError: '', processingStartedAt: '' },
        },
      )

      this.logger.debug(
        `processPhotoAfterUpload: ${_id.toString()} → ready (${width}x${height}, ${Object.keys(thumbnails).length} thumbs)`,
      )
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error)
      this.logger.error(`processPhotoAfterUpload failed for ${_id.toString()}: ${msg}`)
      await photosCollection.updateOne(
        { _id },
        {
          $set: {
            processingStatus: 'failed',
            processingError: msg,
            updatedAt: new Date(),
          },
        },
      )
      throw error
    }
  }

  async uploadPhoto(
    fileBuffer: Buffer,
    originalFilename: string,
    mimeType: string,
    options: PhotoUploadOptions & { uploadedBy?: string } = {}
  ): Promise<PhotoUploadResult> {
    try {
      const db = mongoose.connection.db;
      
      if (!db) {
        throw new Error('Database connection not established');
      }

      // Ensure photos collection exists and indexes are created
      await this.ensurePhotosCollection(db)

      // Track existing photo ID if we're replacing
      let existingPhotoId: Types.ObjectId | null = null

      // Check if photo already exists
      const existenceCheck = await this.checkPhotoExists(
        fileBuffer,
        originalFilename,
        options.albumId
      )
      if (existenceCheck.exists) {
        const replace =
          Boolean(options.replaceIfExists || existenceCheck.shouldReplace) &&
          Boolean(existenceCheck.existingPhoto)
        if (replace) {
          this.logger.debug(
            `PhotoUploadService: replacing existing photo ${existenceCheck.existingPhoto._id} (${existenceCheck.reason})`,
          )
          existingPhotoId = existenceCheck.existingPhoto._id
          await this.deleteStoredPhotoFiles(
            existenceCheck.existingPhoto,
            options.alreadyInStorage?.path,
          )
        } else {
          return {
            success: false,
            skipped: true,
            photo: existenceCheck.existingPhoto,
            reason: existenceCheck.reason || 'Photo already exists',
            error: existenceCheck.reason || 'Photo already exists'
          }
        }
      }

      // Get album information if albumId is provided
      let album: any = null
      let storageProvider = options.storageProvider || 'local'
      
      if (options.albumId) {
        this.logger.debug(`PhotoUploadService: Looking up album with ID: ${options.albumId}`)
        try {
          const objectId = new ObjectId(options.albumId)
          album = await db.collection('albums').findOne({ _id: objectId })
          this.logger.debug(`PhotoUploadService: Album lookup result:`, album ? { _id: album._id?.toString(), alias: album.alias, name: album.name } : 'not found')
        } catch (error) {
          this.logger.error(`PhotoUploadService: Error looking up album:`, error)
          album = null
        }
        if (album && album.storageProvider) {
          storageProvider = album.storageProvider
        }
      } else {
        this.logger.debug('PhotoUploadService: No albumId provided, using default storage provider')
      }

      const storageCtx = await resolveOwnerStorageContext(
        album?.createdBy ? String(album.createdBy) : undefined,
      )

      // Get storage service from the new storage manager
      this.logger.debug(`PhotoUploadService: Getting storage service for provider: ${storageProvider}`)
      const storageService = await storageManager.getProvider(
        storageProvider as 'local' | 'google-drive' | 'aws-s3' | 'backblaze' | 'wasabi',
        storageCtx,
      )
      this.logger.debug(`PhotoUploadService: Storage service obtained: ${storageService.constructor.name}`)

      // Phase 1 CDN: when B2 is configured with a publicBaseUrl, emit direct CDN
      // URLs at upload time (`{publicBaseUrl}/{key}?v={hash}`) instead of the
      // /api/storage/serve/backblaze/... proxy URL. Empty publicBaseUrl => proxy
      // (unchanged behavior). Only applies to backblaze for now.
      const providerCfg = storageService.getConfig?.() ?? {}
      const publicBaseUrl =
        storageProvider === 'backblaze' && typeof providerCfg.publicBaseUrl === 'string'
          ? providerCfg.publicBaseUrl.trim()
          : ''

      // Hash of the original buffer — used as `?v=` cache-buster on CDN URLs so
      // replace-photo flows produce a fresh URL automatically. Computed early so
      // it's available when emitting both thumbnail and original URLs below.
      const hash = this.calculateHash(fileBuffer)

      // Generate unique filename
      const timestamp = Date.now()
      let filename = `${timestamp}-${originalFilename}`
      
      // Use album path if it exists (folders should be created when album is created)
      let albumPath = ''
      if (album && album.storagePath) {
        albumPath = album.storagePath
        this.logger.debug(`PhotoUploadService: Using album path: ${albumPath} for provider: ${storageProvider}`)
        
        // Verify album folder exists (especially important for visible storage)
        if (storageProvider === 'google-drive') {
          try {
            const folderExists = await storageService.folderExists(albumPath)
            if (!folderExists) {
              this.logger.warn(`PhotoUploadService: Album folder does not exist at path: ${albumPath}, uploadFile will attempt to create it`)
            } else {
              this.logger.debug(`PhotoUploadService: Album folder verified at path: ${albumPath}`)
            }
          } catch (error) {
            this.logger.warn(`PhotoUploadService: Could not verify album folder existence: ${error instanceof Error ? error.message : String(error)}`)
            // Continue anyway - uploadFile will handle folder creation
          }
        }
      } else {
        this.logger.debug(`PhotoUploadService: No album path, uploading to root`)
      }

      // Compress original image for web delivery (used for serving, not storage)
      const compressionResult = await ImageCompressionService.compressImage(fileBuffer, 'gallery')

      // Phase 1 CDN: when emitting direct CDN URLs we bypass the serve endpoint
      // (storage.controller.ts) that normally bakes EXIF orientation per request,
      // so apply the rotation once here and reset the orientation tag. Thumbnails
      // are already baked at orientation 1 by ThumbnailGenerator.
      let uploadBuffer = fileBuffer
      if (publicBaseUrl) {
        try {
          let pipeline = sharp(fileBuffer).rotate()
          if (mimeType === 'image/png') pipeline = pipeline.png()
          else if (mimeType === 'image/webp') pipeline = pipeline.webp()
          else pipeline = pipeline.jpeg({ quality: 95 })
          uploadBuffer = await pipeline.withMetadata({ orientation: 1 }).toBuffer()
        } catch (e) {
          this.logger.warn(
            `PhotoUploadService: EXIF orientation pre-bake failed, uploading original: ${e instanceof Error ? e.message : String(e)}`,
          )
          uploadBuffer = fileBuffer
        }
      }

      // Upload ORIGINAL file to storage (not compressed version)
      // This preserves the full quality and size of the original image.
      // When `alreadyInStorage` is set (direct-to-storage / presigned flow), the client
      // already PUT the original to storage; skip the redundant re-upload and reuse the
      // existing key. In that mode we can't pre-bake EXIF orientation (buffer was
      // consumed by the browser before we got a chance) — thumbnails still bake to
      // orientation 1 and the serve endpoint bakes on read for non-CDN URLs.
      const alreadyInStorage = options.alreadyInStorage
      let uploadResult: { fileId: string; path: string; folderId?: string; url: string }
      if (alreadyInStorage) {
        // Match the shape of storageService.uploadFile() so downstream code doesn't care.
        uploadResult = {
          fileId: alreadyInStorage.fileId || alreadyInStorage.path,
          path: alreadyInStorage.path,
          folderId: alreadyInStorage.folderId,
          url: buildPublicUrl({
            providerId: storageProvider,
            key: alreadyInStorage.path,
            publicBaseUrl,
            hash,
            ownerUserId: storageCtx?.ownerUserId,
          }),
        }
        // Presigned uploads use a key whose basename is the stored filename.
        // Drive folder import keeps a unique filename and leaves the original path as-is.
        if (!alreadyInStorage.keepGeneratedFilename) {
          const keyBasename = alreadyInStorage.path.split('/').pop()
          if (keyBasename) {
            filename = keyBasename
          }
        }
        this.logger.debug(
          `PhotoUploadService: skipping original upload, reusing existing key ${alreadyInStorage.path}`,
        )
      } else {
        this.logger.debug(`PhotoUploadService: Uploading ORIGINAL file ${filename} (${(uploadBuffer.length / 1024 / 1024).toFixed(2)}MB) to path: ${albumPath}`)
        uploadResult = await storageService.uploadFile(
          uploadBuffer,
          filename,
          mimeType,
          albumPath,
          {
            originalFilename,
            albumId: options.albumId,
            tags: options.tags,
            description: options.description || ''
          }
        )
        this.logger.debug(`PhotoUploadService: Upload result: ${JSON.stringify(uploadResult)}`)
      }

      // Generate multiple thumbnails
      const thumbnailBuffers = await ThumbnailGenerator.generateAllThumbnails(fileBuffer, filename)
      const thumbnails: Record<string, string> = {}
      
      // Upload each thumbnail size
      for (const [sizeName, buffer] of Object.entries(thumbnailBuffers)) {
        // Declare variables outside try block so they're accessible in catch
        const sizeConfig = ThumbnailGenerator.getThumbnailSize(sizeName as any)
        const thumbnailFilename = `${sizeName}-${filename}`
        
        // Build size-specific folder path
        // Use the album path + thumbnail folder name (e.g., /album-name/hero)
        // These folders should already exist (created when album was created)
        const sizeFolderPath = albumPath ? `${albumPath}/${sizeConfig.folder}` : sizeConfig.folder
        
        try {
          // Verify the thumbnail folder exists before uploading (especially for Google Drive)
          // This ensures we're using the correct existing folder, not creating duplicates
          if (storageProvider === 'google-drive' && albumPath) {
            try {
              const folderExists = await storageService.folderExists(sizeFolderPath)
              if (!folderExists) {
                this.logger.warn(`PhotoUploadService: Thumbnail folder ${sizeFolderPath} does not exist, uploadFile will create it`)
              } else {
                this.logger.debug(`PhotoUploadService: Thumbnail folder ${sizeFolderPath} verified`)
              }
            } catch (checkError) {
              this.logger.warn(`PhotoUploadService: Could not verify thumbnail folder existence: ${checkError instanceof Error ? checkError.message : String(checkError)}`)
              // Continue - uploadFile will handle folder creation if needed
            }
          }
          
          // Upload thumbnail - uploadFile will use existing folder or create if missing
          // Note: Don't pass 'size' in metadata as it conflicts with Google Drive API's reserved 'size' field
          this.logger.debug(`PhotoUploadService: Uploading ${sizeName} thumbnail (${(buffer.length / 1024).toFixed(2)}KB) to path: ${sizeFolderPath || 'root'}`)
          const thumbnailResult = await storageService.uploadFile(
            buffer,
            thumbnailFilename,
            'image/jpeg',
            sizeFolderPath,
            { 
              originalFile: filename, 
              thumbnailSize: sizeName  // Use 'thumbnailSize' instead of 'size' to avoid conflict
            }
          )
          
          this.logger.debug(`PhotoUploadService: Successfully uploaded ${sizeName} thumbnail:`, thumbnailResult.path)
          thumbnails[sizeName] = buildPublicUrl({
            providerId: storageProvider,
            key: thumbnailResult.path,
            publicBaseUrl,
            hash,
            ownerUserId: storageCtx?.ownerUserId,
          })
        } catch (error) {
          this.logger.error(`PhotoUploadService: Failed to upload ${sizeName} thumbnail:`, error)
          this.logger.error(`PhotoUploadService: Error details:`, {
            sizeName,
            thumbnailFilename,
            sizeFolderPath,
            albumPath,
            storageProvider,
            error: error instanceof Error ? {
              message: error.message,
              stack: error.stack,
              name: error.name,
              // Check if it's a StorageOperationError with more details
              ...(error as any).details ? { details: (error as any).details } : {}
            } : error
          })
          // Continue with other thumbnails even if one fails
          // This allows the photo to be uploaded even if some thumbnails fail
        }
      }
      
      // Generate blur placeholder for progressive loading
      const blurDataURL = await ThumbnailGenerator.generateBlurPlaceholder(fileBuffer)
      
      // Keep the original thumbnail for backward compatibility
      const mediumThumbnail = thumbnails.medium || thumbnails.small || Object.values(thumbnails)[0]

      // Extract EXIF data (use comprehensive extractor)
      const { ExifExtractor } = await import('./exif-extractor')
      const exifData = await ExifExtractor.extractExifData(fileBuffer)

      // Extract IPTC/XMP metadata (keywords, caption, copyright, creator, etc.)
      const { IptcXmpExtractor } = await import('./iptc-xmp-extractor')
      const iptcXmpData = await IptcXmpExtractor.extractIptcXmpData(fileBuffer)

      // Get image dimensions (after EXIF auto-rotation)
      // Sharp auto-rotates based on EXIF, so we need to account for orientation
      const imageInfo = await sharp(fileBuffer).metadata()
      let width = imageInfo.width || 0
      let height = imageInfo.height || 0
      
      // If there's an orientation tag that requires rotation, swap dimensions
      // Orientation values: 1=normal, 3=180°, 6=90°CW, 8=90°CCW
      // For 6 and 8, width and height are swapped in metadata
      if (imageInfo.orientation) {
        if (imageInfo.orientation === 6 || imageInfo.orientation === 8) {
          // Swap width and height for 90° rotations
          [width, height] = [height, width]
        }
      }
      
      const dimensions = {
        width,
        height
      }

      // Resolve uploader ObjectId (fallback to real system user if not provided)
      let uploaderObjectId: Types.ObjectId
      if (options.uploadedBy) {
        uploaderObjectId = new ObjectId(options.uploadedBy)
      } else {
        try {
          const systemUser = await db.collection('users').findOne({ username: 'system' })
          uploaderObjectId = systemUser?._id || new ObjectId('000000000000000000000000')
        } catch {
          uploaderObjectId = new ObjectId('000000000000000000000000')
        }
      }

      // Prepare photo data for database
      // If updating existing photo, preserve existing metadata (title, description, tags, uploadedBy, uploadedAt)
      let existingPhoto: any = null
      if (existingPhotoId) {
        existingPhoto = await db.collection('photos').findOne({ _id: existingPhotoId })
      }
      
      const photoData = {
        title: existingPhoto?.title || { en: options.title || originalFilename },
        description: existingPhoto?.description || { en: options.description || '' },
        filename,
        originalFilename,
        mimeType,
        size: compressionResult.compressed.length,
        originalSize: fileBuffer.length,
        compressionRatio: compressionResult.compressionRatio,
        hash,
        dimensions,
        storage: {
          provider: storageProvider,
          fileId: uploadResult.fileId,
          url: buildPublicUrl({
            providerId: storageProvider,
            key: uploadResult.path,
            publicBaseUrl,
            hash,
            ownerUserId: storageCtx?.ownerUserId,
          }),
          path: uploadResult.path,
          thumbnailPath: mediumThumbnail,
          thumbnails: thumbnails,
          blurDataURL: blurDataURL,
          folderId: uploadResult.folderId,
          ...(storageCtx ? { storageOwnerId: storageCtx.ownerUserId } : {}),
        },
        albumId: options.albumId ? new ObjectId(options.albumId) : null,
        tags: existingPhoto?.tags || options.tags || [],
        isPublished: existingPhoto?.isPublished !== undefined ? existingPhoto.isPublished : true,
        isLeading: existingPhoto?.isLeading !== undefined ? existingPhoto.isLeading : false,
        uploadedBy: existingPhoto?.uploadedBy || uploaderObjectId,
        uploadedAt: existingPhoto?.uploadedAt || new Date(),
        updatedAt: new Date(),
        exif: exifData,
        iptcXmp: iptcXmpData ?? undefined
      }

      // Save or update photo in database (native driver)
      const photosCollection = db.collection('photos')
      let savedPhoto: any
      
      if (existingPhotoId) {
        // Update existing record with new file references (preserve metadata)
        this.logger.debug(
          `PhotoUploadService: Updating existing photo record with new file references: ${JSON.stringify({
            photoId: existingPhotoId.toString(),
            albumId: photoData.albumId?.toString() || null,
            filename: photoData.filename,
            storageProvider: photoData.storage.provider,
          })}`,
        )

        // Update only file-related fields, preserve other metadata (title, description, tags, uploadedBy, uploadedAt, etc.)
        const updateResult = await photosCollection.updateOne(
          { _id: existingPhotoId },
          {
            $set: {
              filename: photoData.filename,
              originalFilename: photoData.originalFilename,
              mimeType: photoData.mimeType,
              size: photoData.size,
              originalSize: photoData.originalSize,
              compressionRatio: photoData.compressionRatio,
              hash: photoData.hash,
              dimensions: photoData.dimensions,
              storage: photoData.storage,
              updatedAt: new Date(),
              exif: photoData.exif,
              iptcXmp: photoData.iptcXmp,
              // Preserve: title, description, tags, people, location, uploadedBy, uploadedAt, isPublished, isLeading, albumId
            },
            $unset: { faceRecognition: '', processingError: '' },
          },
        )
        
        if (updateResult.matchedCount === 0) {
          throw new Error(`Failed to update photo record: ${existingPhotoId}`)
        }
        
        // Fetch the updated photo
        savedPhoto = await photosCollection.findOne({ _id: existingPhotoId })
        if (!savedPhoto) {
          throw new Error(`Failed to retrieve updated photo: ${existingPhotoId}`)
        }
        
        this.logger.debug(
          `PhotoUploadService: Photo record updated successfully: ${JSON.stringify({
            photoId: savedPhoto._id.toString(),
            albumId: savedPhoto.albumId?.toString() || null,
          })}`,
        )
        
        // Don't increment album count - it's the same photo, just with new files
      } else {
        // Insert new record
        this.logger.debug('PhotoUploadService: Saving new photo to database:', {
          albumId: photoData.albumId?.toString() || null,
          filename: photoData.filename,
          isPublished: photoData.isPublished,
          storageProvider: photoData.storage.provider
        })
        const insertResult = await photosCollection.insertOne(photoData)
        savedPhoto = { _id: insertResult.insertedId, ...photoData }
        this.logger.debug(
          `PhotoUploadService: Photo saved successfully: ${JSON.stringify({
            photoId: savedPhoto._id.toString(),
            albumId: savedPhoto.albumId?.toString() || null,
          })}`,
        )

        // Update album photo count if album exists (only for new photos)
        if (options.albumId) {
          try {
            await db.collection('albums').updateOne(
              { _id: new ObjectId(options.albumId) },
              { $inc: { photoCount: 1 } }
            )
          } catch (e) {
            this.logger.warn(`Failed to update album photo count: ${e instanceof Error ? e.message : String(e)}`)
          }
        }
      }

      return {
        success: true,
        photo: savedPhoto,
        thumbnailPath: mediumThumbnail,
        thumbnails: thumbnails,
        blurDataURL: blurDataURL,
        exifData
      }

    } catch (error) {
      this.logger.error(`Photo upload failed: ${error instanceof Error ? error.message : String(error)}`)
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Upload failed'
      }
    }
  }

  private static async generateThumbnail(imageBuffer: Buffer): Promise<Buffer> {
    try {
      return await sharp(imageBuffer)
        .resize(this.THUMBNAIL_WIDTH, this.THUMBNAIL_HEIGHT, {
          fit: 'inside',
          withoutEnlargement: true
        })
        .jpeg({ quality: this.THUMBNAIL_QUALITY })
        .toBuffer()
    } catch (error) {
      this.logger.error(`Thumbnail generation failed: ${error instanceof Error ? error.message : String(error)}`)
      throw new Error('Failed to generate thumbnail')
    }
  }

  private static async extractExifData(imageBuffer: Buffer): Promise<any> {
    try {
      const ExifParser = require('exif-parser')
      const parser = ExifParser.create(imageBuffer)
      const result = parser.parse()
      
      if (!result.tags) {
        return null
      }

      // Extract relevant EXIF data
      const exifData: any = {}
      
      // Camera information
      if (result.tags.Make) exifData.make = result.tags.Make
      if (result.tags.Model) exifData.model = result.tags.Model
      
      // Date and time
      if (result.tags.DateTime) {
        exifData.dateTime = new Date(result.tags.DateTime)
      }
      
      // Camera settings
      if (result.tags.ExposureTime) exifData.exposureTime = result.tags.ExposureTime
      if (result.tags.FNumber) exifData.fNumber = result.tags.FNumber
      if (result.tags.ISO) exifData.iso = result.tags.ISO
      if (result.tags.FocalLength) exifData.focalLength = result.tags.FocalLength
      
      // GPS information
      if (result.tags.GPSLatitude && result.tags.GPSLongitude) {
        exifData.gps = {
          latitude: result.tags.GPSLatitude,
          longitude: result.tags.GPSLongitude
        }
        if (result.tags.GPSAltitude) {
          exifData.gps.altitude = result.tags.GPSAltitude
        }
      }
      
      // Software and copyright
      if (result.tags.Software) exifData.software = result.tags.Software
      if (result.tags.Copyright) exifData.copyright = result.tags.Copyright
      
      return Object.keys(exifData).length > 0 ? exifData : null
    } catch (error) {
      this.logger.warn(`Failed to extract EXIF data: ${error instanceof Error ? error.message : String(error)}`)
      return null
    }
  }



  // Folder creation is handled when albums are created, not during photo upload

  /**
   * Upload photos from a local folder
   */
  async uploadFromFolder(
    folderPath: string,
    options: PhotoUploadOptions & { uploadedBy?: string } = {}
  ): Promise<UploadReport> {
    const report: UploadReport = {
      total: 0,
      successful: 0,
      skipped: 0,
      failed: 0,
      successes: [],
      skippedItems: [],
      failures: []
    }

    try {
      // Check if folder exists
      const stats = await fs.stat(folderPath)
      if (!stats.isDirectory()) {
        report.failures.push({
          filename: folderPath,
          error: 'Path is not a directory'
        })
        report.failed = 1
        report.total = 1
        return report
      }

      // Read all files from folder
      const files = await fs.readdir(folderPath)
      const imageExtensions = ['.jpg', '.jpeg', '.png', '.gif', '.bmp', '.webp', '.tiff', '.tif']
      
      const imageFiles = files.filter(file => {
        const ext = path.extname(file).toLowerCase()
        return imageExtensions.includes(ext)
      })

      report.total = imageFiles.length

      // Process each image file
      for (const file of imageFiles) {
        const filePath = path.join(folderPath, file)
        try {
          // Read file
          const fileBuffer = await fs.readFile(filePath)
          
          // Determine MIME type from extension
          const ext = path.extname(file).toLowerCase()
          const mimeTypes: Record<string, string> = {
            '.jpg': 'image/jpeg',
            '.jpeg': 'image/jpeg',
            '.png': 'image/png',
            '.gif': 'image/gif',
            '.bmp': 'image/bmp',
            '.webp': 'image/webp',
            '.tiff': 'image/tiff',
            '.tif': 'image/tiff'
          }
          const mimeType = mimeTypes[ext] || 'image/jpeg'

          // Upload photo
          const result = await this.uploadPhoto(
            fileBuffer,
            file,
            mimeType,
            options
          )

          if (result.success) {
            report.successful++
            report.successes.push({
              filename: file,
              photoId: result.photo?._id?.toString(),
              message: 'Uploaded successfully'
            })
          } else if (result.skipped) {
            report.skipped++
            report.skippedItems.push({
              filename: file,
              reason: result.reason || 'Already exists'
            })
          } else {
            report.failed++
            report.failures.push({
              filename: file,
              error: result.error || 'Upload failed'
            })
          }
        } catch (error) {
          report.failed++
          report.failures.push({
            filename: file,
            error: error instanceof Error ? error.message : 'Unknown error'
          })
        }
      }
    } catch (error) {
      report.failures.push({
        filename: folderPath,
        error: error instanceof Error ? error.message : 'Failed to read folder'
      })
      report.failed++
      report.total = 1
    }

    return report
  }

  private emptyUploadReport(): UploadReport {
    return {
      total: 0,
      successful: 0,
      skipped: 0,
      failed: 0,
      successes: [],
      skippedItems: [],
      failures: [],
    }
  }

  private rememberDriveImportJob(job: DriveImportJobInternal): void {
    this.driveImportJobs.set(job.jobId, job)
    if (this.driveImportJobs.size <= 40) return
    const oldest = this.driveImportJobs.keys().next().value
    if (oldest && oldest !== job.jobId) this.driveImportJobs.delete(oldest)
  }

  /**
   * Import photos that are already in a Google Drive folder.
   * `folderPath` is relative to the Drive root configured in Admin → Storage.
   * Each image is registered with the same pipeline as an upload (duplicate check,
   * thumbnails, EXIF, database row). The original file stays in that folder.
   */
  async beginDriveFolderImport(options: {
    folderPath: string
    albumId: string
    replaceIfExists?: boolean
    uploadedBy?: string
    role?: string
  }): Promise<DriveImportStart> {
    if (!options.albumId || !ObjectId.isValid(options.albumId)) {
      return { ok: false, status: 400, error: 'Choose an album before importing photos.' }
    }
    if (!options.uploadedBy) {
      return { ok: false, status: 401, error: 'Authentication required' }
    }

    const db = mongoose.connection.db
    if (!db) {
      return { ok: false, status: 500, error: 'Database connection not established' }
    }

    const album = await db.collection('albums').findOne({ _id: new ObjectId(options.albumId) })
    if (!album) {
      return { ok: false, status: 404, error: 'Album not found' }
    }

    const createdBy = album.createdBy?.toString?.() ?? (album.createdBy ? String(album.createdBy) : '')
    if (options.role === 'owner' && createdBy !== options.uploadedBy) {
      return { ok: false, status: 403, error: 'You can only import photos into albums you created' }
    }

    const storageProvider = album.storageProvider || 'local'
    if (storageProvider !== 'google-drive') {
      return {
        ok: false,
        status: 400,
        error: 'Import from a Drive folder works when this album uses Google Drive storage.',
      }
    }

    // Empty path → the album’s own Drive folder (storagePath).
    const folderPath =
      normalizeStorageFolderPath(options.folderPath || '') ||
      normalizeStorageFolderPath(String(album.storagePath || ''))
    if (!folderPath) {
      return {
        ok: false,
        status: 400,
        error: 'Enter a folder path relative to the Drive root, such as 2024/italy.',
      }
    }

    try {
      const storageCtx = await resolveOwnerStorageContext(createdBy || undefined)
      const service = await storageManager.getProvider('google-drive', storageCtx)
      const lookup = (service as {
        lookupFolder?: (path: string) => Promise<{ ok: true; folderId: string; path: string } | { ok: false; message: string }>
      }).lookupFolder
      if (typeof lookup === 'function') {
        const found = await lookup.call(service, folderPath)
        if (!found.ok) {
          return { ok: false, status: 400, error: found.message }
        }
      } else {
        const exists = await service.folderExists(folderPath)
        if (!exists) {
          return {
            ok: false,
            status: 400,
            error: `No folder "${folderPath}" inside the Drive folder set in Admin → Storage.`,
          }
        }
      }
    } catch (error) {
      return {
        ok: false,
        status: 400,
        error: error instanceof Error ? error.message : 'Could not read the Drive folder',
      }
    }

    await db.collection('albums').updateOne(
      { _id: album._id },
      { $set: { importSourcePath: folderPath, updatedAt: new Date() } },
    )

    const job: DriveImportJobInternal = {
      jobId: randomUUID(),
      userId: options.uploadedBy,
      status: 'running',
      progress: 0,
      total: 0,
      report: this.emptyUploadReport(),
    }
    this.rememberDriveImportJob(job)
    void this.runDriveFolderImport(job, {
      folderPath,
      albumId: options.albumId,
      replaceIfExists: Boolean(options.replaceIfExists),
      uploadedBy: options.uploadedBy,
    }).catch((error) => {
      job.status = 'failed'
      job.error = error instanceof Error ? error.message : 'Import failed'
    })
    return { ok: true, jobId: job.jobId }
  }

  getDriveFolderImport(jobId: string, userId: string): DriveImportJobView | null {
    const job = this.driveImportJobs.get(jobId)
    if (!job || job.userId !== userId) return null
    return {
      jobId: job.jobId,
      status: job.status,
      progress: job.progress,
      total: job.total,
      current: job.current,
      error: job.error,
      report: job.report,
      locationSummary: job.locationSummary,
    }
  }

  private async runDriveFolderImport(
    job: DriveImportJobInternal,
    options: { folderPath: string; albumId: string; replaceIfExists: boolean; uploadedBy: string },
  ): Promise<void> {
    const report = job.report
    try {
      const db = mongoose.connection.db
      if (!db) throw new Error('Database connection not established')
      const album = await db.collection('albums').findOne({ _id: new ObjectId(options.albumId) })
      if (!album) throw new Error('Album not found')
      const createdBy = album.createdBy?.toString?.() ?? (album.createdBy ? String(album.createdBy) : '')
      const storageCtx = await resolveOwnerStorageContext(createdBy || undefined)
      const service = await storageManager.getProvider('google-drive', storageCtx)
      const listAllFiles = (service as { listAllFiles?: (folderPath: string) => Promise<Array<{
        fileId: string
        name: string
        path: string
        mimeType: string
        folderId?: string
      }>> }).listAllFiles
      if (typeof listAllFiles !== 'function') {
        throw new Error('This storage provider cannot list a Drive folder')
      }
      const listed = await listAllFiles.call(service, options.folderPath)
      const images = listed.filter((file) => isImportableImageFile(file.name, file.mimeType))
      job.total = images.length
      report.total = images.length
      this.logger.log(
        `Drive import ${job.jobId}: ${images.length} photo(s) in ${options.folderPath}`,
      )

      const downloadById = (service as { getFileBufferById?: (fileId: string) => Promise<Buffer | null> }).getFileBufferById

      const locationsFile = listed.find((file) => file.name.toLowerCase() === 'locations.json')
      let locationsByFile = new Map<string, PhotoLocationEntry>()
      const locationsApplied = new Set<string>()
      if (locationsFile) {
        job.locationSummary = { fileFound: true, entries: 0, created: 0, assigned: 0, unmatched: 0 }
        try {
          const raw = typeof downloadById === 'function'
            ? await downloadById.call(service, locationsFile.fileId)
            : await service.getFileBuffer(locationsFile.path)
          if (!raw || raw.length === 0) throw new Error('locations.json is empty')
          locationsByFile = indexPhotoLocations(parsePhotoLocationsJson(raw.toString('utf8')))
          job.locationSummary.entries = locationsByFile.size
        } catch (error) {
          job.locationSummary.error = error instanceof Error ? error.message : 'Could not read locations.json'
          locationsByFile = new Map()
        }
      }
      const locationAssigner = locationsByFile.size > 0 && ObjectId.isValid(options.uploadedBy)
        ? createImportedLocationAssigner(db as any, options.uploadedBy)
        : null
      const applyLocation = async (filename: string, photoId: unknown) => {
        if (!locationAssigner || !job.locationSummary || photoId == null) return
        const entry = locationsByFile.get(filename.toLowerCase())
        if (!entry) return
        const outcome = await locationAssigner.assign(photoId as string, entry)
        locationsApplied.add(filename.toLowerCase())
        if (outcome.createdPlace) job.locationSummary.created++
        if (outcome.assigned) job.locationSummary.assigned++
      }

      for (const file of images) {
        job.current = file.name
        try {
          const buffer = typeof downloadById === 'function'
            ? await downloadById.call(service, file.fileId)
            : await service.getFileBuffer(file.path)
          if (!buffer || buffer.length === 0) {
            report.failed++
            report.failures.push({ filename: file.name, error: 'Could not download the file from Drive' })
            job.progress++
            continue
          }
          const result = await this.uploadPhoto(
            buffer,
            file.name,
            mimeTypeForImport(file.name, file.mimeType),
            {
              albumId: options.albumId,
              uploadedBy: options.uploadedBy,
              replaceIfExists: options.replaceIfExists,
              alreadyInStorage: {
                path: file.path,
                fileId: file.fileId,
                folderId: file.folderId,
                keepGeneratedFilename: true,
              },
            },
          )
          if (result.success) {
            report.successful++
            report.successes.push({
              filename: file.name,
              photoId: result.photo?._id?.toString(),
              message: 'Imported successfully',
            })
            await applyLocation(file.name, result.photo?._id)
          } else if (result.skipped) {
            report.skipped++
            report.skippedItems.push({
              filename: file.name,
              reason: result.reason || 'Already exists',
            })
            await applyLocation(file.name, result.photo?._id)
          } else {
            report.failed++
            report.failures.push({
              filename: file.name,
              error: result.error || 'Import failed',
            })
          }
        } catch (error) {
          report.failed++
          report.failures.push({
            filename: file.name,
            error: error instanceof Error ? error.message : 'Import failed',
          })
        }
        job.progress++
      }

      if (job.locationSummary && !job.locationSummary.error) {
        let unmatched = 0
        for (const filename of locationsByFile.keys()) {
          if (!locationsApplied.has(filename)) unmatched++
        }
        job.locationSummary.unmatched = unmatched
      }

      job.current = undefined
      job.status = 'completed'
      this.logger.log(
        `Drive import ${job.jobId} finished: ${report.successful} added, ${report.skipped} skipped, ${report.failed} failed`,
      )
    } catch (error) {
      job.status = 'failed'
      job.error = error instanceof Error ? error.message : 'Import failed'
      this.logger.error(`Drive import ${job.jobId} failed: ${job.error}`)
    }
  }

  private async ensurePhotosCollection(db: any): Promise<void> {
    try {
      const existing = await db.listCollections({ name: 'photos' }).toArray()
      if (existing.length === 0) {
        await db.createCollection('photos')
        try {
          await db.collection('photos').createIndex({ albumId: 1 })
          await db.collection('photos').createIndex({ uploadedBy: 1 })
          await db.collection('photos').createIndex({ isPublished: 1 })
          await db.collection('photos').createIndex({ tags: 1 })
          await db.collection('photos').createIndex({ uploadedAt: -1 })
          await db.collection('photos').createIndex({ filename: 1 }, { unique: true })
          await db.collection('photos').createIndex({ hash: 1 })
          await db.collection('photos').createIndex({ originalFilename: 1, size: 1 })
        } catch (e) {
          this.logger.warn(`Index creation warning: ${e instanceof Error ? e.message : String(e)}`)
        }
      }
    } catch (e) {
      this.logger.warn(`Failed to ensure photos collection: ${e instanceof Error ? e.message : String(e)}`)
    }
  }
}
