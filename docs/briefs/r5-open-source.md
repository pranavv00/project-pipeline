Goal: find the best open-source project on GitHub for each problem below, and check each one is safe to run. Studio is an agent-run video studio used only by its two owners, on their own machines, for their own channels. The owner has decided that research may use open-source collectors where no official interface does the job. Publishing stays on official APIs only and is not part of this task. Read `docs/BRIEF.md`, `docs/briefs/g1-sources.md` (what the official routes are being built to do) and `docs/audits/audit-mcp.report.md` (an earlier audit in the same style; several projects there were unsafe).

Search GitHub and the web as of today. Write `docs/research/open-source.md`.

## Problems to solve

1. Reading public Instagram reels at scale for research: posts and reels by account and by hashtag, with counts, and fetching the video file so it can be analysed.
2. Reading public X posts by query and by account without the paid API.
3. Reading public LinkedIn posts and company updates.
4. Downloading a public short video from YouTube, Instagram, X or LinkedIn for local analysis (frames and transcript), then deleting it.
5. Google Trends and Google News data.
6. Transcribing Hindi, Hinglish and English speech locally with word timings, fast on an Apple Silicon Mac, and separating speech from music.
7. Detecting shot cuts and pacing in a video; reading on-screen text from frames (Latin and Devanagari).
8. A free, high-quality local text-to-speech voice for Hindi, Hinglish and English that sounds natural, as an alternative to a paid voice.
9. For the operator console (Next.js, React): a force-directed graph that stays smooth with a few thousand nodes and looks like clusters of light; drag and drop between lanes with keyboard support; charts; a command palette.
10. For Remotion videos: motion and typography helpers, chart drawing, Lottie or other animation assets with licences that allow use, map rendering for India, icon sets.
11. Royalty-free music and sound effects with licences that allow use in monetised videos, or open-source music generation that runs locally.
12. Anything else you see in `PROGRESS.md` under "What is faked" where a strong open-source project would replace a fake.

## For every candidate (at least three per problem where they exist)

Repository, stars, last commit date, open issues that say it is currently broken, licence (read the licence file), language, how it authenticates (none, cookies, a logged-in session, an API key), and how actively it keeps up with the platform changing.

Then read the source, statically, without installing or running anything: install and postinstall scripts, network hosts it contacts, anything that downloads and executes code, telemetry, what it reads from disk, unpinned dependencies, committed secrets. State exactly how much of it you read. "No malware found in the code read" is the strongest claim you may make.

For collectors, state the real risk to an account: whether it works logged out; if it needs a login, what the platform is known to do to accounts that use it (cite reports); and how to keep it away from our publishing accounts (never the same account, session, or cookies as a channel we publish from).

## Output

A table per problem, then one pick per problem with a runner-up, the exact version or commit to pin, how to run it isolated (own process or container, no access to Studio's database, vault or environment, a network allowlist, a time and memory limit), and its limits. Reject anything unlicensed, abandoned, or that failed your reading, and say why. End with the list of things you could not check. Every claim has a link and the date you read it. Do not install, run or download any of these projects, and do not change any file other than the one you are writing.
