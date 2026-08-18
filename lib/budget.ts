// Budget pace: over-pace is the useful signal, not over-budget, which
// arrives too late to act on. Pace compares spend fraction against
// day-of-month / days-in-month. Integer arithmetic only.

export interface CategoryPace {
  spent_cents: number;
  planned_cents: number;
  /** Cents you "should" have spent by today if spend were perfectly even. */
  pace_cents: number;
  over_pace: boolean;
  over_budget: boolean;
}

export function daysInMonth(year: number, month1: number): number {
  // month1 is 1-12. Day 0 of the next month is the last day of this one.
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

export function categoryPace(
  spent_cents: number,
  planned_cents: number,
  dayOfMonth: number,
  totalDays: number
): CategoryPace {
  // Integer pace: floor(planned * day / days). Comparison is exact — no floats.
  const pace_cents = Math.floor((planned_cents * dayOfMonth) / totalDays);
  return {
    spent_cents,
    planned_cents,
    pace_cents,
    // spent/planned > day/days  ⇔  spent * days > planned * day (integers)
    over_pace: spent_cents * totalDays > planned_cents * dayOfMonth,
    over_budget: spent_cents > planned_cents,
  };
}
