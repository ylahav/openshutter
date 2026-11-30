import { IsArray, IsOptional } from 'class-validator';

/**
 * Replace the album's photo groups. Body: `{ groups: [...] }`.
 * Each group: `{ _id?, title, description, photoIds, order? }`.
 */
export class UpdatePhotoGroupsDto {
	@IsArray()
	@IsOptional()
	groups?: unknown[];
}
