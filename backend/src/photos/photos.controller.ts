import {
  Controller,
  Get,
  Post,
  Param,
  Query,
  Body,
  UseInterceptors,
  UploadedFile,
  BadRequestException,
  HttpException,
  NotFoundException,
  HttpCode,
  HttpStatus,
  Req,
  Logger,
  UseGuards,
} from '@nestjs/common';
import { Request } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { PhotosService } from './photos.service';
import { PhotoUploadService } from '../services/photo-upload';
import { AdminOrOwnerGuard } from '../common/guards/admin-or-owner.guard';
import { FileUploadInterceptor } from '../common/interceptors/file-upload.interceptor';
import { AnalyticsEventService } from '../analytics/analytics-event.service';
import type { MulterIncomingFile } from '../common/types/multer-incoming-file';

@Controller('photos')
export class PhotosController {
  private readonly logger = new Logger(PhotosController.name);
  constructor(
    private readonly photosService: PhotosService,
    private readonly photoUploadService: PhotoUploadService,
    private readonly analyticsEventService: AnalyticsEventService,
  ) {}

  private ownerSiteIdFromReq(req: Request): string | undefined {
    const siteContext = (req as any).siteContext as { type?: string; ownerId?: string } | undefined;
    if (siteContext?.type === 'owner-site' && siteContext.ownerId) {
      return siteContext.ownerId;
    }
    return undefined;
  }

  @Get('gallery-leading')
  async findGalleryLeading(@Req() req: Request, @Query('limit') limit?: string) {
    const limitNum = limit ? parseInt(limit, 10) || 5 : 5;
    const ownerSiteId = this.ownerSiteIdFromReq(req);
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0]?.trim();
    this.logger.log(
      `gallery-leading GET limit=${limitNum} ownerSiteId=${ownerSiteId ?? 'none'} host=${host || 'unknown'}`,
    );
    return this.photosService.findGalleryLeading(limitNum, ownerSiteId);
  }

  @Get()
  async findAll(@Req() req: Request, @Query('page') page?: string, @Query('limit') limit?: string) {
    const pageNum = page ? parseInt(page, 10) || 1 : 1;
    const limitNum = limit ? parseInt(limit, 10) || 20 : 20;
    return this.photosService.findAll(pageNum, limitNum, this.ownerSiteIdFromReq(req));
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Req() req: Request) {
    const photo = await this.photosService.findOne(id, this.ownerSiteIdFromReq(req));
    
    // Log photo view
    if (photo?._id) {
      const user = (req as any).user;
      const ipAddress = req.ip || req.headers['x-forwarded-for'] || req.socket.remoteAddress;
      const userAgent = req.headers['user-agent'];
      const albumId = photo.albumId?.toString();
      this.analyticsEventService.logPhotoView(photo._id.toString(), {
        userId: user?.id,
        ipAddress: typeof ipAddress === 'string' ? ipAddress : undefined,
        userAgent,
        albumId,
        referrer: req.headers.referer,
      }).catch(() => {}); // Don't block on analytics
    }
    
    return photo;
  }

  @Post('upload')
  @HttpCode(HttpStatus.CREATED)
  @UseInterceptors(
    FileInterceptor('file', {
      limits: {
        fileSize: 100 * 1024 * 1024, // 100MB
      },
    }),
    FileUploadInterceptor,
  )
  async upload(
    @UploadedFile() file: MulterIncomingFile,
    @Query('albumId') albumId?: string,
    @Query('title') title?: string,
    @Query('description') description?: string,
    @Query('tags') tags?: string,
    @Query('replaceIfExists') replaceIfExists?: string,
    @Body('albumId') bodyAlbumId?: string,
    @Body('title') bodyTitle?: string,
    @Body('description') bodyDescription?: string,
    @Body('tags') bodyTags?: string | string[],
    @Body('replaceIfExists') bodyReplaceIfExists?: boolean | string,
    @Req() request?: Request,
  ) {
    if (!file) {
      throw new BadRequestException('No file provided');
    }
    const fileBuffer = file.buffer;
    if (!fileBuffer) {
      throw new BadRequestException('File has no in-memory buffer; cannot upload');
    }

    // Also try to get albumId from request.body (multer stores FormData fields there)
    const requestBodyAlbumId = request?.body?.albumId;
    const resolvedAlbumId = albumId || bodyAlbumId || requestBodyAlbumId;
    const resolvedTitle = title || bodyTitle;
    const resolvedDescription = description || bodyDescription;
    const rawTags = tags || bodyTags;
    
    this.logger.debug(`[Photo Upload Controller] Upload parameters: ${JSON.stringify({
      queryAlbumId: albumId,
      bodyAlbumId: bodyAlbumId,
      requestBodyAlbumId: requestBodyAlbumId,
      resolvedAlbumId: resolvedAlbumId,
      title: resolvedTitle,
      filename: file.originalname,
      size: file.size,
      requestBodyKeys: request?.body ? Object.keys(request.body) : []
    })}`);
    
    let parsedTags: string[] = [];
    if (Array.isArray(rawTags)) {
      parsedTags = rawTags;
    } else if (typeof rawTags === 'string' && rawTags.length > 0) {
      try {
        parsedTags = JSON.parse(rawTags);
      } catch {
        // Performance: Combine map+filter into single reduce to avoid two passes
        parsedTags = rawTags.split(',').reduce((acc: string[], value: string) => {
          const trimmed = value.trim();
          if (trimmed) acc.push(trimmed);
          return acc;
        }, []);
      }
    }

    // Parse replaceIfExists flag (can come from query, body, or request.body)
    const requestBodyReplaceIfExists = request?.body?.replaceIfExists;
    const replaceIfExistsValue = bodyReplaceIfExists !== undefined 
      ? bodyReplaceIfExists 
      : requestBodyReplaceIfExists !== undefined
        ? requestBodyReplaceIfExists === 'true' || requestBodyReplaceIfExists === true || requestBodyReplaceIfExists === '1'
        : replaceIfExists !== undefined 
          ? replaceIfExists === 'true' || replaceIfExists === '1'
          : false;
    
    const result = await this.photoUploadService.uploadPhoto(
      fileBuffer,
      file.originalname,
      file.mimetype,
      {
        albumId: resolvedAlbumId,
        title: resolvedTitle,
        description: resolvedDescription,
        tags: parsedTags,
        replaceIfExists: replaceIfExistsValue === true || replaceIfExistsValue === 'true' || replaceIfExistsValue === '1',
      },
    );

    if (!result.success) {
      if (result.skipped) {
        // Return 200 with skipped status instead of error
        return {
          skipped: true,
          reason: result.reason,
          message: result.reason || 'Photo already exists'
        };
      }
      throw new BadRequestException(result.error || 'Upload failed');
    }

    return result.photo;
  }

  /**
   * Direct-to-storage photo upload — two-step, mirrors /videos/upload-init +
   * /videos/upload-finalize. Client PUTs the original directly to storage
   * (S3-compatible providers only), bypassing SvelteKit/nginx/Cloudflare body
   * limits. Backend downloads the buffer after the PUT to run EXIF and
   * thumbnail generation. For providers without presign support the response
   * is `{ supported: false }` and the client falls back to POST /photos/upload.
   */
  @Post('upload-init')
  @HttpCode(HttpStatus.OK)
  async uploadInit(
    @Body()
    body: {
      albumId?: string
      originalFilename?: string
      mimeType?: string
      size?: number
      hash?: string
    },
    @Req() req: Request,
  ) {
    if (!body.originalFilename) throw new BadRequestException('originalFilename is required');
    if (!body.mimeType) throw new BadRequestException('mimeType is required');
    if (!body.size || body.size <= 0) throw new BadRequestException('size must be a positive number');
    if (!body.hash) throw new BadRequestException('hash (client-computed SHA-256) is required');

    const user = (req as any).user as { id?: string } | undefined;
    return this.photoUploadService.initPresignedUpload({
      albumId: body.albumId,
      originalFilename: body.originalFilename,
      mimeType: body.mimeType,
      size: body.size,
      hash: body.hash,
      uploadedBy: user?.id,
    });
  }

  @Post('upload-finalize')
  @HttpCode(HttpStatus.CREATED)
  async uploadFinalize(
    @Body()
    body: {
      key?: string
      albumId?: string
      originalFilename?: string
      mimeType?: string
      size?: number
      title?: string
      description?: string
    },
    @Req() req: Request,
  ) {
    if (!body.key) throw new BadRequestException('key is required');
    if (!body.originalFilename) throw new BadRequestException('originalFilename is required');
    if (!body.mimeType) throw new BadRequestException('mimeType is required');
    if (!body.size || body.size <= 0) throw new BadRequestException('size must be a positive number');

    const user = (req as any).user as { id?: string } | undefined;
    const result = await this.photoUploadService.finalizePresignedUpload({
      key: body.key,
      albumId: body.albumId,
      originalFilename: body.originalFilename,
      mimeType: body.mimeType,
      size: body.size,
      title: body.title,
      description: body.description,
      uploadedBy: user?.id,
    });
    if (!result.success) {
      if (result.skipped) {
        return { skipped: true, reason: result.reason, message: result.reason };
      }
      throw new BadRequestException(result.error || 'Finalize failed');
    }
    return result.photo;
  }

  @Post('import-from-drive')
  @UseGuards(AdminOrOwnerGuard)
  @HttpCode(HttpStatus.OK)
  async importFromDrive(
    @Body() body: { folderPath?: string; albumId?: string; replaceIfExists?: boolean },
    @Req() req: Request,
  ) {
    const user = (req as any).user as { id?: string; role?: string } | undefined;
    const started = await this.photoUploadService.beginDriveFolderImport({
      folderPath: body?.folderPath || '',
      albumId: body?.albumId || '',
      replaceIfExists: Boolean(body?.replaceIfExists),
      uploadedBy: user?.id,
      role: user?.role,
    });
    if (!started.ok) {
      throw new HttpException(started.error, started.status);
    }
    return { jobId: started.jobId };
  }

  @Get('import-from-drive/:jobId')
  @UseGuards(AdminOrOwnerGuard)
  async importFromDriveStatus(@Param('jobId') jobId: string, @Req() req: Request) {
    const user = (req as any).user as { id?: string } | undefined;
    const job = this.photoUploadService.getDriveFolderImport(jobId, user?.id || '');
    if (!job) {
      throw new NotFoundException('Import job not found');
    }
    return job;
  }

  @Post('upload-from-folder')
  @HttpCode(HttpStatus.OK)
  async uploadFromFolder(
    @Body('folderPath') folderPath: string,
    @Body('albumId') albumId?: string,
    @Body('title') title?: string,
    @Body('description') description?: string,
    @Body('tags') tags?: string | string[],
  ) {
    if (!folderPath) {
      throw new BadRequestException('folderPath is required');
    }

    let parsedTags: string[] = [];
    if (Array.isArray(tags)) {
      parsedTags = tags;
    } else if (typeof tags === 'string' && tags.length > 0) {
      try {
        parsedTags = JSON.parse(tags);
      } catch {
        // Performance: Combine map+filter into single reduce to avoid two passes
        parsedTags = tags.split(',').reduce((acc: string[], value: string) => {
          const trimmed = value.trim();
          if (trimmed) acc.push(trimmed);
          return acc;
        }, []);
      }
    }

    const report = await this.photoUploadService.uploadFromFolder(
      folderPath,
      {
        albumId,
        title,
        description,
        tags: parsedTags,
      }
    );

    return report;
  }
}
