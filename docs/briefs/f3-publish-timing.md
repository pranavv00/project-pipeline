Read /Users/apple/.claude/plugins/cache/pstack-claude/pstack/0.9.185/skills/poteto-mode/worker.md before anything else. Then read `docs/briefs/common-rules.md` and follow it.

The machine is heavily loaded by other workers. While you iterate, run only the test files you touch (`pnpm exec vitest run <path>`), and run the full `pnpm check` once, at the end.

Goal: independent reviews of Studio's publish path found ways a post is lost for good, goes public after the operator stopped it, or goes out twice. Close them before anyone switches publishing to live.

The findings, with file and line, are in `docs/audits/thermo-bugs-security.md` (findings 1, 2, 5, 6 and 10) and `docs/reports/verify-m3.md` (section 3, bug 1, and the weak tests in section 2). Read both before the code. Then confirm each finding in the code yourself: a reviewer can be wrong, and if one is, say so with the evidence instead of changing code to satisfy it.

## Yours

In `packages/publisher/src/`: `service.ts`, `live.ts`, `fake.ts`, `http.ts`, `scheduler.ts`, `simulation.ts`, `budget.ts`, the adapter interfaces in `contracts.ts`, and the scopes in `vault.ts`. `packages/workflows/src/publishing/`, except the approve and reject functions in `operator.ts`. `packages/workflows/src/temporal/publishing-*.ts`. `packages/db/src/publications.ts`. A new migration `packages/db/migrations/0019_publish_timing.sql`. Their tests.

Not yours, because another worker is changing them right now: `approved()` in `packages/publisher/src/contracts.ts`, `packages/publisher/src/variants.ts`, the approve and reject functions in `publishing/operator.ts`, `packages/db/src/video-state.ts`, `packages/db/src/reviews.ts`. Also not yours: `apps/dashboard`, `packages/agents`.

## Fix

1. **Nothing goes public without a last check at the slot (finding 2).** Today a YouTube video is uploaded up to 30 minutes early as private with a scheduled time, and YouTube makes it public by itself. In that window the kill switch, a rejection, a brand pause or an account pause cannot stop it. Make YouTube work the way Instagram already does here: upload early as private with no scheduled time, then at the slot run the full guard again, and only then make it public. A video the guard refuses stays private, and its publication is held with the reason.
   - Check the current YouTube Data API docs for how an uploaded video is made public, what that costs in quota, and which OAuth scope it needs. The results unit added an optional wider grant for title edits (`titleScope` in `vault.ts`). If the same scope is needed here, make it part of the normal YouTube grant, remove the option, and make an account that lacks it fail the health check with a message telling the operator to reconnect.
   - Keep the check after the slot that confirms the post is public.
   - The fake YouTube behaves the same way: an uploaded video is not public until told.
   - The 14-day simulation still shows zero missed and zero doubled posts, clean and with faults.
2. **A late post is sent late, not lost (finding 1).** After fix 1 no request carries a time in the past. Then two more things. A request the platform definitely refused (a 4xx that is not quota, rate or authorization) is not "outcome unknown": classify it as a refusal the operator can read and act on. And an `unknown` hold has a way out: once the lookup proves no post exists, the operator can release it to be sent again; once it proves a post exists, the post is recorded. Nothing retries a lookup for ever without telling anyone.
3. **A transient error does not disconnect an account (finding 5).** The six-hourly health check pauses a live account on any error that is not a quota error, and only a full reconnect brings it back. Pause only on an answer that says the grant is gone or the account is restricted. On a timeout, a 5xx or an unreadable answer, leave the account as it is, record the failed check, and raise an alert once it has failed for a day. A daily quota of zero is not a reason to disconnect.
4. **After a send has begun, find the post before sending again (finding 6).** A quota or authorization error that arrives after the send began can lead to a second send (a move to a new slot, or an automatic re-send after reconnect) without asking the platform whether the first one went through. Every path that sends again after a send began looks for the post first.
5. **A long upload can finish (finding 10).** The 10-minute timeout covers a whole request, so a large upload on a slow line fails twice and is held with no way out. Use the resumable upload protocol as the docs describe it (ask how much arrived and continue from there), or a time limit that grows with the file. Say which you chose and why.
6. **The cover is pinned like the video (verification bug 1).** The video file's digest is recorded and checked before upload. The cover's is not, so a cover swapped in storage after review goes out unchecked. Record the cover's digest when the publication is booked and refuse to send on a mismatch, on both platforms. The test `detects a thumbnail swapped in storage after review before uploading` in `packages/workflows/test/gate-secrets-audit.verify3.test.ts` is pinned as an expected failure: make it pass and change `it.fails` back to `it`.
7. **Tests that would not notice.** `docs/reports/verify-m3.md` section 2 marks these publisher tests weak, because breaking the code left them green: the two duplicate-key guards, the `beginSend` check, the `live()` constructor guard, and the Instagram five-minute prepare window in the 14-day run. For each, add or tighten a test so that the mutation named there turns it red. Where two guards cover for each other, test each one where it can be reached alone.

## Tests

One per fix, on behaviour: the kill switch turned on after a YouTube upload and before its slot leaves the video private and the publication held; the same for a rejection and for a brand pause; a slot that passed while the switch was on is sent after it is turned off and is not lost; a definite refusal is readable and releasable; an `unknown` hold released after the lookup finds nothing; a timeout in the health check leaving the account active; an authorization error after a send began not producing a second post when the first went through; an upload that needs more than one request finishing; a swapped cover refused.

## Report, in addition to the usual

For each finding: confirmed, or not a bug and why. The docs pages you relied on. What you decided about the OAuth scope and what an operator with an already connected account must do.
