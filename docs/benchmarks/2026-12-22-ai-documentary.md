# Benchmark: a 13-minute documentary made entirely in code by one AI agent

Recorded on 22 December 2026.

## What was made

"How We Taught Machines to Think", a documentary on the history of AI from Leibniz to the 2024 Nobel Prize. One agent, Gemini Helium at extra-high effort through the Antigravity CLI, built it from a single prompt (`2026-12-22-ai-documentary-prompt.md`). There was no stock footage and no AI image or video generator; every frame was drawn by code.

| | |
| --- | --- |
| Length | 13 min 8.5 s (788.5 s), 23,655 frames |
| Picture | 1280×720, 30 fps, H.264 |
| Sound | AAC 192 kbps, 48 kHz stereo |
| Structure | Hook, cold open, 9 chapters, epilogue, credits |
| Narration | 124 lines, open-source Kokoro-82M (Apache-2.0), voice `bm_george`, run on the laptop |
| Subtitles | Burned in, timed to each spoken sentence |
| Score and effects | Synthesised in code; music ducked under the voice |
| Quality checks | 86 still frames inspected before the chapters were rendered |
| Deliverables | Full-quality MP4 (141 MB), phone copy at 480p (29 MB), source zip |
| Agent time | About 55 minutes over two runs (18 min, stopped at a usage limit; 37 min to finish) |

## Tokens

Counted by the CLI's own usage report (`--output-format json`); raw figures in `2026-12-22-ai-documentary-usage.json`.

| | Run 1 | Run 2 | Total |
| --- | ---: | ---: | ---: |
| Input | 274,994 | 1,181,547 | 1,456,541 |
| Output | 168,687 | 44,940 | 213,627 |
| Thinking | 16,284 | 15,919 | 32,203 |
| **Total** | 443,681 | 1,226,487 | **1,670,168** |
| Read from cache | 2,937,871 | 7,680,949 | 10,618,820 |

## Cost

| | Tokens | Price per million | Cost |
| --- | ---: | ---: | ---: |
| Input | 1,456,541 | $1.50 | $2.18 |
| Output | 213,627 | $7.50 | $1.60 |
| Thinking (charged as output) | 32,203 | $7.50 | $0.24 |
| Read from cache | 10,618,820 | $0.075 | $0.80 |
| **Total** | | | **≈ $4.82** |

Rendering, voice and mixing ran on the laptop, so tokens are the only cost. Without prompt caching the same run would have cost about $16 more.

## Read this before quoting the numbers

- The cost is what the tokens would cost at Gemini Helium's API list prices. The run itself went through a Gemini subscription, so it used quota, not money.
- The prices come from launch coverage and third-party pricing sites, not Google's own pricing page: [Crypto Briefing](https://cryptobriefing.com/google-gemini-helium-pricing-launch/), [AIReiter](https://aireiter.com/blog/gemini-helium-api-pricing), [Let's Data Science](https://letsdatascience.com/news/google-releases-gemini-helium-to-replace-hydrogen-at-same-pr-a8b180f1). Check Google's pricing page before publishing a figure.
- This is one run of one film. The second run continued the first after a usage limit stopped it.
- Where the film fell short of the prompt, in the agent's own notes: 13 minutes instead of 15, a 23-second hook instead of 25, a chessboard without pieces in the Deep Blue scene, a thinner Shakey/A* scene, and no second fact-check or listening pass in the second run.
- This was made by a general agent writing drawing code from scratch. It was not made by Studio's own pipeline. Studio's motion engine, now being built, reuses a shared library of animations instead, and will be measured against this film on the same chapters.
