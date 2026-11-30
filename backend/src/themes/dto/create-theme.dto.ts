import { IsString, IsOptional, IsObject, IsIn } from 'class-validator';

export class CreateThemeDto {
  @IsString()
  name: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsString()
  @IsIn(['noir', 'studio', 'atelier', 'paper', 'cinematic'])
  baseTemplate: string;

  @IsOptional()
  @IsString()
  @IsIn(['light', 'dark', 'highContrast', 'muted'])
  basePalette?: string;

  @IsOptional()
  @IsObject()
  customColors?: Record<string, string>;

  @IsOptional()
  @IsObject()
  customFonts?: Record<string, string | { family?: string; size?: string; weight?: string }>;

  @IsOptional()
  @IsObject()
  customLayout?: Record<string, unknown>;

  @IsOptional()
  @IsObject()
  componentVisibility?: Record<string, boolean>;

  @IsOptional()
  @IsObject()
  headerConfig?: Record<string, unknown>;

  @IsOptional()
  @IsString()
  @IsIn(['clean-white', 'glass-dark', 'paper', 'cinematic', 'session-soft'])
  albumLook?: string;

  @IsOptional()
  @IsString()
  albumCard?: string;

  @IsOptional()
  @IsString()
  photoCard?: string;
}
