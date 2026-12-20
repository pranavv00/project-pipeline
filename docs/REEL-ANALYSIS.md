# Reference reel analysis

A reading of the reference reel (`Video-79752.mp4`, 132 seconds, a phone filming a laptop that runs a tool called Katran), matched against Studio's brief and plan.

How it was made: one frame per second (the sharpest in each second) and the caption strip twice a second were pulled from the video with FFmpeg. Astra 6.3 (Codex CLI, high effort, read-only) read all 133 frames and 11 caption sheets, sharpening blurred regions where it needed to, and wrote the report below. The lead checked three of its readings against the frames (the Autopilot counters at second 50, the Controller screen at second 86, the day board at second 29) and they matched.

What was adopted, and where it lands, is in `PROGRESS.md` under "Improvements adopted from the reference reel". The report is kept as written from here on.

---


**The strongest feature worth copying is the operator’s overview.** In a few screens, the operator can see what needs attention, what is being made, what is scheduled, what the research system is reading, and which channels are healthy. Studio already plans most of this. The biggest opportunities are making those screens actionable, making their numbers trustworthy, and enforcing the Controller’s promises in code.

I examined all 11 caption sheets, all 133 sharp frames, the existing design reading, the brief, the progress log and the three contract files. No files were changed.

Evidence references use `s045` for frame 45 and `45.5s` for a caption’s start time. The captions are sampled at half-second intervals. Screen readings are graded **clear**, **partly legible** or **guess**. Quoted fragments stop where reliable reading stops.

## 1. Transcript

Deduplicated in strip order, with the first appearance of each caption. Line breaks within individual captions have been joined.

```text
  0.0  Bro, my Claude...
  2.0  look what it did today.
  3.5  This is my YouTube channel.
  4.5  Claude runs it by itself.
  5.5  I do nothing on it.
  7.0  He posted a video yesterday
  8.5  1.28 lakh views in one day.
 10.5  The video after that
 11.5  also got 40,000 views.
 13.5  And that's not all.
 14.0  On my Instagram page,
 15.5  a video from this morning
 17.0  already has 2.3 lakh views.
 19.5  This is all the magic
 20.0  of my AI tool
 21.0  Katran, which I built from scratch.
 22.5  It uses Claude.
 23.5  It runs my 15 pages
 25.0  on YouTube and Instagram
 26.5  on autopilot.
 27.5  I do nothing all day.
 29.0  It researches topics for me,
 30.5  makes the reel,
 31.5  schedules it,
 32.5  uploads it,
 33.5  does everything end to end.
 35.0  It even decides the timing,
 36.5  when to post each day,
 38.0  so views are highest.
 39.0  In the backend I set up an autopilot system
 41.0  for research. It's crazy.
 43.0  It approves, checks and rejects ideas by itself.
 45.5  It has Google, YouTube,
 47.0  Twitter, Instagram, everything.
 49.0  It's watched 4,500+ reels today
 51.0  on Instagram for research,
 52.0  to find video ideas.
 53.0  And bro, that's not all.
 54.5  There's a brain in it too.
 55.5  Every page has its own small brain,
 57.0  and in the middle is the controller brain,
 58.5  the Katran brain.
 59.0  Now what's inside?
 60.0  Every page's context,
 61.5  what it has to do,
 63.5  how to make videos,
 64.5  which niches,
 65.5  which competitors,
 66.5  everything is saved.
 67.5  Nothing is guesswork.
 68.5  Everything follows a plan,
 70.5  so the best output comes from your own AI.
 72.0  Bro, this isn't for show.
 73.5  It's not hype.
 75.0  You can see it.
 75.5  Everything actually works.
 77.0  Everything is interlinked.
 77.5  And that's not all.
 78.5  I built a Styles page in this tool too,
 80.5  with different formats,
 82.0  different niches,
 82.5  different editing styles,
 83.5  so you can use them on your pages.
 85.5  And last, the most important part is the Controller.
 87.5  It works like a manager.
 89.0  When a reel gets made, it checks it first.
 91.5  If it feels it isn't good,
 93.0  or has mistakes,
 94.5  it won't let it upload.
 95.5  There's no way a bad video
 97.0  gets posted
 98.5  and hurts your channel's reach.
100.5  So bro, I've built something crazy.
102.5  If you want access,
103.5  first follow me,
105.0  then comment
105.5  KATRAN
106.5  and the link lands in your DMs.
107.5  If you don't follow me,
109.0  the link won't come.
110.0  Follow and unfollow, still no link.
112.0  I play with AI all day,
113.5  so I know what's working in AI and what isn't.
115.5  But if you're a business owner,
117.0  and you have an AI problem,
118.5  want to implement AI,
120.0  or just want to talk to me,
121.5  go to my bio.
123.0  There's a link,
123.5  you can book a call with me directly.
125.0  We'll build a customised solution
126.5  so your business problem gets solved.
129.0  That's why, follow me
131.0  so you don't miss what's next.
```

## 2. Screen inventory

### A. Opening and closing presenter — s000–002, s100–132

**Clear.** Vertical talking head. The introductory headline remains over the transition to the laptop through approximately s004.

> 1.28 LAKH VIEWS  
> IN ONE DAY.  
> I DID NOTHING.

“1.28 LAKH” is yellow. The remaining headline is white, uppercase, heavy, with a pronounced black shadow. Lower captions are centred, bold white with selected numbers, product names and the comment keyword highlighted yellow.

The closing section returns to the presenter. There is no demonstration of the DM automation, access flow, booking page or payment.

### B. YouTube output grid — s003–013

**Clear layout.** A dark desktop grid of short-video tiles. Two-line truncated titles, vertical three-dot menus, view counts, age pills, views-per-hour pills and coloured performance multiples. The presenter points at individual results. Much of the picture outside a horizontal strip is deliberately blurred.

| Title or visible fragment | Views | Age | Activity | Multiple | Reading |
|---|---:|---|---|---|---|
| “Brad Smith” / “agents invente...” | Cropped | Cropped | Cropped | — | partly legible, s003–006 |
| “Ashneer Grover says a free QR code led to ...” | “4.9k views” | “21 hours ago” | “237 VPH” | — | clear, s004–006 |
| “From ₹90 a month at a cinema to ₹40,000 ...” | “40k views” | “22 hours ago” | “1.5k VPH” | “2.2x” | clear, s004–012 |
| “Ritesh Agarwal: nobody in my family ever ran a...” | “128k views” | “1 day ago” | “2.3k VPH” | “9.4x” | clear, s006–013 |
| “India-EU deal: car tariff” / “110% to 10%, with a ...” | “19k views” | “1 day ago” | “190 VPH” | “2x” | clear, s003–010 |

The multiples are blue for 2x and 2.2x, purple for 9.4x. Age pills contain a small logo-like mark. These appear to be analytics overlays. Their provider and calculation are unconfirmed.

**Partly legible, s003–006, s013.** The following row has photographic thumbnails with a black headline area, white text, pink emphasis and small Indian flags. Readable fragments include:

- “Mishra brothers” / “humble home to a reported”
- “Von der Leyen” / “India-EU trade deal is the mother of all deals”
- “Pooja Dadlani is with SRK 12 to 18 hours a day, says this podcast guest”
- “35 cars for 35 staff from a 1 year old Bihar firm”
- “Siddharth Dungarwal” / “Snitch's 150th store this Friday”

**Implication.** Short Indian business, founder and current-affairs stories with a consistent headline treatment. The two promoted results have visible supporting numbers. The adjacent 4.9k and 19k results matter too. The reel does not establish a typical result, channel ownership, production method or who uploaded them.

### C. Instagram output grid — s014–019

**Clear, s016–019.** A second dark grid, identified as Instagram by the narration. Eye-like view icons and conspicuous outlier badges.

| Count | Badge | Appearance |
|---|---|---|
| “227K” | “>100x” | Hot pink badge |
| “2,424” | “0.7x” | White badge |

**Partly legible, s015.** Another tile has “1.5x”.

Some imagery resembles the preceding YouTube grid. The camera points at the 227K result.

**Implication.** The displayed number supports the rounded 2.3 lakh claim. There is no readable time of posting, baseline for the multiplier, account identification or upload history. This screen is missing as a separate view in the existing design reading.

### D. Day board — s020–038

**Clear, s021, s029–030.** “Sunday 20 December”.

Dark application with a muted purple left navigation rail, white selected navigation treatment, large date heading, compact summary, horizontal filters, two rows of grouped time chips and four visible card columns. Browser tabs and the macOS Dock are visible.

| Region | Reading | Evidence and behaviour |
|---|---|---|
| Summary | **Partly legible** — “need you”, “1 being made”, “scheduled”, “1 posted today.” | s021, s029–030. Leading count and scheduled count too soft to certify. |
| Filter | **Partly legible** — “All pages” | s021, s029. Selected in green, followed by five apparent page choices. |
| Help text | **Partly legible** — “Drag cards between” | s022, s029–033. Suggests drag-and-drop. No completed drag shown. |
| Time strip | **Clear layout**, unreadable values | s022–038. Several page-name groups with small rounded time pills. Certain times are mint green. Presenter points to these at s035–037. |
| First lane | **Partly legible** — “Needs you” | s022–030. Widest lane, pink counter. Dense stack of text-heavy cards. |
| Second lane | **Partly legible** — “Being made”, “Nothing here.” | s022–028. Purple counter. A card is present by s029. |
| Third lane | **Partly legible** — “Scheduled” | s022–038. Green counter, at least two stacked cards with portrait thumbnails and right-aligned times. |
| Fourth lane | **Partly legible** — “Posted today” | s022–033. One compact thumbnail card, coloured badge and underlined text. |
| Idea card | **Partly legible** — “Source” | s024–030, s035–038. Small icon, page and status badges, multilevel title, amber emphasis, explanation and two contrasting actions. |
| Idea actions | **Guess** — “Approve”, “Reject” | Green and red controls. A separate red action appears above the stack. Exact wording uncertain. |
| In-production card | **Partly legible** — “Checking the reference reel” | s029–034. Small page label, yellow status badge, title, progress text, link and red control. |
| Scheduled actions | **Guess** — “Reject”, “Move earlier” | s031–034. Two small actions below the thumbnail and text. |

The first lane's content changes while neighbouring lanes stay largely stable. The second lane changes from an empty state to an occupied state. The frames do not establish which action caused that change.

**Implication.** The board combines daily capacity planning, editorial decisions, production tracking and publication monitoring. The page-level schedule strip is particularly valuable. I cannot identify a separate fifth Ideas lane in the photographed board.

### E. Autopilot — s039–052

**Clear.** “Autopilot”.

**Partly legible, s039–041.** “1 reel being made”, “booked for the next 24 hours. Posts go out on their own.”

**Partly legible, s039–045.** A research panel headed “What the scouter is reading”. The middle word is soft. The explanatory line includes “Google, YouTube, the news, X, Instagram, LinkedIn and Reddit”, “Orange is being checked”, “red was rejected” and “green was approved to make.”

Seven equally weighted source cards run horizontally above a feed. Each contains an icon, source name, large number and “read today”.

| Source | Displayed count | Reading |
|---|---:|---|
| Google | 177 | clear, s039–041 |
| YouTube | 126 | partly legible, s039, s051 |
| News | 356 | partly legible, s039, s050–051 |
| X | 32 | clear, s050–051 |
| Instagram | 4,545 | clear, s041, s050 |
| LinkedIn | 0 | clear, s041, s050–051 |
| Reddit | 116 | clear, s039, s050–051 |

The seven readings total approximately **5,552 items**, of which Instagram accounts for about 82%. This is a calculation from the displayed counters, conditional on those readings.

**Clear behaviour, s039–052.**

- An animated white spider/web graphic moves across the source cards. Their borders light up amber and occasionally pink.
- Around seven feed rows are visible. Each has a time or date, source, truncated headline and right-aligned coloured verdict.
- New highlighted rows appear at the top and older rows shift down.
- The source totals appear broadly stable during this sequence. The animation alone cannot establish that a source request happened.

**Feed text**

| Reading | Visible text |
|---|---|
| clear, s050 | “Dec”, “LinkedIn”, “Hyderabad’s MTAR Technologies Plans ₹1,000 Crore Precisio...” |
| clear, s049–051 | “News”, “Instagram”, “YouTube” |
| partly legible, s049–052 | “Congress leader Rahul Gandhi has” |
| partly legible, s049–052 | “AT A YOUNG AGE, VAIBHAV SOORYAV” |
| partly legible, s049–052 | “The smartest move is sometimes letting” |
| partly legible, s049–052 | “An 18-year-old from Odisha took on Myntra” |
| partly legible, s049–052 | “Vedanta” / “Rest in Peace” |
| partly legible, s049–052 | “Bangladesh-Born Founder’s AI Health Startup Raises” |
| guess | Individual pill labels appear to correspond to checking, rejection and approval. |

The LinkedIn tile says zero today while a LinkedIn item is visible in the feed. This is compatible with a feed containing older items. The count and feed may cover different periods.

**Implication.** The product makes background research feel observable. It shows volume, recent activity and decisions together. It does not demonstrate that 4,545 distinct videos were played, understood or even individually fetched.

### F. Brain — s053–077

**Clear layout.** A large dark plum graph with a pink-white central node, concentric rings, radial links and multiple satellite clusters. Large clusters have lilac hubs and numerous smaller pale yellow, green or purple nodes. Several smaller pink hubs are grouped below and left of centre.

- s053–060 establishes the central hub and surrounding groups.
- s061–072 tours individual clusters.
- s073–077 dims much of the graph, lights a route to the right, fans out many connections, then highlights another region.

There are small heading or legend elements along the top. Their text is unreadable.

**Partly legible through narration only.** “Brain”, “controller brain” and “Katran brain” describe the intended meaning.

**Implication.** A hierarchy of shared and page-specific knowledge with visualised links. No individual note, edit operation, retrieval result, task execution or reliable count of 15 page clusters is shown.

### G. Styles — s078–084

**Clear.** “Styles”.

**Partly legible, s078–080.** “Pick the editing style per page.” The following text includes “Only a choice is saved” and “nothing switches or posts from here.”

This is an important qualification to the narration. The interface appears to distinguish saving an editing preference from activating production or publishing.

| Element | Reading and evidence |
|---|---|
| Page selection | **Clear layout**, s078–080. A wide dark control area with a page dropdown and adjacent selection status. The exact page name is unreadable. |
| Section | **Guess** — “Clips”. |
| First entry | **Partly legible** — “Clip styles A to G”, s078–080. Green dot, title and compact annotations. |
| Detail | **Partly legible** — “Reference reels”, s080. Disclosure-like control with a row of lettered examples or descriptions. |
| Preview | **Clear layout** — portrait aircraft image, play symbol and small controls or variants below. |
| Written specification | **Partly legible**, s083. “Two-line headline”, “white text”, “about 25 % of the box”. |
| Selection action | **Clear layout** — a bright rectangular button beside the written details. Label unreadable. |

The page scrolls past orange graphic imagery, a vehicle, a white-and-orange composition, a speaker against a green background and a purple/red studio composition. Some example footage is horizontal within a taller preview area.

**Implication.** A browsable catalogue pairing examples with editing instructions, variants and page selection. Scrolling is demonstrated. Playing a reference, saving a choice, activating it and producing a corresponding video are not demonstrated.

### H. Controller — s085–099

**Clear.** “Controller”.

**Partly legible, s085–099.** “View only. Checked” and “IST.” The clock appears to be around 18:00. The precise minutes are uncertain.

A large rounded panel appears first, with a second panel directly beneath.

| Element | Reading and evidence |
|---|---|
| First panel | **Partly legible** — “Channels”. Four visible channel rows. |
| Row structure | **Clear layout** — status dot, small red video-platform icon, bold name, smaller operational status line and right-side underlined text. Three yellow indicators and one mint indicator. |
| Host details | **Partly legible** — “Runs on the Mac” on the first row, “Runs on the server” on subsequent rows, s093–099. |
| Daily allowance | **Partly legible** — “auto-approved”, “0 of 1”, “used today”. The fourth row appears to contain “3 of 3”, which is a **guess**. |
| Publication history | **Partly legible** — “last public upload”, “7 days ago”, “11 days ago”, “9 days ago”, “14 h ago”, s093–099. Exact row-to-age associations are uncertain. |
| Second panel | **Partly legible** — “Waiting for approval (2)”. Two amber-marked entries with metadata underneath. |
| Approval metadata | **Clear**, s085–086 — “defence3d · 2026-12-20T12:26:24Z”. |
| Sidebar footer | **Clear**, s085–086 — “Server online”, with a green indicator. **Partly legible** — “6” and a chevron near a cropped navigation label. |

The camera repeatedly obscures the right side. No review rubric, finished-video playback, failed check, rejection action or blocked upload is captured.

**Implication.** This is primarily an operational monitoring screen. It combines execution location, recent publishing activity, apparent automation allowances, server availability and an approval backlog. The narration assigns it a broader managerial role than the visible interface establishes.

## 3. Claims and capabilities

“Shown” means the visible behaviour or information exists in the recording. “Claimed” means the underlying operation is asserted without a demonstration. Implementation suggestions are inferences.

| Capability | Evidence and strength | Most likely implementation |
|---|---|---|
| Self-built Claude application | 19.5–22.5s, s020–099. Application shown, authorship and model claimed. | Web dashboard over scheduled jobs, model calls and persistent records. Claude integration method unknown. |
| Operates 15 YouTube and Instagram pages | 23.5–27.5s. Multiple pages visible, 15 claimed. | Per-page configuration, separate account mappings and recurring workflows. |
| No daily input | 4.5–5.5s, 26.5–27.5s. Claimed. Approval queues and controls qualify it. | Autonomous paths with exceptions, approval limits and manual intervention. |
| Produces high-performing shorts | 7–18s, s003–019. Counts shown. Attribution, exact timing and repeatability claimed. | Publishing plus external platform analytics or a browser analytics extension. |
| Researches topics continuously | 29s, 39–43s, s039–052. Changing feed shown. Continuous operation claimed. | Source polling, normalisation, deduplication and an event feed. |
| Sources from seven services | 45.5–47s, s039–052. Source tiles shown. Actual connectors unverified. | Independent source adapters or aggregated feeds. |
| Watches 4,500+ Instagram reels | 49–52s, s041, s050. A 4,545 counter is shown. Watching is claimed. | More plausibly a count of records examined or returned than demonstrated full-video viewing. |
| Checks, approves and rejects ideas | 43s, s039–052. Statuses and incoming rows shown. Decision logic claimed. | Rules, model scoring and recorded verdicts. |
| Makes a reel | 30.5s, s029–038. In-production card and published examples shown separately. | Script, asset selection, editing or rendering workflow. The actual method is invisible. |
| Checks reference material | s029–034. A corresponding progress line appears visible. | Reference analysis step before production. |
| Schedules and uploads | 31.5–33.5s, s020–038. Scheduled and posted cards shown. No upload transaction shown. | Persistent schedule, worker and platform publishing adapters. |
| Locates the best posting time | 35–38s, s035–037. Time chips shown. Optimisation claimed. | Configured slots, possibly ranked from historical performance. |
| Runs locally and remotely | s085–099. Host descriptions partly visible. | Workers on multiple hosts reporting to a central service. |
| Maintains separate page memories | 54.5–66.5s, s053–077. Graph shown. Memory contents claimed. | Page-specific documents or structured profiles with shared rules. |
| Stores tasks, production methods, niches and competitors | 60–66.5s. Claimed. | Configuration records, linked notes and tracked-source lists. |
| Plans and interlinks everything | 67.5–77s. Graph animation shown. Actual integration claimed. | Workflow dependencies and references between page records, notes, styles and runs. |
| Maintains styles across formats and niches | 78.5–83.5s, s078–084. Catalogue and scrolling shown. | Structured style definitions with examples and descriptive instructions. |
| Selects styles per page | s078–080. Controls shown. Save and activation unverified. | Page-to-style association, apparently with a separate preference-saving step. |
| Monitors channel health and automation capacity | s085–099. Operational rows and queue shown. | Heartbeats, last-publication queries and daily allowance counters. |
| Independently checks finished reels | 85.5–93s. Claimed. | A review job operating on completed media and metadata. |
| Blocks incorrect or weak uploads | 94.5–98.5s. Claimed. No failure path shown. | A required review verdict before dispatch. The absolute quality guarantee is unsupported. |
| Sends access links after a keyword comment and follower check | 102.5–110s. Claimed only. | Separate social lead-generation automation with checking at delivery time. |
| Provides direct booking and custom AI services | 115.5–126.5s. Claimed only. | Bio link and booking service, outside the demonstrated video system. |

The language about “best output”, “nothing is guesswork” and “everything actually works” is promotional. There is no controlled comparison, long-running job record or complete trace of one video from research to confirmed publication.

## 4. Match against Studio

References below use **B** for `docs/BRIEF.md` and **P** for `PROGRESS.md`, followed by line numbers. “Planned” refers to the specified destination. P7–26 records M0 complete and M1 in progress.

| Capability or UI element | Match | Studio coverage or gap |
|---|---|---|
| Claude-powered staged production | planned | B26–30, B35–41, P45–68. Explicit agent roles and validated outputs. |
| Multiple pages on both platforms | planned | B11, P47–52. Studio uses paired accounts per brand. Fifteen pages does not establish fifteen paired brands. |
| Per-brand autonomy | planned | B78, P131. Three explicit modes. |
| Unconditional hands-off publishing | deliberately not copied | B21–22, rules 5 and 6. Uncertain review must hold. Live requires explicit configuration and connection. B74 also requires sensitive-topic holds. |
| Original short-video production | planned | B11, B54–57, B95. |
| Re-editing downloaded reels, if Katran does it | deliberately not copied | B17, rule 1. The reel does not establish that it does. |
| Native-language burned-in captions and highlighted numbers | planned | B11, B56, B76. |
| Consistent black headline band, coloured emphasis, flag treatment | partly planned | B38, B55–57. Brand tokens and components exist in the plan. This particular composition is unspecified. |
| Platform grids, titles, truncation and overflow menus | not planned | External platform UI. No need to reproduce it. |
| Per-post views, age and performance | partly planned | B61, B86, B99. Measurement exists. A comparable compact post-level result card is unspecified. |
| VPH and outlier badges on published work | partly planned | B51 specifies research scoring. B61 specifies outcome checkpoints. No corresponding published-work badge calculation. |
| All-brand daily board | planned | B83, P25. |
| Day/date heading and sentence of daily totals | partly planned | B83. Exact summary and counting units unspecified. |
| All-pages filter and named page pills | partly planned | B83, B89. Filter behaviour and persistence need specifying. |
| Grouped per-page posting-time chips | partly planned | B59, `brand.ts:28–34,67`. Slots exist. The board strip and its meanings are unspecified. |
| Four visible production lanes and counters | partly planned | B83 specifies five lanes, separating Ideas and Needs you. Keep that distinction. |
| Idea cards with explanation, source and score | partly planned | B51–54, B84. Data exists. Exact Today card presentation unspecified. |
| Approve/reject controls and immediate feedback | planned | B83, P132. |
| Bulk action above idea cards | not planned | Its identity is uncertain. |
| Dragging cards between stages | not planned | B47, P47 and P91 require validated state changes. A drag could request a permitted action, never directly set state. |
| Production progress and empty-state text | partly planned | P47–54, B83. State exists. Fine-grained activity messages need a contract. |
| Scheduled thumbnails, exact times and rescheduling | partly planned | B57, B59, B83. Reschedule interaction and feasibility checks unspecified. |
| Posted thumbnail and destination links | partly planned | B60, B83. `0001_init.sql:219–239` contains the destination data. |
| Research activity dashboard | planned | B84, P25. |
| Today’s source counters | partly planned | B84 specifies them. `0001_init.sql:68–96` stores candidate records, insufficient for an unambiguous complete poll count. |
| Google source | partly planned | B51 includes RSS and news. No dedicated Google connector in `brand.ts:37–48`. |
| YouTube and News | planned | B51, `brand.ts:37–48`. |
| X and LinkedIn | not planned | Neither appears in `BrandSources` or B51. |
| Reddit | planned | B51, `brand.ts:44`. |
| Instagram research on tracked accounts | planned | B51, `brand.ts:46–47`. |
| Broad Instagram scraping or browser collection | deliberately not copied | B18, rule 2. No evidence establishes Katran’s collection method. |
| Thousands of items examined daily | partly planned | B51, B72. No throughput objective or defined read metric. |
| Live arriving feed, checking state and colours | partly planned | B84 and candidate verdicts in SQL89–94. No explicit checking state or update transport. |
| Automatic editorial verdict and reason | planned | B53, B84. |
| Spider/web visualisation | not planned | Decorative. |
| Shared central brain and page clusters | planned | B42, B85, P68. |
| Graph highlighting, animated connections | partly planned | B85 specifies a graph, without interaction or animation detail beyond opening notes. |
| Inspectable linked notes | planned | B85. Studio explicitly requires opening markdown. The reel never demonstrates it. |
| Page niche, audience, tone, look and production instructions | planned | `brand.ts:58–95`, B55. |
| Explicit page mission, recurring tasks and competitors | partly planned | `brand.ts:37–76` has tracked sources and production limits. No dedicated mission, task or competitor distinctions. |
| Reusable style library and descriptions | planned | B86, `brand.ts:79–95`, SQL49–63. |
| Style previews, example variants and disclosure panels | partly planned | B86. Component sets and performance planned. Preview media and variants unspecified. |
| Per-page style choice | planned | SQL59–63 associates brands and styles. |
| Saved preference separate from active style | not planned | No draft, activation or default-style distinction in `brand_styles`. |
| Reusing another channel’s footage or distributing the same video across own channels | deliberately not copied | B17, B19, rules 1 and 3. Reusable format knowledge is compatible with both. |
| Channel health before approvals | planned | B77, B87–88. |
| Last-check time, last public upload and status reason | partly planned | B77, SQL24–46 and SQL219–239. Required fields largely exist. Display and stale thresholds unspecified. |
| Mac/server execution location and server-online indicator | not planned | P47–68 defines Temporal workers without a dashboard heartbeat contract. |
| Daily auto-approval allowance and usage | partly planned | `brand.ts:72–75` has daily topic and output limits. No separately named automatic-approval allowance. |
| Pending approval count, metadata and queue | planned | B87, P129–132. |
| View-only monitoring treatment | partly planned | B87 combines health and approval actions. Separate monitoring permissions or modes unspecified. |
| Independent finished-video review | planned | B58, B96, P54. |
| Blocking a weak or unavailable review | partly planned | B21 and B58 explicitly require it. The existing release transition can bypass this requirement. See §5. |
| Guaranteed quality or guaranteed maximum reach | not planned | B58, B61 provide review and measurement. Neither can guarantee outcomes. |
| Automatic slot optimisation from results | partly planned | B59 uses next available configured slots. B61 supports learning. No mechanism joins them yet. |
| Comment/follow-gated DM access | not planned | Outside B9–11 and B37–41. |
| Bio booking, consulting funnel | not planned | Outside the operator’s video studio. |

### Corrections to `design-reading-of-the-reel.md`

| Existing conclusion | What the frames support |
|---|---|
| The opening numbers are simply claims | The **displayed** 128k, 40k and 227K numbers are visible. Their origin, timing precision and causal attribution remain claims. |
| The day board has an Ideas column | The photographed leftmost header looks more like “Needs you”. Four lanes are visible. A separate Ideas lane is unconfirmed. |
| Autopilot demonstrates continuous autonomous research | The feed visibly changes. Continuous polling, autonomous decisions and real source traffic are unverified. |
| The scouter “almost certainly” uses a third-party scraper | Unsupported. The counter cannot identify the collection method. Preserve rule 2 independently. |
| Each graph cluster is a page’s linked markdown notes | The narration supplies the page interpretation. The graph supports a hierarchy. Markdown, storage structure and retrieval are unverified. |
| Styles can be adopted directly | The subtitle appears to say that only a choice is saved and nothing switches or posts there. Activation is unverified. |
| “View only. Checked 18:00 IST” is an exact reading | “View only. Checked” and “IST” are credible. The minute digits are too blurred to certify. |
| Controller demonstrates finished-video quality blocking | The actual screen displays fleet status and waiting approvals. No failed review or blocked upload is demonstrated. |
| Claude Code or Agent SDK runs once per page on schedule | Plausible architecture. No code, scheduler or invocation history is visible. |
| The videos are clipped or re-edited third-party footage | The thumbnails and previews are compatible with that interpretation. They do not establish ownership, licensing or editing method. |
| The ending offers a paid call | A booking offer is explicit. A price or payment requirement is absent. |

The existing reading also overlooks the separate Instagram results view, apparent worker locations, daily approval allowances, last-public-upload indicators, server status and the distinction between saving a style and activating it.

## 5. Improvements to the plan

### Should do — ordered by operator value

#### 1. Make the Controller’s publishing block enforceable

**M3, verified again in M4.** `packages/core`, `packages/db`, `packages/workflows`, `packages/publisher`.

There is a concrete gap in the current contract.

`video-state.ts:130–154` allows a video held from `packaged` to advance to `reviewed`. At lines 164–171, `human_released` checks `heldFrom` without checking `holdReason`.

Consequently, the current transition function permits this sequence:

```text
packaged
→ needs_human (reviewer_unavailable)
→ human_released to reviewed
→ scheduled
```

The same issue applies to `reviewer_unsure`. That conflicts with rule 5.

- Make `releaseTargets` depend on the complete held position.
- Unavailable or unsure review must return to review or earlier work. An approval click cannot manufacture a passing review.
- Bind a passing review to the exact render and package artifact versions. SQL200–213 currently associates reviews with a video and attempt, with no artifact identity.
- Require matching review evidence before scheduling and again at dispatch. Replacing an approved render invalidates the pass.
- Record unavailable review attempts without inventing scores.

Test unavailable, unsure, exhausted, changed-artifact and duplicate-release cases in every autonomy mode. Preserve the twelve existing states.

**Why first.** This is the difference between an approval screen and an enforceable publishing safeguard. The reel promises this behaviour without showing it.

#### 2. Instrument research before M1 hardens

**M1, exposed in M5.** `packages/core`, `packages/db`, `packages/agents`, `packages/workflows`, `apps/dashboard`.

The most useful Katran screen to reproduce early is Autopilot, s039–052.

Add a `source_polls` record with brand, source, window, start and finish times, result, fetched count, new count, refreshed count, duplicate count and error category. Give each poll an idempotency key. Keep item observations where historical scoring requires them.

The current candidate table retains the latest two polls. That supports interval velocity. It is insufficient on its own for accurate daily accounting or reconstructing channel medians at a comparable age.

Use source cards with text such as:

> **Instagram**  
> 84 new · 316 refreshed  
> Last successful check 12 min ago

Show **No new items**, **Unavailable**, **Not configured** and **No successful check today** as distinct conditions. Add a feed with time, brand, source, headline, score, verdict and expandable reason. Label its time range.

Use official sources and fixtures already specified in the brief. Never call a metadata observation a watched reel.

**Why.** It gives one operator an immediate answer when research goes quiet, produces duplicate ideas or behaves unexpectedly. It also makes the ranking evidence reproducible.

#### 3. Make Today the daily operating screen

**M1–M4 data contracts, M5 UI.** `packages/core`, `packages/db`, `packages/workflows`, `packages/publisher`, `apps/dashboard`.

Copy the visual hierarchy of s020–038 while retaining Studio’s five required columns.

A proposed header:

> **Sunday 20 December**  
> 3 need you · 1 being made · 6 scheduled · 2 confirmed today  
> All brands · Tech in 24 · Other brands

The numbers above are illustrative.

Below it, show grouped brand and platform slots. Each chip gets a local time, platform mark and explicit status. Clicking it filters the relevant card or opens the conflict.

| Lane | Information visible without opening a card |
|---|---|
| Ideas | Brand, headline, source, age, outlier, velocity, one-line editorial reason |
| Being made | Current activity, elapsed time, last progress, preview when available |
| Needs you | Reason, urgency, affected platform, safe next action |
| Scheduled | Thumbnail, brand, platform, slot, freshness deadline, review status |
| Posted today | Thumbnail, public confirmation, destination link, independent platform outcomes |

Add a typed activity-progress record or event with `videoId`, stage, activity, start, update and readable detail. Keep progress separate from the twelve video states.

Count distinct videos and platform publications separately. A YouTube success alongside an Instagram hold must remain visible. Derive all actions from permitted transitions. If drag is added, translate it into a validated scheduling or approval request.

**Why.** This removes the need to visit five screens to discover the day’s problems.

#### 4. Give Controller an operational health summary

**M4–M5.** `packages/publisher`, `packages/workflows`, `packages/db`, `apps/dashboard`.

Copy the ordering of s085–099, then make the indicators explain themselves.

Each channel row should expose:

- Platform, brand, connected or paused state and reason.
- Last check and the age of that check.
- Last confirmed public upload and next scheduled slot.
- Daily output used versus configured target.
- Autonomy mode, pending reviews and current quota.
- Worker availability when a missing worker can prevent posting.

Use existing account health, publications, quota and alert records. Add a small worker-heartbeat contract with worker identity, capabilities, last seen and status. Persist publication execution mode so simulated confirmations cannot enter live channel-health or performance totals.

Give the approval queue a count, oldest waiting age, preview, six review scores, reasons, previous attempts and the exact action available. For uncertain reviews, show **Retry review** or **Return for changes**.

Keep the global pause control and **DRY RUN** or **LIVE** label visible throughout the dashboard. Derive the label from server configuration.

**Why.** A green server indicator can coexist with a dead publisher, expired account or a channel that has missed a week. A single operator needs the cause and affected account.

#### 5. Preserve style choices and version what actually rendered

**M2, M5.** `packages/core`, `packages/db`, `packages/render`, `apps/dashboard`.

The Styles page at s078–084 is a good visual specification for the library.

Each style should have an original playable preview, a concise description, beat sequence, caption treatment, sample frames, allowed components, compatible aspect ratios and recent results with sample size.

Extend `StyleSpec` or its associated records with a preview artifact, version and optional named variants. Extend `brand_styles` with preference/default information and distinguish saved selection from active use. Snapshot the style version and brand tokens used for each production.

Use explicit wording such as:

> **Save preference**  
> Applies to future videos after activation. Existing renders stay unchanged.

Generate previews from Studio’s own demo assets. External reference links can inform format analysis under rule 1.

**Why.** It makes editing choices predictable, prevents silent changes to queued videos and makes performance attributable to the correct style version.

#### 6. Make the Brain useful for diagnosing decisions

**M1–M2, M5.** `brain/`, `packages/core`, `packages/agents`, `packages/db`, `apps/dashboard`.

Keep the central controller and per-brand clusters from s053–077. Give the graph a concrete information architecture.

- Brand mission, audience, niche and banned topics.
- Tracked competitors with an explicit reason for tracking them.
- Editorial rules, tasks, style instructions and pronunciation notes.
- Accepted lessons with supporting videos and dates.
- Controller rules inherited by each brand.

Extend `BrandProfile` with a mission and explicit competitor references, or put them in validated, linked notes with stable IDs. Record which note versions a run consumed. Reuse `agent_runs` and artifact metadata where practical.

Clicking a node should open the note and show which recent decisions depended on it. Add search, keyboard navigation and a list alternative.

**Why.** When a brand starts producing the wrong topics, the operator can find the instruction responsible. The reel’s graph animation provides no comparable explanation.

#### 7. Earn the posting-time optimisation claim

**M4 measurement preparation, M6 learning.** `packages/publisher`, `packages/db`, `packages/agents`, `packages/workflows`, `apps/dashboard`.

Keep M4’s deterministic next-free-slot scheduler. Record scheduled time, actual public time, brand-local weekday, style version and the rationale for the slot.

In M6 compare same-age results by brand, platform and sensible time bands. Require at least ten distinct videos behind a lesson, as B61 requires. Show sample size, median, spread and uncertainty. Keep configured slots when evidence is insufficient.

A useful recommendation would read:

> Wednesday evening performed 24% above this brand’s median at 24 hours. 18 videos. Suggested slot 19:00 IST.

This is illustrative copy. The evidence must come from Studio’s own records.

SQL244–251 currently supports 24h, 72h and 7d checkpoints. Label interval growth accurately. Add further observations only if genuine early VPH is worth the API budget.

**Why.** The reel’s strongest scheduling claim is also one of its least demonstrated. Studio can give the operator a measurable reason for each recommendation.

### Optional

| Improvement | Milestone and package | Contract and value |
|---|---|---|
| Explicit daily autonomy allowance | M4–M5, `core`, `db`, `workflows`, dashboard | Add a separate automatic-release limit only if output targets are insufficient. Record usage by brand and local day. Useful while gradually increasing trust. |
| Calendar-style rescheduling | M5, dashboard and `publisher` | Reuse publication slots and the existing unique slot constraint. Preview freshness and quota conflicts before accepting a move. |
| Compact output-performance gallery | M6, dashboard and `db` | Derive post cards from publications, metrics and artifacts. Show all results, including weak performers, with explained multiples. |
| Graph connection animation | M5, dashboard | No new persistence required. Animate actual note traversal or selection, with reduced-motion support. |
| Source activity animation | M5, dashboard | Drive a subtle highlight from real poll events. The spider obscures several labels and numbers in s041–051. |
| Additional research providers | M1 onward, `core`, `agents`, `workflows` | Add only approved, documented sources with suitable access and measurable editorial value. No requirement to match every Katran logo. |

I would omit the marketing DM funnel, cinematic spider animation and unsupported reach guarantees from the product roadmap.

## 6. Unreadable or uncertain

| Uncertainty | What would settle it |
|---|---|
| Day-board leading total, scheduled count, page names, exact slot times, action labels and first-lane title | Direct desktop screenshot of the full board, with one expanded card and schedule strip. |
| Whether a user interaction or background job moved the production card | Uncut screen recording showing pointer activity and an event log. |
| Autopilot heading’s exact middle word, a few counter digits, individual verdict texts and feed timestamps | Native-resolution screenshot or export of that view. |
| Meaning of “read today”, deduplication and actual Instagram research method | Source-poll records, adapter configuration and one example item’s observation history. |
| Brain node identities, number of pages, storage format and retrieval | Selecting a node, opening its source and showing an agent run that used it. |
| Styles entry names, variant details, assignment behaviour and example ownership | Direct screenshot, a saved-choice walkthrough and an example’s provenance. |
| Controller clock minutes, channel names, allowance wording, right-side links and precise status ages | Native screenshot with the complete right edge and approval panel. |
| Actual review enforcement | One intentionally wrong finished video, its review result, blocked scheduling or upload attempt, correction and subsequent pass. |
| Performance attribution and optimal timing | First-party publication records, timestamps and a complete distribution of results across posts. |
| DM gating and booking price | Actual access-flow demonstration and booking page. |

**Bottom line.** Studio’s brief already covers the essential production pipeline and goes further in originality, account isolation, independent review, recovery and evidence-based learning. The highest-value additions are the observable research records, the daily schedule strip, explicit operational health and version-bound review approval. Those would give a single operator substantially more control than the reel demonstrates.