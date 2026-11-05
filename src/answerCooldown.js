import { getTimestampMs } from "./quizTiming.js";

export function getAnswerCooldownSeconds(roundIndex) {
  if (!Number.isInteger(roundIndex) || roundIndex < 0 || roundIndex > 2) {
    throw new Error("Die Frage konnte keiner Quizrunde zugeordnet werden.");
  }
  return (roundIndex + 1) * 120;
}

export function getAnswerCooldownEndMs(savedAnswer) {
  const checkedAt = getTimestampMs(savedAnswer?.checkedAt);
  const seconds = Number(savedAnswer?.cooldownSeconds) || 0;
  return checkedAt && seconds > 0 ? checkedAt + seconds * 1000 : 0;
}

export function getAnswerCooldownRemainingSeconds(savedAnswer, now) {
  return Math.max(0, Math.ceil((getAnswerCooldownEndMs(savedAnswer) - now) / 1000));
}

export function assertAnswerCanBeChecked(savedAnswer, now) {
  if (savedAnswer?.locked) throw new Error("Diese Antwort ist bereits richtig und gesperrt.");
  const remaining = getAnswerCooldownRemainingSeconds(savedAnswer, now);
  if (remaining > 0) {
    throw new Error(`Diese Frage hat fuer euer Team noch ${remaining} Sekunden Cooldown.`);
  }
}

export function formatCooldownCountdown(seconds) {
  return `${Math.floor(seconds / 60).toString().padStart(2, "0")}:${(seconds % 60).toString().padStart(2, "0")}`;
}
