# Team answer cooldowns

Prepared 2026-11-05. Deployment is a separate step.

Every unsuccessful player answer check, including partial matches, starts a
cooldown for that question in the team's existing event session:

| Quiz round | Cooldown after each unsuccessful check |
| --- | --- |
| 1 | 120 seconds |
| 2 | 240 seconds |
| 3 | 360 seconds |

The duration does not increase with the attempt count. Correct answers retain
their existing permanent lock and do not start a cooldown. Expiry restores
editing only while the existing round and event answer windows allow it.

## Persistence and concurrent devices

Each `answers[questionId]` record gains `checkedAt` (Firestore server timestamp)
and `cooldownSeconds`. The unlock time is derived from those fields. Existing
answers without them have no cooldown; no historical migration is needed.

The existing team-session listener updates all connected devices. The existing
one-second display clock drives the flag, countdown and local unlock time.
Only the affected input and check button are disabled. Hints and other
questions remain available. A submission in progress disables that question's
controls until the transaction completes.

Player checks run in a Firestore transaction. On a retry the transaction reads
the team's latest answer, rechecks the cooldown and existing correct-answer
lock, and awards points from the current shared total. Failed writes no longer
leave an optimistic success state in the interface. Transactions require a
network connection; offline checks report a failure.

## Database enforcement and existing limitations

Rules use `request.time` to reject changes to the answer text, result, letter
feedback, lock or cooldown metadata during an active cooldown. New check
timestamps must be the server timestamp and durations must match the question's
round (or zero for a correct result). Hints, presence and score-only manager
adjustments remain writable. The template ID cannot be changed on an existing
team session to evade its cooldowns.

The rules cover the app's three rounds of six questions, resolving question IDs
from the saved quiz template and supporting the legacy built-in quiz. Do not
change template question IDs during a live event.

Manager roles and correctness checks are currently client-side concepts in the
existing app, and template and session writes are broadly public. This change
does not introduce authenticated manager roles or trusted server-side answer
grading. It prevents ordinary repeated checks and protects an already-active
cooldown; it does not make the existing public-write model tamper-proof.

There is deliberately no unauthenticated manager bypass for active cooldowns.
Manager answer-text/result corrections wait until the cooldown expires;
score-only adjustments remain available. Supporting an immediate manager
bypass safely requires verified manager authorization.

## Validation and rollout

Run `npm ci`, `npm test`, and `npm run build`.

To run the database rules tests locally (Java 11+ and Firebase CLI 13):

```sh
npx --yes firebase-tools@13.35.1 emulators:exec --project demo-pq-cooldown --only firestore "npm run test:rules"
```

The demo project and emulator isolate these tests from production. The normal
unit test command skips emulator tests when `FIRESTORE_EMULATOR_HOST` is unset.

Before enabling the feature live, publish the changed Firestore rules and the
app together. Open clients running the old app cannot create new cooldowns;
teams should reload after publication. No production deployment is performed
as part of preparing this change.
