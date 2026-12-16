import { getErrorStatusCode } from '@codebuff/sdk'

/**
 * Why a sign-in could not be started, in terms the login screen can render.
 *
 * `network` means the request never got an answer (refused, DNS, TLS, proxy),
 * which says nothing about the stored account. `http` means the server
 * answered and `status` is what it said.
 */
export type LoginUrlErrorKind = 'network' | 'http'

export class LoginUrlError extends Error {
  readonly kind: LoginUrlErrorKind
  /**
   * The server's status when it answered. Undefined on a network failure, so
   * callers can keep "your key is bad" apart from "we could not ask".
   */
  readonly status: number | undefined

  constructor(
    message: string,
    options: { kind: LoginUrlErrorKind; status?: number; cause?: unknown },
  ) {
    super(message)
    this.name = 'LoginUrlError'
    this.kind = options.kind
    this.status = options.status
    if (options.cause !== undefined) {
      this.cause = options.cause
    }
  }
}

/**
 * The line the login screen shows above "Press Enter to try again".
 *
 * Kept as a pure function beside the error it describes so the copy is decided
 * once, not at each render: an unreachable server must never read as a bad
 * key, and a rejected sign-in must not read as a network problem.
 */
export function describeLoginUrlError(error: unknown): string {
  if (error instanceof LoginUrlError) {
    if (error.kind === 'network') return "Can't reach Freebuff's servers."
    return describeStatus(error.status)
  }

  const status = getErrorStatusCode(error)
  if (status !== undefined) return describeStatus(status)
  return 'Failed to get login URL.'
}

function describeStatus(status: number | undefined): string {
  if (status === undefined) return 'Failed to get login URL.'
  if (status === 401 || status === 403) {
    return `Freebuff rejected the sign-in request (HTTP ${status}).`
  }
  if (status === 429) {
    return `Freebuff is rate-limiting sign-ins (HTTP ${status}).`
  }
  if (status >= 500) {
    return `Freebuff's servers had trouble starting the sign-in (HTTP ${status}).`
  }
  return `Freebuff could not start the sign-in (HTTP ${status}).`
}
