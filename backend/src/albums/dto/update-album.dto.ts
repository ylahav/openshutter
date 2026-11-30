import { IsString, IsOptional, IsBoolean, IsArray, IsNumber, IsIn } from 'class-validator';
import { ALBUM_LOOK_IDS } from '../../common/utils/album-looks';
import { MultiLangText } from '../../types/multi-lang';

/**
 * DTO for updating an existing album.
 * Used by PUT /api/admin/albums/:id.
 */
export class UpdateAlbumDto {
	@IsOptional()
	name?: string | MultiLangText;

	@IsOptional()
	description?: string | MultiLangText;

	@IsBoolean()
	@IsOptional()
	isPublic?: boolean;

	@IsBoolean()
	@IsOptional()
	isPublished?: boolean;

	@IsBoolean()
	@IsOptional()
	isFeatured?: boolean;

	@IsBoolean()
	@IsOptional()
	showExifData?: boolean;

	@IsNumber()
	@IsOptional()
	order?: number;

	@IsArray()
	@IsOptional()
	tags?: string[];

	@IsArray()
	@IsOptional()
	people?: string[];

	@IsString()
	@IsOptional()
	location?: string | null;

	/** Restrict access: user IDs that can access this album (when private). */
	@IsArray()
	@IsOptional()
	allowedUsers?: string[];

	/** Restrict access: group aliases that can access this album (when private). */
	@IsArray()
	@IsOptional()
	allowedGroups?: string[];

	@IsOptional()
	metadata?: Record<string, unknown>;

	/** Per-album presentation look. Empty string clears the override (inherit theme/pack). */
	@IsOptional()
	@IsIn(['', ...ALBUM_LOOK_IDS])
	lookId?: string | null;
}
