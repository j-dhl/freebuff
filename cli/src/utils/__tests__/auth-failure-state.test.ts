import { describe, expect, test } from 'bun:test'

import { createHttpError } from '@codebuff/sdk'

import { deriveAuthFailureState } from '../auth-failure-state'

/**
 * A stored API key plus a backend we cannot reach read as "your key is
 * invalid" and sent the user through a login that signing in could not fix.
 */
describe('deriveAuthFailureState', () => {
  test('a connection failure is unreachable, never an invalid key', () => {
    expect(deriveAuthFailureState(new TypeError('fetch failed'))).toEqual({
      authStatus: 'unreachable',
      hasInvalidCredentials: false,
    })
  })

  test('only a 401/403 from the auth check marks the key invalid', () => {
    expect(
      deriveAuthFailureState(createHttpError('unauthorized', 401)),
    ).toEqual({
      authStatus: 'ok',
      hasInvalidCredentials: true,
    })
    expect(deriveAuthFailureState(createHttpError('forbidden', 403))).toEqual({
      authStatus: 'ok',
      hasInvalidCredentials: true,
    })
  })

  test('a retryable server answer stays retrying, not invalid', () => {
    expect(deriveAuthFailureState(createHttpError('unavailable', 503))).toEqual(
      {
        authStatus: 'retrying',
        hasInvalidCredentials: false,
      },
    )
  })

  test('no error yet proves nothing about the key', () => {
    expect(deriveAuthFailureState(undefined)).toEqual({
      authStatus: 'ok',
      hasInvalidCredentials: false,
    })
  })
})
