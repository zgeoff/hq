// The start of the key of every item of one alert name.
export function buildAlertNamePrefix(alertname: string): string {
  return `alert/${alertname}/`;
}
