/**
 * OAuth credentials handed to the Google client.
 * The refresh token stays on the client even while the access token is still valid.
 * Without it, the cached Drive client cannot sign in again after that token expires.
 */

export interface DriveOAuthConfig {
  accessToken?: string
  refreshToken?: string
  tokenExpiry?: unknown
}

export function driveTokenExpiry(raw: unknown): Date | undefined {
  if (!raw) return undefined
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? undefined : raw
  }
  if (typeof raw === 'string' || typeof raw === 'number') {
    const parsed = new Date(raw)
    if (!Number.isNaN(parsed.getTime())) return parsed
  }
  return undefined
}

export function oauthCredentialsFromConfig(
  config: DriveOAuthConfig,
  now = new Date(),
): { refresh_token?: string; access_token?: string; expiry_date?: number } {
  const credentials: { refresh_token?: string; access_token?: string; expiry_date?: number } = {}
  const refresh = typeof config.refreshToken === 'string' ? config.refreshToken.trim() : ''
  if (refresh) credentials.refresh_token = refresh
  const access = typeof config.accessToken === 'string' ? config.accessToken.trim() : ''
  const expiry = driveTokenExpiry(config.tokenExpiry)
  if (access && expiry && now < expiry) {
    credentials.access_token = access
    credentials.expiry_date = expiry.getTime()
  }
  return credentials
}

/** Settings that must match the saved Drive config. Access tokens are left out: they rotate. */
export function driveServiceFingerprint(config: Record<string, unknown> | null | undefined): string {
  const source = config || {}
  const refresh = typeof source.refreshToken === 'string' ? source.refreshToken : ''
  const authMethod =
    typeof source.authMethod === 'string' && source.authMethod
      ? source.authMethod
      : refresh
        ? 'oauth'
        : 'service_account'
  const storageType =
    typeof source.storageType === 'string' && source.storageType ? source.storageType : 'appdata'
  return [
    authMethod,
    storageType,
    String(source.folderId || ''),
    String(source.clientId || ''),
    refresh,
    String(source.client_email || ''),
    String(source.serviceAccountJson || ''),
    String(source.private_key || ''),
  ].join('\u0000')
}
