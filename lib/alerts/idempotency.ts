import { createHash } from "crypto";

/**
 * idempotency_key = sha256(rule_id | subject_type | subject_id | occurrence_date | member_id | channel)
 *
 * The key backs a unique index on outbox — the cron can run twice, overlap
 * itself, or be manually replayed and the family still gets exactly one
 * message. Never dedupe in application memory; the database is the only
 * source of truth for "did this already go out."
 */
export function idempotencyKey(
  ruleId: string,
  subjectType: string,
  subjectId: string,
  occurrenceDate: string,
  memberId: string,
  channel: string
): string {
  return createHash("sha256")
    .update([ruleId, subjectType, subjectId, occurrenceDate, memberId, channel].join("|"))
    .digest("hex");
}
