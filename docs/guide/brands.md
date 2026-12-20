# Brands

A brand is one YouTube channel plus one Instagram account with its own niche, language, look, styles, posting slots and sources. Everything an agent knows about a brand comes from its row in `brands`, its styles, its design tokens and its folder in `brain/`.
There is no command or screen to add a brand. Today a brand is added in code (`packages/db/src/seed.ts`) or with SQL, as described below. Only the demo brand, Tech in 24, exists.

## What a brand is made of

| Part | Where | Notes |
| --- | --- | --- |
| Row | `brands`: `slug`, `name`, `language` (`en`, `hi`, `hinglish`), `autonomy_mode`, `profile` (jsonb), `paused` | `autonomy_mode` defaults to `approve_all` in the database |
| Profile | `brands.profile`, schema `BrandProfile` in `packages/core/src/brand.ts` | Parsed every time a brand is read. **One bad profile breaks every command and the dashboard**, because listing brands fails. Validate before you write. |
| Styles | `styles` (one row per format, `spec` jsonb, schema `StyleSpec`) linked through `brand_styles` | Styles are shared; a brand adopts some |
| Design tokens | `packages/render/tokens/<name>.json`, registered in `packages/render/src/tokens.ts` | Colours, fonts, radius, motion, caption look, handle |
| Notes | `brain/<slug>/*.md` | What the agents read about the brand |
| Accounts | `accounts`, one per brand per platform | Created when connected or when the scheduler first books a slot |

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
| `dailyVideos` | `1` | **Nothing reads it.** |

### Sources

| Field | Demo value |
| --- | --- |
| `youtubeChannels` | 4 fixture channels (`UCfixtureTechDaily0000001` …). Replace with real channel ids before live research. |
| `youtubeChart` | `{ regionCode: "IN", videoCategoryId: "28" }` (Science and Technology, India) |
| `rssFeeds` | TechCrunch, The Verge |
| `subreddits` | `technology`, `artificial` |
| `hackerNews` | `true` |
| `instagramAccounts` | `fixture_tech_daily`, `fixture_ai_explained`. Read through Business Discovery only, never scraped. Remove before going live (see [going-live.md](going-live.md#what-is-blocking-today-before-any-setup)). |

## Styles

A style is a format: `format` (`short` or `long`), `aspects`, `lengthSec`, `beats` (name, purpose, share of runtime), `pacing`, `captionStyle` (`word_by_word` or `phrase_block`), `components` (the only components the scene planner may use, at least 3 of the 15), `titlePattern`, `notes`. The demo has:

- `news-in-24-hours`: short, 45 to 75 s, hook, rundown, why it matters, sign-off; 9 components.
- `explainer-with-charts`: long, 90 to 150 s, hook, context, the numbers, what it means, sign-off; 12 components including bar and line charts.

The 15 component ids are in `packages/core/src/components.ts`. The analyst picks the style for each topic in its brief. The Styles screen previews each style with fictional figures.

## Adding a brand

Do all of this with nothing else running against the database.

1. **Decide** niche, language, look and slots. The brief requires each brand to differ in niche, styles and look.
2. **Design tokens.** Copy `packages/render/tokens/demo.json` to `packages/render/tokens/<name>.json`, change colours, fonts (only fonts bundled in `packages/render/public/fonts`; `Noto Sans Devanagari` covers Hindi) and `handle`. Register it in `TOKEN_FILES` in `packages/render/src/tokens.ts`. `packages/render/tokens/sample-hindi.json` is an example of a second look. Run `pnpm check`; the font and token tests cover every registered file.
3. **Notes.** Create `brain/<slug>/` with the same notes as `brain/demo/`: `index`, `context`, `niche`, `competitors`, `how-we-make-videos`, `topics-covered`, `lessons`, `tasks`. Agents read them by name (`ROLE_NOTES` in `packages/agents/src/brain/brain.ts`): for example the editor-in-chief reads `context`, `niche`, `competitors`, `how-we-make-videos`, `topics-covered` and `lessons`; the reviewer reads `context` and `niche`. A missing note is simply not read. Link notes with `[[note]]` or `[[controller/rules]]`. Only top-level files are loaded; `dry_run/` and `reports/` are not.
4. **The brand row.** The simplest durable way is a second seed function beside `seedDemo` in `packages/db/src/seed.ts`, built with `BrandProfile.parse(...)` so a bad profile fails at once, called from wherever `seedDemo` is called (`packages/workflows/src/runtime.ts`, `apps/dashboard/src/runtime.ts`, `packages/db/src/bin/migrate.ts`). Use fixed ids. Note that `seedDemo` overwrites the demo brand's profile, name and language on every start, so edits to the demo brand made with SQL are lost at the next command; edit `seed.ts` instead. Its autonomy mode is kept.
   With SQL instead (not overwritten, but not validated):
   ```sql
   INSERT INTO brands (slug, name, language, profile)
   VALUES ('<slug>', '<Name>', 'hinglish', '<profile json>'::jsonb);
   INSERT INTO brand_styles (brand_id, style_id)
   SELECT b.id, s.id FROM brands b, styles s
   WHERE b.slug = '<slug>' AND s.slug IN ('news-in-24-hours');
   ```
   See [data.md](data.md#inspecting) for how to run SQL against the embedded database.
5. **Check.** `pnpm studio research --brand <slug>` should print its sources and topics. The dashboard should list it in the brand filter.
6. **Accounts.** Connect its own YouTube channel and Instagram account on the Accounts screen. A channel already attached to another brand is refused.
7. **Autonomy.** It starts on `approve_all`. Loosen it only after we have watched enough of its videos: `pnpm studio autonomy --brand <slug> --mode approve_flagged`.

Untested: no second brand, no Hindi or Hinglish brand, and no Hindi script has ever gone through production on this revision. The Hindi and Hinglish paths (Devanagari fonts, numbers in words with lakh and crore) are covered by unit and render tests only.

## Adding a style

1. Write a `StyleSpec` and insert it into `styles` (or add it to the `styles` list in `seed.ts`), with a unique `slug`.
2. Link it to the brand in `brand_styles`.
3. Mention it in the brand's `brain/<slug>/how-we-make-videos.md` so the analyst knows when to pick it.
4. If it needs a component that does not exist, see [development.md](development.md#adding-a-remotion-component).

## Pausing a brand

`brands.paused = true` stops research for that brand and holds its publications with reason `brand`. There is no command or button for it: `UPDATE brands SET paused = true WHERE slug = '<slug>';`. The Controller shows "Brand paused" next to its name.
