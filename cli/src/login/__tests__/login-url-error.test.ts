import { describe, expect, test, mock } from 'bun:test'

import { createMockLogger } from '@codebuff/common/testing/mock-types'

import { createMockApiClient } from '../../__tests__/helpers/mock-api-client'
import { generateLoginUrl } from '../login-flow'
import { LoginUrlError, describeLoginUrlError } from '../login-url-error'

/**
 * A backend we cannot reach used to reach the login screen as the bare
 * "Failed to get login URL" plus "Please restart the CLI and try again", which
 * names neither the network nor the one thing that works (Enter retries).
 */
const failureFrom = async (
  apiClient: ReturnType<typeof createMockApiClient>,
): Promise<unknown> => {
  try {
    await generateLoginUrl(
      { logger: createMockLogger(), apiClient },
      {
        baseUrl: 'http://127.0.0.1:9',
        fingerprintId: 'fingerprint',
        via: 'modal',
      },
    )
  } catch (error) {
    return error
  }
  throw new Error('expected generateLoginUrl to fail')
}

describe('sign-in failure text', () => {
  test('a request that never got an answer says so, and keeps no status', async () => {
    const error = await failureFrom(
      createMockApiClient({
        loginCode: mock(async () => {
          throw new Error('ECONNREFUSED: Unable to connect')
        }),
      }),
    )

    expect(error).toBeInstanceOf(LoginUrlError)
    expect((error as LoginUrlError).status).toBeUndefined()
    expect(describeLoginUrlError(error)).toBe("Can't reach Freebuff's servers.")
  })

  test('a rejected sign-in keeps the status that rejected it', async () => {
    const rejected = await failureFrom(
      createMockApiClient({
        loginCode: mock(async () => ({
          ok: false as const,
          status: 401,
          error: 'Unauthorized',
        })),
      }),
    )
    const serverError = await failureFrom(
      createMockApiClient({
        loginCode: mock(async () => ({
          ok: false as const,
          status: 503,
          error: 'Unavailable',
        })),
      }),
    )

    expect((rejected as LoginUrlError).status).toBe(401)
    expect(describeLoginUrlError(rejected)).toBe(
      'Freebuff rejected the sign-in request (HTTP 401).',
    )
    expect((serverError as LoginUrlError).status).toBe(503)
    expect(describeLoginUrlError(serverError)).toBe(
      "Freebuff's servers had trouble starting the sign-in (HTTP 503).",
    )
  })
})
