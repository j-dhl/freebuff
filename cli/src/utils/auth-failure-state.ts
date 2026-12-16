import { getErrorStatusCode, isRetryableStatusCode } from '@codebuff/sdk'

import type { AuthStatus } from './status-indicator-state'

export interface AuthFailureState {
  /**
   * What the status line should say about the backend. `ok` means the auth
   * check has not proved anything either way.
   */
  authStatus: AuthStatus
  /**
   * Whether the stored key was checked and the server rejected it. Only a
   * 401/403 says that; a request that never got an answer says nothing about
   * the key, and blaming it sends the user to the login screen over a network
   * outage that signing in again cannot fix.
   */
  hasInvalidCredentials: boolean
}

/**
 * Turn the auth query's error into the login screen's state.
 *
 * Pure so the decision ("is this the user's key or our network?") is tested
 * directly instead of through a mounted modal.
 */
export function deriveAuthFailureState(error: unknown): AuthFailureState {
  if (error === undefined || error === null) {
    return { authStatus: 'ok', hasInvalidCredentials: false }
  }

  const status = getErrorStatusCode(error)

  // No HTTP status at all: DNS, a proxy, TLS verification or a refused
  // connection. The key was never checked.
  if (status === undefined) {
    return { authStatus: 'unreachable', hasInvalidCredentials: false }
  }

  if (status === 401 || status === 403) {
    return { authStatus: 'ok', hasInvalidCredentials: true }
  }

  // 408, 429 and 5xx: the network answered, the query retries by itself.
  if (isRetryableStatusCode(status)) {
    return { authStatus: 'retrying', hasInvalidCredentials: false }
  }

  // Other server-side codes: reachable in principle, but not answering us now.
  if (status >= 500) {
    return { authStatus: 'unreachable', hasInvalidCredentials: false }
  }

  // Other 4xx: the network is fine and the key is not known to be bad.
  return { authStatus: 'ok', hasInvalidCredentials: false }
}
