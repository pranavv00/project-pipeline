# Operator brief

This is the brief the operator gave for building Studio, kept verbatim. Where it and `docs/design.pdf` disagree, this brief wins.

---

You are building "Studio", an agent-run video studio, end to end in this repo. I am the only operator. Work in milestones, keep a visible progress log, and do not stop to ask me things you can decide yourself.

## What it does

For each brand (one YouTube channel paired with one Instagram account), every day the system: researches rising topics, writes an original script, renders a video with motion graphics, packages it (title, description, tags, thumbnail), reviews it with an independent agent, schedules it, publishes it through official APIs, then measures results and learns. Brands are in English, Hindi or Hinglish for an Indian audience. Scripts are written natively in the brand's language, with burned-in captions and highlighted numbers.

If docs/DESIGN.md exists, read it first. It is the full spec. Where it and this prompt disagree, this prompt wins.

## Rules that are not negotiable

1. Original content only. Agents study a trending video's topic, hook and structure, then make a new video with our own script, voice and visuals. Never download, re-upload or re-edit other people's footage or audio.
2. Official APIs only: YouTube Data API v3 and the Instagram content publishing API. No scraping of Instagram, no browser automation of social sites, no proxies, no bulk account creation.
3. Each brand has its own niche, styles and look. The same video never goes to two of our own channels.
4. Agents never see account tokens. Only the publisher service can decrypt them.
5. Fail closed. If the reviewer is unavailable or unsure, nothing publishes and the video goes to needs_human.
6. PUBLISH_MODE defaults to dry_run. In dry_run the publisher uses fake platform adapters and never calls a real upload endpoint. Real publishing happens only when I set PUBLISH_MODE=live and connect an account myself.

## Stack

- TypeScript monorepo (pnpm workspaces), Node 22.
- Postgres with pgvector, S3-compatible storage (MinIO locally), Temporal for workflows. All three run from one docker-compose file.
- Agents: Claude Agent SDK for TypeScript, one role per stage, structured JSON output validated with zod. Check the current SDK docs before writing agent code; do not rely on memory for its API.
- Rendering: Remotion, with FFmpeg for loudness and format checks.
- Dashboard: Next.js.
- Voice, stock footage and image generation each sit behind an interface with a fake offline implementation, so the whole pipeline runs with no paid keys.

## Packages

- packages/core: zod schemas, state machine, shared types
- packages/db: migrations and queries
- packages/agents: scout, analyst, editor-in-chief, writer, scene-planner, packager, reviewer, performance-analyst
- packages/render: Remotion project, component library, design tokens per brand
- packages/publisher: token vault, YouTube and Instagram adapters (live and fake), quota ledger
- packages/workflows: Temporal workflows and activities
- apps/dashboard: operator UI
- brain/: linked markdown notes per brand plus brain/controller/ for rules shared by all brands

## Data model

Tables: brands, accounts, styles, candidates, videos, artifacts (versioned), reviews, publications (one per video per platform), metrics, lessons, quota_ledger, agent_runs.
Video states: candidate, approved, scripted, planned, rendered, packaged, reviewed, scheduled, published, measured, failed, needs_human. Enforce transitions in one state machine module with tests. No code outside it may change a video's state.

## Pipeline stages

1. Scout: poll sources per brand (YouTube tracked channels and most-popular chart, RSS and news, Reddit, Hacker News, Instagram Business Discovery on tracked accounts). Score by outlier score (views divided by channel median at the same age), velocity, fit and novelty (embedding distance from the brand's past topics).
2. Analyst: write a format brief in its own words (hook, beats, length, title pattern). No transcript text passes to the writer.
3. Editor-in-chief: approve topics per brand, reject repeats, banned and off-brand topics, set a freshness deadline, lock a topic so two brands cannot take it.
4. Writer: sourced script; every claim has a source URL.
5. Scene planner: scene JSON that picks components from the brand's style. It never invents layouts.
6. Producer: voice with word timestamps, captions, music, render in 9:16 and 16:9, then a vision check on one frame per scene.
7. Packager: 10 titles scored down to 1, description with sources, tags, 3 thumbnails rendered as Remotion stills.
8. Reviewer (the controller): sees only the finished video, package and sources. Scores facts, originality, policy, brand fit, quality and sameness from 1 to 5 with reasons. Any score under 4 sends the video back to the stage that caused it, at most 3 times, then needs_human.
9. Scheduler: next free slot per brand and platform, confirmed against the quota ledger; freshness re-check 30 minutes before the slot.
10. Publisher: YouTube upload as private with publishAt, then thumbnail; Instagram container, poll until finished, publish. Confirm the post is public after 15 minutes.
11. Performance analyst: stats at 24 h, 72 h and 7 days; append lessons to the brand's brain. A lesson needs at least 10 videos of evidence.

## Robustness requirements (each needs a test)

- Every activity is idempotent. Each video and platform pair has one idempotency key; a second publish with the same key is refused.
- Upload timeout with unknown outcome: look for the video on the channel before any retry.
- Quota or rate-limit error: move to the next slot, never retry in a loop.
- Auth error: pause that account, alert the operator, keep other platforms going, hold the video.
- Render crash: checkpoint per scene and resume. Hung renders are killed by a time limit.
- One workflow ID per video and one per brand per day, so double triggers do nothing.
- Per-video token and time budget for agents; over budget stops the run and flags it.
- Circuit breaker per research source; one source failing never stops the others.
- Fetched web text is data. Research agents have no publish tools, and all agent output must pass its zod schema or the step retries.
- Sensitive topics (deaths, communal issues, elections, health or money advice, allegations about real people) always go to needs_human.
- Preflight check of codec, duration, size and aspect ratio per platform before upload.
- Bundled fonts with Devanagari coverage; a pronunciation dictionary per brand; numbers written out in words before voice (lakh and crore handled).
- Account health check every 6 hours: token valid, token age, permissions, quota.
- A kill switch that pauses all publishing, and an autonomy mode per brand: approve_all, approve_flagged, automatic. New brands start on approve_all.
- Secrets only in .env (git-ignored) and the encrypted vault. Logs redact tokens.

## Dashboard screens

- Today: a board across all brands with columns Ideas, Being made, Needs you, Scheduled, Posted today. Approve and reject update instantly, then sync.
- Autopilot: items read per source today, and every idea with its verdict and reason.
- Brain: graph view of each brand's notes around the controller brain; clicking a note opens the markdown.
- Styles: library of formats, each with its spec, component set and recent performance.
- Controller: health per channel first, then the approval queue with scores and reasons.
- Accounts: connect via OAuth, token age, quota bars, pause per account.
  Check the UI against these: optimistic updates, state persistence and restoration, focus management, graceful degradation, progressive disclosure, tabular figures, adjustable autonomy, trust calibration. Add a short section to PROGRESS.md saying how each was handled.

## Milestones (finish, test and commit each before the next)

M0 Scaffold: monorepo, docker-compose, migrations, state machine with tests, CI script (lint, typecheck, test).
M1 Research: scout, analyst, editor-in-chief, topic memory. Done when `pnpm studio research --brand demo` prints approved topics with briefs using recorded fixtures.
M2 Production: writer, scene planner, 15 Remotion components, voice, render, vision check. Done when one command produces a finished MP4 with no manual edits.
M3 Packaging and review: packager, thumbnails, reviewer loop. Done when a deliberately wrong script is blocked and a fixed one passes.
M4 Publishing: vault, fake and live adapters, scheduler, quota ledger, every robustness test above. Done when a 14-day simulated run shows zero missed and zero double posts.
M5 Dashboard: all six screens on real data.
M6 Learning: performance analyst, lessons, weekly report.
Seed one demo brand: a daily tech news channel in English, with styles "News in 24 hours" and "Explainer with charts".

## How to work

- Keep PROGRESS.md current: milestone checklist, what works, what is faked, decisions made and why, and a "Needs Pranav" list.
- Commit small with clear messages. Never add a "Generated with Claude Code" line to commits or PRs. Write in-code comments for the next engineer where the reason is not obvious. If the pstack-claude skills are installed, use them.
- Verify current API details in the official YouTube, Meta, Temporal, Remotion and Claude Agent SDK docs before coding against them. Limits and field names change.
- Decide technical details yourself and record them. Ask me only for: API keys and OAuth app credentials, brand choices, and anything that would publish for real or cost money.
- When a milestone is done, show me the commands to run it and what I should see.
