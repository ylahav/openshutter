import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { driveServiceFingerprint, oauthCredentialsFromConfig } from './drive-oauth-credentials.ts'

const refresh = '1/' + 'r'.repeat(60)
const access = 'ya29.' + 'a'.repeat(20)

describe('oauthCredentialsFromConfig', () => {
  it('keeps the refresh token while the access token is still valid', () => {
    const expiry = new Date(Date.now() + 60 * 60 * 1000)
    const credentials = oauthCredentialsFromConfig({
      accessToken: access,
      refreshToken: refresh,
      tokenExpiry: expiry,
    })
    assert.equal(credentials.refresh_token, refresh)
    assert.equal(credentials.access_token, access)
    assert.equal(credentials.expiry_date, expiry.getTime())
  })

  it('drops an expired access token and keeps the refresh token', () => {
    const credentials = oauthCredentialsFromConfig({
      accessToken: access,
      refreshToken: refresh,
      tokenExpiry: new Date(Date.now() - 1000).toISOString(),
    })
    assert.equal(credentials.refresh_token, refresh)
    assert.equal(credentials.access_token, undefined)
  })

  it('does not treat a token with no expiry as usable', () => {
    const credentials = oauthCredentialsFromConfig({
      accessToken: access,
      refreshToken: refresh,
    })
    assert.equal(credentials.refresh_token, refresh)
    assert.equal(credentials.access_token, undefined)
  })
})

describe('driveServiceFingerprint', () => {
  it('changes when the Drive folder changes and ignores a new access token', () => {
    const saved = driveServiceFingerprint({
      authMethod: 'oauth',
      storageType: 'visible',
      folderId: 'folder-a',
      refreshToken: refresh,
      accessToken: 'old',
    })
    const rotated = driveServiceFingerprint({
      authMethod: 'oauth',
      storageType: 'visible',
      folderId: 'folder-a',
      refreshToken: refresh,
      accessToken: 'new',
    })
    const moved = driveServiceFingerprint({
      authMethod: 'oauth',
      storageType: 'visible',
      folderId: 'folder-b',
      refreshToken: refresh,
      accessToken: 'new',
    })
    assert.equal(saved, rotated)
    assert.notEqual(saved, moved)
  })
})
