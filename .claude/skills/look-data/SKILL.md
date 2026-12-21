---
name: look-data
description: "Use for a clip built on real spoken figures, such as percentages, money or before and after. How to film for and run Studio's data look."
---

# Look: data

A dark graph-paper stage where spoken figures count up and charts are drawn to scale.

## Run

```bash
pnpm studio edit --brand <slug> --clip <file> --own --look data
```

## Automatic

2 to 4 words a caption, 22 characters. Cards fill at most 40%, at least 1.5 s apart. Needs 1 number beat.

## Choose it for

Two or more figures that carry the point.

## Do not choose it for

One small number in passing. Studio refuses this look when the speech has no figure.

## Manual: film for it

Say the figure in full, with its unit: "80 percent", "3 months". Studio treats 10 and over, decimals, and measured units as figures. "one" and "two people" stay as plain words. Never round a figure to make it look better.

## Check

Open the finished reel at its first frame, at each card and at the last frame. Then use `craft-final-qa`.
