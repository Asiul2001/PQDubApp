import test from "node:test";
import assert from "node:assert/strict";
import { checkAnswer } from "../src/answerChecker.js";
import {
  assertAnswerCanBeChecked,
  formatCooldownCountdown,
  getAnswerCooldownEndMs,
  getAnswerCooldownRemainingSeconds,
  getAnswerCooldownSeconds,
} from "../src/answerCooldown.js";

const now = Date.parse("2026-11-05T19:00:00Z");

test("cooldown is 2, 4 or 6 minutes according to round, independent of attempt count", () => {
  assert.deepEqual([0, 1, 2].map(getAnswerCooldownSeconds), [120, 240, 360]);
  assert.throws(() => getAnswerCooldownSeconds(-1));
  assert.throws(() => getAnswerCooldownSeconds(3));
});

for (const roundIndex of [0, 1, 2]) {
  for (const [input, expected] of [["Berlin", "incorrect"], ["Te", "partial"], ["Teamgeist", "correct"]]) {
    test(`round ${roundIndex + 1}: ${expected} answer cooldown and expiry`, () => {
      const result = checkAnswer(input, ["Teamgeist"]);
      assert.equal(result.result, expected);
      const saved = {
        checkedAt: { toMillis: () => now },
        cooldownSeconds: result.result === "correct" ? 0 : getAnswerCooldownSeconds(roundIndex),
        locked: result.result === "correct",
      };
      if (expected === "correct") {
        assert.equal(getAnswerCooldownEndMs(saved), 0);
        assert.equal(getAnswerCooldownRemainingSeconds(saved, now), 0);
        assert.throws(() => assertAnswerCanBeChecked(saved, now), /gesperrt/);
      } else {
        const end = now + getAnswerCooldownSeconds(roundIndex) * 1000;
        assert.equal(getAnswerCooldownEndMs(saved), end);
        assert.throws(() => assertAnswerCanBeChecked(saved, now), /Cooldown/);
        assert.equal(getAnswerCooldownRemainingSeconds(saved, end - 1), 1);
        assert.doesNotThrow(() => assertAnswerCanBeChecked(saved, end));
        assert.equal(getAnswerCooldownRemainingSeconds(saved, end + 1000), 0);
      }
    });
  }
}

test("restored Firestore state shares the lock across devices but isolates teams and questions", () => {
  const teamA = { answers: { q1: { checkedAt: { seconds: now / 1000 }, cooldownSeconds: 120 } } };
  const secondDevice = JSON.parse(JSON.stringify(teamA));
  const teamB = { answers: {} };
  assert.throws(() => assertAnswerCanBeChecked(secondDevice.answers.q1, now), /Cooldown/);
  assert.doesNotThrow(() => assertAnswerCanBeChecked(teamA.answers.q2, now));
  assert.doesNotThrow(() => assertAnswerCanBeChecked(teamB.answers.q1, now));
});

test("old answers remain editable, and the display rounds up until expiry", () => {
  assert.doesNotThrow(() => assertAnswerCanBeChecked({ text: "old answer" }, now));
  const answer = { checkedAt: new Date(now), cooldownSeconds: 120 };
  assert.equal(formatCooldownCountdown(getAnswerCooldownRemainingSeconds(answer, now)), "02:00");
  assert.equal(formatCooldownCountdown(getAnswerCooldownRemainingSeconds(answer, now + 18300)), "01:42");
  assert.equal(formatCooldownCountdown(0), "00:00");
});
