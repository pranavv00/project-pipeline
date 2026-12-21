# Films

Studio can make a documentary as well as shorts. A film is 16:9, told in chapters by one narrator, and every picture is drawn by code.

```bash
AGENT_MODE=live pnpm studio film --brand <slug> --topic "How machines learned to count" --chapters 4 --minutes 4
```

`--chapters` takes 1 to 16 and `--minutes` 1 to 20. Leave either out and Studio decides, aiming for two and a half to five and a half minutes. Continue a film that stopped with `pnpm studio film --video <id>`.

Without live agents the command stops at the outline. Studio has no recorded research for a new topic and does not make any up.

## What happens

1. **Outline.** An agent researches the topic and picks the chapters, the years they cover, a look and a mood for each, and an opening line.
2. **Writing.** Each chapter is researched and written on its own. Every factual line names its source and the exact passage that supports it. A second agent reads every line against its passages. A line that says more than its passages, or states a fact with no source, goes back once. If it fails again the film is held.
3. **Planning.** Each chapter's lines become moving pictures. Code adds the title cards, and refuses any number or year on screen that no claim gives.
4. **Rendering.** Chapters render side by side, up to three at a time. The score follows each chapter's mood, and sounds follow the pictures.
5. **Checking.** Code reads the text of every scene. An agent looks at one scene in each chapter and at any scene with no text to read. Only a failing scene is redrawn. If it fails again its line is shown as plain type. A film with more than one scene in ten like that is held.
6. **Review and publishing.** These work as they do for a short, except that a film goes to YouTube only. Its description lists the chapter times and every source.

If Studio stops part way, it continues from the first chapter that is not finished. It keeps the length you first asked for.

When the review sends a film back, only the chapters it names are made again. The same goes for a held film you release:

- Release it to `approved` to finish the writing. If every chapter is already written, this writes them all again.
- Release it to `scripted` to redo the pictures, or to `planned` to render and check the same plan again.
- Name a line or scene in a note to redo that chapter alone: `pnpm studio release <video> --to scripted --note "S303 is dull"`.

## Cost

Each chapter may use as many tokens as one short, and the outline as many again. A film's tokens do not count toward the brand's daily limit. See what one cost with:

```bash
pnpm studio usage --brand <slug>
```

## Limits

- Writers and outliners need web research, so route both to an `anthropic` provider. The reviewer must then come from another model family.
- The reviewer reads web pages. A film that cites a PDF is held for you to check.
- The review looks at up to 40 frames, spread evenly.
- Films have no vertical version, so nothing is posted to Instagram.
