import { addRecurrenceDays, calendarOccurrences, type RecurrenceRule } from "./recurrence-rule";
import type { RecurrencePolicy } from "./recurrence-definition";

type CalendarRule = Extract<RecurrenceRule, { mode: "calendar" }>;
export type CalendarGenerationInput = {
  rule: CalendarRule;
  firstDueDate: string;
  cursorDate: string | null;
  today: string;
  endDate: string | null;
  policy: RecurrencePolicy;
  capacity: number;
  /** Unfinished, live Tasks from this source, including earlier revisions. */
  pendingCount: number;
  /** Earliest already generated future occurrence, including terminal ones in
   * the current schedule revision; null if the future slot is available. */
  futureDueDate: string | null;
};
export type CalendarGeneration = {
  dates: string[];
  cursorDate: string;
  nextMaterializeDate: string | null;
};
const later = (a: string, b: string) => a > b ? a : b;
const earlier = (a: string, b: string) => a < b ? a : b;

/** Pure, bounded selection. Caller owns authority, atomic writes, CAS and expiry.
 * Initial enrollment starts no earlier than today; an existing cursor represents
 * actual previously enrolled work, and can recover missed scheduler invocations.
 * Never advance past a future candidate merely because another fills the slot.
 */
export function selectCalendarGeneration(input: CalendarGenerationInput): CalendarGeneration {
  const { rule, firstDueDate, today, endDate, policy, capacity, pendingCount, futureDueDate } = input;
  const tomorrow = addRecurrenceDays(today, 1);
  const cursor = input.cursorDate ?? today;
  // Expired periods are not recovered after scheduler downtime. A null expiry
  // intentionally keeps older obligations eligible for bounded recovery.
  const unexpiredFrom = policy.expireAfterDays === null
    ? cursor
    : later(cursor, addRecurrenceDays(today, -policy.expireAfterDays));
  const from = later(firstDueDate, unexpiredFrom);
  if (endDate && from > endDate) return { dates: [], cursorDate: from, nextMaterializeDate: null };
  // Suppress missed cycles while blocked, but allow today's occurrence if the
  // pending Task terminates later today. Do not change the calendar phase.
  if (!policy.allowAccumulation && pendingCount > 0) {
    const cursorDate = later(from, today);
    const nextWake = futureDueDate ?? tomorrow;
    return { dates: [], cursorDate, nextMaterializeDate: endDate && nextWake > endDate ? null : nextWake };
  }
  if (capacity <= 0) return { dates: [], cursorDate: from, nextMaterializeDate: today };
  const leadThrough = addRecurrenceDays(today, policy.generateAheadDays);
  const through = endDate ? earlier(endDate, leadThrough) : leadThrough;
  const eligibleThrough = futureDueDate ? earlier(through, today) : through;
  if (from > eligibleThrough) {
    return { dates: [], cursorDate: from, nextMaterializeDate: futureDueDate ?? later(tomorrow, addRecurrenceDays(from, -policy.generateAheadDays)) };
  }
  const limit = Math.min(capacity, policy.allowAccumulation ? capacity : 1);
  const result = calendarOccurrences(rule, firstDueDate, from, eligibleThrough, limit);
  const firstFuture = result.dates.findIndex(date => date > today);
  const dates = firstFuture < 0 ? result.dates : result.dates.slice(0, firstFuture + 1);
  const future = futureDueDate ?? (firstFuture < 0 ? null : dates[firstFuture]!);
  const cursorDate = dates.length
    ? addRecurrenceDays(dates[dates.length - 1]!, 1)
    : addRecurrenceDays(eligibleThrough, 1);
  if (endDate && cursorDate > endDate) return { dates, cursorDate, nextMaterializeDate: null };
  // A bounded catch-up may still have due work; retry promptly without creating
  // another future occurrence. Otherwise wait for the occupied future slot or
  // the next daily scheduling boundary.
  const remainingEligible = result.nextDate != null && dates.length === limit && policy.allowAccumulation
    && (result.nextDate <= today || future === null);
  return { dates, cursorDate, nextMaterializeDate: remainingEligible ? today : future ?? tomorrow };
}

/** Inclusive final execution day. The caller schedules expiry at next local midnight. */
export function recurrenceExpiresOn(dueDate: string, policy: RecurrencePolicy): string | null {
  return policy.expireAfterDays === null ? null : addRecurrenceDays(dueDate, policy.expireAfterDays);
}
