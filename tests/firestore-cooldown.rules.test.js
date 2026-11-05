import { after, before, beforeEach, test } from "node:test";
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, runTransaction, serverTimestamp, setDoc, Timestamp, updateDoc } from "firebase/firestore";
import { assertAnswerCanBeChecked } from "../src/answerCooldown.js";

const emulator = Boolean(process.env.FIRESTORE_EMULATOR_HOST);
let env;
before(async () => {
  if (!emulator) return;
  env = await initializeTestEnvironment({
    projectId: "demo-pq-cooldown",
    firestore: { rules: await readFile(new URL("../firestore.rules", import.meta.url), "utf8") },
  });
});
beforeEach(async () => { if (env) await env.clearFirestore(); });
after(async () => { if (env) await env.cleanup(); });

const sessionPath = (team = "team-a") => `quizEvents/event/teamSessions/${team}`;
function session(team = "team-a", answers = {}) {
  return {
    quizId: "quiz_v1", lobbyCode: "ABC123", quizCode: "ABC123", quizVersion: 1,
    teamId: team, teamName: team, teamNameNormalized: team,
    playerName: "Player", rankingOptIn: false, totalPoints: 0, answers,
  };
}
function answer(seconds = 120, checkedAt = Timestamp.now()) {
  return { text: "wrong", result: "incorrect", checkedAt, cooldownSeconds: seconds, locked: false };
}
async function seed(data = session(), team = "team-a") {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), sessionPath(team)), data);
  });
}
const ruleTest = (name, fn) => test(name, { skip: !emulator }, fn);

for (const [questionId, seconds] of [["q1", 120], ["q7", 240], ["q13", 360]]) {
  ruleTest(`rules: ${questionId} requires ${seconds}s and a server timestamp`, async () => {
    await seed();
    const ref = doc(env.unauthenticatedContext().firestore(), sessionPath());
    await assertFails(updateDoc(ref, { [`answers.${questionId}`]: answer(seconds, Timestamp.fromMillis(1)) }));
    await assertFails(updateDoc(ref, { [`answers.${questionId}`]: { ...answer(seconds - 1), checkedAt: serverTimestamp() } }));
    await assertSucceeds(updateDoc(ref, { [`answers.${questionId}`]: { ...answer(seconds), checkedAt: serverTimestamp() } }));
  });
}

ruleTest("rules: another device cannot change, remove or shorten an active cooldown", async () => {
  await seed(session("team-a", { q1: answer() }));
  const otherDevice = doc(env.unauthenticatedContext().firestore(), sessionPath());
  await assertFails(updateDoc(otherDevice, { "answers.q1.text": "retry" }));
  await assertFails(updateDoc(otherDevice, { "answers.q1.result": "correct", "answers.q1.cooldownSeconds": 0 }));
  await assertFails(updateDoc(otherDevice, { answers: {} }));
  await assertFails(updateDoc(otherDevice, { quizId: "other-template" }));
});

ruleTest("rules: another question, another team, hints and score adjustments stay writable", async () => {
  await seed(session("team-a", { q1: answer() }));
  await seed(session("team-b"), "team-b");
  const db = env.unauthenticatedContext().firestore();
  await assertSucceeds(updateDoc(doc(db, sessionPath()), {
    "answers.q2": { ...answer(), checkedAt: serverTimestamp() },
  }));
  await assertSucceeds(updateDoc(doc(db, sessionPath("team-b")), {
    "answers.q1": { ...answer(), checkedAt: serverTimestamp() },
  }));
  await assertSucceeds(updateDoc(doc(db, sessionPath()), { "hints.round1.q1": true }));
  await assertSucceeds(updateDoc(doc(db, sessionPath()), { "answers.q1.pointsAwarded": 1, totalPoints: 1 }));
});

ruleTest("rules: an expired cooldown allows another check; a correct answer has no cooldown", async () => {
  await seed(session("team-a", { q1: answer(120, Timestamp.fromMillis(Date.now() - 121000)) }));
  const ref = doc(env.unauthenticatedContext().firestore(), sessionPath());
  await assertSucceeds(updateDoc(ref, { "answers.q1": {
    text: "Teamgeist", result: "correct", locked: true, checkedAt: serverTimestamp(), cooldownSeconds: 0,
  } }));
});

ruleTest("rules: imported template question IDs are protected", async () => {
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "pubQuizzes/custom"), {
      rounds: [{ questions: [{ id: "imported-question" }] }],
    });
  });
  await seed({ ...session("team-a", { "imported-question": answer() }), quizId: "custom" });
  await assertFails(updateDoc(doc(env.unauthenticatedContext().firestore(), sessionPath()), {
    "answers.imported-question.text": "retry",
  }));
});

ruleTest("rules: a full editor template accepts checks in each round, including its final question", async () => {
  const rounds = Array.from({ length: 3 }, (_, r) => ({
    questions: Array.from({ length: 6 }, (_, q) => ({ id: `r${r + 1}q${q + 1}` })),
  }));
  await env.withSecurityRulesDisabled(async (context) => {
    await setDoc(doc(context.firestore(), "pubQuizzes/custom"), { rounds });
  });
  await seed({ ...session(), quizId: "custom" });
  const ref = doc(env.unauthenticatedContext().firestore(), sessionPath());
  for (let r = 1; r <= 3; r++) {
    await assertSucceeds(updateDoc(ref, {
      [`answers.r${r}q6`]: { ...answer(r * 120), checkedAt: serverTimestamp() },
    }));
  }
});

ruleTest("rules: manager scoring still works with all 18 answers on cooldown", async () => {
  const answers = Object.fromEntries(Array.from({ length: 18 }, (_, i) => [
    `q${i + 1}`, { ...answer((Math.floor(i / 6) + 1) * 120), pointsAwarded: 0 },
  ]));
  await seed(session("team-a", answers));
  const ref = doc(env.unauthenticatedContext().firestore(), sessionPath());
  const payload = Object.fromEntries(Object.keys(answers).map((id) => [`answers.${id}.pointsAwarded`, 1]));
  await assertSucceeds(updateDoc(ref, { ...payload, totalPoints: 18 }));
});

ruleTest("transactions: simultaneous devices commit only one unsuccessful attempt", async () => {
  await seed();
  const submit = async (text) => {
    const ref = doc(env.unauthenticatedContext().firestore(), sessionPath());
    return runTransaction(ref.firestore, async (transaction) => {
      const snapshot = await transaction.get(ref);
      assertAnswerCanBeChecked(snapshot.data().answers.q1, Date.now());
      transaction.update(ref, { "answers.q1": { ...answer(), text, checkedAt: serverTimestamp() } });
    });
  };
  const results = await Promise.allSettled([submit("first"), submit("second")]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const stored = await getDoc(doc(env.unauthenticatedContext().firestore(), sessionPath()));
  assert.equal(stored.data().answers.q1.cooldownSeconds, 120);
});

ruleTest("transactions: simultaneous correct submissions award points only once", async () => {
  await seed();
  const submit = () => {
    const ref = doc(env.unauthenticatedContext().firestore(), sessionPath());
    return runTransaction(ref.firestore, async (transaction) => {
      const snapshot = await transaction.get(ref);
      const current = snapshot.data();
      assertAnswerCanBeChecked(current.answers.q1, Date.now());
      transaction.update(ref, {
        "answers.q1": { text: "Teamgeist", result: "correct", locked: true,
          checkedAt: serverTimestamp(), cooldownSeconds: 0, pointsAwarded: 1 },
        totalPoints: current.totalPoints + 1,
      });
    });
  };
  const results = await Promise.allSettled([submit(), submit()]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const stored = await getDoc(doc(env.unauthenticatedContext().firestore(), sessionPath()));
  assert.equal(stored.data().totalPoints, 1);
  assert.equal(stored.data().answers.q1.cooldownSeconds, 0);
});

ruleTest("update notice: acknowledgement is shared by devices, isolated per team and survives event sessions", async () => {
  const path = "teams/team-a/updates/answer-cooldowns-2026-11-05";
  const deviceA = env.unauthenticatedContext().firestore();
  const deviceB = env.unauthenticatedContext().firestore();
  await assertSucceeds(setDoc(doc(deviceA, path), { acknowledgedAt: serverTimestamp() }));
  assert.equal((await getDoc(doc(deviceB, path))).exists(), true);
  assert.equal((await getDoc(doc(deviceB, "teams/team-b/updates/answer-cooldowns-2026-11-05"))).exists(), false);
  await seed(session("team-a"));
  assert.equal((await getDoc(doc(deviceB, path))).exists(), true);
  await assertFails(setDoc(doc(deviceA, path), { acknowledgedAt: serverTimestamp() }));
});

ruleTest("update notice: invalid timestamps, unexpected fields and unknown notices are rejected", async () => {
  const db = env.unauthenticatedContext().firestore();
  const ref = doc(db, "teams/team-a/updates/answer-cooldowns-2026-11-05");
  await assertFails(setDoc(ref, { acknowledgedAt: Timestamp.fromMillis(1) }));
  await assertFails(setDoc(ref, { acknowledgedAt: serverTimestamp(), extra: true }));
  await assertFails(setDoc(doc(db, "teams/team-a/updates/unknown"), { acknowledgedAt: serverTimestamp() }));
});

ruleTest("update notice: simultaneous dismissals safely record a single acknowledgement", async () => {
  const dismiss = () => {
    const db = env.unauthenticatedContext().firestore();
    const ref = doc(db, "teams/team-a/updates/answer-cooldowns-2026-11-05");
    return runTransaction(db, async (transaction) => {
      const snapshot = await transaction.get(ref);
      if (!snapshot.exists()) transaction.set(ref, { acknowledgedAt: serverTimestamp() });
    });
  };
  const results = await Promise.allSettled([dismiss(), dismiss()]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 2);
});
