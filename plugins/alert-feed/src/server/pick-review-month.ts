export interface ReviewMonth {
  // YYYY-MM
  readonly month: string;
  readonly fromMs: number;
  readonly toMs: number;
}

// The calendar month in UTC that ended last before the time.
export function pickReviewMonth(nowMs: number): ReviewMonth {
  const now = new Date(nowMs);

  const toMs = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1);

  const from = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 1, 1));

  const month = `${from.getUTCFullYear()}-${String(from.getUTCMonth() + 1).padStart(2, '0')}`;

  return { month, fromMs: from.getTime(), toMs };
}
