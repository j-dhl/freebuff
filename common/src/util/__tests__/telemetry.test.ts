import { describe, expect, test } from 'bun:test'

import { isTelemetryDisabled } from '../telemetry'

describe('isTelemetryDisabled', () => {
  test('recognizes explicit opt-out values', () => {
    for (const value of ['1', 'true', 'TRUE', ' true ']) {
      expect(isTelemetryDisabled(value)).toBe(true)
    }
  })

  test('leaves telemetry enabled for unset and other values', () => {
    for (const value of [undefined, '', '0', 'false', 'yes']) {
      expect(isTelemetryDisabled(value)).toBe(false)
    }
  })
})
