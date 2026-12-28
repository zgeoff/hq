// The start of the key of every item of one alert name. The name is URI-encoded, because a rule's
// title may hold a `/`, which would split the key into more parts.
export function buildAlertNamePrefix(alertname: string): string {
  return `alert/${encodeURIComponent(alertname)}/`;
}
