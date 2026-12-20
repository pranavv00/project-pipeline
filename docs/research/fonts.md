# Font Research for Studio Videos

**Date verified:** 2026-12-21  
**Scope:** Studio short-form and landscape video renders in Remotion (`1080×1920` 9:16 and `1920×1080` 16:9) covering English, Hindi (Devanagari), and Hinglish, with headlines, kinetic captions, numbers, charts, and code.

> **Verification note:** Licences, repositories, scripts, weights, and variable-font status were checked on GitHub, Google Fonts, and Fontsource on **2026-12-21**. No packages were downloaded or installed into this repo. File sizes for candidate families are **Fontsource static WOFF2 estimates** (for the `latin` + `latin-ext`, or `latin` + `latin-ext` + `devanagari`, subsets copied by [sync-fonts.ts](../../packages/render/scripts/sync-fonts.ts)) and must be measured with `ls -lh` + `fontkit` after adding `@fontsource/*`. Similarly, OpenType `tnum` tables and exact `₹` (`U+20B9`) glyph presence on candidates should be confirmed with `fontkit` once installed; where upstream issues or metadata are known, they are flagged explicitly.

---

## 1. What Is Bundled Today (and Its Weaknesses for Video)

### Inventory

Studio bundles **7 families (~1.00 MB total WOFF2)** via `@fontsource/*`, copied into `packages/render/public/fonts/` and indexed in [manifest.generated.json](../../packages/render/src/fonts/manifest.generated.json) by [sync-fonts.ts](../../packages/render/scripts/sync-fonts.ts). Source list: [families.ts](../../packages/render/src/fonts/families.ts).

| Family | Weights bundled | Subsets (files) | Total WOFF2 | `₹` (`U+20B9`) | Devanagari (`U+0915` / `०`) | Default digit widths (from manifest) |
| --- | --- | --- | ---: | :---: | :---: | --- |
| **Bricolage Grotesque** | `800` | `latin`, `latin-ext` (2) | 31.6 KB | Yes (`0.575 em`) | No | Proportional (`1`: `0.36`, `0`: `0.67`) |
| **Inter** | `400`, `700` | `latin`, `latin-ext` (4) | 116.5 KB | Yes (`0.542`/`0.571 em`) | No | Proportional (`1`: `0.407`/`0.431`, `4`: `0.646`/`0.676`) |
| **IBM Plex Mono** | `500` | `latin`, `latin-ext` (2) | 27.6 KB | Yes (`0.600 em`) | No | Fixed / tabular (`0.600 em`) |
| **Noto Sans Devanagari** | `400`, `700`, `800` | `latin`, `latin-ext`, `devanagari` (9) | 200.7 KB | Yes (`0.551`–`0.578 em`) | Yes / Yes | Fixed / tabular (`0.551`, `0.567`, `0.572 em`) |
| **Anek Devanagari** | `400`, `700`, `800` | `latin`, `latin-ext`, `devanagari` (9) | 325.2 KB | Yes (`0.509`–`0.526 em`) | Yes / Yes | Proportional (`1`: `0.336`–`0.379`, `0`: `0.566`–`0.625`) |
| **Mukta** | `400`, `700` | `latin`, `latin-ext`, `devanagari` (6) | 270.1 KB | Yes (`0.505`–`0.510 em`) | Yes / Yes | Proportional (`1`: `0.364`/`0.409`, `0`: `0.575`/`0.590`) |
| **JetBrains Mono** | `500` | `latin`, `latin-ext` (2) | 28.7 KB | **Missing** | No | Fixed / tabular (`0.600 em`) |

**Brand assignments today:**
- **Tech in 24** ([demo.json](../../packages/render/tokens/demo.json)): display `Bricolage Grotesque`, body `Inter`, mono `IBM Plex Mono`, devanagari `Noto Sans Devanagari`.
- **Aaj Ki Baat** ([sample-hindi.json](../../packages/render/tokens/sample-hindi.json)): display `Anek Devanagari`, body `Mukta`, mono `JetBrains Mono`, devanagari `Anek Devanagari`.

### Weaknesses for Video

1. **`JetBrains Mono` is missing the rupee sign (`₹`, `U+20B9`).**
   - In [manifest.generated.json](../../packages/render/src/fonts/manifest.generated.json), `jetbrains-mono` w500 has `advances` for `8363, 8364, 8366, 8381, 8383` (`₫`, `€`, `₮`, `₽`, `₿`) and **skips `8377` (`₹`)**.
   - [fonts-tokens.test.ts](../../packages/render/test/fonts-tokens.test.ts#L43-L54) only tests `display` and `body` for `₹` — it does **not** test `mono`. So `sample-hindi` ("Aaj Ki Baat") passes CI while `₹` in `bar_chart`, `line_chart`, `timeline`, or `code_block` falls back to `Anek Devanagari`.

2. **Sparse weights force silent weight snapping.**
   - [caption-layer.tsx](../../packages/render/src/remotion/caption-layer.tsx#L30-L35) requests `weight: 800` for **both** `word_by_word` (`display`) and `phrase_block` (`body`).
   - `Inter` and `Mukta` only bundle `[400, 700]`, so `nearestWeight()` in [text.ts](../../packages/render/src/layout/text.ts#L50-L55) silently downgrades `phrase_block` captions from `800` to `700`.
   - `Bricolage Grotesque` only bundles `[800]`. `IBM Plex Mono` and `JetBrains Mono` only bundle `[500]` (no `400` or `700` for code comments vs keywords or bold chart callouts).
   - Components also hardcode weights (`400`, `500`, `700`, `800`) rather than reading brand weight tokens — e.g., `500` in [bar-chart.tsx](../../packages/render/src/remotion/components/bar-chart.tsx#L51) and [line-chart.tsx](../../packages/render/src/remotion/components/line-chart.tsx#L66), and `800` in [headline-card.tsx](../../packages/render/src/remotion/components/headline-card.tsx#L37) and [stat-callout.tsx](../../packages/render/src/remotion/components/stat-callout.tsx#L23).

3. **Whole-run font switching degrades Hinglish.**
   - `chooseFont()` in [text.ts](../../packages/render/src/layout/text.ts#L40-L47) switches the **entire** text run to `fonts.devanagari` whenever a single Devanagari code point appears (`hasDevanagari(text)`).
   - For a Hinglish headline like `"₹1,240 Cr का नया AI चिप"` on **Tech in 24**, the Latin words, digits, and `₹` stop using `Bricolage Grotesque` / `Inter` and render in `Noto Sans Devanagari` instead — jarring visual shift between English-only scenes and Hinglish scenes.
   - Separately, [caption-layer.tsx](../../packages/render/src/remotion/caption-layer.tsx#L96), [kinetic-captions.tsx](../../packages/render/src/remotion/components/kinetic-captions.tsx#L61), and [comparison.tsx](../../packages/render/src/remotion/components/comparison.tsx#L174) emit `fontFamily: "${family}"` **without** the `fallback` face (unlike [ui.tsx](../../packages/render/src/remotion/ui.tsx#L63-L65) and [thumbnail/index.tsx](../../packages/render/src/remotion/thumbnail/index.tsx#L27)).

4. **Digit shapes and `tabular-nums` measurement mismatch.**
   - [stat-callout.tsx](../../packages/render/src/remotion/components/stat-callout.tsx#L28) runs a `countUp()` animation with `tabular: true` in `role: "display"`, weight `800`.
   - `Bricolage Grotesque` w800 has strongly proportional default digits (`1` = `0.360 em` vs `0` = `0.670 em`, nearly a 2:1 ratio). `Anek Devanagari` w800 (`0.379` vs `0.625`) and `Mukta` w700 (`0.409` vs `0.590`) are also proportional by default. Even when CSS `font-variant-numeric: tabular-nums` activates OpenType `tnum`, `measure()` in [text.ts](../../packages/render/src/layout/text.ts#L62-L72) always sums **default** cmap advance widths, not shaped `tnum` widths — risking slight jitter or width drift during animated counters.
   - `Noto Sans Devanagari` is the one non-mono bundled face whose **default** digits are already tabular (`0.551` / `0.567` / `0.572 em`).

5. **Devanagari quality & personality limits.**
   - `Noto Sans Devanagari` is technically reliable and compact (200.7 KB for 3 weights), but neutral/utilitarian — it reads like Android system UI, not a distinctive newsroom or creator brand.
   - `Anek Devanagari` (325.2 KB) has personality and matching Latin, and `Mukta` (270.1 KB) is a warm humanist workhorse, so **Aaj Ki Baat** is stronger on Devanagari harmony than **Tech in 24**. However, `Mukta` lacks weight `800` for bold kinetic/phrase captions, and `Anek Devanagari` is the heaviest bundle in the repo.
   - `Bricolage Grotesque` (`fallback=1.001 em`, wide expressive glyphs) is great for short punchy English hooks, but tight vertical video headlines can feel loose or force downsizing when paired with its quirky counters at `800` in uppercase.

6. **Phone caption & small-text legibility.**
   - [caption-layer.tsx](../../packages/render/src/remotion/caption-layer.tsx#L28-L35) uses `size = 68/58` (`word_by_word`) and `50/46` (`phrase_block`), which is strong on a phone **when unshrunk**, **but** allows shrinking down to `minSize: 30` — too small for dense Devanagari conjuncts on a `1080×1920` Reel viewed on a ~390 pt phone screen.
   - [line-chart.tsx](../../packages/render/src/remotion/components/line-chart.tsx#L12) sets `AXIS_MIN = 18` and [code-block.tsx](../../packages/render/src/remotion/components/code-block.tsx#L128) allows shrinking down to `16 px` — unreadable on mobile video.
   - `leadingFor()` in [text.ts](../../packages/render/src/layout/text.ts#L148-L150) properly forces Devanagari line height to `>= 1.45` and `letterSpacing = 0`, which is a good safeguard, though `1.45` can still be tight for ultra-bold Devanagari with stacked *reph* + *bindu* or *rakar* + *u-matra*.

7. **Bundle weight & lack of brand variety.**
   - Only **two** display faces (`Bricolage Grotesque`, `Anek Devanagari`), **two** body/caption faces (`Inter`, `Mukta`), and **two** monos (`IBM Plex Mono`, `JetBrains Mono`) exist. There are **no** condensed display faces, **no** serifs, and **no** playful rounded faces.

---

## 2. Twenty Candidate Families (SIL OFL 1.1 Only)

All 20 candidates below are **free to bundle and use commercially** under the **SIL Open Font License 1.1**. *(Note on Apache 2.0: older ChromeOS/Google Fonts like Arimo, Tinos, Caladea, Roboto, and Roboto Mono historically shipped under Apache 2.0, but upstream `google/fonts` and `googlefonts/*` migrated them to SIL OFL 1.1.)* None of these 20 overlap the 7 already bundled.

**Priority rule applied:** 13 of 20 are **matched Latin + Devanagari** families; 5 are Latin-only display/editorial/workhorse faces; 2 are monospace/code/numbers faces.

### A. Matched Latin + Devanagari Families (13)

| # | Family | Role | Licence (checked 2026-12-21) | Scripts | Weights | Variable | Tabular figs (`tnum`) | `₹` (`U+20B9`) | Source repo | Est. ship size (WOFF2)* |
| ---: | --- | --- | --- | --- | --- | :---: | :---: | :---: | --- | --- |
| 1 | **Poppins** | Display / Captions | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/poppins/OFL.txt) | Both (Latin + Deva) | 100–900 (9 static) | No (static on GF) | **No / proportional default** ([issue #23](https://github.com/itfoundry/Poppins/issues/23), [#40](https://github.com/itfoundry/Poppins/issues/40)) | Yes | [itfoundry/Poppins](https://github.com/itfoundry/Poppins) | ~180–240 KB (400, 700, 800; 3 subsets) |
| 2 | **Baloo 2** | Playful Display | [SIL OFL 1.1](https://github.com/EkType/Baloo2/blob/master/OFL.txt) | Both (Latin + Deva) | 400–800 (5 static) | Yes (`wght` 400–800) | Yes (`tnum` feature reported; verify) | Yes | [EkType/Baloo2](https://github.com/EkType/Baloo2) | ~260–330 KB (400, 700, 800 static) |
| 3 | **Khand** | Newsroom / Condensed Display | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/khand/OFL.txt) | Both (Latin + Deva) | 300–700 (5 static) | No (static on GF) | Verify with `fontkit` | Yes | [itfoundry/khand](https://github.com/itfoundry/khand) | ~120–170 KB (500, 700; 3 subsets) |
| 4 | **Teko** | Hero Stats / Tall Condensed | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/teko/OFL.txt) | Both (Latin + Deva) | 300–700 (5 static) | Yes (`wght` 300–700) | Verify with `fontkit` | Yes | [itfoundry/teko](https://github.com/itfoundry/teko) | ~140–210 KB (500, 700 static) |
| 5 | **Hind** | Workhorse Captions / UI | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/hind/OFL.txt) | Both (Latin + Deva) | 300–700 (5 static) | No (static on GF) | Verify with `fontkit` | Yes | [itfoundry/hind](https://github.com/itfoundry/hind) | ~160–220 KB (400, 600, 700; 3 subsets) |
| 6 | **Rajdhani** | Tech / Finance Condensed | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/rajdhani/OFL.txt) | Both (Latin + Deva) | 300–700 (5 static) | No (static on GF) | Verify with `fontkit` | Yes | [itfoundry/rajdhani](https://github.com/itfoundry/rajdhani) | ~120–180 KB (500, 700; 3 subsets) |
| 7 | **IBM Plex Sans Devanagari** | Workhorse Deva (pairs w/ Plex) | [SIL OFL 1.1](https://github.com/IBM/plex/blob/master/LICENSE.txt) | Both (Deva + Latin) | 100–700 (7 static) | No (static on Fontsource) | Yes (IBM Plex `tnum`; verify) | Yes | [IBM/plex](https://github.com/IBM/plex) | ~180–260 KB (400, 600, 700; 3 subsets) |
| 8 | **Rozha One** | Premium Didone Display | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/rozhaone/OFL.txt) | Both (Latin + Deva) | 400 only (1 static) | No | Verify with `fontkit` | Yes (verify glyph weight) | [itfoundry/rozhaone](https://github.com/itfoundry/rozhaone) | ~70–100 KB (400; 3 subsets) |
| 9 | **Eczar** | Editorial Display Serif | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/eczar/OFL.txt) | Both (Latin + Deva + Greek) | 400–800 (5 static) | Yes (`wght` 400–800) | Verify with `fontkit` | Yes | [rosettatype/eczar](https://github.com/rosettatype/eczar) | ~210–300 KB (400, 700, 800 static) |
| 10 | **Tiro Devanagari Hindi** | Literary / Newsroom Serif | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/tirodevanagarihindi/OFL.txt) | Both (Deva + Latin w/ diacritics) | 400 (+ italic) | No | Verify with `fontkit` | Yes | [TiroTypeworks/Indigo](https://github.com/TiroTypeworks/Indigo) | ~90–140 KB (400 only; 3 subsets) |
| 11 | **Noto Serif Devanagari** | Editorial Serif | [SIL OFL 1.1](https://github.com/notofonts/devanagari/blob/main/OFL.txt) | Both (Deva + Basic Latin) | 100–900 (9 static) | Yes (`wght`, `wdth`) | Verify with `fontkit` | Yes | [notofonts/devanagari](https://github.com/notofonts/devanagari) | ~220–320 KB (400, 700, 800 static) |
| 12 | **Karma** | Readable Serif Body | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/karma/OFL.txt) | Both (Latin + Deva) | 300–700 (5 static) | No | Verify with `fontkit` | Yes | [itfoundry/karma](https://github.com/itfoundry/karma) | ~150–210 KB (400, 600, 700; 3 subsets) |
| 13 | **Yantramanav** | Neutral Workhorse Captions | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/yantramanav/OFL.txt) | Both (Latin + Deva) | 100, 300, 400, 500, 700, 900 | No | Verify with `fontkit` | Yes | [itfoundry/yantramanav](https://github.com/itfoundry/yantramanav) | ~150–220 KB (400, 700, 900; 3 subsets) |

### B. Latin-Only Display & Workhorse Families (5)

| # | Family | Role | Licence (checked 2026-12-21) | Scripts | Weights | Variable | Tabular figs (`tnum`) | `₹` (`U+20B9`) | Source repo | Est. ship size (WOFF2)* |
| ---: | --- | --- | --- | --- | --- | :---: | :---: | :---: | --- | --- |
| 14 | **IBM Plex Sans** | Workhorse / Finance / Tech | [SIL OFL 1.1](https://github.com/IBM/plex/blob/master/LICENSE.txt) | Latin (+ext, Cyrillic, Greek) | 100–700 (static + italic) | Yes (upstream) | Yes (`tnum`) | Yes | [IBM/plex](https://github.com/IBM/plex) | ~100–150 KB (400, 700; `latin`+`latin-ext`) |
| 15 | **Space Grotesk** | Developer / Tech Display | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/spacegrotesk/OFL.txt) | Latin (+ext, Vietnamese) | 300–700 (5 static) | Yes (`wght` 300–700) | Yes (`tnum`) | Yes | [floriankarsten/space-grotesk](https://github.com/floriankarsten/space-grotesk) | ~60–90 KB (500, 700; `latin`+`latin-ext`) |
| 16 | **Plus Jakarta Sans** | Explainer / Startup Sans | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/plusjakartasans/OFL.txt) | Latin (+ext, Vietnamese) | 200–800 (7 static + italic) | Yes (`wght` 200–800) | Yes (`tnum`) | Yes | [tokotype/PlusJakartaSans](https://github.com/tokotype/PlusJakartaSans) | ~90–130 KB (400, 700, 800; `latin`+`latin-ext`) |
| 17 | **Newsreader** | Editorial / Newsroom Serif | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/newsreader/OFL.txt) | Latin (+ext, Vietnamese) | 200–800 (static + italic) | Yes (`wght`, `opsz`) | Yes (`tnum`) | Yes (verify in `latin-ext`) | [productiontype/Newsreader](https://github.com/productiontype/Newsreader) | ~100–150 KB (400, 700; `latin`+`latin-ext`) |
| 18 | **Fraunces** | Premium / Expressive Serif | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/fraunces/OFL.txt) | Latin (+ext, Vietnamese) | 100–900 (static + italic) | Yes (`wght`, `opsz`, `SOFT`, `WONK`) | Yes (`tnum`) | Yes (verify in `latin-ext`) | [undercasetype/Fraunces](https://github.com/undercasetype/Fraunces) | ~100–150 KB (400, 700, 800; `latin`+`latin-ext`) |

### C. Code & Numbers / Monospace Families (2)

| # | Family | Role | Licence (checked 2026-12-21) | Scripts | Weights | Variable | Tabular figs (`tnum`) | `₹` (`U+20B9`) | Source repo | Est. ship size (WOFF2)* |
| ---: | --- | --- | --- | --- | --- | :---: | :---: | :---: | --- | --- |
| 19 | **Fira Code** | Code (ligatures) & Numbers | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/firacode/OFL.txt) | Latin (+ext, Cyrillic, Greek) | 300–700 (static; 450 Retina upstream) | Yes (`wght` 300–700) | Fixed monospace (`0.6 em` typical) | Yes (verify in Fontsource `latin-ext`!) | [tonsky/FiraCode](https://github.com/tonsky/FiraCode) | ~90–140 KB (400, 500, 700; `latin`+`latin-ext`) |
| 20 | **Roboto Mono** | Numbers / Charts / Code | [SIL OFL 1.1](https://github.com/google/fonts/blob/main/ofl/robotomono/OFL.txt) | Latin (+ext, Cyrillic, Greek) | 100–700 (static + italic) | Yes (`wght` 100–700) | Fixed monospace | Yes (verify older builds; see note) | [googlefonts/RobotoMono](https://github.com/googlefonts/RobotoMono) | ~50–80 KB (400, 500, 700; `latin`+`latin-ext`) |

*\*File sizes reflect static `@fontsource/*` WOFF2 bundles for the listed weights across Studio's `SUBSETS` (`latin`, `latin-ext`, and `devanagari` where present). For reference, bundled `@fontsource/inter` (400+700, `latin`+`latin-ext`) is **116.5 KB**, `@fontsource/noto-sans-devanagari` (400+700+800, 3 subsets) is **200.7 KB**, and `@fontsource/anek-devanagari` (400+700+800, 3 subsets) is **325.2 KB**. `sync-fonts.ts` currently does **not** support `@fontsource-variable/*` packages.*

**Candidate caveats worth flagging before shipping:**
- **Poppins** is beloved for Hindi/English Reels, **but** its figures are proportional (no `tnum`), and it has no variable font on Google Fonts. Use `IBM Plex Mono` / `Roboto Mono` for chart values and animated counters.
- **Khand**, **Teko**, **Rajdhani**, and **Hind** stop at weight **700** (no `800`/`900`). In Studio's components that request `800`, `nearestWeight()` snaps to `700` — which is fine (and often *cleaner* for Devanagari conjuncts than `800`/`900`).
- **Rozha One** and **Tiro Devanagari Hindi** only have weight **400** (single display / editorial weight). `Rozha One` hairlines disappear below ~48 px on compressed video — keep it strictly for large headlines/thumbnails.
- **Roboto Mono** had historical missing-`₹` bugs in older builds (e.g., `react-pdf` reports). Always verify `0x20B9` in `manifest.generated.json` right after `fonts:sync`, exactly as we caught on `JetBrains Mono`.
- **Fira Code** includes programming ligatures (`=>`, `===`, `!=`, `->`), which look great in `code_block`, **but** verify `latin-ext` carries `₹` and test how Remotion renders `calt` ligatures without breaking `measure()` (which sums individual code-point widths!).

---

## 3. Notable Rejections (Restricted, Personal-Use, or Unclear Licences)

| Family / Catalog | Licence status | Reason rejected |
| --- | --- | --- |
| **Clash Display, Satoshi, General Sans, Cabinet Grotesk, Switzer** (Fontshare closed-source catalog) | **ITF Free Font License (FFL)** | Free for commercial *design* output, **but prohibits public redistribution, mirroring, modifying, and bundling raw font files** in repos/software packages. *(Note: Fontshare also hosts open-source OFL fonts — only reject the FFL-licensed ones.)* |
| **Kohinoor Devanagari** (ITF / Monotype / Adobe Fonts) | Commercial / proprietary | Widely considered the gold-standard Latin+Devanagari pair, **but** requires paid OEM/embedding licences; cannot be bundled into this repo. |
| **Nirmala UI, Mangal, Aparajita, Kokila** (Microsoft) | Windows system font EULA | Cannot extract or bundle Microsoft system `.ttf` files into renders or repositories. |
| **SF Pro, SF Mono** (Apple) | Apple Design Resources EULA | Restricted to Apple-platform UI mockups/apps; **cannot** be bundled into Remotion, web, or cross-platform software. |
| **Product Sans** (Google) | Proprietary brand asset | Reserved exclusively for Google branding. *(Note: **Google Sans** moved to SIL OFL 1.1 on Google Fonts, unlike Product Sans.)* |
| **Helvetica, Gotham, Proxima Nova, Gilroy, Circular, Futura** | Commercial / proprietary | Paid licences required; redistribution/bundling prohibited. |
| **Bebas Neue Pro** | Commercial | Distinct from the OFL `Bebas Neue` — only the original single-weight `Bebas Neue` is OFL. |
| **Kruti Dev, DevLys, Walkman-Chanakya** | Legacy freeware / unclear ownership | **Non-Unicode (ASCII-remapped)** — breaks modern shaping, search, TTS, and Unicode tests (`U+0900–U+097F`). Licensing provenance for repackaged "Hindi font packs" is murky. |
| **Akruti (AkrutiDev)** | Proprietary / commercial | Part of the commercial Akruti suite; requires licensed purchase. |

---

## 4. Six Distinct Brand Pairings

Every pairing uses a **unique headline face**, specifies **headline**, **caption**, **number/code**, and **Devanagari/Hinglish fallback**, and respects Studio's `DesignTokens` shape (`display`, `body`, `mono`, `devanagari`).

| Brand feel | Headline (`display`) | Caption (`body`) | Number / Code (`mono`) | Devanagari (`devanagari`) | Visual character |
| --- | --- | --- | --- | --- | --- |
| **Newsroom** | **Khand** (`700`) | **Hind** (`400`, `700`) | **IBM Plex Mono** (`500`)* | **Hind** (or **Khand** for headlines) | Tight, high-urgency newspaper/broadcast condensed punch. Fits dense Hindi headlines inside narrow 9:16 margins. |
| **Explainer** | **Poppins** (`700`, `800`) | **Yantramanav** (`400`, `700`) | **Roboto Mono** (`500`) | **Poppins** / **Yantramanav** | Friendly, crisp geometric clarity — built for visual storytelling, diagrams, and Hinglish educational hooks. |
| **Finance** | **Teko** (`600`, `700`) | **IBM Plex Sans** (`400`, `700`) | **IBM Plex Mono** (`500`)* | **IBM Plex Sans Devanagari** | Authoritative market-ticker density: tall squared stats + corporate-grade tabular figures and `₹` harmony. |
| **Playful** | **Baloo 2** (`700`, `800`) | **Mukta*** (`400`, `700`) | **Roboto Mono** (`500`) | **Baloo 2** / **Mukta*** | Warm, bouncy, rounded energy for pop culture, lifestyle, creator commentary, and comedy shorts. |
| **Premium** | **Rozha One** (`400`) | **Karma** (`400`, `600`) | **IBM Plex Mono** (`500`)* | **Karma** (headlines: **Rozha One**) | High-contrast Didone luxury & editorial poise; dramatic thumbnails and calm, literary captions. |
| **Developer** | **Space Grotesk** (`700`) | **Inter*** (`400`, `700`) | **Fira Code** (`500`) | **IBM Plex Sans Devanagari** | Crisp technical neo-grotesque with distinct geometric inktraps, clean UI captions, and ligatured code blocks. |

*\*Already bundled in `packages/render/public/fonts/`.*

### Which Fits **"Tech in 24"**?

In [demo.json](../../packages/render/tokens/demo.json) and [BRIEF.md](../BRIEF.md), **Tech in 24** is a daily tech news channel (`@techin24`) with dark `#0B0E14` ground, acid-lime `#C8F135` accent, `uppercase: true`, `maxWordsPerLine: 3`, and two styles: **"News in 24 hours"** and **"Explainer with charts"**.

- **Best fit: Developer** (tuned with Newsroom discipline for headlines).
  - **Why:** Acid lime on near-black is explicitly a developer/modern-tech palette, and half of its output is chart-heavy explainers plus code/product news. **Space Grotesk** (`700`) is tighter, sharper, and more instantly recognizable as *tech news* than `Bricolage Grotesque` (`800`, whose quirky wide glyphs cost horizontal space in `9:16` uppercase captions).
  - **Keep `IBM Plex Mono`** (over `Fira Code` for now) until `Fira Code`'s `₹` glyph and ligature width measurement in `code_block` are verified — `IBM Plex Mono` already ships verified `₹` (`0.600 em`) and clean tabular numerals for bar/line charts.
  - **Upgrade Devanagari:** Swap `Noto Sans Devanagari` out for **IBM Plex Sans Devanagari** so Hinglish words, `₹`, and charts feel closer to `Inter` + `IBM Plex Mono` instead of defaulting to system-UI Android styling. *(If "Tech in 24" later pivots to primarily Hindi fast-news, **Newsroom** with **Khand** + **Hind** is the stronger alternative.)*

---

## 5. Devanagari on Video: Rules, Pitfalls, and Testing

### Conjuncts & Matras That Break at Heavy Weights or Tight Line Height

1. **Above-shirorekha stacking collisions** (clipped or merged at `lineHeight < 1.35` or heavy weights):
   - *Reph* (`र्`) + *bindu*/*anusvara* (`ं`) + top vowel matras (`े`, `ै`, `ी`, `ो`, `ौ`): e.g. **`संपूर्ण`**, **`अर्थव्यवस्था`**, **`निर्णय`**, **`प्रदर्शन`**, **`अंतर्राष्ट्रीय`**, **`ऊँची`**, **`चाँद`**.
2. **Below-baseline stacking collisions** (cut off by tight boxes or colliding with the next line's *shirorekha*):
   - *Rakar* (`्र`) + subscript vowel matras (`ु`, `ू`, `ृ`): e.g. **`राष्ट्रीय`**, **`उत्कृष्ट`**, **`दृष्टिकोण`**, **`स्वतंत्रता`**, **`प्रकृति`**, **`श्रृंखला`**.
3. **Dense conjuncts and nukta marks** (counters plug shut at `800`/`900`, or synthetic bold destroys the *shirorekha*):
   - **`क्ष`**, **`त्र`**, **`ज्ञ`**, **`श्र`**, **`द्ध`**, **`ट्ट`**, **`द्व`**, **`क्त`**, **`स्त`**, **`हृ`**, **`ख़`**, **`ज़`**, **`फ़`**, **`ड़`**: e.g. **`विश्लेषण`**, **`क्षमता`**, **`सिद्धांत`**, **`ख़बर`**, **`फ़ायदा`**, **`ज़्यादा`**, **`बड़ा`**.
4. **Never use synthetic/faux bold or positive letter-spacing:**
   - Faux bold thickens the *shirorekha* into the glyphs below and wipes out word shapes. Only ship native bold weights (`700`/`800`).
   - Positive letter-spacing splits the continuous *shirorekha* between syllables — [text.ts](../../packages/render/src/layout/text.ts#L158) already clamps `letterSpacing = devanagari ? 0 : ...`.
5. **Line height:**
   - Use **15–20% more leading** than Latin (`1.45`–`1.55` for Devanagari). [text.ts](../../packages/render/src/layout/text.ts#L148-L150) already enforces `Math.max(spec.lineHeight, 1.45)`. Consider bumping the floor to **`1.5`** specifically for `weight >= 700` multi-line captions/headlines.
6. **Never break mid-*akshara*:**
   - `wrap()` in [text.ts](../../packages/render/src/layout/text.ts#L78-L108) splits on spaces first, which is good, **but** its over-long-word fallback iterates JavaScript `for (const ch of word)` — which splits Unicode **code points**, separating base consonants from combining *matras* and *halant*! Use `Intl.Segmenter("hi", { granularity: "grapheme" })` (or word-boundary enforcement) if a Devanagari word ever wraps mid-word.

### Minimum Font Size for Phone Legibility

At `1080×1920` (displayed ~360–430 pt wide on a phone, ~2.5–3× scale):

| Text role | 9:16 (`1080×1920`) recommended min / sweet spot | Current Studio code | Assessment |
| --- | --- | --- | --- |
| Burned-in captions (Latin) | `42 px` min / `56–68 px` sweet spot | `minSize: 30`, `size: 50/68` ([caption-layer.tsx](../../packages/render/src/remotion/caption-layer.tsx#L29-L35)) | Sweet spot OK; **raise `minSize` to `40–44`**. |
| Burned-in captions (Devanagari) | `44–48 px` min / `56–68 px` sweet spot | `minSize: 30` (same!) | **Too low** — matras/nuktas blur under H.264 compression at 30 px. |
| Kinetic captions | `56 px` min / `100–136 px` | `minSize: 56`, `size: 136` ([kinetic-captions.tsx](../../packages/render/src/remotion/components/kinetic-captions.tsx#L26-L27)) | Good. |
| Headline cards | `60 px` min / `100–128 px` | `minSize: 60`, `size: 128` ([headline-card.tsx](../../packages/render/src/remotion/components/headline-card.tsx#L38-L39)) | Good. |
| Chart axis labels / units | `28 px` min (avoid Devanagari `< 30 px`) | `AXIS_MIN = 18` ([line-chart.tsx](../../packages/render/src/remotion/components/line-chart.tsx#L12)) | **Too low** for phone viewing. |
| Code blocks | `24–26 px` min (keep snippets ≤ 36 chars wide) | `minSize = 16` ([code-block.tsx](../../packages/render/src/remotion/components/code-block.tsx#L128)) | **Too low** on mobile 9:16. |

### Mixing Latin and Devanagari in One Line (Hinglish)

- **Alignment anchor:** Latin aligns visually on **baseline + x-height**; Devanagari hangs from its top **shirorekha**. Unmatched pairs (e.g., `Bricolage Grotesque` + `Noto Sans Devanagari`) create jarring jumps in apparent size, stroke weight, and vertical centre.
- **Size matching:** When pairing *unmatched* Latin and Devanagari, Devanagari glyphs often look **8–12% smaller** than Latin capitals of the same `fontSize` — which is why matched dual-script families (e.g., `Poppins`, `Khand`, `Teko`, `Hind`, `IBM Plex Sans` + `IBM Plex Sans Devanagari`, `Baloo 2`, `Eczar`) are strongly preferred.
- **Studio architecture caveat:** Right now `chooseFont()` switches the **entire** line to `fonts.devanagari` whenever any Devanagari code point appears. That guarantees single-font harmony inside a Hinglish line, **but** discards the brand's `display`/`body` personality on English words and digits. To preserve mixed-script brand voice later, use matched dual-script families *or* split runs by script in `measure()`/`TextBlock` with a tuned `size-adjust` in `@font-face`.
- **Missing fallback bug:** Pass `fallback: fonts.devanagari` everywhere (`caption-layer.tsx`, `kinetic-captions.tsx`, `comparison.tsx`), matching `ui.tsx`.

### How to Test Devanagari Properly

1. **Automated character-map checks** (Node, `fontkit`):
   - Confirm full `U+0900–U+097F` coverage on `devanagari` (already in [fonts-tokens.test.ts](../../packages/render/test/fonts-tokens.test.ts#L36-L42)).
   - Extend the `₹` (`U+20B9`) test to **`mono`** and **`devanagari`**, not just `display` and `body`.
   - Record OpenType `tnum` presence and compare `0–9` advance widths in `manifest.generated.json`.
2. **Real HarfBuzz shaping renders** (never trust `measure()` alone!):
   - Render actual PNGs through Chromium via `pnpm --filter @studio/render stills` with a dedicated **Devanagari stress fixture** containing:
     - `"अर्थव्यवस्था में ₹1,24,500 करोड़ की वृद्धि — संपूर्ण विश्लेषण"`
     - `"राष्ट्रीय प्रौद्योगिकी संस्थान का उत्कृष्ट दृष्टिकोण: 2026"`
     - `"ज़्यादा ख़बरें, बड़ा फ़ायदा — AI से श्रृंखला तैयार"`
     - `"क्षत्रिय • ज्ञान • सिद्धांत • स्वतंत्रता • प्रदर्शन"`
     - Two-line captions at `weight: 700` and `weight: 800`, at both `size: 44 px` and `size: 68 px`, in `9:16`.
3. **Visual phone-scale check:**
   - Scale rendered `1080×1920` PNGs down to **390 px wide** (actual phone logical width) and inspect at 1× on an H.264-compressed test clip (`crf 23`), checking that:
     - *Reph* + *bindu* and *rakar* + *u-matra* do not touch the adjacent line or collapse into a blob.
     - *Shirorekha* stays crisp (not merged into closed counters).
     - `₹1,240 Cr` matches stroke weight and height next to Hindi words.
     - No `…` or tofu boxes appear.

---

## 6. How to Add a Font Family to This Repo

> **Do not run these steps for this research task.** This section documents the exact procedure for future implementation.

### Files That Change

1. **`packages/render/package.json`** — add the pinned static Fontsource package under `devDependencies`, matching existing entries (e.g. `"@fontsource/poppins": "<exact-version>"`).
   - *Limitation:* [sync-fonts.ts](../../packages/render/scripts/sync-fonts.ts#L46-L62) resolves `@fontsource/${family.slug}/package.json` and copies `${slug}-${subset}-${weight}-normal.woff2`. It does **not** support `@fontsource-variable/*` packages without updating the script.
2. **`pnpm-lock.yaml`** — updated automatically by `pnpm install`.
3. **`packages/render/src/fonts/families.ts`** — add `{ family: "<CSS Name>", slug: "<npm-slug>", weights: [...] }` to `FAMILIES`. (`FontFamily` type updates automatically.)
4. **Generated by `sync-fonts.ts`** (committed to the repo):
   - `packages/render/public/fonts/<slug>/LICENSE`
   - `packages/render/public/fonts/<slug>/<slug>-{latin,latin-ext,devanagari}-<weight>-normal.woff2` (whichever exist in `@fontsource/<slug>/unicode.json`)
   - `packages/render/src/fonts/manifest.generated.json`
   - *Note:* [packages/render/src/remotion/fonts.ts](../../packages/render/src/remotion/fonts.ts) loads every family and weight from `FONT_MANIFEST` automatically — **no edit needed there**.
5. **Optional (only when switching or adding a brand):**
   - `packages/render/tokens/<brand>.json` (e.g., `demo.json`, `sample-hindi.json`, or a new file registered in `TOKEN_FILES` inside [packages/render/src/tokens.ts](../../packages/render/src/tokens.ts)).
6. **Recommended small test hardening (separate PR):**
   - Extend [fonts-tokens.test.ts](../../packages/render/test/fonts-tokens.test.ts#L43-L54) to verify `₹` (`U+20B9`) on `tokens.fonts.mono` as well as `display`/`body`, catching gaps like `JetBrains Mono`.

### Commands and Checks to Run

```bash
# 1. Install the added @fontsource/<slug> devDependency
pnpm install

# 2. Copy WOFF2 + LICENSE files and regenerate src/fonts/manifest.generated.json
pnpm --filter @studio/render fonts:sync

# 3. Full CI gate (lint, typecheck, unit tests including fonts-tokens.test.ts & layout.test.ts)
pnpm check

# 4. Headless Chromium render test & visual stills (verifies HarfBuzz Devanagari shaping)
pnpm test:render
pnpm --filter @studio/render stills
```

Optionally inspect interactively with `pnpm --filter @studio/render studio`. Check `manifest.generated.json` for `advances["8377"]` (`₹`) and uniform `advances["48"]`–`advances["57"]` (digits) on any mono/number family before merging.

---

## 7. Ranked Shortlist: Five Families to Add First

1. **IBM Plex Sans Devanagari** *(SIL OFL 1.1)* — **Highest immediate impact.** Gives **Tech in 24** a refined, tech-editorial Devanagari face that harmonizes directly with `IBM Plex Mono` and `Inter`, replacing the generic Android-UI feel of `Noto Sans Devanagari`.
2. **Khand** *(SIL OFL 1.1)* — Unlocks Studio's first **condensed dual-script display face** (matched Latin + Devanagari). Built for dense, high-impact **Newsroom** headlines inside narrow `9:16` Shorts margins where wide grotesques shrink.
3. **Poppins** *(SIL OFL 1.1)* — The **most proven creator/explainer face** for bilingual Hindi + English Reels, with crisp open geometry across `400/700/800`. Unlocks the **Explainer** brand immediately (pair with `IBM Plex Mono` for numbers since Poppins lacks `tnum`).
4. **Teko** *(SIL OFL 1.1)* — Gives Studio a distinct **Finance / hero-stat condensed face** (tall square proportions, matched Latin + Devanagari). Makes `stat_callout` and market tickers look completely different from `Khand` and `Space Grotesk`.
5. **Space Grotesk** *(SIL OFL 1.1)* — Smallest footprint (~60–90 KB), sharpest **Developer / Tech** display identity with `tnum` and `₹`. Lets **Tech in 24** upgrade from quirky wide `Bricolage Grotesque` to crisp, authoritative tech-news typography.

*(Runner-up #6: **Baloo 2** if a **Playful** brand launches next; **Rozha One** + **Karma** if a **Premium** editorial brand launches next; **Hind** as a lower-weight `400/700` caption companion alongside **Khand**; **Fira Code** once `₹` and ligature advance widths are verified in `code_block`.)*
