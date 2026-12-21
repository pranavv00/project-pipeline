Read `docs/briefs/common-rules.md` before anything else and follow it.

Goal: research that reads and watches as widely as the owner asked for. The official sources are built (`packages/agents/src/scout/`, with a tier per source: `official`, `licensed`, `collector`), but they cannot deliver it: the watching step only accepts our own cleared videos, so it watches nothing; LinkedIn has only publisher feeds; X costs per post. The owner has decided research may use open-source collectors, since the product is for the two owners' own use. Read `docs/research/open-source.md` (picks for problems 1 to 7, and its isolation blueprint), the decision in `PROGRESS.md`, and `packages/agents/src/scout/` and `watch/`.

## Hard rules

- A collector never uses the account, session, cookies or tokens of any channel we publish from, and never touches the vault. It cannot import `@studio/publisher`. Publishing is untouched by this work.
- Every project is checked before use: the version and commit in `docs/research/open-source.md` were written by a research agent and are unverified. Confirm each against the project's GitHub releases today, read its licence file, read its install scripts, and pin the exact version with hashes. If a project is broken, abandoned or unsafe, say so and use the runner-up or leave that source unbuilt.
- Each collector runs as a separate process with a scrubbed environment (only the variables it needs, none of Studio's secrets), its own working directory under `.studio/collectors/`, a time limit, a memory limit where the platform allows, and output read back as JSON validated by zod. A GPL project is only ever run as a separate program, never imported or copied into our code.
- Polite by construction: low request rates with jitter, a daily budget per source and brand in the existing quota records, the circuit breaker, immediate back-off on any block or challenge response, and a kill switch per collector in the brand profile and a global one in the environment. Collectors are off by default and turned on per brand.
- Logged out first. Where a project only works logged in (X, LinkedIn), it reads a burner session from its own separate file outside the repo, named in `.env.example`, and stays disabled with a clear message when that file is absent. Never prompt for or store a password.

## Yours

`packages/agents/src/scout/collectors/` (new), `packages/agents/src/watch/` (extend), a `collectors/` folder at the repo root for pinned requirements and install scripts, `scripts/collectors-install.sh`, additive changes to `packages/core/src/brand.ts`, `packages/workflows/src/runtime.ts`, `.env.example`, `apps/cli/src/commands/` (a `collectors` command), and tests. Not yours: everything else.

## Build

1. `pnpm studio collectors status|install|test`: shows each collector, its pinned version, installed or not, enabled for which brands, last run and result; installs them into an isolated environment under `.studio/collectors/` (a Python virtual environment with pinned, hashed requirements; nothing global); and runs one tiny live smoke call per collector.
2. **Video fetching for watching**, with yt-dlp: given a public short video URL from any source (YouTube Shorts, Instagram reel, X, LinkedIn), fetch it logged out to a temporary file under a size and duration cap, hand it to the existing watching step (frames, local transcript, format card), and delete it. Extend the watching step to accept these, keeping its rule: structure only, no transcript wording stored, files deleted on success and failure. Add shot-cut pacing with PySceneDetect if it verifies clean, otherwise keep the FFmpeg scene measure.
3. **Instagram public reels**, with the audit's pick, logged out: recent reels for tracked accounts and for hashtags, with counts, as a `collector` tier source beside the official one, deduplicated against it.
4. **X** and **LinkedIn** with the audit's picks, behind the burner-session rule above.
5. **Whisper model**: the local `whisper-cli` exists but no model file was found. Add the model download (a multilingual model that handles Hindi and English, from its official source, checksum verified) to the install command, and test a real transcription of a short Hindi and English clip you synthesise with the macOS `say` command.
6. Run it for real where no login is needed: install, fetch and watch three public short videos from YouTube, read one public Instagram account's recent reels, and paste what came back (counts and the format cards, not the content). If the platform blocks a logged-out request, report exactly what happened; that is a finding, not a failure to hide.
7. `pnpm studio research --brand demo` stays fully offline and recorded by default, and its source table now shows collector rows and "watched" counts when collectors are on.

## Final message

As in the common rules, plus: for each collector, the verified version, licence, whether it works logged out today, what it returned in your real run, the request rate and daily budget you set and why, and the real risk to an account as far as you could establish it.
