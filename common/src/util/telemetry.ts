export function isTelemetryDisabled(
  value: string | undefined = process.env.CODEBUFF_DISABLE_TELEMETRY,
): boolean {
  const normalized = value?.trim().toLowerCase()
  return normalized === '1' || normalized === 'true'
}
