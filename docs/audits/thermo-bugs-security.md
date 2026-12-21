# Thermo-nuclear review: bugs and security, whole project on `main` (9deb898)

Method: reading only. No test, server or suite was run. Line numbers are on `main` at 9deb898. There is no PR for `main`, so there was no review discussion to check.

## Findings, most serious first

### 1. High: a YouTube post sent after its slot is lost for good (past `publishAt`, then a hold that cannot be released)

- `packages/publisher/src/live.ts:111` always sends `publishAt: j.publication.slot_at.toISOString()`.
- `packages/publisher/src/service.ts:377-382` dispatches any publication whose slot is at most 30 minutes away. There is no lower bound, so a slot that has already passed still dispatches with the old `slot_at`.
- Every recovery path keeps the old slot. The kill-switch resume (`service.ts:357-375`), auth or account recovery after reconnecting (`service.ts:357-375`, `publishing/activities.ts:108-133`), `releasePublication` (`publishing/operator.ts:147-163`, which does not change `slot_at`) and `decideVideo` to `scheduled` (`operator.ts:94-99`) all dispatch late with that past time.
- YouTube documents `invalidPublishAt` (400) for an invalid scheduled time. A past time is the usual cause. `http.ts:41-51` maps every 4xx other than quota and auth to `Fault("unknown")`. The initiating POST at `live.ts:98` is not inside the try block, so the fault reaches `service.ts:400`, then `reconcile` (`service.ts:208-222`). The lookup finds nothing, so the row is held with reason `unknown`.
- A hold with reason `unknown` can never be released. `canReleasePublication` leaves `unknown` out of its list (`operator.ts:137-141`), and `decideVideo` skips it (`operator.ts:97`, `status_reason <> 'unknown'`). After 15 minutes `reconcile` returns `"refused"` and changes nothing (`service.ts:219`). The dispatcher picks the row up again every 15 minutes for ever (`publishing-dispatch.ts:25`), and each lookup spends 2 quota units.
- The same path applies to any definite 400 on the initiating request, such as a title or tag that YouTube rejects. A request that YouTube refused outright is treated as one that may have gone through.
- The spec requires that the publisher never lose or double a post (brief, publisher rules). Recovery after a pause or an auth failure should send the post once.
- The dry-run simulation cannot see this, because `FakeChannel.upload` (`fake.ts:46`) accepts any time.
- Confidence: the code path is confirmed by reading. That YouTube rejects a past `publishAt` comes from its error documentation and has not been tested against the API.

### 2. Medium-high: the kill switch, a rejection or a brand pause cannot stop a YouTube post uploaded in the 30 minutes before its slot

- `service.ts:288-292` uploads the video as `private` with `publishAt` up to 30 minutes before the slot (`service.ts:379`) and records it as `published`. From then on YouTube itself makes the video public at `publishAt`.
- After `receipt`, nothing checks `publishingPaused`, the video's state or the brand's pause. `verify` (`service.ts:148-171`) only reads.
- `pull` refuses any row that is not `scheduled` (`scheduler.ts:227`).
- No code ever changes a video's privacy or deletes it. `privacyStatus` appears only in the upload body.
- So the kill switch turned on at T-20 min, `reject` at T-10 min, or a brand pause does not stop the YouTube post. Instagram does not have this problem: it publishes at the slot after `guard()` (`service.ts:275`).
- The brief asks for "a kill switch that pauses all publishing". The dashboard says the switch holds posts, which is not true for posts already uploaded.
- The test `publisher.test.ts:95` turns the switch on only before dispatch.
- Confidence: read only.

### 3. Medium: reviews made in dry run carry over into live; the guard that requires a live reviewer runs only at review time

- `review/activities.ts:358-364` refuses a `fixture` reviewer under `PUBLISH_MODE=live`, but only inside `recordAndRoute`.
- `reviews` has no column for the mode or the kind of reviewer. `approved()` (`contracts.ts:56-67`) and `hasReviewOfCurrentPackage` check only the verdict and the score.
- The live dispatcher picks every video in `reviewed`, whatever mode it was made in (`publishing-dispatch.ts:15`, `v.state='reviewed'`, no mode filter). It then calls `schedule()` in live.
- Path: in dry run, `pnpm studio review --video <id>` leaves a video in `reviewed` (`apps/cli/src/commands/review.ts:25`), or a video is held `awaiting_approval` with an offline or recorded review. Then the operator switches to `live` and connects OAuth, which turns the brand's account to `mode='live'` (`vault.ts:130`). Within 60 seconds the dispatcher schedules that dry-run video for a real upload. Approving an `awaiting_approval` video after the switch copies the dry-run review's scores into an operator pass (`operator.ts:70-82`).
- Rule 5 and the code's own rule say "Live publishing requires an independent live review."
- Today a real topic cannot reach `reviewed` offline (known problem 1), so the path is narrow. Recorded answers, or a rehearsal with `AGENT_MODE=live` and fake voice, open it.
- Confidence: read only.

### 4. Medium: the dashboard has no authentication; loopback binding and an Origin==Host check are the only protection, and DNS rebinding defeats both

- There is no `middleware.ts` and no session check in `actions.ts`.
- `apps/dashboard/package.json` binds to `127.0.0.1`.
- `/oauth/start` checks only `new URL(origin).host === host` (`oauth.ts:290-293`). The server actions rely on Next's equivalent check.
- A page the operator visits can rebind its own hostname to 127.0.0.1. Origin and Host then match, and the page can call these actions:
  - `switchPublishing` with `intent=resume`.
  - `autonomy` with `automatic`, after which passing reviews publish with no operator step.
  - `decide`: approve or release a held video. The required revision and package id can be read from the same rebound origin.
  - `pause`.
  - `/oauth/start`.
- Separately, `origin: null` throws in `new URL(origin)`. That is a 500 error, not a refusal.
- The brief requires that only the operator can approve or resume publishing. The dashboard needs some authentication, or at least a Host allowlist.
- Confidence: read only. A rebinding attack was not attempted.

### 5. Medium: one transient error in the six-hourly health check pauses a live account, and only a full OAuth reconnect brings it back

- In `service.ts:421-431`, any non-quota exception from `adapters[platform].health` sets `valid:false`, so the reason becomes `expired` and `pauseAccount` runs (`service.ts:449`). Exceptions here include a network timeout, a 5xx, a schema change, and Instagram's `quota_duration` not being exactly 86400 (`live.ts:226`).
- `remaining <= 0` also pauses the account permanently, even though quota resets every day.
- The only code that sets a live account back to `active` is `save(..., connect=true)` (`vault.ts:133`). `resumeDemoAccount` works in dry run only (`db/src/dashboard.ts:340`).
- Meanwhile every publication for that account is held with reason `account`. Late recovery then sends the post into finding 1.
- The brief's rule for an auth error is to pause the account. A network blip is not an auth error.
- Confidence: read only.

### 6. Low: after the send boundary, quota and auth faults reschedule without a lookup, which breaks the "lookup-only" rule

- `service.ts:315` documents that after the send, recovery is lookup-only.
- But a `Fault("quota")` or `Fault("auth")` raised by the sending call is handled like this:
  - Instagram: `media_publish`, `live.ts:274-279`.
  - YouTube: the upload PUT, `live.ts:120-123` and `147-152`.
  - A quota fault goes through `move()`, which clears `container_id` (`scheduler.ts:90`).
  - An auth fault goes through `hold("auth")`, and the publication is put back to `scheduled` automatically after reconnect (`service.ts:357-375`).
  - In both cases the post is sent again with no `find()`.
- If Meta returns a rate-limit or token error for a publish that actually went through (Meta's publish endpoint does this sometimes), the post goes out twice.
- Confidence: read only. Likelihood is low.

### 7. Low: decrypting tokens is no longer the publisher's alone (rule 4 boundary)

- `packages/workflows/src/research/graph.ts:12,70` imports `vault` by deep path and calls `authorized(..., discovery=true)` with a fetch transport that research code owns. That transport receives the decrypted discovery token in `init.headers` and forwards it (`graph.ts:52-59`).
- `packages/workflows/src/publishing/publisher.ts:5,50` builds a second `live()` and vault outside `createPublisher`.
- The README says `packages/agents` cannot import the publisher. That is true, but `packages/workflows` can and does, and it runs the agent runner in the same process.
- No path was found from these to a prompt, a log or `agent_runs`. Graph `paging.next` URLs, which contain `access_token`, are parsed but not stored (`scout/sources/instagram.ts:60-64,180`).
- Rule 4 says only the publisher service decrypts tokens.
- Confidence: read only.

### 8. Low: text derived from untrusted sources reaches prompts outside a data block

- `agents/src/roles/decide-topics.ts:71` puts the analyst's `whyItWorks` and `gap` into the editor's prompt outside `<data>`. Those fields are model output written from web titles and descriptions. `recentTopics` and `lessons` (`decide-topics.ts:111-112`) are also outside it.
- `agents/src/watch/index.ts:181-182` uses its own system prompt without `UNTRUSTED_PREAMBLE`. That contradicts how-it-works.md, which says every system prompt starts with the preamble.
- Both agents have no tools, and code enforces banned and sensitive topics and the daily cap, so the impact is limited to steering which topics are approved.
- Confidence: read only.

### 9. Low: the `reviews` table is not append-only

- `reviews_are_of_own_package` (`migrations/0008_cleared_package.sql`) checks only who owns the package, on INSERT and UPDATE.
- A plain `UPDATE reviews SET verdict='pass', min_score=5` passes the trigger. `approved()` and `hasReviewOfCurrentPackage` would then clear the package.
- `video_events` and `quota_ledger` are protected. Reviews, which are the evidence for the gate, are not.
- No application code issues such an UPDATE today.
- Confidence: read only.

### 10. Low: a long YouTube upload can never succeed

- `http.ts:23` sets a 10-minute `AbortSignal.timeout` on each whole request, including the full-body PUT.
- An upload that takes longer than 10 minutes, then a continuation that also takes longer than 10 minutes, ends `held unknown` (`live.ts:147-152`, then `service.ts:400`). That hold cannot be released (finding 1).
- Confidence: read only.

## The six rules: paths attempted

1. **Original content only.** No path found.
   - Main has no third-party collector code. A search for `yt-dlp`, `instaloader` and similar returned nothing.
   - The watching step downloads only `media_url` from the brand's own `/{node}/media` (`instagram.ts:131,165-171`), from an allowlist of `cdninstagram`/`fbcdn` hosts (`watch/index.ts:51-58`).
   - It deletes the temporary directory (`watch/index.ts:198-200`), keeps only the categorical format card, and runs only with `AGENT_MODE=live` and listed `watchMediaIds` (`research/activities.ts:138-141`, `watching.ts:16-23`).
   - `ffmpeg` and `whisper-cli` are taken from the host unpinned (`watch/index.ts:86`). That conflicts with the "pinned and isolated" limit only if those tools count as collectors.
   - No collector uses a session or cookies. Business Discovery and hashtag search use the publishing Instagram account's official Graph grant, by design.
2. **Official APIs only.** No path found. Publishing goes only to `googleapis.com` and `graph.instagram.com`. Redirects are refused (`http.ts:22`), and the upload location is checked against a prefix (`live.ts:117`).
3. **One video, one channel.** No path found.
   - Constraints: `UNIQUE(brand_id, platform)` and `UNIQUE(platform, external_id)` on `accounts`, `UNIQUE(video_id, platform)` on publications, the `publication_owner` trigger, `media_owners` binding each digest to one brand (`scheduler.ts:133-145`), and the brand check in `gate()` (`service.ts:112`).
   - `save()` refuses to switch an account to a different external id (`vault.ts:135`).
4. **Agents never see tokens.** No leak to a prompt, log, alert, `agent_runs` row or Temporal payload was found.
   - Errors are reduced to `Fault(kind)` (`vault.ts:114-116,273-275`), `redact` covers Google, Meta, Instagram and Bearer tokens, the agent SDK process gets only `PATH` and `ANTHROPIC_API_KEY`, and `getAccount` never selects the ciphertext.
   - The boundary is weaker than claimed (finding 7).
5. **Fail closed.**
   - An unavailable reviewer leads to `reviewer_unavailable`, and an unsure one to `reviewer_unsure`. The operator cannot approve either: `operator.ts:35-36,64-69` and `db/video-state.ts:199-204` refuse it.
   - The third-pass gap described in how-it-works.md ("an unsure verdict can be signed off") is closed in code now, so that document is out of date.
   - The one way through is finding 3: dry-run reviews used in live.
6. **dry_run never reaches a real endpoint.** No path found.
   - `createPublisher` takes the mode from the parsed `PUBLISH_MODE` (strict enum, never trimmed, `config.ts:22-26`).
   - `live()` checks `process.env.PUBLISH_MODE === "live"` again (`live.ts:55`), and so does every `request()` (`http.ts:14`).
   - The dry-run worker gets `FakeChannel` through `publisher.fake` (`publisher.ts:50`).
   - The test helpers (`pipeline/fixture.ts`, `simulation.ts`) use `createTestDb`.

## Other areas checked, no finding

- OAuth:
  - state is one-use, bound to a session cookie, the provider, the brand and the account, and expires after 10 minutes (`oauth.ts:123-188`);
  - the code is exchanged only inside the vault;
  - the account is fixed at start and checked again at the callback;
  - redirects are relative to `/accounts`.
  - The `other` query parameter is shown as text, which only allows content spoofing.
- The media route takes a UUID, returns only render and thumbnail artifacts, reads the key from the database and passes it through `assertSafeKey`. No traversal is possible.
- All SQL uses parameters. The only `${}` interpolations insert constant column lists.
- Temporal retry of `advancePublication` (25 minutes, 3 attempts): a retry while a send is still in progress is refused by `status='publishing'` and the compare-and-set on `attempts`. A lost receipt is adopted through `find`.

## Not covered

- `packages/render`, `packages/media` and most of `packages/storage`, apart from `assertSafeKey`.
- `learning/` beyond the dry-run lesson trigger.
- `brain/`.
- The Reddit, X and CSE sources in depth.
- The dashboard's read queries in `db/src/dashboard.ts`.
- No finding was confirmed by running code.
