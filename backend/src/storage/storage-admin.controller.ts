import { Controller, Get, Put, Patch, Post, Body, Param, Query, UseGuards, BadRequestException, Logger, UsePipes, ValidationPipe } from '@nestjs/common';
import { AdminGuard } from '../common/guards/admin.guard';
import { storageConfigService } from '../services/storage/config';
import { StorageManager } from '../services/storage/manager';
import type { StorageProviderId } from '../services/storage/types';
import { resolveGoogleOAuthRedirectUri } from '../services/storage/google-oauth-redirect';
import { resolveGoogleDriveStorageType, mergeGoogleDriveStorageTypeFields } from '../services/storage/google-drive-storage-type';
import { buildGoogleDriveTestDebugFromDb } from '../services/storage/google-drive-config-debug';
import { StorageTreeService } from './storage-tree.service';

@Controller('admin/storage')
@UseGuards(AdminGuard)
export class StorageAdminController {
  private readonly logger = new Logger(StorageAdminController.name);

  constructor(private readonly storageTreeService: StorageTreeService) {}

  private parseEnabledFlag(value: unknown): boolean | undefined {
    if (value === true || value === 'true' || value === 1) return true;
    if (value === false || value === 'false' || value === 0) return false;
    return undefined;
  }

  /**
   * Enable or disable a provider without touching credentials/config.
   * Path: PATCH /api/admin/storage/:providerId/enabled
   */
  @Patch(':providerId/enabled')
  @UsePipes(new ValidationPipe({ whitelist: false, transform: true }))
  async setProviderEnabled(
    @Param('providerId') providerId: string,
    @Body() body: { enabled?: boolean; isEnabled?: boolean },
  ) {
    const enabledFlag = this.parseEnabledFlag(body?.enabled ?? body?.isEnabled);
    if (enabledFlag === undefined) {
      throw new BadRequestException('Request body must include enabled: true or false');
    }
    this.logger.log(
      `[setProviderEnabled] ${providerId} -> ${enabledFlag}`,
    );
    StorageManager.getInstance().removeFromCache(providerId as StorageProviderId);
    const result = await storageConfigService.setProviderEnabled(
      providerId as StorageProviderId,
      enabledFlag,
    );
    return result;
  }

  /**
   * Get all storage configurations
   * Path: GET /api/admin/storage
   */
  @Get()
  async getAllConfigs() {
    try {
      // Force fresh read from MongoDB for admin UI (avoid stale 5-minute cache).
      const configs = await storageConfigService.getAllConfigsFresh();
      
      // Initialize defaults if no configs exist
      if (!configs || configs.length === 0) {
        await storageConfigService.initializeDefaultConfigs();
        return await storageConfigService.getAllConfigs();
      }
      
      // Ensure all configs have the proper structure and remove any duplicate top-level fields
      const flattenConfig = (obj: any, depth = 0): any => {
        if (depth > 5 || !obj || typeof obj !== 'object') return obj ?? {};
        const flattened: any = {};
        Object.keys(obj).forEach((key) => {
          if (key === 'isEnabled') return;
          if (key === 'config' && typeof obj[key] === 'object' && obj[key] !== null) {
            const nestedFlattened = flattenConfig(obj[key], depth + 1);
            Object.keys(nestedFlattened).forEach((nestedKey) => {
              if (nestedKey === 'storageType') {
                flattened.storageType = mergeGoogleDriveStorageTypeFields(
                  flattened.storageType,
                  nestedFlattened.storageType,
                );
              } else {
                flattened[nestedKey] = nestedFlattened[nestedKey];
              }
            });
          } else if (obj[key] !== undefined && obj[key] !== null) {
            flattened[key] = obj[key];
          }
        });
        return flattened;
      };

      const normalizedConfigs = configs.map(config => {
        // Create a clean config object with only the fields we want
        // Remove isEnabled from config object if it exists (it should only be at root level)
        const rawConfigObj = config.config || {};
        const { isEnabled: _, ...cleanConfigObj } = flattenConfig(rawConfigObj);
        if (config.providerId === 'google-drive') {
          cleanConfigObj.storageType = resolveGoogleDriveStorageType({
            config: rawConfigObj as Record<string, unknown>,
            root: config as unknown as Record<string, unknown>,
          });
        } else {
          const docStorageType = (config as { storageType?: string }).storageType;
          if (!cleanConfigObj.storageType && docStorageType) {
            cleanConfigObj.storageType = docStorageType;
          }
        }
        
        const rootEnabled = config.isEnabled === true;
        const nestedEnabled =
          rawConfigObj &&
          typeof rawConfigObj === 'object' &&
          (rawConfigObj as { isEnabled?: boolean }).isEnabled === true;

        const cleanConfig: any = {
          providerId: config.providerId,
          name: config.name,
          isEnabled: rootEnabled || nestedEnabled,
          config: cleanConfigObj, // Config object without isEnabled
          createdAt: config.createdAt,
          updatedAt: config.updatedAt
        };
        
        // Log if we detect duplicate fields (for debugging)
        const duplicateFields = ['clientId', 'clientSecret', 'refreshToken', 'folderId',
                                'accessKeyId', 'secretAccessKey', 'bucketName', 'region', 'endpoint',
                                'applicationKeyId', 'applicationKey', 'basePath', 'maxFileSize']
          .filter(field => (config as any)[field] !== undefined && (config as any)[field] !== '')
        
        if (duplicateFields.length > 0) {
          this.logger.warn(`[getAllConfigs] Found duplicate top-level fields in ${config.providerId}: ${JSON.stringify(duplicateFields)}`);
        }
        
        // Log if isEnabled was found in config object (shouldn't be there)
        if (rawConfigObj.isEnabled !== undefined) {
          this.logger.warn(`[getAllConfigs] Found isEnabled in config object for ${config.providerId}, removing it (should only be at root level)`);
        }
        
        return cleanConfig;
      });
      
      this.logger.debug(
        `[getAllConfigs] Returning configs: ${JSON.stringify(
          normalizedConfigs.map((c) => ({
            providerId: c.providerId,
            isEnabled: c.isEnabled,
            hasConfig: !!c.config,
            configKeys: c.config ? Object.keys(c.config) : [],
            sampleConfigValue:
              c.providerId === 'google-drive'
                ? {
                    clientId: c.config?.clientId
                      ? `${c.config.clientId.substring(0, 20)}...`
                      : 'missing',
                    hasRefreshToken: !!c.config?.refreshToken,
                    hasFolderId: !!c.config?.folderId,
                  }
                : undefined,
          })),
        )}`,
      );
      
      return normalizedConfigs;
    } catch (error) {
      this.logger.error(`Error getting storage configs: ${error instanceof Error ? error.message : String(error)}`);
      throw new BadRequestException(
        `Failed to get storage configurations: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Get configuration for a specific provider
   * Path: GET /api/admin/storage/:providerId
   */
  @Get(':providerId')
  async getConfig(@Param('providerId') providerId: string) {
    try {
      const config = await storageConfigService.getConfig(providerId as StorageProviderId);
      return config;
    } catch (_error) {
      throw new BadRequestException(`Storage provider not found: ${providerId}`);
    }
  }

  /**
   * Update storage configuration
   * Path: PUT /api/admin/storage/:providerId
   */
  @Put(':providerId')
  @UsePipes(new ValidationPipe({ whitelist: false, transform: true }))
  async updateConfig(
    @Param('providerId') providerId: string,
    @Body() updates: any,
  ) {
    try {
      const enabledFlag = this.parseEnabledFlag(updates?.isEnabled);
      const configFieldKeys = Object.keys(updates ?? {}).filter(
        (key) =>
          key !== 'isEnabled' &&
          key !== 'config' &&
          updates[key] !== undefined &&
          updates[key] !== null,
      );
      if (enabledFlag !== undefined && configFieldKeys.length === 0 && updates?.config === undefined) {
        this.logger.log(`[updateConfig] enable-only shortcut for ${providerId} -> ${enabledFlag}`);
        return storageConfigService.setProviderEnabled(
          providerId as StorageProviderId,
          enabledFlag,
        );
      }

      // Get existing config or initialize defaults if it doesn't exist
      let existingConfig;
      try {
        existingConfig = await storageConfigService.getConfig(providerId as StorageProviderId);
      } catch (error) {
        // Config doesn't exist, initialize defaults first
        await storageConfigService.initializeDefaultConfigs();
        try {
          existingConfig = await storageConfigService.getConfig(providerId as StorageProviderId);
        } catch (secondError) {
          // If config still doesn't exist after initialization, create a minimal one
          const providerNames: Record<string, string> = {
            'google-drive': 'Google Drive',
            'aws-s3': 'Amazon S3',
            'backblaze': 'Backblaze B2',
            'wasabi': 'Wasabi',
            'local': 'Local Storage'
          };
          existingConfig = {
            providerId: providerId as StorageProviderId,
            name: providerNames[providerId] || providerId,
            isEnabled: false,
            config: {},
            createdAt: new Date(),
            updatedAt: new Date()
          };
        }
      }

      // The frontend sends config fields directly (e.g., { clientId, clientSecret, isEnabled })
      // We need to structure it properly: { isEnabled, config: { clientId, clientSecret, ... } }
      const structuredUpdates: any = {
        providerId: providerId as StorageProviderId,
        name: existingConfig.name, // Preserve existing name
      };

      // Extract isEnabled if provided (can be at top level or in config)
      if (enabledFlag !== undefined) {
        structuredUpdates.isEnabled = enabledFlag;
      } else if (existingConfig.isEnabled !== undefined) {
        structuredUpdates.isEnabled = existingConfig.isEnabled === true;
      }

      // Build the config object - merge existing config with updates
      // The frontend sends config fields at the top level (e.g., { clientId, clientSecret, storageType, isEnabled })
      // We need to structure it properly: { isEnabled, config: { clientId, clientSecret, storageType, ... } }
      
      // Exclude isEnabled from config object (it's at top level, not in config)
      // Also exclude any nested "config" property that shouldn't be there
      const { isEnabled: _, config: __, ...configUpdates } = updates;
      
      // Clean configUpdates to remove any undefined or null values (but keep empty strings for now)
      // Also explicitly exclude "config" property to prevent nested config.config structure
      const cleanedConfigUpdates: Record<string, any> = {};
      Object.keys(configUpdates).forEach(key => {
        if (key !== 'config' && configUpdates[key] !== undefined && configUpdates[key] !== null) {
          cleanedConfigUpdates[key] = configUpdates[key];
        }
      });
      
      // Log warning if we detect a nested config property
      if (updates.config !== undefined) {
        this.logger.warn(`[updateConfig] Received nested "config" property for ${providerId}, ignoring it. This should not happen.`);
      }
      
      // Build clean config object - explicitly remove isEnabled if it exists in existing config
      // Also handle case where existing config might have nested "config" property (bad data)
      const existingConfigObj = existingConfig.config || {};
      
      // Recursively flatten any nested config structures (handle config.config.config...)
      const flattenConfig = (obj: any, depth = 0): any => {
        if (depth > 5) {
          this.logger.error(`[updateConfig] Maximum recursion depth reached while flattening config for ${providerId}`);
          return {};
        }
        
        const flattened: any = {};
        
        // Remove isEnabled and config properties
        Object.keys(obj).forEach(key => {
          if (key === 'isEnabled') {
            // Skip isEnabled (should be at root level)
            return;
          } else if (key === 'config' && typeof obj[key] === 'object') {
            // If there's a nested config, recursively flatten it and merge
            this.logger.warn(`[updateConfig] Found nested config.config at depth ${depth} in ${providerId}, flattening...`);
            const nestedFlattened = flattenConfig(obj[key], depth + 1);
            Object.assign(flattened, nestedFlattened);
          } else if (obj[key] !== undefined && obj[key] !== null) {
            flattened[key] = obj[key];
          }
        });
        
        return flattened;
      };
      
      const cleanExistingConfig = flattenConfig(existingConfigObj);
      
      structuredUpdates.config = {
        ...cleanExistingConfig,
        ...cleanedConfigUpdates,
      };
      
      // Final safety check: ensure no nested config in the final structure
      if (structuredUpdates.config.config !== undefined) {
        this.logger.error(`[updateConfig] ERROR: Final config still contains nested "config" property for ${providerId}! Removing it.`);
        const { config: ____, ...finalClean } = structuredUpdates.config;
        structuredUpdates.config = finalClean;
      }
      
      if (providerId === 'google-drive') {
        structuredUpdates.config.redirectUri = resolveGoogleOAuthRedirectUri(
          String(structuredUpdates.config.redirectUri ?? ''),
        );
        if (typeof cleanedConfigUpdates.refreshToken === 'string' && cleanedConfigUpdates.refreshToken.trim()) {
          structuredUpdates.config.refreshToken = cleanedConfigUpdates.refreshToken.trim();
        }
        const incomingStorageType = String(
          cleanedConfigUpdates.storageType ?? updates.storageType ?? '',
        ).trim().toLowerCase();
        if (incomingStorageType === 'visible' || incomingStorageType === 'appdata') {
          structuredUpdates.config.storageType = incomingStorageType;
        } else if (!structuredUpdates.config.storageType) {
          structuredUpdates.config.storageType = 'appdata';
        }
        this.logger.debug(`[updateConfig] Google Drive storageType update: ${JSON.stringify({
          incoming: cleanedConfigUpdates.storageType,
          existing: cleanExistingConfig.storageType,
          final: structuredUpdates.config.storageType,
          redirectUri: structuredUpdates.config.redirectUri ? '(set)' : '(missing)',
        })}`);

        const touchesDriveCredentials =
          'authMethod' in cleanedConfigUpdates ||
          'serviceAccountJson' in cleanedConfigUpdates ||
          'clientId' in cleanedConfigUpdates ||
          'clientSecret' in cleanedConfigUpdates ||
          'refreshToken' in cleanedConfigUpdates ||
          'folderId' in cleanedConfigUpdates;
        const savedMethod = String(structuredUpdates.config.authMethod || '');
        if (touchesDriveCredentials && savedMethod === 'service_account') {
          const hasJson = String(structuredUpdates.config.serviceAccountJson ?? '').trim().length > 0;
          const hasCreds = !!(structuredUpdates.config.client_email && structuredUpdates.config.private_key);
          const folderId = String(structuredUpdates.config.folderId ?? '').trim();
          if (!hasJson && !hasCreds) {
            throw new BadRequestException('Service account JSON is required. An empty key is not saved.');
          }
          if (!folderId || folderId === 'appDataFolder') {
            throw new BadRequestException('Service account requires a folder ID (share a Drive folder with the service account email).');
          }
        }
        if (touchesDriveCredentials && savedMethod === 'oauth') {
          if (!String(structuredUpdates.config.clientId ?? '').trim()) {
            throw new BadRequestException('OAuth Client ID is required.');
          }
          if (!String(structuredUpdates.config.clientSecret ?? '').trim()) {
            throw new BadRequestException('OAuth Client Secret is required.');
          }
          if (!String(structuredUpdates.config.refreshToken ?? '').trim()) {
            throw new BadRequestException('OAuth refresh token is required. Click Connect Google account / Renew Token after saving Client ID and Secret.');
          }
        }
      }
      
      // Ensure isEnabled is NOT in the config object (it should only be at root level)
      if (structuredUpdates.config.isEnabled !== undefined) {
        delete structuredUpdates.config.isEnabled;
      }

      // Update the configuration
      // Note: updateConfig will use $set which should only update specified fields
      // But we need to ensure we don't accidentally set empty top-level fields
      await storageConfigService.updateConfig(providerId as StorageProviderId, structuredUpdates);
      StorageManager.getInstance().removeFromCache(providerId as StorageProviderId);
      
      // Force cache refresh to ensure we return the latest data
      const updatedConfig = await storageConfigService.getConfig(providerId as StorageProviderId);
      
      this.logger.debug(`[updateConfig] Updated config for ${providerId}: ${JSON.stringify({
        providerId: updatedConfig.providerId,
        isEnabled: updatedConfig.isEnabled,
        hasConfig: !!updatedConfig.config,
        configKeys: updatedConfig.config ? Object.keys(updatedConfig.config) : [],
        storageType: updatedConfig.config?.storageType || 'not set',
      })}`);
      
      return updatedConfig;
    } catch (error) {
      this.logger.error(`Error updating storage config: ${error instanceof Error ? error.message : String(error)}`);
      throw new BadRequestException(
        `Failed to update storage configuration: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Test storage connection
   * Path: POST /api/admin/storage/:providerId/test
   */
  @Post(':providerId/test')
  async testConnection(@Param('providerId') providerId: string) {
    try {
      const config = await storageConfigService.getConfig(providerId as StorageProviderId);
      const googleDriveDebug =
        providerId === 'google-drive' ? await buildGoogleDriveTestDebugFromDb('google-drive') : undefined;

      const storageManager = StorageManager.getInstance();
      const provider = await storageManager.getProviderForConfigTest(providerId as StorageProviderId);
      
      // Use validateConnection for testing (more reliable than listFolders)
      try {
        const isValid = await provider.validateConnection();
        if (isValid) {
          return {
            success: true,
            message: 'Connection test successful',
            ...(googleDriveDebug ? { debug: googleDriveDebug } : {}),
          };
        } else {
          return {
            success: false,
            error: 'Connection validation returned false',
            details: {
              providerId,
              message: 'The storage provider validation failed without throwing an error'
            },
            ...(googleDriveDebug ? { debug: googleDriveDebug } : {}),
            suggestions: [
              'Check that all configuration fields are correct',
              'Verify that the credentials have the necessary permissions',
              'Ensure the bucket/service is accessible'
            ]
          };
        }
      } catch (error: any) {
        // Build detailed error information
        let errorMessage = 'Unknown error occurred';
        let errorCode: string | undefined;
        let errorDetails: any = {};
        let suggestions: string[] = [];

        // Check if it's a StorageConnectionError (from Wasabi, AWS S3, Backblaze, etc.)
        if (error?.name === 'StorageConnectionError' || error instanceof Error && error.constructor.name === 'StorageConnectionError') {
          errorMessage = error.message;
          if (error.details) {
            errorDetails = { ...errorDetails, ...error.details };
            // Extract suggestions from details if available
            if (error.details.suggestions && Array.isArray(error.details.suggestions)) {
              suggestions.push(...error.details.suggestions);
            }
          }
          if (error.code) {
            errorCode = error.code.toString();
            errorDetails.code = error.code;
          }
        } else if (error instanceof Error) {
          errorMessage = error.message;
          errorDetails.message = error.message;
          if (error.stack) {
            errorDetails.stack = error.stack;
          }
        }

        // Extract error code and details if available
        if (error?.code && !errorCode) {
          errorCode = error.code.toString();
          errorDetails.code = error.code;
        }

        // Extract nested details
        if (error?.details && !errorDetails.suggestions) {
          errorDetails = { ...errorDetails, ...error.details };
        }

        // Extract Google API specific errors
        if (error?.details?.googleApiError) {
          const apiError = error.details.googleApiError;
          errorCode = apiError.code || errorCode;
          errorMessage = apiError.message || errorMessage;
          errorDetails.googleApiError = apiError;
          
          // Add suggestions based on error code
          if (apiError.code === 401 || apiError.status === 401) {
            suggestions.push('The access token may have expired. Try re-authorizing the application.');
            suggestions.push('Check that the Client ID and Client Secret are correct.');
          } else if (apiError.code === 403 || apiError.status === 403) {
            suggestions.push('The application may not have the required permissions.');
            suggestions.push('Verify that the OAuth scopes include the necessary Drive permissions.');
          }
        }

        // Extract S3-compatible provider errors (Wasabi, AWS S3, Backblaze)
        // Suggestions are already extracted above if it's a StorageConnectionError

        // Add suggestions for authentication errors
        if (error?.details?.authError || errorMessage.toLowerCase().includes('auth') || errorMessage.toLowerCase().includes('token')) {
          suggestions.push('Re-authorize the application by generating a new refresh token.');
          suggestions.push('Verify that all authentication credentials are correct.');
        }

        // Build the response
        const response: any = {
          success: false,
          error: `Connection test failed: ${errorMessage}`,
          details: errorDetails
        };

        if (errorCode) {
          response.errorCode = errorCode;
        }

        if (suggestions.length > 0) {
          response.suggestions = suggestions;
        }

        if (googleDriveDebug) {
          response.debug = googleDriveDebug;
        }

        return response;
      }
    } catch (error: any) {
      // Build detailed error information for outer catch
      let errorMessage = 'Unknown error occurred';
      let errorDetails: any = {};

      if (error instanceof Error) {
        errorMessage = error.message;
        errorDetails.message = error.message;
        if (error.stack) {
          errorDetails.stack = error.stack;
        }
      }

      if (error?.code) {
        errorDetails.code = error.code;
      }

      return {
        success: false,
        error: `Failed to test connection: ${errorMessage}`,
        details: errorDetails
      };
    }
  }

  /**
   * Initialize default storage configurations
   * Path: POST /api/admin/storage/initialize
   * 
   * This will:
   * - Create default configs if they don't exist
   * - Clean up existing configs (remove isEnabled from config objects, remove duplicate top-level fields)
   */
  @Post('initialize')
  async initializeDefaults() {
    try {
      await storageConfigService.initializeDefaultConfigs();
      const configs = await storageConfigService.getAllConfigs();
      return {
        success: true,
        message: 'Default storage configurations initialized and cleaned up',
        configs,
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to initialize storage configurations: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Clean up existing storage configurations
   * Path: POST /api/admin/storage/cleanup
   * 
   * This will:
   * - Remove isEnabled from config objects (it should only be at root level)
   * - Remove duplicate top-level fields (clientId, clientSecret, etc.)
   * - Flatten nested config.config structures
   * 
   * Useful for fixing data structure issues in existing deployments.
   */
  @Post('cleanup')
  async cleanupConfigs() {
    try {
      await storageConfigService.cleanupExistingConfigs();
      
      // Also fix nested config structures
      const configs = await storageConfigService.getAllConfigs();
      for (const config of configs) {
        if (config.config && config.config.config) {
          this.logger.debug(`[cleanup] Fixing nested config for ${config.providerId}`);
          // Flatten the nested config
          const flattenConfig = (obj: any, depth = 0): any => {
            if (depth > 5) return {};
            const flattened: any = {};
            Object.keys(obj).forEach(key => {
              if (key === 'isEnabled') return;
              if (key === 'config' && typeof obj[key] === 'object') {
                const nested = flattenConfig(obj[key], depth + 1);
                Object.assign(flattened, nested);
              } else if (obj[key] !== undefined && obj[key] !== null) {
                flattened[key] = obj[key];
              }
            });
            return flattened;
          };
          
          const flattened = flattenConfig(config.config);
          await storageConfigService.updateConfig(config.providerId, {
            config: flattened
          });
        }
      }
      
      const cleanedConfigs = await storageConfigService.getAllConfigs();
      return {
        success: true,
        message: 'Storage configurations cleaned up successfully (including nested config structures)',
        configs: cleanedConfigs,
      };
    } catch (error) {
      throw new BadRequestException(
        `Failed to cleanup storage configurations: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }

  /**
   * Start async folder tree scan (avoids gateway timeouts on large drives).
   * Path: POST /api/admin/storage/:providerId/tree/start
   */
  @Post(':providerId/tree/start')
  async startStorageTreeScan(
    @Param('providerId') providerId: string,
    @Query('path') path?: string,
    @Query('maxDepth') maxDepth?: string,
  ) {
    const depth = maxDepth ? parseInt(maxDepth, 10) : 3;
    return this.storageTreeService.startTreeScan(providerId as StorageProviderId, {
      path,
      maxDepth: depth,
    });
  }

  /**
   * Poll folder tree scan status.
   * Path: GET /api/admin/storage/:providerId/tree/status/:jobId
   */
  @Get(':providerId/tree/status/:jobId')
  getStorageTreeScanStatus(
    @Param('providerId') _providerId: string,
    @Param('jobId') jobId: string,
  ) {
    return this.storageTreeService.getTreeScanJobStatus(jobId);
  }

  /**
   * Get folder/file tree from storage provider (directly from storage, not from database)
   * Path: GET /api/admin/storage/:providerId/tree?path=...
   */
  @Get(':providerId/tree')
  async getStorageTree(
    @Param('providerId') providerId: string,
    @Query('path') path?: string,
    @Query('maxDepth') maxDepth?: string
  ) {
    try {
      const storageManager = StorageManager.getInstance();
      const provider = await storageManager.getProviderForConfigTest(providerId as StorageProviderId);
      
      // Check if the provider has the getFolderTree method
      if (typeof (provider as any).getFolderTree !== 'function') {
        throw new BadRequestException(`Folder tree listing is not supported for ${providerId} provider`);
      }

      const depth = maxDepth ? parseInt(maxDepth, 10) : 10;
      if (isNaN(depth) || depth < 1 || depth > 20) {
        throw new BadRequestException('maxDepth must be between 1 and 20');
      }

      const tree = await (provider as any).getFolderTree(path, depth);
      
      this.logger.debug(`StorageAdminController: Tree result for ${providerId}`, {
        hasTree: !!tree,
        path: tree?.path,
        foldersCount: tree?.folders?.length || 0,
        filesCount: tree?.files?.length || 0,
        totalFolders: tree?.totalFolders || 0,
        totalFiles: tree?.totalFiles || 0
      });
      
      // Ensure we always return a valid structure
      if (!tree) {
        this.logger.warn(`StorageAdminController: getFolderTree returned null/undefined for ${providerId}`);
        return {
          success: true,
          providerId,
          data: {
            path: path || '/',
            folderId: null,
            folders: [],
            files: [],
            totalFiles: 0,
            totalFolders: 0
          },
        };
      }
      
      return {
        success: true,
        providerId,
        data: tree,
      };
    } catch (error: any) {
      this.logger.error(`Error getting ${providerId} tree:`, error);

      if (error instanceof BadRequestException) {
        throw error;
      }

      let errorMessage = `Failed to get ${providerId} tree`;
      if (error?.name === 'StorageConfigError' || error?.name === 'StorageOperationError') {
        errorMessage = error.message || errorMessage;
        if (error.originalError?.message && !String(errorMessage).includes(error.originalError.message)) {
          errorMessage += `: ${error.originalError.message}`;
        }
      } else if (error?.message) {
        errorMessage += `: ${error.message}`;
      } else if (error instanceof Error) {
        errorMessage += `: ${error.message}`;
      } else if (typeof error === 'string') {
        errorMessage += `: ${error}`;
      }

      if (error?.response?.data?.error) {
        const apiError = error.response.data.error;
        const apiMsg =
          typeof apiError === 'string'
            ? apiError
            : apiError.message || apiError.error_description || apiError.error;
        if (apiMsg && !errorMessage.includes(String(apiMsg))) {
          errorMessage += ` (${apiMsg})`;
        }
        const code = typeof apiError === 'object' ? apiError.code : undefined;
        if (code === 401 || code === 403) {
          errorMessage += ' - Check authentication and permissions';
        }
      }

      const hint = this.storageTreeErrorHint(providerId, error);
      if (hint) {
        errorMessage += `\n\n${hint}`;
      }

      throw new BadRequestException(errorMessage);
    }
  }

  private storageTreeErrorHint(providerId: string, error: unknown): string {
    const msg = (error instanceof Error ? error.message : String(error ?? '')).toLowerCase();
    if (msg.includes('configuration not found')) {
      return `Save ${providerId} credentials under Admin → Storage, then try again.`;
    }
    if (providerId !== 'google-drive') return '';
    if (msg.includes('invalid_grant') || msg.includes('refresh token is missing') || msg.includes('refresh token is invalid')) {
      return 'Google OAuth token expired or revoked. Open Admin → Storage → Google Drive and click Connect Google account / Renew Token.';
    }
    if (msg.includes('deleted_client') || msg.includes('invalid_client')) {
      return 'OAuth Client ID/Secret is invalid. Update them in Admin → Storage → Google Drive and connect again.';
    }
    if (msg.includes('authentication tokens are missing')) {
      return 'Complete Google Drive setup: choose My Drive (OAuth) or a service account, then save and connect.';
    }
    if (msg.includes('403') || msg.includes('permission') || msg.includes('insufficient')) {
      return 'Permission denied. For My Drive (OAuth), reconnect with full Drive access. For a service account, use a Workspace shared drive and share it as Content manager.';
    }
    if (msg.includes('service account') && msg.includes('folder')) {
      return 'Service accounts require a Folder ID inside a Workspace shared drive.';
    }
    return '';
  }

  /**
   * Path: GET /api/admin/storage/google-drive/auth-url
   */
  @Get('google-drive/auth-url')
  async getGoogleAuthUrl(
    @Query('clientId') clientId: string,
    @Query('redirectUri') redirectUri: string,
    @Query('storageType') storageType?: string
  ) {
    try {
      if (!clientId || !redirectUri) {
        throw new BadRequestException('clientId and redirectUri are required');
      }

      const storageTypeValue = storageType || 'visible';
      const scope = storageTypeValue === 'visible'
        ? 'https://www.googleapis.com/auth/drive'
        : 'https://www.googleapis.com/auth/drive.appdata';

      const { google } = require('googleapis');
      const oauth2Client = new google.auth.OAuth2(clientId, '', redirectUri);
      const authUrl = oauth2Client.generateAuthUrl({
        access_type: 'offline',
        prompt: 'consent',
        scope: [scope],
        redirect_uri: redirectUri,
      });

      return {
        success: true,
        authUrl,
        scope,
        storageType: storageTypeValue,
      };
    } catch (error) {
      this.logger.error(`Error generating Google OAuth URL: ${error instanceof Error ? error.message : String(error)}`);
      throw new BadRequestException(
        `Failed to generate OAuth URL: ${error instanceof Error ? error.message : 'Unknown error'}`,
      );
    }
  }
}
