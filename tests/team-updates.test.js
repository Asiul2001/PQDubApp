import test from "node:test";
import assert from "node:assert/strict";
import { COOLDOWN_UPDATE_EXISTING_TEAM_CUTOFF as cutoff, shouldShowCooldownUpdate } from "../src/teamUpdates.js";

test("all existing teams see the update until their shared acknowledgement exists", () => {
  assert.equal(shouldShowCooldownUpdate(new Date(cutoff - 1000), false), true);
  assert.equal(shouldShowCooldownUpdate(new Date(cutoff), false), true);
  assert.equal(shouldShowCooldownUpdate({ seconds: (cutoff - 1000) / 1000 }, false), true);
  assert.equal(shouldShowCooldownUpdate(new Date(cutoff - 1000), true), false);
});
test("legacy teams receive the notice; newly created teams do not", () => {
  assert.equal(shouldShowCooldownUpdate(null, false), true);
  assert.equal(shouldShowCooldownUpdate(undefined, false), true);
  assert.equal(shouldShowCooldownUpdate(new Date(cutoff + 1), false), false);
});
test("an acknowledgement survives a new event session or another device", () => {
  const sharedAcknowledgement = true;
  assert.equal(shouldShowCooldownUpdate(null, sharedAcknowledgement), false);
  assert.equal(shouldShowCooldownUpdate(new Date(cutoff - 86400000), sharedAcknowledgement), false);
});
