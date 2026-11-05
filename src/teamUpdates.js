import { getTimestampMs } from "./quizTiming.js";

export const COOLDOWN_UPDATE_ID = "answer-cooldowns-2026-11-05";
// Existing teams at the time this announcement was requested; no bulk migration.
export const COOLDOWN_UPDATE_EXISTING_TEAM_CUTOFF = Date.parse("2026-11-05T17:45:04Z");

export function shouldShowCooldownUpdate(createdAt, acknowledged) {
  if (acknowledged) return false;
  const createdAtMs = getTimestampMs(createdAt);
  // Legacy profiles without a creation timestamp also receive the announcement.
  return !createdAtMs || createdAtMs <= COOLDOWN_UPDATE_EXISTING_TEAM_CUTOFF;
}
