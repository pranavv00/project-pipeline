# Video Styles Research — Studio (Shorts & Reels, 2026)

Date compiled: **2026-12-21**  
Scope: Original short-form motion-graphics videos (**30–90 seconds**, **9:16** and **16:9**) with voice-over, rendered by Remotion from a scene plan. Zero camera footage, zero third-party footage, zero third-party audio. Niches: **news, explainers, finance, tech** (English, Hindi, Hinglish for an Indian audience).

---

## Grounding: What Studio Has Today

Before evaluating new styles, here is the exact baseline audited from the repository on **2026-12-21**:

- **15 Remotion components** ([packages/core/src/components.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/core/src/components.ts), [packages/core/src/scene.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/core/src/scene.ts)):
  `headline_card`, `kinetic_captions`, `lower_third`, `stat_callout`, `bar_chart` (2–6 horizontal bars), `line_chart` (1–3 series, 2–12 points), `comparison` (2 columns, 1–4 points each), `bullet_list` (2–5 items), `quote_card`, `code_block` (max 12 lines, up to 4 highlighted), `device_mockup` (`phone` or `browser`, 1–5 text lines), `timeline` (2–5 dated events), `map_callout` (1 pin on `india`, `asia`, `europe`, `usa`, `world`), `source_card`, `end_card`.
- **Two existing demo styles** ([packages/db/src/seed.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/db/src/seed.ts), [brain/demo/how-we-make-videos.md](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/brain/demo/how-we-make-videos.md)):
  - `news-in-24-hours`: `format: "short"`, 45–75 s, 9:16 & 16:9, `word_by_word` captions, 9 components (`headline_card`, `kinetic_captions`, `lower_third`, `stat_callout`, `bullet_list`, `device_mockup`, `timeline`, `source_card`, `end_card`).
  - `explainer-with-charts`: `format: "long"`, **90–150 s** (outside the 30–90 s short-form window), 16:9 first, `phrase_block` captions, 12 components (adds `bar_chart`, `line_chart`, `comparison`, `quote_card`, `code_block`, `map_callout`; omits `lower_third`, `device_mockup`, `timeline`).
- **Renderer constraints worth knowing**:
  - Transitions in [packages/core/src/scene.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/core/src/scene.ts) are limited to `cut`, `fade`, `slide`, `wipe`. Scenes do not overlap in [packages/render/src/remotion/ui.tsx](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/render/src/remotion/ui.tsx), so incoming-only transitions animate over the background.
  - `MAX_SAME_COMPONENT_RUN = 2` prevents three identical scenes in a row.
  - `end_card` is mandatory as the final scene whenever a style allows `end_card`.
  - Background in [packages/render/src/remotion/ui.tsx](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/render/src/remotion/ui.tsx) renders a **radial glow + faint grid** for every brand token set.
  - Demo tokens ([packages/render/tokens/demo.json](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/render/tokens/demo.json)): dark `#0B0E14` background, `#C8F135` accent, `#5AA9FF` accentAlt, `Bricolage Grotesque` / `Inter` / `IBM Plex Mono` / `Noto Sans Devanagari`, easing `[0.16, 1, 0.3, 1]`, `enterMs: 420`, `staggerMs: 70`, bottom uppercase `word_by_word` captions (`maxWordsPerLine: 3`).
  - Safe area in [packages/render/src/layout/safe-area.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/render/src/layout/safe-area.ts):
    - `9:16`: `{ top: 0.12, bottom: 0.22, left: 0.06, right: 0.14 }` → on 1080×1920 that leaves `x: 65..928`, `y: 230..1497` (`863×1267 px`).
    - `16:9`: `{ top: 0.07, bottom: 0.07, left: 0.06, right: 0.06 }`.
    - **Platform gap check**: On Instagram Reels in 2025–2026, guides warn the bottom UI zone (username, caption, audio strip) can occupy **450–670 px (~23–35%)** of a 1920 px frame and the right action rail **120–200 px (~11–18.5%)** ([Revid AI safe-zone guide](https://revid.ai/), read 2026-12-21; **Weak — vendor guide, verify visually on target devices**). Studio's `bottom: 0.22` (422 px) sits right on the edge — high-stakes hooks and caption baselines should carry an extra ~60–120 px buffer inside Reels-first styles.
  - Thumbnail renderer ([packages/render/src/remotion/thumbnail/index.tsx](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/render/src/remotion/thumbnail/index.tsx)) currently registers **only `1280×720` (16:9)**. It cannot yet render 9:16 Shorts thumbnails or 3:4-safe Reels covers.

---

## Evidence Rating Key

Every claim about platform mechanics, retention, or format effectiveness in this document carries a link, the date read (**2026-12-21**), and one of four strength labels:

| Label | Meaning |
|---|---|
| **Strong — official/primary** | Official platform documentation, policy announcement, or direct statement from platform leadership (Google/YouTube Help, Google Blog, Instagram Press/Creators, Adam Mosseri). |
| **Moderate — industry study** | Multi-account analytics dataset or major survey (Reuters Institute DNR, Metricool, Socialinsider, Verizon/Publicis study). Useful for direction; samples vary and correlation ≠ causation. |
| **Weak — practitioner/vendor** | Creator-tool blogs, agency guides, or editing tutorials synthesizing experience without audited raw datasets. Good for starting hypotheses to test inside Studio. |
| **Inference — structural** | Design or engineering judgment derived from Studio's constraints and platform mechanics rather than direct measurement. |

### Baseline Cross-Style Facts (2025–2026)

- **India is YouTube's largest news-video market**: Reuters Institute Digital News Report findings note ~58% of surveyed respondents in India use YouTube for news, alongside heavy reliance on WhatsApp and Instagram among younger cohorts ([Reuters Institute / University of Oxford](https://www.ox.ac.uk/), reported via [ThePrint](https://theprint.in/), read 2026-12-21; **Moderate — industry study**).
- **Shorts view counting changed on 31 March 2025**: Public "views" now count starts/replays with no minimum watch-time threshold; retention and monetization continue to use **Engaged Views** ([YouTube Help Community announcement](https://support.google.com/youtube/thread/333869549), read 2026-12-21; **Strong — official/primary**).
- **Short-form attention is fragile**: Metricool's YouTube study reports average Shorts view duration falling toward **~15–16 seconds** (~0.26 min) even though Shorts can now run up to 3 minutes, while Socialinsider reports YouTube Shorts averaging **~0.30%** engagement rate across brand accounts ([Metricool](https://metricool.com/), [Socialinsider](https://www.socialinsider.io/), read 2026-12-21; **Moderate — industry study**). *(Studio's 30–90 s range must therefore earn every second past second 15 with fresh visual changes.)*
- **Hook & completion thresholds** (practitioner benchmarks): YouTube Shorts guides commonly treat **≥70% Viewed vs. Swiped Away** and **≥70% Average Percentage Viewed** as breakout territory, **50–69%** as healthy baseline, and **<50%** as needing hook/pacing fixes ([Everpop](https://everpop.app/), [Retensis](https://retensis.com/), read 2026-12-21; **Weak — practitioner/vendor**).
- **Instagram ranking hierarchy**: Adam Mosseri emphasizes **watch time**, **likes per reach** (connected audiences), and **sends per reach** (DM shares, especially critical for unconnected/non-follower discovery), alongside strong preference for **original** content ([Instagram Press, 2024-04-30](https://instagram-press.com/blog/2024/04/30/helping-creators-find-new-audiences/), [Sprout Social](https://sproutsocial.com/), [ZoomSphere summary of Mosseri Q&A](https://zoomsphere.com/), read 2026-12-21; **Strong — official/primary** for signals; **Moderate/Weak** for relative weightings).
- **Silent/muted viewing remains dominant**: Verizon Media / Publicis Media found **92%** of mobile viewers watch with sound off (83% across all devices), **69%** mute in public, and **80%** are more likely to finish a video with captions; Meta internal testing cited **+12%** average view time with captions ([Kapwing summary of Verizon/Meta studies](https://www.kapwing.com/), [Forbes](https://www.forbes.com/), read 2026-12-21; **Moderate — industry study** — note original Verizon/Meta surveys are older, though mobile commuting behavior reinforces captions as mandatory).
- **Audio loudness normalization**: Both YouTube Shorts and Instagram Reels target roughly **−14 LUFS integrated** with **−1.0 dBTP** true-peak ceiling ([VoiceFinder](https://voicefinder.io/), [Cutscore](https://cutscore.io/), read 2026-12-21; **Weak — practitioner/vendor**, consistent with YouTube's standard −14 LUFS reference playback).
- **WPM & cut-interval norms**: Practitioner pacing guides cluster documentary/storytelling VO at **125–135 WPM**, explainer VO at **145–155 WPM**, and brisk Shorts/Reels news VO at **170–195 WPM**, with median visual cut intervals of **1.8–2.8 s** ([Vidsue](https://vidsue.com/), read 2026-12-21; **Weak — practitioner/vendor**).
- **Shorts copyright rule**: Any YouTube Short over **1 minute** with an active copyright claim is blocked globally ([Google Support](https://support.google.com/youtube/), read 2026-12-21; **Strong — official/primary**). Because Studio uses **no third-party audio**, 60–90 s Shorts are safe from this trap.

---

## 1. Twelve Distinct Motion-Graphics Video Styles

Every style below is **pattern-based** (we copy no creator's footage, audio, wording, or exact layout), engineered strictly for **30–90 seconds**, **9:16 + 16:9**, and **voice-over + motion graphics**.

Reference note: Existing demo styles `news-in-24-hours` (45–75 s rundown) and `explainer-with-charts` (90–150 s long-form) are referenced where they overlap.

---

### Style 1: Rapid Wire Brief (`rapid-wire-brief`)
*Fast 3-story news rundown — the sharper, Reels-ready evolution of `news-in-24-hours`.*

- **Format / Length / Aspects**: `short`, **45–60 s**, 9:16 primary / 16:9 secondary.
- **Best for**: Daily tech, AI, business, and startup news with 3 distinct headlines.
- **Beats**:
  1. `hook` (0.07): sharpest number or consequence from story #1.
  2. `story_1` (0.26): headline → key number → source.
  3. `story_2` (0.24): headline → context/device/timeline → source.
  4. `story_3` (0.23): headline → one contrast/stat → source.
  5. `so_what` (0.12): single thread connecting the three (or what to watch tomorrow).
  6. `sign_off` (0.08): follow/save ask + tomorrow tease.
- **Pacing**: **3.5–4.5 cuts per 10 s** (every 2.2–2.8 s; max scene 5 s). VO **170–185 WPM** (Hindi/Hinglish: 150–165 WPM so Devanagari/mixed syllables breathe).
- **First 2 seconds**: Frame 0 already shows story #1's dominant number or 5-word headline at full opacity (no fade-in from black, no brand logo). First VO word starts at `t = 0.05 s`.
- **Layout & safe areas**: Keep headline/stat in the upper 55% of Studio's `9:16` `content` rect; reserve bottom 120 px of safe area as extra buffer for Instagram caption expansion. Persistent 3-segment thin progress bar right under `top: 12%` to show story 1/2/3.
- **Type treatment**: Crisp editorial neo-grotesque display (heavy 800, tight −0.03em tracking) for headlines; tabular mono for numbers/timestamps; regular/medium sans for source lines. Max 6 words per headline line; Hindi in Noto Sans Devanagari +10% line-height.
- **Colour**: **High-contrast daylight newsroom or charcoal-paper** (avoid neon purple): e.g., `#F7F5F0` warm paper or `#111318` newsprint slate, ink `#121417`/`#F2F2EE`, **one** signal accent (editorial vermilion `#D9381E` or electric cobalt `#1F5EFF`), muted source gray.
- **Motion language**: Crisp broadcast snap — cubic-bezier `[0.2, 0.9, 0.2, 1]`, `enterMs: 260`, `staggerMs: 45`. Primary transition: **`cut`** (80%) for tempo, **`slide`** only to switch between Story 1 → 2 → 3.
- **Captions**: `word_by_word`, 2–3 words max, **sentence case** (easier to scan fast than all-caps), subtle dark/light backing pill only when needed; highlight **numbers and proper nouns only** (not every active syllable).
- **Numbers & sources**: Every story gets one `stat_callout` (`en-IN` grouping: `₹1,240 Cr`, `2.3 lakh`) + compact `source_card` (publisher + short headline + date) held ≥1.8 s.
- **Sound design**: Dry, crisp newsreader VO (−14 LUFS master, −1.0 dBTP). Subtle synthesized soft tick/click on story transition (−22 dBFS), light low-pulse rhythmic bed ducked −18 dB under VO. Silence gap <200 ms between stories.
- **Ending**: Final beat answers "why tomorrow matters" in 1 line, followed by a 2.5–3 s `end_card` with series name, handle, and 1-line tease.
- **Reference channels (patterns only)**:
  - [TLDR News](https://www.youtube.com/@TLDRnews) — brisk chaptered news condensation and clean graphic cards.
  - [Morning Brew](https://www.youtube.com/@morning-brew) / [@morningbrew](https://www.instagram.com/morningbrew/) — punchy business-news cadence and tight hooks.
  - [Reuters](https://www.youtube.com/@Reuters) — restrained source-first graphic framing and neutral news phrasing.
- **Evidence**: Fast 1.8–2.8 s cut intervals and 170–195 WPM align with practitioner short-form pacing benchmarks ([Vidsue](https://vidsue.com/), read 2026-12-21; **Weak — practitioner/vendor**). Strong hook/frame-0 clarity targets the 0–2 s swipe gate ([Everpop](https://everpop.app/), read 2026-12-21; **Weak — practitioner/vendor**). India's heavy YouTube news demand supports daily brief formats ([Reuters Institute / ThePrint](https://theprint.in/), read 2026-12-21; **Moderate — industry study**).

---

### Style 2: One-Chart Proof (`one-chart-proof`)
*One surprising data point explained visually around a single hero chart — the 30–50 s short sibling of `explainer-with-charts`.*

- **Format / Length / Aspects**: `short`, **30–50 s**, 9:16 and 16:9 equally strong.
- **Best for**: Market share shifts, pricing spikes, AI benchmarks, UPI/IPO metrics, inflation comparisons.
- **Beats**:
  1. `hook` (0.10): state the unexpected ratio/gap while teasing the chart outline.
  2. `setup` (0.18): define axes, units, and timeframe in plain words.
  3. `reveal` (0.40): animate bars/lines one by one to the focal outlier (let it breathe!).
  4. `takeaway` (0.22): what caused the divergence or what it means for the viewer.
  5. `sign_off` (0.10): source note + follow/save ask ("save for your next deck").
- **Pacing**: **1.5–2.2 cuts per 10 s** (intentionally slower! The **hero chart builds continuously for 8–14 s** while lines/bars/annotations enter on VO cues). VO **140–155 WPM**.
- **First 2 seconds**: Open directly on the **finished silhouette or title + muted chart grid** with the single outlier bar/point highlighted in accent colour. Question/claim hits on frame 1.
- **Layout & safe areas**: Dedicated chart canvas occupying upper ~62% of safe area (so x-axis labels sit well above the caption band and Reels UI). Generous outer padding (≥48 px in 9:16) so numbers never crowd the right action rail.
- **Type treatment**: Clean humanist sans (Inter / IBM Plex Sans) for labels; tabular monospace for all axis ticks and direct data labels. Minimum 26 px on 1080×1920 for any readable chart label.
- **Colour**: **Editorial data-journalism palette**: soft off-white (`#FAF9F6`) or deep ink navy (`#0D1B2A`), neutral gray (`#94A3B8`) for **all** context bars/lines, **one** vivid accent (amber `#F59E0B`, teal `#0D9488`, or signal red `#DC2626`) strictly for the hero series.
- **Motion language**: Smooth, authoritative deceleration — `[0.22, 1, 0.36, 1]`, `enterMs: 650`, `staggerMs: 110`. Axis draws first → context data fades in → hero bar/line sweeps last so eye tracks the reveal. Transitions: **`fade`** and **`cut`**.
- **Captions**: `phrase_block` (4–7 words, calm, bottom of safe area) so captions **don't compete** with moving chart numbers.
- **Numbers & sources**: Data source + year **always pinned in the chart footer** (`Source: RBI / NPCI, FY25`), plus a brief `source_card` if the methodology has a caveat. Unit declared once beside the title (`₹ Cr`, `%`, `Mn users`).
- **Sound design**: Warm, thoughtful VO (−14 LUFS). Soft marimba/synth rise synced only to the hero bar/point reveal (−24 dBFS); calm minimalist ambient bed (lo-fi acoustic/pulse, −28 LUFS).
- **Ending**: Hold the completed annotated chart 1.5 s (huge driver for **saves** and **DM sends**!), then clean `end_card`.
- **Reference channels (patterns only)**:
  - [Chartr](https://www.instagram.com/chartr/) — single-chart clarity, grey-vs-accent storytelling, concise annotation.
  - [Visual Capitalist](https://www.youtube.com/@VisualCapitalist) / [@visualcap](https://www.instagram.com/visualcap/) — visual hierarchy for macro and tech data.
  - [The Economist](https://www.youtube.com/@TheEconomist) / [@theeconomist](https://www.instagram.com/theeconomist/) — editorial restraint and chart-first journalism.
- **Evidence**: Saves and DM sends drive non-follower Reels reach ([ZoomSphere summary of Mosseri](https://zoomsphere.com/), read 2026-12-21; **Strong — official/primary** for sends signal). Calm 145–155 WPM pacing supports comprehension of numbers ([Vidsue](https://vidsue.com/), read 2026-12-21; **Weak — practitioner/vendor**). Single-chart retention advantage over multi-chart 90s+ pieces is **Inference — structural** (average Shorts watch time ~15–16 s per [Metricool](https://metricool.com/), read 2026-12-21; **Moderate**).

---

### Style 3: Myth vs. Ledger (`myth-vs-ledger`)
*Debunks one viral headline, WhatsApp forward, or tech/finance misconception with sourced proof.*

- **Format / Length / Aspects**: `short`, **40–65 s**, 9:16 primary / 16:9 secondary.
- **Best for**: Viral finance rumours, tax myths, AI hype claims, "free" app fine print (staying strictly informational — no personal financial/medical advice per `BRIEF.md`).
- **Beats**:
  1. `hook` (0.09): quote the popular belief verbatim ("Everyone says X…") + stamp/highlight questioning it.
  2. `why_believed` (0.16): why the claim *sounds* true (partial context).
  3. `the_check` (0.38): sourced evidence card + stat/chart directly contradicting or qualifying the claim.
  4. `nuance` (0.25): the real rule/edge case (honesty beats cheap dunking).
  5. `sign_off` (0.12): concise rule of thumb + share ask ("send this to the group chat").
- **Pacing**: **2.5–3.2 cuts per 10 s** (3–4 s scenes). VO **155–168 WPM**.
- **First 2 seconds**: Bold claim card ("MYTH: …") framed neutrally on screen, then hard visual split/strike/turn at `t = 1.6 s` revealing "WAIT — CHECK THE DATA". Never falsely state the myth without instant visual framing as a claim being tested.
- **Layout & safe areas**: Horizontal split (9:16: claim top, reality bottom) or side-by-side (16:9: left/right). Distinct verdict badge (`FALSE`, `PARTLY TRUE`, `MISSING CONTEXT`) inside top safe zone.
- **Type treatment**: Condensed bold sans for the stamp/verdict badge, clean serif or warm sans for the quoted claim, crisp grotesque + tabular numerals for the ledger proof.
- **Colour**: Two-pole semantic contrast — muted charcoal/warm amber for **Claim**, deep slate `#0F172A` with emerald `#10B981` (verified) or crimson `#EF4444` (false) for **Ledger**. Avoid harsh pure neon red/green.
- **Motion language**: Deliberate mechanical flip/stamp — `[0.18, 0.85, 0.3, 1]`, `enterMs: 320`, `staggerMs: 60`. Use **`wipe`** left-to-right to "correct" the claim into the evidence; **`cut`** for proof beats.
- **Captions**: `word_by_word` on hook/verdict, OR `phrase_block` overall with accent colour reserved **solely** for key verdict/number words.
- **Numbers & sources**: Mandatory `source_card` naming the primary filing, government notification, or official docs — *never* "sources say".
- **Sound design**: Crisp VO (−14 LUFS). Soft muffled thud/stamp sound on the verdict reveal (−20 dBFS), subtle paper-flip whoosh on wipe transitions. No alarm sirens or sarcastic buzzer spam.
- **Ending**: One memorable mental model ("Next time you see X, check Y"), then `end_card` designed to encourage forwarding to a friend/group.
- **Reference channels (patterns only)**:
  - [How Money Works](https://www.youtube.com/@HowMoneyWorks) — skeptical framing of viral finance claims backed by economic data.
  - [Labour Law Advisor](https://www.youtube.com/@LabourLawAdvisor) — practical myth-busting for Indian consumers and salaried workers.
  - [Finshots TV](https://www.youtube.com/@finshotstv) — calm clarification of confusing headlines and fine print.
- **Evidence**: Myth-correction formats naturally trigger **DM sends** ("send to someone who believes this"), which Instagram explicitly weights for non-follower reach ([Sprout Social / Mosseri](https://sproutsocial.com/), read 2026-12-21; **Strong — official/primary** for signal, **Inference — structural** for myth→share link). Honesty/nuance protects against YouTube's "egregious clickbait" enforcement ([Google Blog India](https://blog.google/intl/en-in/products/platforms/strengthening-enforcement-against-egregious-clickbait-on-youtube/), read 2026-12-21; **Strong — official/primary**).

---

### Style 4: Minute in Code (`minute-in-code`)
*Ultra-crisp developer, open-source, or AI-release breakdown built around real snippets and architecture beats.*

- **Format / Length / Aspects**: `short`, **45–75 s**, 16:9 and 9:16.
- **Best for**: New framework/API releases, AI model drops, outages, security advisories, performance tricks.
- **Beats**:
  1. `hook` (0.08): what just broke/shipped and why devs should care in 1 sentence.
  2. `the_old_way` (0.16): brief pain point (bad code or slow metric).
  3. `the_change` (0.42): 1–2 crisp `code_block` scenes + `stat_callout` benchmark or `device_mockup` output.
  4. `gotcha` (0.22): the limitation, pricing catch, or migration risk (builds dev trust!).
  5. `sign_off` (0.12): one-line verdict + `end_card`.
- **Pacing**: **3.0–4.0 cuts per 10 s** for text/stat scenes; `code_block` holds **5–8 s** while `highlightLines` steps down line by line. VO **165–180 WPM** (dry, concise, zero fluff).
- **First 2 seconds**: Open directly on a **real, minimal 3–5 line code diff or terminal error** with one highlighted line, plus a 4-word headline ("Stop doing this in JS" / "GPT-X cut cost 60%").
- **Layout & safe areas**: Monospace code panel centered full width inside `safe.content` (avoid horizontal scroll or tiny text; max **34–38 chars per line in 9:16** so font stays ≥24 px!).
- **Type treatment**: Primary display `IBM Plex Mono` / `JetBrains Mono` for code + badges, crisp grotesque for headlines. Syntax palette must pass ≥4.5:1 contrast on dark terminal surface.
- **Colour**: **Syntax-editor dark mode**: matte slate `#101418` / `#181E27` (not glowing purple!), muted comment gray, electric mint `#34D399` for additions/wins, amber `#FBBF24` for warnings/gotchas, soft cyan `#38BDF8` for types/keywords.
- **Motion language**: Snappy mechanical easing — `[0.16, 1, 0.3, 1]`, `enterMs: 240`, `staggerMs: 50`. Prefer **`cut`** between beats and crisp highlight-bar glides inside code. Zero bouncy cartoon motion.
- **Captions**: `word_by_word` **below** the code panel, monospace or semi-bold sans, **not all-caps** (case matters for code terms like `useEffect`, `JSON`, `API`!).
- **Numbers & sources**: Benchmark numbers must specify hardware/dataset/source (`SWE-bench Verified`, `official blog`, release date) in a footer or `source_card`.
- **Sound design**: Deadpan, sharp VO (−14 LUFS). Minimal crisp mechanical-key / terminal blip (−24 dBFS) on highlight shift; subtle low synth pulse ducked well below speech.
- **Ending**: Crisp "Should you migrate today? Wait / Test / Ship" 1-line summary + `end_card`.
- **Reference channels (patterns only)**:
  - [Fireship](https://www.youtube.com/@Fireship) — rapid-fire dry wit, visual-per-clause pacing, honest trade-offs.
  - [ByteByteGo](https://www.youtube.com/@ByteByteGo) — clean technical diagrams and structured step breakdowns.
  - [NeetCode](https://www.youtube.com/@NeetCode) — progressive line highlighting and calm technical clarity.
- **Evidence**: High-retention dev explainers rely on matching spoken terms to highlighted code lines on screen (reduces split-attention load — **Inference — structural**). No generic purple/stock filler keeps technical viewers from dismissing the clip as AI slop (**Weak — practitioner/vendor** consensus; see §4).

---

### Style 5: Policy-to-Wallet (`policy-to-wallet`)
*Traces how a government policy, RBI move, tax rule, tariff, or platform fee flows down to an ordinary person's bill.*

- **Format / Length / Aspects**: `short`, **50–80 s**, 9:16 primary / 16:9 secondary.
- **Best for**: Budget changes, GST/tariff updates, repo-rate cuts, UPI/telecom pricing, EV subsidies, India-EU/US trade deals. *(Note: sensitive political/financial advice boundaries in `BRIEF.md` apply — stick strictly to factual explanation, no voting or investing instructions.)*
- **Beats**:
  1. `hook` (0.09): lead with the rupees/percentage impact on an everyday bill ("Your ₹X just changed by ₹Y").
  2. `the_trigger` (0.17): what authority announced what (with date + source).
  3. `the_chain` (0.38): 3-step causal chain — Announcement → Industry cost → Consumer price/EMI/salary.
  4. `example` (0.24): concrete worked example in ₹ (e.g., ₹10 lakh car, ₹50k/month salary, ₹1,000 order).
  5. `sign_off` (0.12): effective date + one-line takeaway + `end_card`.
- **Pacing**: **2.0–2.8 cuts per 10 s** (3.5–5 s per step so mental math registers). VO **145–160 WPM** (Hindi/Hinglish: **135–150 WPM**).
- **First 2 seconds**: Large rupee figure or `%` delta (`−₹4,200/yr` or `110% → 10%`) anchored over a clean plain-language tag ("New tariff rule").
- **Layout & safe areas**: Stacked vertical cards in 9:16 connected by downward directional arrows/connectors; horizontal flow in 16:9. Keep worked-example math box in the upper-middle 60% so captions never obscure totals.
- **Type treatment**: Warm editorial serif or trustworthy rounded-grotesque headline + ultra-clear tabular numerals (`en-IN` lakh/crore grouping mandatory!).
- **Colour**: **Trustworthy civic/financial print palette**: cream `#F5F1E8` or deep forest `#0F241D` ground, deep ink, rupee-gold/saffron `#C27803` or `#D97706` for highlighted figures, slate-teal for neutral steps, muted crimson only for cost increases.
- **Motion language**: Measured, clear step-reveals — `[0.25, 1, 0.5, 1]`, `enterMs: 480`, `staggerMs: 90`. Transitions: **`slide`** downward/rightward matching causal flow, **`fade`** for caveats.
- **Captions**: `phrase_block` (natural reading rhythm for multi-syllable financial terms and Devanagari matras).
- **Numbers & sources**: **Always** cite the circular/ministry/press release (`RBI MPC`, `CBIC Notification`, `Union Budget 2026-27`) + effective date. Label illustrative worked examples explicitly as `"Example:"`.
- **Sound design**: Warm, authoritative, unhurried VO (−14 LUFS). Soft muted chime/tick when a rupee number updates (−24 dBFS); gentle ambient acoustic bed.
- **Ending**: State **"Effective from [date]"** + who is affected vs unaffected + `end_card`.
- **Reference channels (patterns only)**:
  - [Finshots TV](https://www.youtube.com/@finshotstv) — story-first macro/policy explainers for Indian audiences.
  - [Zerodha Varsity](https://www.youtube.com/@varsitybyzerodha) / [@varsity_zerodha](https://www.instagram.com/varsity_zerodha/) — calm worked rupee examples and step-by-step clarity.
  - [Soch by Mohak Mangal](https://www.youtube.com/@mohak_mangal) — structured India-focused cause-and-effect breakdowns.
- **Evidence**: Concrete worked examples reduce abstract policy drop-off and drive high bookmark/share utility (**Inference — structural**; Indian news-video demand verified via [Reuters Institute / ThePrint](https://theprint.in/), read 2026-12-21; **Moderate**). Factual, non-prescriptive framing avoids YouTube's heightened scrutiny on AI/synthetic financial advice ([Cromsalvatera](https://cromsalvatera.com/), [Google Support](https://support.google.com/youtube/answer/1311392), read 2026-12-21; **Strong — official/primary** for policy, **Weak** for third-party summaries).

---

### Style 6: Map Zoom Briefing (`map-zoom-briefing`)
*Geopolitics, infrastructure, telecom, shipping, or tech supply-chain stories told purely on animated vector maps.*

- **Format / Length / Aspects**: `short`, **50–85 s**, 16:9 and 9:16.
- **Best for**: Chip supply chains, submarine cables, border trade routes, semiconductor fabs, EV corridors, regional startup/data-centre hubs.
- **Beats**:
  1. `hook` (0.09): zoom straight to the unexpected dot/chokepoint + 1-line stakes.
  2. `geography` (0.20): why *this* location matters (distance, sea lane, market access).
  3. `movement` (0.38): connect Point A → Point B (trade flow, fiber, supply line) + 1–2 stats.
  4. `context` (0.21): brief `timeline` or `comparison` showing before vs after.
  5. `sign_off` (0.12): one-line global implication + `end_card`.
- **Pacing**: **1.8–2.5 cuts per 10 s** (maps need **4–7 s** to orient the eye; fast cuts on maps disorient viewers). VO **140–155 WPM**.
- **First 2 seconds**: Animated camera already pushing gently into the highlighted region with a pulsing pin and crisp place label ("Hsinchu, Taiwan" / "Vizhinjam Port, Kerala").
- **Layout & safe areas**: Full-bleed vector map extending cleanly under UI edges (visual continuity!), while **all labels, pins, and callout cards** stay strictly inside `safe.content`.
- **Type treatment**: Clean cartographic sans (uppercase tracked small-caps for region labels, bold grotesque for city/hub callouts, monospace for coordinates/distances/volumes).
- **Colour**: **Atlas editorial palette** — muted parchment/ocean (`#12202E` dark ocean with `#1F3549` land, or `#ECE8DF` land with `#CFE0EC` water), thin crisp borders, **one** bright route accent (terracotta `#E06D3E`, ochre `#EAB308`, or cyan `#22D3EE`). *(Critical for India: verify official/accurate map boundaries in `geo.ts` before publishing any Indian geopolitical map!)*
- **Motion language**: Smooth cinematic camera glides — `[0.33, 1, 0.68, 1]`, `enterMs: 700`, `staggerMs: 120`. Pin drops settle quickly; route strokes animate continuously (`strokeDashoffset`). Transitions: **`fade`** / **`wipe`**.
- **Captions**: `phrase_block`, pinned cleanly so they don't cover coastal labels or the callout card.
- **Numbers & sources**: Map distances, volumes, and capacities carry units (`km`, `TEUs`, `% of global share`) + data source card.
- **Sound design**: Measured documentary VO (−14 LUFS). Soft low rumble/air swell on zoom moves (−26 dBFS), subtle tick when a new city pin lands. Minimal ambient drone/pulse.
- **Ending**: Pull back to regional/world view showing the whole link, 1-line takeaway, `end_card`.
- **Reference channels (patterns only)**:
  - [Johnny Harris](https://www.youtube.com/@johnnyharris) — map-as-storytelling, smooth spatial anchoring, progressive labels.
  - [Vox](https://www.youtube.com/@Vox) — crisp vector cartography and restrained editorial annotations.
  - [CaspianReport](https://www.youtube.com/@CaspianReport) — strategic trade/geography focus without flashy filler.
- **Evidence**: Visual spatial anchoring helps explain abstract trade/supply concepts without stock footage (**Inference — structural**). Calm documentary WPM (125–155) aligns with practitioner retention advice for complex topics ([Vidsue](https://vidsue.com/), read 2026-12-21; **Weak — practitioner/vendor**).

---

### Style 7: Product Teardown (`product-teardown`)
*Hands-free software/app/AI-feature breakdown using drawn phone/browser UI mockups — zero screen recordings required.*

- **Format / Length / Aspects**: `short`, **35–60 s**, 9:16 primary / 16:9 secondary.
- **Best for**: UPI/WhatsApp/iOS/Android updates, SaaS pricing changes, AI chatbot UI launches, dark-pattern callouts.
- **Beats**:
  1. `hook` (0.10): show the exact new screen/prompt/setting in a crisp mockup + what changed.
  2. `before_after` (0.28): old flow vs new flow (fewer taps, higher price, hidden toggle).
  3. `how_it_works` (0.34): 2–3 tight `device_mockup` states highlighting the key lines/badge.
  4. `verdict` (0.18): who benefits / what setting to check / hidden catch.
  5. `sign_off` (0.10): save/share cue + `end_card`.
- **Pacing**: **2.8–3.8 cuts per 10 s** (each UI state holds 2.5–4 s). VO **160–175 WPM**.
- **First 2 seconds**: Drawn phone/browser frame centered with a crisp badge (`NEW IN iOS`, `PRICE +33%`, `HIDDEN TOGGLE`) and **one highlighted UI line** already visible on frame 0.
- **Layout & safe areas**: Phone bezel occupies ~52–60% height centered in `safe.content` (9:16) with floating callout label above or beside; browser bezel full width in 16:9. *Remember Studio rule*: always **drawn schematic UI**, never screenshots of third-party content.
- **Type treatment**: Clean UI sans (`Inter`) matching software aesthetics, crisp pill badges, generous padding inside bezel lines so text stays ≥26 px.
- **Colour**: Clean monochrome studio surface (`#F4F4F5` daylight or `#141416` matte hardware), realistic bezel strokes, **single** product-signal accent (not copying the target brand's copyrighted assets).
- **Motion language**: Springy UI micro-motion — `[0.16, 1, 0.3, 1]`, `enterMs: 320`, `staggerMs: 65`. Device enters with short vertical lift or horizontal **`slide`**; inside lines pop sequentially.
- **Captions**: `word_by_word` (small, clean) or `phrase_block` tucked neatly beneath the device bezel without colliding with the bottom safe margin.
- **Numbers & sources**: Official release notes / changelog / pricing page named via `source_card` (date included — UI changes fast!).
- **Sound design**: Crisp tech VO (−14 LUFS). Soft subtle tap/toggle SFX (−24 dBFS) when a UI state switches; light upbeat minimal pluck bed (−28 LUFS).
- **Ending**: One actionable line ("Check Settings → X" or "Wait for rollout") + `end_card`.
- **Reference channels (patterns only)**:
  - [TechAltar](https://www.youtube.com/@TechAltar) — analytical hardware/software product logic without fanboy hype.
  - [ColdFusion](https://www.youtube.com/@ColdFusion) — crisp tech product storytelling and sleek UI framing.
  - [Morning Brew](https://www.youtube.com/@morning-brew) — snappy consumer-tech release explainers.
- **Evidence**: Concrete utility ("where the toggle moved" / "what changed in your plan") directly boosts bookmarking and DM forwarding (**Inference — structural**; sends/shares are primary Reels discovery signal per [ZoomSphere / Mosseri](https://zoomsphere.com/), read 2026-12-21; **Strong — official/primary**).

---

### Style 8: Corporate Autopsy (`corporate-autopsy`)
*60–90 s rise-and-fall (or comeback) mini-case study of a startup, IPO, or business model.*

- **Format / Length / Aspects**: `short`, **60–90 s**, 9:16 and 16:9.
- **Best for**: Startup funding crashes, D2C profitability turns, IPO reality checks, iconic business pivots (Indian and global).
- **Beats**:
  1. `hook` (0.08): peak-vs-current contrast ("From ₹X Cr valuation to Y in N months").
  2. `the_bet` (0.18): what the company sold and why investors believed it.
  3. `the_crack` (0.30): one chart (`bar_chart` or `line_chart`) showing burn, CAC, margin, or churn turning.
  4. `turning_point` (0.24): `timeline` of 3–4 dated events or key founder/auditor `quote_card`.
  5. `the_lesson` (0.12): 1 transferable business takeaway.
  6. `sign_off` (0.08): `end_card` (avoid sensitive unverified allegations about named people per `BRIEF.md`).
- **Pacing**: **2.0–2.8 cuts per 10 s** (builds momentum across acts; charts hold 6–8 s, quotes 4–5 s). VO **145–160 WPM** with deliberate 0.35 s pause before the turning-point number.
- **First 2 seconds**: Peak stat → crash/pivot stat visual tension on frame 0 (`₹12,000 Cr → ₹1,800 Cr` or `10× growth, 0 profit`).
- **Layout & safe areas**: Generous negative space, structured header kicker (`CASE STUDY · FY22–26`), bold single focal visual per scene.
- **Type treatment**: Authoritative editorial pairing — display serif or high-contrast grotesque for title/quotes, clean sans for narrative, tabular mono for financials.
- **Colour**: **Boardroom documentary palette**: deep charcoal/obsidian (`#121212`) with warm bone `#EAE6DF`, muted brass/amber `#D4A34A` for peaks/highlights, dusty crimson `#C0392B` for losses. Distinctly *not* saturated purple/neon.
- **Motion language**: Weighted, cinematic easing — `[0.22, 1, 0.36, 1]`, `enterMs: 520`, `staggerMs: 85`. Transitions: **`fade`** for era shifts, **`cut`** for stark stat reveals.
- **Captions**: `phrase_block` (calm, cinematic, no bouncing syllable spam).
- **Numbers & sources**: Every valuation, revenue, and loss figure cites audited filings, RoC/MCA reports, DRHP, or reputable business press (`source_card`). Always distinguish **revenue vs profit vs GMV** and **reported vs estimated**.
- **Sound design**: Measured documentary narrator (−14 LUFS). Soft low-register ambient pad shifting tension subtly at Act 3 (`the_crack`), restrained sub-hit only once on the turning-point reveal.
- **Ending**: One crisp reusable business lesson (never moralizing gossip) + `end_card`.
- **Reference channels (patterns only)**:
  - [MagnatesMedia](https://www.youtube.com/@MagnatesMedia) — dramatic business-arc structure and tension pacing.
  - [Slidebean](https://www.youtube.com/@slidebean) — startup post-mortem structure centered on unit economics and timelines.
  - [Modern MBA](https://www.youtube.com/@ModernMBA) & [Company Man](https://www.youtube.com/@companyman114) — restrained, metric-backed rise/fall case studies.
- **Evidence**: Structured 3-act story arcs hold viewers past the ~16 s median drop-off ([Metricool](https://metricool.com/), read 2026-12-21; **Moderate** for drop-off reality; **Inference — structural** for narrative hold). Longer 60–90 s Reels/Shorts benefit from higher depth only when every beat advances the argument ([Podcastle/Piktochart synthesis](https://piktochart.com/), read 2026-12-21; **Weak — vendor guide**).

---

### Style 9: Countdown Ledger (`countdown-ledger`)
*Numbered 5-to-1 (or 4-to-1) ranked list of signals, tools, risks, or records — each earned with a sourced metric.*

- **Format / Length / Aspects**: `short`, **40–65 s**, 9:16 primary / 16:9 secondary.
- **Best for**: "5 fastest-growing AI sectors in India", "4 hidden fees in X", "3 shifts behind today's crash".
- **Beats**:
  1. `hook` (0.09): state the ranking criterion + tease what #1 beats (honestly!).
  2. `items_5_to_2` (0.58): 1 scene-pair per item — `#N` badge + name/headline + 1 concrete stat/proof (equal crisp rhythm).
  3. `item_1` (0.23): the biggest/most surprising item gets extra breathing room + mini comparison or chart.
  4. `sign_off` (0.10): recap criterion + ask which item viewers missed + `end_card`.
- **Pacing**: **3.0–4.0 cuts per 10 s** (tight metronomic cadence — viewers subconsciously feel progress toward #1!). VO **165–180 WPM**.
- **First 2 seconds**: Bold ranking banner (`TOP 5 BY REVENUE · FY25`) + tiny visual preview of 5 numbered slots with `#1` locked/masked (no fake mystery if the payoff is boring!).
- **Layout & safe areas**: Dedicated oversized index numeral (`05`, `04`, `03`, `02`, `01`) anchored top-left inside `safe.content` as consistent spatial landmark; content shifts smoothly to the right/below.
- **Type treatment**: Extra-bold condensed or geometric display for the index numeral (tabular, consistent width), bold sans for item title, mono for proof figure.
- **Colour**: Clean dark slate or crisp chalk background; alternating subtle tonal step as the countdown approaches `#1`, culminating in the brand's single signature accent on `#1` only.
- **Motion language**: Rhythmic, snappy — `[0.16, 1, 0.3, 1]`, `enterMs: 280`, `staggerMs: 55`. Use **`slide`** upward/leftward consistently to signal countdown progression; **`cut`** inside an item from headline to stat.
- **Captions**: `word_by_word` crisp lower-band captions, highlighting numbers and item titles.
- **Numbers & sources**: Explicit **ranking metric + period + source** pinned on frame 0 and repeated on `#1` (e.g., `"Ranked by YoY growth, FY24–25 · Source: X"`). Never blend mismatched timeframes.
- **Sound design**: Upbeat crisp VO (−14 LUFS). Soft ascending-pitch tick/plucks across `#5 → #1` (subtle audio progression!) ducked cleanly under voice.
- **Ending**: Quick 1-frame summary list of all 5 items (huge save trigger!) followed by `end_card`.
- **Reference channels (patterns only)**:
  - [Visual Capitalist](https://www.youtube.com/@VisualCapitalist) — clean ranked visual comparisons with declared ranking criteria.
  - [Backstage with Millionaires](https://www.youtube.com/@backstagewithmillionaires) — crisp Indian business/startup list breakdowns.
  - [TLDR News](https://www.youtube.com/@TLDRnews) — fast numbered roundups with strong signposting.
- **Evidence**: Visible progress indicators (5 → 1) create an honest open loop encouraging completion, targeting high APV/watch-time signals ([Retensis](https://retensis.com/), [Everpop](https://everpop.app/), read 2026-12-21; **Weak — practitioner/vendor**). *Risk note*: generic listicles are explicitly flagged under YouTube's "inauthentic content" scrutiny if repetitive/superficial ([Google Support](https://support.google.com/youtube/answer/1311392), read 2026-12-21; **Strong — official/primary**) — only run this style with **original rankings and sourced figures**.

---

### Style 10: Paper Trail (`paper-trail`)
*Decodes one primary document — an earnings call quote, RBI/SEBI circular, court order, terms-of-service change, or research paper abstract.*

- **Format / Length / Aspects**: `short`, **50–80 s**, 9:16 and 16:9.
- **Best for**: Breaking filings, AI paper breakthroughs, ToS privacy changes, founder letters, central-bank minutes.
- **Beats**:
  1. `hook` (0.09): "Page 14 of [Document] just revealed X" — highlight the single most telling phrase.
  2. `source_anchor` (0.14): `source_card` proving what document, publisher, and date.
  3. `excerpt_decode` (0.45): 2–3 zoomed `quote_card` / annotated excerpt beats translating legalese/jargon into plain English/Hinglish.
  4. `implication` (0.22): what this actually changes (with 1 stat or comparison).
  5. `sign_off` (0.10): link pointer ("full source in description") + `end_card`.
- **Pacing**: **1.8–2.4 cuts per 10 s** (viewers need time to **read** the highlighted phrase alongside VO!). VO **140–155 WPM**.
- **First 2 seconds**: Tactile "document card" angled very slightly (1–2°) or clean full-width paper card with a **real highlighter marker stroke sweeping across 4–7 words**. Zero fluff.
- **Layout & safe areas**: Paper/document card fills upper 64% of `safe.content`; plain-language translation pill sits neatly underneath, above caption band. Margins emulate print editorial columns.
- **Type treatment**: **Serif** (`Source Serif` / `Newsreader` / `Georgia`-class) for primary document excerpts to visually separate *what they wrote* from *our commentary* (clean sans). Mono for page/clause references (`§ 4.2`, `p. 14`).
- **Colour**: **Archival print aesthetic** — warm alabaster `#F8F5EE` card on textured charcoal `#1C1B19` or soft desk gray `#E7E3D8`, pure dark ink `#1A1A1A`, **classic translucent highlighter yellow `#FDE047` or mint `#A7F3D0` only on active words**. Unmistakably human/editorial.
- **Motion language**: Calm editorial pen stroke — `[0.25, 1, 0.5, 1]`, `enterMs: 450`, `staggerMs: 80`. Highlighter animates left-to-right synced to VO reading the quote. Transitions: **`fade`** / **`cut`**.
- **Captions**: `phrase_block` (or **suppressed** during exact `quote_card` scenes? *Better: keep `phrase_block` short for non-quote commentary so screen isn't double-texted!*).
- **Numbers & sources**: Maximum credibility — document title, issuing body, page/section, and date pinned in the header strip + `source_card`. Never paraphrase a quote inside quotation marks.
- **Sound design**: Calm investigative narrator (−14 LUFS). Ultra-subtle paper rustle / marker stroke SFX (−26 dBFS) when a line highlights. No dramatic thriller booms.
- **Ending**: Crisp plain-English takeaway + "read the primary doc linked below" + `end_card`.
- **Reference channels (patterns only)**:
  - [Financial Times](https://www.youtube.com/@FinancialTimes) — authoritative document-and-data journalism.
  - [WSJ](https://www.youtube.com/@WSJNews) — concise filing/earnings explainers highlighting primary text.
  - [The Ken](https://www.youtube.com/@TheKenWeb) — India-focused investigative corporate storytelling anchored in filings.
- **Evidence**: Primary-source visual evidence strongly differentiates Studio from synthetic "AI slop" channels lacking research depth ([Google Support "inauthentic content"](https://support.google.com/youtube/answer/1311392), read 2026-12-21; **Strong — official/primary** for originality policy). High trust + low-hype tone reduces misleading-metadata risk in news/finance (**Inference — structural**).

---

### Style 11: Timeline Rewind (`timeline-rewind`)
*Explains today's breaking headline by walking across 3–5 dated turning points ("How we got here in 5 dates").*

- **Format / Length / Aspects**: `short`, **45–75 s**, 9:16 and 16:9.
- **Best for**: Major mergers, regulatory crackdowns, AI race milestones, currency slides, outage histories.
- **Beats**:
  1. `hook` (0.08): today's headline + "this actually started in [year/month]".
  2. `milestones` (0.60): 3–5 dated nodes on a persistent spine (`when` + short `what` + 1 supporting stat/quote on key nodes).
  3. `now` (0.20): reconnects directly to today's news + what's the next scheduled date to watch.
  4. `sign_off` (0.12): concise close + `end_card`.
- **Pacing**: **2.4–3.2 cuts per 10 s** (nodes advance every 3.5–5 s with optional stat insert). VO **150–165 WPM**.
- **First 2 seconds**: Full timeline spine flashes briefly from `[oldest date]` to `TODAY` with the gap between them highlighted ("14 months that broke X").
- **Layout & safe areas**: Vertical spine left-aligned (`x ≈ safe.left + 80 px`) in 9:16; horizontal spine centered in 16:9. Active node scales up cleanly while past nodes dim to ~50% opacity so viewers keep narrative orientation.
- **Type treatment**: Tabular mono/condensed bold for dates (`MAR 2024`, `OCT 2025`, `TODAY`), crisp grotesque for event labels.
- **Colour**: Clean archival slate or crisp white-paper ground, muted connector rail, **one** accent highlighting the active node and `TODAY` marker (plus optional secondary tint for warning events).
- **Motion language**: Linear-progressive scrub feel — `[0.2, 0.8, 0.2, 1]`, `enterMs: 380`, `staggerMs: 90`. Transitions: **`slide`** along the time axis (downward in 9:16, rightward in 16:9) reinforces chronology.
- **Captions**: `phrase_block` (clean lower band, keeping dates visually uncluttered).
- **Numbers & sources**: Every dated event verified against primary press releases or major wires; dates formatted consistently (`DD MMM YYYY` or `MMM YYYY`).
- **Sound design**: Steady narrator (−14 LUFS). Soft clock/ratchet tick (−25 dBFS) only when the spine advances to the next date; calm rhythmic ambient pulse.
- **Ending**: Close by naming **one upcoming date** on the calendar ("Watch [next date] for the ruling") + `end_card`.
- **Reference channels (patterns only)**:
  - [PolyMatter](https://www.youtube.com/@PolyMatter) — crisp chronological framing of tech/geo stories.
  - [ColdFusion](https://www.youtube.com/@ColdFusion) — accessible tech-history timelines explaining today's news.
  - [Bloomberg Originals](https://www.youtube.com/@markets) — clean graphic date-stamping and "how we got here" news structure.
- **Evidence**: Chronological spines reduce viewer confusion on ongoing multi-week news stories and provide durable evergreen value beyond day-1 breaking news (**Inference — structural**; Indian YouTube news viewers consume explainers heavily per [Reuters Institute](https://www.ox.ac.uk/), read 2026-12-21; **Moderate**).

---

### Style 12: Split Verdict (`split-verdict`)
*Neutral, side-by-side comparison answering an active viewer decision (A vs. B, Old vs. New, Tool 1 vs. Tool 2).*

- **Format / Length / Aspects**: `short`, **35–60 s**, 16:9 and 9:16.
- **Best for**: New AI model vs rival, Old vs New tax regime (factual comparison only — no personalized advice), UPI Lite vs Wallet, SQL vs Vector DB, SaaS plan tiers.
- **Beats**:
  1. `hook` (0.10): pose the exact trade-off ("A costs half as much. B wins on accuracy. Which fits you?").
  2. `scorecard` (0.48): 3–4 head-to-head rows (Price, Speed, Limit, Catch) filling symmetrically.
  3. `tradeoff` (0.20): the single decisive bar/stat where the gap is widest.
  4. `verdict` (0.14): conditional decision rule ("Pick A if ___. Pick B if ___.").
  5. `sign_off` (0.08): ask viewer's constraint in comments + `end_card`.
- **Pacing**: **2.5–3.4 cuts per 10 s** (row-by-row builds hold attention inside one comparison grid for 6–10 s). VO **155–170 WPM**.
- **First 2 seconds**: Split canvas immediately on frame 0 — **Option A** left/top vs **Option B** right/bottom with a crisp `VS` badge and headline question.
- **Layout & safe areas**: True 50/50 split columns in 16:9; stacked compact duel cards or narrow dual columns in 9:16 (ensure text inside half-width 9:16 columns stays ≥26 px — max 2–3 words per cell!).
- **Type treatment**: Clean neo-grotesque headers + tabular monospace for specs/prices so decimal columns line up visually.
- **Colour**: Complementary **non-hostile pair** (e.g., teal `#0D9488` for Option A vs slate-blue `#2563EB` or warm amber `#D97706` for Option B on clean dark/light surface) — avoid red/green unless one is literally a defect.
- **Motion language**: Symmetrical slide-in — `[0.2, 0.9, 0.3, 1]`, `enterMs: 340`, `staggerMs: 80`. Left/right columns arrive together from opposite edges; winner cell highlights softly per row. Transitions: **`cut`** / **`wipe`**.
- **Captions**: `phrase_block` centered beneath both columns so neither option looks obscured.
- **Numbers & sources**: Same unit, same currency, same benchmark version for both sides (no apples-to-oranges!). Official pricing/benchmark pages named via `source_card`.
- **Sound design**: Balanced, impartial VO (−14 LUFS). Soft twin-tone chime differentiating A vs B row highlights (−25 dBFS), calm minimal bed.
- **Ending**: **Hold the completed scorecard 1.5 s** with `"Pick A if… / Pick B if…"` (strong save + DM-share moment!) + `end_card`.
- **Reference channels (patterns only)**:
  - [Think School](https://www.youtube.com/@ThinkSchool) — crisp business/strategy comparisons and conditional takeaways.
  - [Fireship](https://www.youtube.com/@Fireship) — pragmatic side-by-side developer tool trade-offs.
  - [Zerodha Varsity](https://www.youtube.com/@varsitybyzerodha) — neutral side-by-side financial concept comparisons.
- **Evidence**: Conditional decision matrices are high-utility reference artifacts designed to earn **saves and DM sends**, aligning directly with Instagram's top unconnected-reach signal ([ZoomSphere / Mosseri](https://zoomsphere.com/), read 2026-12-21; **Strong — official/primary** for signal, **Inference — structural** for comparison→save/send).

---

### Quick Comparison Matrix (All 12 Styles)

| # | Slug | Length | Cuts/10s | WPM (EN) | Captions | Primary Surface | Core Niches |
|---|---|---|---|---|---|---|---|
| 1 | `rapid-wire-brief` | 45–60 s | 3.5–4.5 | 170–185 | `word_by_word` | Paper/Slate + Vermilion | News, Tech, AI |
| 2 | `one-chart-proof` | 30–50 s | 1.5–2.2 | 140–155 | `phrase_block` | Off-white/Navy + 1 accent | Finance, Data, Tech |
| 3 | `myth-vs-ledger` | 40–65 s | 2.5–3.2 | 155–168 | `phrase_block` | Split Claim/Proof | Finance, News, Tech |
| 4 | `minute-in-code` | 45–75 s | 3.0–4.0 | 165–180 | `word_by_word` | Matte Editor Dark | Tech, AI, Dev |
| 5 | `policy-to-wallet` | 50–80 s | 2.0–2.8 | 145–160 | `phrase_block` | Cream/Forest + Amber | Finance, Policy, News |
| 6 | `map-zoom-briefing` | 50–85 s | 1.8–2.5 | 140–155 | `phrase_block` | Atlas Dark/Parchment | Geo, Trade, Infra |
| 7 | `product-teardown` | 35–60 s | 2.8–3.8 | 160–175 | `word_by_word` | Matte Hardware/Light UI | Tech, Apps, AI |
| 8 | `corporate-autopsy` | 60–90 s | 2.0–2.8 | 145–160 | `phrase_block` | Obsidian/Bone + Brass | Business, Startups |
| 9 | `countdown-ledger` | 40–65 s | 3.0–4.0 | 165–180 | `word_by_word` | Chalk/Slate + #1 Accent | News, Tech, Finance |
| 10 | `paper-trail` | 50–80 s | 1.8–2.4 | 140–155 | `phrase_block` | Archival Paper + Highlighter | Policy, Earnings, AI |
| 11 | `timeline-rewind` | 45–75 s | 2.4–3.2 | 150–165 | `phrase_block` | Slate/White Spine | News, Tech, Business |
| 12 | `split-verdict` | 35–60 s | 2.5–3.4 | 155–170 | `phrase_block` | Complementary Dual | Tech, Finance, Tools |

---

## 2. Component Coverage & High-Value Additions

Mapped strictly against Studio's **15 existing components** in [packages/core/src/components.ts](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/core/src/components.ts).

| Style | Covered by Existing 15 Components | New Components / Variants Needed (Ordered by Value) |
|---|---|---|
| **1. `rapid-wire-brief`** | `headline_card`, `stat_callout`, `bullet_list`, `device_mockup`, `timeline`, `lower_third`, `source_card`, `kinetic_captions`, `end_card` (9/9 buildable **today**) | 1. **Persistent chrome: `story_progress_bar` (overlay)** (shows story 1/2/3 across scenes).<br>2. **Variant: compact `source_badge` footer** (so source shows *during* a stat scene without burning a 2 s cut).<br>3. **Token option: plain background mode** (no forced glow+grid). |
| **2. `one-chart-proof`** | `headline_card`, `bar_chart`, `line_chart`, `stat_callout`, `source_card`, `kinetic_captions`, `end_card` (buildable **today** for bars/lines) | 1. **New: `chart_annotation` / callout marker variant** on `bar_chart` & `line_chart` (arrow + label pointing to inflection/outlier).<br>2. **New: `stacked_bar` / `donut_ring`** (composition/share-of-pie stories — currently unsupported).<br>3. **Variant: `bar_chart` vertical columns & negative values** (existing bars scale from zero rightward).<br>4. **Variant: `end_card` thumbnail-hold** or chart mini-recap. |
| **3. `myth-vs-ledger`** | `headline_card`, `comparison`, `stat_callout`, `quote_card`, `source_card`, `kinetic_captions`, `end_card` (buildable **today**) | 1. **New: `verdict_stamp` component** (claim box + `FALSE` / `PARTLY TRUE` / `VERIFIED` animated stamp + 1-line basis).<br>2. **Variant: `headline_card` strikethrough/split reveal** for the first 2 seconds.<br>3. **Variant: stacked top/bottom `comparison` in 9:16** (wider readable lines). |
| **4. `minute-in-code`** | `code_block`, `device_mockup`, `stat_callout`, `comparison`, `headline_card`, `bullet_list`, `source_card`, `kinetic_captions`, `end_card` (buildable **today**) | 1. **Variant: `code_block` diff mode** (`+`/`−` tinted lines) + **stepped line-highlight sync** tied to word timestamps.<br>2. **New: `terminal_output` / `benchmark_strip`** (paired command/log + latency/cost bar).<br>3. **Token option: sentence-case `kinetic_captions` / `CaptionLayer`** (preserve code casing!). |
| **5. `policy-to-wallet`** | `headline_card`, `stat_callout`, `bullet_list`, `comparison`, `bar_chart`, `source_card`, `end_card` (buildable **today**, lacks causal arrows) | 1. **New: `flow_chain` (3–4 node causal diagram)** with animated connector arrows (`Policy → Cost → Your Bill`).<br>2. **New: `worked_math` / `receipt_card`** (step-by-step ₹ calculation stacking cleanly to a highlighted delta).<br>3. **Variant: persistent `source_badge` footer.** |
| **6. `map-zoom-briefing`** | `map_callout` (1 pin), `stat_callout`, `timeline`, `comparison`, `headline_card`, `source_card`, `end_card` (usable **today** for single-pin stories only) | 1. **New/Upgrade: `route_map`** (multi-pin + animated curved trade/cable arc + animated camera pan/zoom on `geo.ts`).<br>2. **Audit/Expansion: `geo.ts` regional precision** (official Indian boundary verification, state/port coordinates, Strait/corridor layers).<br>3. **New: `map_stat_split`** (map top + live counter bottom without full-screen cut). |
| **7. `product-teardown`** | `device_mockup` (`phone`/`browser`), `comparison`, `stat_callout`, `bullet_list`, `headline_card`, `source_card`, `end_card` (buildable **today**) | 1. **Variant: `device_mockup` toggle / button / price-tier primitives** + **focus ring/callout arrow** highlighting one UI element.<br>2. **New: `before_after_frame`** (animated wipe/slider comparing old UI schematic vs new).<br>3. **Overlay: `change_badge`** (`NEW`, `REMOVED`, `PRICIER`). |
| **8. `corporate-autopsy`** | `headline_card`, `stat_callout`, `bar_chart`, `line_chart`, `timeline`, `quote_card`, `comparison`, `lower_third`, `source_card`, `end_card` (10/10 buildable **today**) | 1. **New: `act_chapter_card` / kicker strip** (`ACT I · THE BET`, `ACT II · THE CRACK`).<br>2. **Variant: `line_chart` event-pin annotations** (mark "Series C", "CEO exit", "IPO" right on the curve).<br>3. **Variant: `quote_card` editorial serif mode** (distinguish primary voices from narration). |
| **9. `countdown-ledger`** | `headline_card`, `stat_callout`, `bullet_list`, `comparison`, `source_card`, `kinetic_captions`, `end_card` (usable **today** via `headline_card` kickers) | 1. **New: `ranked_item_card`** (oversized tabular index `05`..`01`, progress rail showing remaining items, metric pill).<br>2. **New: `recap_list_card`** (compact 5-row final screenshot/save card before `end_card`).<br>3. **Variant: `ranking_header` banner** locking criterion + timeframe on frame 0. |
| **10. `paper-trail`** | `quote_card`, `source_card`, `stat_callout`, `bullet_list`, `headline_card`, `end_card` (usable **today**, looks plain) | 1. **New: `document_highlight`** (styled filing/paper card with animated left-to-right marker highlight synced to VO + clause/page badge).<br>2. **Variant: split `quote_card` + plain-language translation box** (`"What it says"` / `"What it means"`).<br>3. **Font token: editorial serif slot** added to `DesignTokens.fonts`. |
| **11. `timeline-rewind`** | `timeline` (2–5 events), `headline_card`, `stat_callout`, `quote_card`, `source_card`, `end_card` (buildable **today**, but `timeline` is one-shot) | 1. **Variant: `timeline` active-step focus** (keep spine persistent across scenes while highlighting node `k` and dimming past nodes!).<br>2. **Variant: `timeline` "NEXT WATCH DATE" dashed future node**.<br>3. **New: `transition: "pan"`** (continuous vertical/horizontal scroll along the spine). |
| **12. `split-verdict`** | `comparison` (2 cols, 1–4 pts), `stat_callout`, `bar_chart`, `headline_card`, `source_card`, `end_card` (buildable **today**) | 1. **Variant: `comparison` row-by-row synced reveal + winner dot per row** + conditional verdict banner (`Choose A if…`).<br>2. **Variant: `bar_chart` paired/grouped bars** (A vs B side-by-side per metric).<br>3. **New: `verdict_summary_card`** (1.5 s save-friendly final matrix). |

### Consolidated Engineering Backlog (Cross-Style Highest ROI)

If building components once to unlock the most styles quickly, build in this order:
1. **Persistent overlay layer** (`story_progress_bar` + compact `source_badge` footer) — upgrades **all 12 styles** immediately and stops source cards from killing pacing.
2. **Chart upgrades** (annotations/event pins, vertical/negative bars, `stacked_bar`/`donut_ring`) — unlocks Styles 2, 5, 8, 12.
3. **`flow_chain` (3–4 node causal diagram)** — unlocks Style 5 (`policy-to-wallet`) and sharpens Styles 4, 8, 11.
4. **`document_highlight` + serif font token** — unlocks Style 10 (`paper-trail`) and elevates Style 3 & Style 8 above "generic AI dark cards".
5. **Upgraded `route_map`** (multi-pin + animated arcs + verified Indian boundaries) — unlocks Style 6 (`map-zoom-briefing`).
6. **`verdict_stamp` + `ranked_item_card` + `comparison` row-reveal/winner variant** — unlocks Styles 3, 9, 12.
7. **Token & caption refinements**: background mode toggle (`plain` / `paper` / `grid` / `glow`) + **sentence-case caption option** (needed for `minute-in-code`, Hinglish readability, and avoiding sameness).
8. **9:16 + 3:4-safe Thumbnail/Cover compositions** in [packages/render/src/remotion/thumbnail/index.tsx](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/render/src/remotion/thumbnail/index.tsx) (see §5).

---

## 3. Twenty Honest Opening Hooks (First 2 Seconds)

Rules: Every hook **must be paid off truthfully** within the video. No fake urgency, no withheld basic facts disguised as mystery, no clickbait that contradicts YouTube's "egregious clickbait" rules ([Google Blog India](https://blog.google/intl/en-in/products/platforms/strengthening-enforcement-against-egregious-clickbait-on-youtube/), read 2026-12-21; **Strong — official/primary**).

*(Hinglish lines use natural Romanized urban Indian phrasing matching how Indian creators speak on Shorts/Reels — not word-for-word stiff translation.)*

| # | Pattern | Best Styles | English Example | Hinglish Example | Honest Payoff Required |
|---|---|---|---|---|---|
| 1 | **Number Shock** | 1, 2, 5 | "India processed 18 billion UPI payments in one month — here is who paid the bill." | "Ek mahine mein 18 billion UPI payments — par iska asli kharcha kaun utha raha hai?" | Show the exact sourced stat + real cost bearer. |
| 2 | **Before → After Delta** | 2, 7, 8 | "Car import tariffs just dropped from 110% to 10%. Here is the catch." | "Car import duty 110% se seedha 10% ho gayi — par ek badi condition hai." | Cite both rates and explain the exact condition/cap. |
| 3 | **Plain-English Rule** | 5, 10 | "If your bank sent a new SMS fee notice, one clause on page 3 explains it." | "Agar bank ka naya fee SMS aaya hai, toh page 3 ki yeh line sab clear kar degi." | Show the actual quoted clause and exact fee rule. |
| 4 | **Common Myth Test** | 3 | "People keep saying 5G drains twice the battery. Let's check the test data." | "Sab bolte hain 5G se battery double jaldi girti hai — real test data dekhte hain." | Present independent test data + real nuance. |
| 5 | **One-Chart Question** | 2 | "Why did software hiring drop while AI funding tripled? One chart explains it." | "AI funding triple hui, par tech hiring giri kyun? Ek chart mein answer hai." | Show the exact sourced chart explaining the divergence. |
| 6 | **Rupee Wallet Impact** | 5 | "A 25 basis point RBI cut sounds tiny — on a ₹50 lakh loan, it is not." | "RBI ka 0.25% rate cut chhota lagta hai — ₹50 lakh home loan par nahi." | Walk through the real worked rupee EMI calculation. |
| 7 | **Hidden Change** | 7, 4 | "Your favorite coding API quietly changed its rate limit yesterday." | "Kal ek popular coding API ne chupchap apna rate limit badal diya." | Show old vs new limit from official changelog + date. |
| 8 | **Direct Trade-Off** | 12 | "Model A is 4× cheaper. Model B scores higher on code. Pick by task." | "Model A 4 guna sasta hai, Model B coding mein better — choose kaam dekh ke." | Deliver a fair scorecard + conditional rule. |
| 9 | **Map Anchor** | 6 | "One 30-km sea lane carries nearly a third of this cargo. Zoom in." | "Sirf 30 km ka ek sea route, aur lagbhag ek-tihai global trade yahan se nikalta hai." | Show accurate map, distance, source, and stakes. |
| 10 | **Clock/Origin Rewind** | 11 | "Today's outage looks sudden, but the first warning came 9 months ago." | "Aaj ka outage achanak lagta hai, par pehla signal 9 mahine pehle aaya tha." | Walk through the dated verified events leading to today. |
| 11 | **Exact Filing Line** | 10 | "Buried in the IPO filing: 62% of revenue comes from one client." | "IPO filing ke andar ek bada number chhupa hai: 62% revenue sirf ek client se." | Quote page/section and explain concentration risk neutrally. |
| 12 | **Code Diff Lead** | 4 | "These 3 lines cut our API latency in half. Here is why." | "Sirf 3 lines ke change se API speed double ho gayi — dekho kaise." | Show actual reproducible before/after snippet + benchmark caveat. |
| 13 | **Contrast Peak → Now** | 8 | "In 2022 it was worth ₹20,000 crore. In 2025 it sold for a fraction." | "2022 mein valuation ₹20,000 crore thi — 2025 tak kahani poori palat gayi." | Show sourced numbers + operational reasons (no gossip). |
| 14 | **3-Story Promise** | 1 | "Three tech stories from the last 24 hours, each in 15 seconds." | "Pichle 24 ghante ki 3 badi tech news — har ek 15 second mein." | Strictly deliver all 3 stories inside ~45–60 s. |
| 15 | **Counterintuitive Fact** | 2, 5 | "India's free ration bill went up even as official poverty fell. Here is how." | "Poverty data neeche gaya, phir bhi free ration ka bill badha — math samjho." | Explain the actual policy coverage/price math clearly. |
| 16 | **Ranked Criterion** | 9 | "Ranked by actual profit, not revenue — here are the top 5 startups." | "Revenue nahi, asli profit ke basis par top 5 Indian startups." | Keep the ranking criterion + timeframe consistent across 5→1. |
| 17 | **Viewer Mistake Fix** | 4, 7 | "Most people pick this setting thinking it saves data. It does the opposite." | "Zyadatar log data bachane ke liye yeh setting on karte hain — ulta ho raha hai." | Demonstrate why inside drawn UI schematic + exact toggle. |
| 18 | **Single-Word Tension** | 3, 10 | "Notice the word *'estimated'* in that ₹1,000 crore headline?" | "Is ₹1,000 crore headline mein ek word notice kiya? *'Estimated'*." | Contrast headline phrasing with primary document caveat. |
| 19 | **Next-Date Stakes** | 11, 5 | "Before Friday's deadline, here are the 3 rules that actually change." | "Friday ki deadline se pehle sirf yeh 3 rules samajh lo jo badalne wale hain." | Cite the official deadline and summarize all 3 accurately. |
| 20 | **Simple Definition Flip** | 2, 12 | "Revenue is not profit — and for quick commerce, the gap is the whole story." | "Revenue aur profit alag cheez hain — quick commerce mein yehi gap poori game hai." | Show clean unit-economics breakdown with sourced figures. |

---

## 4. What to Avoid (Platform Penalties & "AI Slop" Tells)

### A. Patterns Platforms Demote, Demonetize, or Penalize

| Pattern | Platform Rule & Consequence | Source & Evidence Strength |
|---|---|---|
| **Mass-produced / templated "inauthentic content"** | On **15 July 2025**, YouTube renamed *repetitious content* to **inauthentic content**, explicitly covering bulk, template-driven, low-effort, or superficially varied videos. Enforced at **channel level** (puts entire YPP status at risk). AI tools are allowed *only* when videos carry genuine original editorial value. | [Google Support: Monetization Policies](https://support.google.com/youtube/answer/1311392), read 2026-12-21 (**Strong — official/primary**). |
| **Unoriginal reposts & watermarked clips** | Instagram replaces duplicate Reels in recommendation feeds with the original creator's copy and strips recommendation eligibility from accounts repeatedly aggregating unoriginal content (10+ flagged posts in a rolling 30-day window). | [Instagram Press, 2024-04-30](https://instagram-press.com/blog/2024/04/30/helping-creators-find-new-audiences/), [ZDNet](https://www.zdnet.com/), read 2026-12-21 (**Strong — official/primary** for policy). |
| **Egregious clickbait & misleading metadata** | Titles/thumbnails/hooks promising news or outcomes the video never delivers face suppression and enforcement — YouTube explicitly rolled this out in **India first** for breaking news and current events. | [Google Blog India](https://blog.google/intl/en-in/products/platforms/strengthening-enforcement-against-egregious-clickbait-on-youtube/), read 2026-12-21 (**Strong — official/primary**). |
| **Engagement bait** | Spammy prompts like *"Like if you agree"*, *"Comment X for nothing"*, or artificial comment-gate loops violate spam/engagement-manipulation policies on YouTube and get demoted on Meta. *(Note: the reference reel's DM-keyword funnel in `REEL-ANALYSIS.md` is something Studio deliberately omits.)* | [Google Support: Fake Engagement](https://support.google.com/youtube/), [EU Code of Practice / Meta updates](https://disinfocode.eu/), read 2026-12-21 (**Strong/Moderate**). |
| **Undisclosed realistic synthetic media** | If AI generates realistic depictions of real people or altered real events, YouTube requires the **Altered or Synthetic Content** disclosure (checking it does *not* reduce reach). Meta enforces **AI Info** labeling. *(Pure flat motion graphics generally do not require realistic-media disclosure, but synthetic voices mimicking real humans do.)* | [Google Support](https://support.google.com/youtube/answer/1311392), [TubeChef summary](https://tubechef.ai/), read 2026-12-21 (**Strong** for rule; **Weak** for secondary summary). |
| **AI/synthetic financial, medical, legal, or election advice** | Heightened trust-and-safety scrutiny across YouTube and Meta; also barred from auto-publishing by Studio's `BRIEF.md` (`needs_human` sensitive-topic gate). | [BRIEF.md](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/docs/BRIEF.md), [Cromsalvatera](https://cromsalvatera.com/), read 2026-12-21 (**Weak** for external commentary; **Hard rule** in Studio). |

### B. Visual & Editorial Looks That Now Read as "Generic AI Slop"

In 2026, viewers mentally classify a clip within **~0.5 seconds** as automated filler when several of these cues stack together (**Weak — practitioner/cultural observation**, no controlled A/B dataset exists yet, but widely recognized):

1. **The default indigo/purple-magenta glowing gradient + faint grid background** across every video and every brand.  
   - *Honest self-check on Studio*: [packages/render/src/remotion/ui.tsx](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/render/src/remotion/ui.tsx) **currently applies radial corner glow + faint grid unconditionally** to every brand! Adding a `backgroundMode` token (`paper`, `matte`, `grid`, `atlas`) is essential before launching multiple brands.
2. **Hyper-bouncing, giant centered `Montserrat`/all-caps `word_by_word` captions with neon yellow active-word popping** on every syllable. Use calm highlight rules (numbers + proper nouns only) and mix `phrase_block` styles.
3. **Identical rhythm across consecutive uploads**: exact same intro animation, exact same `headline → stat → bullet → end_card` sequence, exact same music loop, exact same 420 ms ease-out curve. Vary **style per topic** and keep brand token palettes truly distinct (light paper vs matte dark vs editorial serif).
4. **Generic stock-video tropes or unrelated AI illustrations**: typing hands, glowing blue brain/circuits, flying dollar bills, crying/shocked AI portraits. Pure, crisp, **meaningful diagrams/charts** beat decorative fluff every time.
5. **Robotic VO habits & AI-isms in scripts**: *"In today's fast-paced world…"*, *"Let's dive in"*, *"Game-changer"*, *"Revolutionize"*, *"Here's the kicker"*, flat unpaused TTS cadence, mispronounced Indian acronyms/names (`lakh`, `crore`, `SEBI`, `NPCI`, `nginx` — always run Studio's pronunciation dictionary!).
6. **Fake urgency without specificity**: red flashing arrows, sirens, *"BREAKING!!!"* on 3-day-old stories, or unsourced *"Experts say"* claims.

---

## 5. Thumbnails & Covers (Shorts & Reels)

### Where Covers Actually Appear (Platform Reality, 2025–2026)

| Platform | Upload Spec | Where Cover Shows | Safe Crop Rules | Evidence |
|---|---|---|---|---|
| **YouTube Shorts** | **9:16** JPG/PNG, recommended **2160×3840 px** (min height 640 px, ≤50 MB; phone-verified account required). | **Channel Shorts tab, Home Shorts shelf, Search, Subscriptions** — *not* inside the swipe feed (where frame 0 auto-plays!). | Keep primary text centered inside inner ~80% width/height so rounded shelf corners and duration badges never clip letters. | [Google Support Answer 72431](https://support.google.com/youtube/answer/72431), [BuiltByFoundry](https://builtbyfoundry.io/), read 2026-12-21 (**Strong — official/primary**). |
| **Instagram Reels** | **9:16** (**1080×1920 px**). | **Reels tab** shows full 9:16. **Profile grid** crops to **3:4 (~1080×1440)**. **Home feed preview** crops closer to **4:5**. | **Mandatory 3:4 safe box**: leave **top 240 px** and **bottom 240 px** free of crucial titles/badges. Keep all readable copy inside centered `1080×1440` (tighter `1080×1350` for 4:5 safety!). | [Somake](https://somake.ai/), [CampaignSwift](https://campaignswift.com/), [Filmscribe](https://filmscribe.ai/) referencing Jan 2025 3:4 rollout ([Business Today](https://www.businesstoday.in/)), read 2026-12-21 (**Moderate — platform change widely reported; pixel crops are practitioner measurements**). |

### Engineering Gap in Studio Today
[packages/render/src/remotion/thumbnail/index.tsx](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/packages/render/src/remotion/thumbnail/index.tsx) currently registers **only one `<Still>` at `1280×720` (16:9)**. To support Shorts and Reels properly, Studio needs:
- `Thumbnail16x9` (`1280×720` — YouTube long-form / 16:9 embeds)
- `Thumbnail9x16` (`1080×1920` or `2160×3840` — Shorts custom thumbnail **and** Reels cover, with all text inside the centered `1080×1350` / `3:4+4:5` overlap box).

### What Works on Motion-Graphics Covers (No Camera Footage)
*(Evidence: **Weak — practitioner consensus + Inference — structural**; test cover variants in Studio M6!)*
1. **3–6 words max, readable at 150 px wide**: Profile grids shrink covers dramatically; sentences become unreadable grey smudges.
2. **One visual anchor, not a collage**: A clean miniature hero artifact from the video itself works far better than stock clip art — e.g., the **single hero bar ratio** (`110% → 10%`), the **redacted/highlighted filing sentence**, the **map silhouette with 1 pin**, or the **`A vs B` badge**.
3. **Consistency = series recognition, not monotony**: Lock a small brand band/kicker position (`TECH IN 24`, `POLICY TO WALLET`) so returning viewers spot you on the grid; vary background polarity or focal visual across styles.
4. **Match Frame 0 to Cover Promise**: Because Shorts feed skips the custom thumbnail and auto-plays frame 0, **Frame 0 must visually echo the cover's headline/number** so swipe-feed and browse-shelf viewers get the exact same truthful promise.
5. **High contrast (≥4.5:1) & zero edge text**: Never put numbers in the bottom-right corner (Shorts/Reels overlay view counts and icons on profile grids!).

---

## 6. How to Tell Whether a Style Works (Metrics, Sample Size & Fair Tests)

### A. Which Metrics Matter (and Which Mislead)

Always evaluate at **fixed post-publish age checkpoints** matching Studio's database (`24h`, `72h`, `7d` — see [BRIEF.md](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/docs/BRIEF.md)). Never compare a 7-day-old video against a 24-hour-old video.

| Platform | Primary Decision Metrics (Use These) | Secondary / Diagnostic | Misleading Metrics (Avoid Optimizing Alone) |
|---|---|---|---|
| **YouTube Shorts** | **1. Viewed vs. Swiped Away (%)** — isolates the first 2 s hook.<br>**2. Average Percentage Viewed (APV)** — isolates mid-video pacing & style hold.<br>**3. Engaged Views (7d)** — real post-hook reach ([YouTube update](https://support.google.com/youtube/thread/333869549), **Strong**). | **Subscribers gained per 1,000 Engaged Views**, retention curve drop-off timestamps (exact beat where viewers leave!). | Raw **Views** (includes instant 0-second replays/swipes post-March 2025). |
| **Instagram Reels** | **1. Average Watch Time / Completion (%)** — isolates hold.<br>**2. Sends per Reach** — primary non-follower multiplier ([Mosseri/ZoomSphere](https://zoomsphere.com/), **Strong**).<br>**3. Non-Follower Reach (%)** — shows algorithmic breakout. | **Saves per Reach** (strong signal for Charts, Policy, Paper Trail, Split Verdict), **Likes per Reach** (connected audience). | Raw **Likes** or total **Play count** without Reach denominator. |

*(Cross-platform note: also track **Production Health** inside Studio — Reviewer first-pass score, render failures, facts-check rework count — so you don't chase a flashy style that constantly triggers `needs_human`.)*

### B. Sample Size: Why `n = 10` Is a Floor, Not Proof

Studio's [BRIEF.md](file:///Users/apple/Developer/Next%20Startup/piepline-wt/research/docs/BRIEF.md) requires **≥10 videos** before recording a lesson in the brand brain. Treat **10 videos per style** as a *sanity floor to rule out gross disasters* — **not** statistical certainty.

- **Why short-form views break naive A/B math**: Video views are severely **right-skewed / log-normal** — one viral outlier pulls the **mean** way up while typical videos sit low. Always report **median** and **interquartile range (IQR)**, and test differences using a **Mann-Whitney U (Wilcoxon rank-sum) test** (or t-test on `ln(views + 1)`), never raw-view mean comparisons.
- **Avoid "peeking" early**: Checking significance after every upload and stopping the moment `p < 0.05` massively inflates false positives ([Evan Miller: *How Not To Run an A/B Test*](https://www.evanmiller.org/how-not-to-run-an-ab-test.html), read 2026-12-21; **Strong — canonical statistical reference**). Fix your sample size **before** starting the test.
- **Practical sample-size guide** *(illustrative, α = 0.05, 80% power, assuming typical channel dispersion)*:

| Metric Under Test | Noise Level | Minimum Practical Sample (per Style) | What It Detects |
|---|---|---|---|
| **Hook rate (Viewed %)** or **APV %** | Low-to-moderate (rates bounded 0–100%, far cleaner than views!) | **15–20 videos / style** | Large shifts (~8–12 percentage points, e.g., 55% vs 65% APV) |
| **Sends / Saves per Reach** | Moderate | **20–30 videos / style** | ~30–40% relative lift (e.g., 1.2% → 1.7%) |
| **Engaged Views (7d)** | **Very high** (log-normal σ ≈ 0.8–1.2+) | **40–100+ videos / style** *(use Monte Carlo simulation on brand's own history!)* | ~25–35% median shift — below 40, one hit/flop dominates |

*(Takeaway: **Compare styles first on APV, Viewed %, and Sends/Saves per Reach** — they settle 3× faster than raw views!)*

### C. How to Run a Fair Two-Style Comparison

1. **Pick one primary metric + one guardrail** *before* publishing: e.g., Primary = `7d APV%` (YouTube) or `7d Sends/Reach` (Instagram); Guardrail = `Viewed %` must not drop ≥5 pp and Reviewer quality score ≥4.
2. **Pre-commit sample size & window**: e.g., **20 videos per style (40 total)**, evaluated strictly at **7 days post-publish**, with **no early stopping** except safety/policy breaks.
3. **Alternate / block-randomize assignment**: On topics eligible for *both* styles (so you don't confound topic appeal with style!), assign style `A` or `B` by **random coin flip inside pairs** (or ABBA rotation across weekdays), matching **same brand**, **same posting slot**, **same language**, and **same freshness class** (<12 h news vs evergreen explainer).
4. **Control packaging & voice**: Keep title-quality rubric, cover standard, voice ID, and −14 LUFS audio identical — test the **style**, not a better voice or louder mix.
5. **Analyze distribution, not winners**:
   - Plot every single post (including flops — never exclude low performers!).
   - Compare **medians**, **IQRs**, and run **Mann-Whitney U** (report exact *p*-value and Hodges-Lehmann median difference / confidence interval).
   - Check Reviewer notes for topic-skew confounders (e.g., one style accidentally caught a major budget announcement).
6. **Decision rule**:
   - Promote Style B if it beats Style A at `p < 0.05` on the primary metric **without** tripping the guardrail.
   - Keep **both** in rotation if inconclusive (variety actually *reduces* YouTube "inauthentic content" sameness risk!).
   - Log exact lesson + video IDs + sample size + date inside `brain/<brand>/lessons.md`.

---

## Five Styles to Build Next (In Order)

Ordered by **audience demand in India**, **reuse of our existing 15 components**, **incremental component ROI**, and **visual diversity** (to avoid template-factory sameness alongside `news-in-24-hours` and `explainer-with-charts`).

1. **`one-chart-proof`** *(Build 1st — Immediate high leverage)*  
   **Why**: Studio already has `bar_chart`, `line_chart`, `stat_callout`, and `source_card`, so an MVP works **today** with minimal code — just add a tighter 30–50 s spec, `phrase_block` captions, chart-footer citations, and an annotation/callout variant. It fixes a concrete gap in the demo brand: `explainer-with-charts` is 90–150 s (too long for brisk Shorts/Reels feeds where average watch duration hovers near ~16 s). Strongest single-asset driver of **saves and DM sends**.

2. **`policy-to-wallet`** *(Build 2nd — Highest India news/finance fit)*  
   **Why**: Directly serves Indian viewers trying to decode RBI moves, tariffs, taxes, UPI/telecom pricing, and AI regulation — high search + share intent without stepping into personalized financial advice. Building `flow_chain` (causal arrows) and `worked_math`/`receipt_card` unlocks reusable primitives that also improve `explainer-with-charts` and `corporate-autopsy`.

3. **`myth-vs-ledger`** *(Build 3rd — Strongest DM-send & trust engine)*  
   **Why**: Adds genuine editorial voice and skepticism — the exact opposite of hype/AI-slop channels. Buildable with `comparison`, `quote_card`, `stat_callout`, and `source_card`, plus one small high-impact addition (`verdict_stamp`). Built naturally for WhatsApp/Instagram forwarding (**sends per reach**) while training our Writer/Reviewer loop to demand primary-source proof.

4. **`minute-in-code`** *(Build 4th — Differentiates the `demo` tech brand immediately)*  
   **Why**: The demo brand (`Tech in 24`) explicitly targets **developers and tech-curious professionals in India, 18–35**. We already have `code_block` and `device_mockup` unused in `news-in-24-hours`! Adding diff highlighting, sentence-case captions, and a crisp matte-editor token theme gives `Tech in 24` a distinct technical silhouette that looks nothing like generic faceless news channels.

5. **`paper-trail`** *(Build 5th — Anti-"AI slop" visual anchor + brand diversity)*  
   **Why**: Introducing a **warm archival paper + serif + highlighter** style breaks the monotony of dark-mode dashboards across Studio's fleet — directly insulating channels from YouTube's July 2025 "inauthentic content" sameness risk. Decodes filings, changelogs, research abstracts, and earnings letters with maximum credibility. *(Hold `map-zoom-briefing` for #6 once `geo.ts` receives accurate Indian/regional route boundaries and multi-pin animation.)*
