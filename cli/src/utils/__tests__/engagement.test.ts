import { expect, test, spyOn } from 'bun:test'

const { startEngagementTracking, stopEngagementTracking } =
  await import('../engagement')

test('does not start the engagement timer when telemetry is disabled', () => {
  const previous = process.env.CODEBUFF_DISABLE_TELEMETRY
  process.env.CODEBUFF_DISABLE_TELEMETRY = 'true'
  const interval = spyOn(globalThis, 'setInterval')
  try {
    startEngagementTracking()
    expect(interval).not.toHaveBeenCalled()
  } finally {
    stopEngagementTracking()
    interval.mockRestore()
    if (previous === undefined) {
      delete process.env.CODEBUFF_DISABLE_TELEMETRY
    } else {
      process.env.CODEBUFF_DISABLE_TELEMETRY = previous
    }
  }
})
