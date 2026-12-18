import { IsOptional, IsBoolean, IsArray, IsString, IsObject, IsNumber } from 'class-validator';
import { MultiLangText } from '../../types/multi-lang';

/**
 * DTO for updating an existing photo.
 * Used by PUT /api/admin/photos/:id.
 */
export class UpdatePhotoDto {
	@IsOptional()
	title?: string | MultiLangText;
	
	@IsOptional()
	description?: string | MultiLangText;

	/** Short line shown under the place on the album. */
	@IsString()
	@IsOptional()
	landmark?: string;
	
	@IsBoolean()
	@IsOptional()
	isPublished?: boolean;
	
	@IsBoolean()
	@IsOptional()
	isLeading?: boolean;
	
	@IsBoolean()
	@IsOptional()
	isGalleryLeading?: boolean;
	
	@IsArray()
	@IsString({ each: true })
	@IsOptional()
	tags?: string[];
	
	@IsArray()
	@IsString({ each: true })
	@IsOptional()
	people?: string[];
	
	@IsString()
	@IsOptional()
	location?: string | null;
	
	@IsObject()
	@IsOptional()
	exif?: Record<string, unknown>;
	
	@IsObject()
	@IsOptional()
	metadata?: Record<string, unknown>;

	@IsObject()
	@IsOptional()
	iptcXmp?: Record<string, unknown>;

	/** Display rotation in degrees (0, 90, -90, 180). Applied when displaying; file unchanged. */
	@IsNumber()
	@IsOptional()
	rotation?: number;
}
