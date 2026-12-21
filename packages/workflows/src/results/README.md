# Results

Use `postResults(db, { brandId, mode }, rt.clock.now())` for the grid or `brandResults` with the same arguments for posts, best, worst, daily and weekly. Both are exported by `@studio/db`. Show the mode and platform alongside each set of observations. The multiple compares the latest checkpoint to peers at that checkpoint. Use `capturedAt` to distinguish the age of the reading from the current age of the post. A null means unavailable. Totals group posts by local publication date or week starting Monday and keep platforms separate.

`pnpm studio results --brand demo --slots off` disables advice for new bookings. Use `--slots on` to enable it again. The scheduler compares seven-day views by local hour as in the learning report. It considers only hours with ten or more observations and needs a clear lead over a second eligible hour. It tries the matching configured time first within the day, subject to availability and quota. This is historical evidence. It cannot isolate the effect of timing from differences in topics or audiences.

## YouTube tests

The caller obtains explicit operator approval for the video, both exact values, their order and the duration. The second value stays in place after measurement. Use immutable object keys for covers. Instagram's publishing API cannot change published captions or covers this way.

```ts
const activities = createVariantActivities(rt);
const outcome = await runVariantTest(activities, {
  brandId, videoId, platform: "youtube", mode: rt.config.publishMode,
  kind: "title", variants: [questionTitle, statementTitle],
  series: "question-vs-statement", minutes: 120, operatorApproved: true,
}, waitUntil);
```

Supply a timer accepting absolute epoch milliseconds. A local simulation can advance its manual clock to that instant. Keep the fake publisher alive across both windows. A durable caller can resume with the same plan. Each phase is claimed once. A missed window or ambiguous change stops the test without contributing a sample.

Use the same series name, kind, duration and A/B meanings across distinct videos. The saved rates `a` and `b` describe one video. The series result stores the count, mean of B minus A and sample standard deviation of those paired differences. After ten videos the leading arm is descriptive only. The later arm sees an older video, and platform counters and thumbnail propagation can lag.

For live title edits request the optional grant with `consent("youtube", client, state, true)`. [YouTube blocks title updates during its own Title Test & Compare](https://developers.google.com/youtube/data/reference/rest/v3/videos/update). [Custom covers require processing to finish for Shorts](https://developers.google.com/youtube/data/reference/rest/v3/thumbnails/set). Allow [50 quota units per write and one per video lookup](https://developers.google.com/youtube/data/determine_quota_cost). Each complete live pair uses two writes, two ownership checks and four counter reads. Follow [YouTube's consent rules](https://developers.google.com/youtube/terms/developer-policies) and [analytics guidance](https://developers.google.com/youtube/terms/developer-policies-guide) for owner-only reporting.
