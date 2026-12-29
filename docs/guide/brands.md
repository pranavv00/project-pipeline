# Brands

A brand is one YouTube channel plus one Instagram account with its own niche, language, look, styles, posting slots and sources. Everything an agent knows about a brand comes from its row in `brands`, its styles, its design tokens and its folder in `brain/`.
The seed inserts Tech in 24 on first use and leaves existing profile edits in place.

## What a brand is made of

| Part | Where | Notes |
| --- | --- | --- |
| Row | `brands`: `slug`, `name`, `language` (`en`, `hi`, `hinglish`), `autonomy_mode`, `profile` (jsonb), `paused` | `autonomy_mode` defaults to `approve_all` in the database |
| Profile | `brands.profile`, schema `BrandProfile` in `packages/core/src/brand.ts` | Parsed every time a brand is read. A malformed row can break brand listing. Use the validated brand commands. |
| Styles | `styles` (one row per format, `spec` jsonb, schema `StyleSpec`) linked through `brand_styles` | Styles are shared; a brand adopts some |
| Design tokens | `packages/render/tokens/<name>.json`, registered in `packages/render/src/tokens.ts` | Colours, fonts, radius, motion, caption look, handle |
| Notes | `brain/<slug>/*.md` | What the agents read about the brand |
| Accounts | `accounts`, one per brand, platform and mode | Created when connected or when the scheduler first books a slot |

## The profile, field by field

From the demo brand (`packages/db/src/seed.ts`):

| Field | Demo value | What uses it |
| --- | --- | --- |
| `niche` | "Daily tech and AI news" | Every agent prompt |
| `audience` | "Developers and tech-curious professionals in India, 18 to 35" | Every agent prompt |
| `tone` | "Clear, quick and a little dry…" | Writer, packager, reviewer |
| `timezone` | `Asia/Kolkata` | Research day, posting slots, dashboard times, report week |
| `voice` | `{ provider: "fake", voiceId: "demo-en", toneNotes: … }` | `voiceId` is passed to the voice. `provider` is ignored: the voice comes from the `VOICE_PROVIDER` environment variable. |
| `designTokens` | `demo` | Name of the token file |
| `postingSlots` | YouTube every day 18:30, Instagram every day 21:00 | The scheduler. `days` 0 is Sunday; `time` is `HH:MM` in the brand's timezone. At least one slot. |
| `bannedTopics` | party politics and elections, celebrity gossip, crypto price predictions, medical or financial advice, unverified leaks about named people | The editor-in-chief rejects these in code |
| `sources` | see below | The scout |
| `pronunciation` | `AI → "A I"`, `GPT → "G P T"`, `nginx → "engine x"`, `Kubernetes → "koo-ber-net-eez"`… | Applied to the speech text before voice |
| `dailyTopics` | `{ min: 3, max: 5 }` | The editor's daily approval cap; the scout shortlists `max × 2` |
| `dailyVideos` | `1` | Production places per scheduled day. The CLI rehearsal uses its own limit. |
| `dailyStartTime` | `07:00` | Local start of scheduled research |
| `dailyWatchBudget` | 20 by default | Maximum temporary analyses per local day |
| `collectors` | absent | Optional `video`, `x` and `linkedin` switches. Instagram reels stay disabled. |

### Sources

| Field | Demo value |
| --- | --- |
| `youtubeChannels` | 4 fixture channels (`UCfixtureTechDaily0000001` …). Replace with real channel ids before live research. |
| `youtubeChart` | `{ regionCode: "IN", videoCategoryId: "28" }` (Science and Technology, India) |
| `rssFeeds` | TechCrunch, The Verge |
| `subreddits` | `technology`, `artificial` |
| `hackerNews` | `true` |
| `instagramAccounts` | `fixture_tech_daily`, `fixture_ai_explained`. Read through Business Discovery only, never scraped. Remove before going live (see [going-live.md](going-live.md)). |

Optional source fields include `queries`, `xAccountIds`, `xListIds`, `linkedinCompanies`, `linkedinFeeds`, `googleNewsTopics`, `googleTrendsRegion`, `instagramHashtags`, `watchMediaIds` and `pagesPerQuery`. Only list owned clips cleared for analysis.

## Styles

A style is a format: `format` (`short` or `long`), `aspects`, `lengthSec`, `beats` (name, purpose, share of runtime), `pacing`, `captionStyle` (`word_by_word` or `phrase_block`), `components` (the only components the scene planner may use, at least 3 of the 44), `titlePattern`, `notes`. The demo has:

- `news-in-24-hours`: short, 45 to 75 s, hook, rundown, why it matters, sign-off; 9 components.
- `explainer-with-charts`: long, 90 to 150 s, hook, context, the numbers, what it means, sign-off; 12 components including bar and line charts.

The 44 component ids are in `packages/core/src/components.ts`. The analyst picks the style for each topic in its brief. The Styles screen previews each style with fictional figures.

A third format, `film`, belongs to the `documentary` style. Films use it by themselves, so no brand adopts it. See [films](films.md).

Five additional library styles have their own palette, typography and motion. They keep the brand name and handle. The demo seed links only the two formats above.

| Style slug | Use it for |
| --- | --- |
| `one-chart-proof` | Show the axes, build one chart and explain a surprising number |
| `policy-to-wallet` | Trace a rule change through a rupee example |
| `myth-vs-ledger` | Check a claim against a primary source |
| `minute-in-code` | Show a code change and its main limitation |
| `paper-trail` | Highlight the decisive words in a document |

## Adding a brand

```bash
pnpm studio brand list
```

Exit 0.

```text
demo  Tech in 24  en  approve_all  active
```

```bash
pnpm studio brand show demo
```

Exit 0.

```text
  "slug": "demo",
    "dailyStartTime": "07:00",
    "dailyVideos": 1
    "explainer-with-charts",
    "news-in-24-hours"
```


Choose a distinct niche, voice and look. Save this example as `brand.json`. It uses demo tokens for the exercise. For a new identity register a bundled token file in `packages/render/src/tokens.ts`. The example has one YouTube slot. Add Instagram slots before planning both destinations.

```json
{
  "slug": "field-notes",
  "name": "Field Notes",
  "language": "en",
  "styles": ["one-chart-proof", "paper-trail"],
  "profile": {
    "niche": "City transport data",
    "audience": "Commuters",
    "tone": "Direct and specific",
    "designTokens": "demo",
    "voice": { "provider": "fake", "voiceId": "demo-en" },
    "sources": { "hackerNews": true },
    "postingSlots": [{ "platform": "youtube", "days": [1, 3, 5], "time": "17:00" }]
  }
}
```

Only these five top-level keys are accepted. Use a unique slug other than `controller`. The command validates the profile and known style slugs, starts on `approve_all` and creates eight starter notes in `brain/<slug>/` without replacing existing notes. Edit the notes for the new audience. Brand creation writes there even in dry run. Connect each platform separately on Accounts.

```bash
pnpm studio brand add brand.json
```

Exit 0.

```text
field-notes added on approve_all
```

```bash
pnpm studio brand set field-notes --pause
```

Exit 0.

```text
field-notes paused
```

To resume with a different schedule, save just the entire `profile` object as `profile.json` with `dailyStartTime` set to `08:15`. The profile replaces the old one. Omitted fields take schema defaults where available. This command does not change the name, language, styles or autonomy.

```bash
pnpm studio brand set field-notes --resume --profile profile.json
```

Exit 0.

```text
field-notes resumed
```

```bash
pnpm studio brand show field-notes
```

Exit 0.

```text
  "slug": "field-notes",
  "autonomyMode": "approve_all",
    "dailyStartTime": "08:15",
  "paused": false,
    "one-chart-proof",
    "paper-trail"
```

Check the saved schedule, then reconcile Temporal as described in [operating](operating.md). Pausing stops new research and can hold posts. Check the inbox after resuming.

### Checking seed behavior

In a separate demo database I saved the existing profile with only `dailyStartTime` changed to `08:30` in `updated.json`. A later command read the change back after startup.

```bash
pnpm studio brand set demo --profile updated.json
```

Exit 0.

```text
demo updated
```

```bash
pnpm studio brand show demo
```

Exit 0.

```text
    "dailyStartTime": "08:30",
```

## Adding a style

Define a `StyleSpec`, seed its unique slug and link it through `brand_styles`. Document when to choose it in `how-we-make-videos.md`. See [adding a component](development.md#adding-a-remotion-component).
