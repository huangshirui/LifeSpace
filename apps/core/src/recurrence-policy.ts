import { addRecurrenceDays, calendarOccurrences, nextCalendarOccurrenceDate, type RecurrenceRule } from "./recurrence-rule";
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
  const nextAt = (candidate: string | null, waitUntilDue: boolean): string | null => {
    if (!candidate || (endDate && candidate > endDate)) return null;
    return later(tomorrow, waitUntilDue ? candidate : addRecurrenceDays(candidate, -policy.generateAheadDays));
  };
  // A blocked non-accumulating plan sleeps until the next due date (or an
  // existing future occurrence). Completion/cancel/expiry actions can wake it
  // earlier through the normal state transition.
  if (!policy.allowAccumulation && pendingCount > 0) {
    const cursorDate = later(from, today);
    // Keep a daily bounded wake while a non-accumulating Task is pending:
    // expiry or deletion may release the slot before the next recurrence date.
    const nextWake = futureDueDate ?? tomorrow;
    return {
      dates: [],
      cursorDate,
      nextMaterializeDate: endDate && nextWake > endDate ? null : nextWake,
    };
  }
  if (capacity <= 0) return { dates: [], cursorDate: from, nextMaterializeDate: today };
  const leadThrough = addRecurrenceDays(today, policy.generateAheadDays);
  const through = endDate ? earlier(endDate, leadThrough) : leadThrough;
  const eligibleThrough = futureDueDate ? earlier(through, today) : through;
  if (from > eligibleThrough) {
    if (futureDueDate) return { dates: [], cursorDate: from, nextMaterializeDate: !endDate || futureDueDate <= endDate ? futureDueDate : null };
    return { dates: [], cursorDate: from, nextMaterializeDate: nextAt(nextCalendarOccurrenceDate(rule, firstDueDate, from), false) };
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
  const remainingEligible = result.nextDate != null && result.nextDate <= eligibleThrough
    && dates.length === limit && policy.allowAccumulation
    && (result.nextDate <= today || future === null);
  const nextCandidate = result.nextDate ?? nextCalendarOccurrenceDate(rule, firstDueDate, cursorDate);
  const nextMaterializeDate = remainingEligible
    ? today
    : future ?? (!policy.allowAccumulation && dates.length > 0 ? tomorrow : nextAt(nextCandidate, false));
  return { dates, cursorDate, nextMaterializeDate };
}

/** Inclusive final execution day. The caller schedules expiry at next local midnight. */
export function recurrenceExpiresOn(dueDate: string, policy: RecurrencePolicy): string | null {
  return policy.expireAfterDays === null ? null : addRecurrenceDays(dueDate, policy.expireAfterDays);
}
