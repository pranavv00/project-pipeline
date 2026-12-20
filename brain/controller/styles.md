# How styles work

A style is a named format a brand adopts, such as "News in 24 hours" or "Explainer with charts". It is stored as a spec in the `styles` table and fixes five things:

1. **Format and aspect ratios**: short or long, and which of 9:16 and 16:9 it renders in.
2. **Length**: a minimum and maximum in seconds. A brief outside the range is a sign the topic belongs in another style.
3. **Beats**: the sections of the video in order, each with a purpose and a share of the runtime. The writer fills each beat; it does not invent new ones.
4. **Pacing and captions**: how often the picture changes, and whether captions come word by word or in phrase blocks.
5. **Components**: the only motion-graphics components the scene planner may use. The planner picks from this list and never invents a layout.

## Where the analyst fits

The analyst reads a trending source and writes a format brief: the hook, the beats, the length, the title pattern, the thumbnail pattern, why it works and the gap our video can fill. It then names the brand style that suits the topic best. The brief describes the source's *shape*; it never carries its wording. The writer gets the brief and the facts with their sources, never the source's transcript. This is how [[rules]] rule 1 holds in practice.

## Choosing a style

- Several small stories on the same day suit a rundown such as "News in 24 hours".
- One story with numbers behind it (a price change, a benchmark, a market share shift) suits "Explainer with charts".
- A story with nothing to chart and nothing else on the day still fits a rundown, as its lead item.

A brand's own notes say which of its styles it prefers and when. For the demo brand see [[demo/how-we-make-videos]].
