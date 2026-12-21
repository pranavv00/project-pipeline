import { readdirSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { LOOKS, LookId } from "@studio/core";
import { describe, expect, it } from "vitest";
import { IMPLEMENTED_REEL_LOOKS } from "../../src/reel";

const root = fileURLToPath(new URL("../../../../.claude/skills/", import.meta.url));
const names = readdirSync(root, { withFileTypes: true })
  .filter((entry) => entry.isDirectory())
  .map((entry) => entry.name);
const read = (name: string) => readFileSync(`${root}${name}/SKILL.md`, "utf8");
const drawable: readonly string[] = IMPLEMENTED_REEL_LOOKS;

/** The two fields a skill needs, one per line, with the description as a JSON-style string. */
function frontmatter(text: string) {
  const match =
    /^---\nname: ([a-z0-9]+(?:-[a-z0-9]+)*)\ndescription: ("(?:[^"\\]|\\.)*")\n---\n\n#/.exec(text);
  return match && { name: match[1], description: JSON.parse(match[2]!) as string };
}

describe("the video-editing skills", () => {
  it.each(names)("%s has frontmatter that says when to use it", (name) => {
    const meta = frontmatter(read(name));
    expect(meta?.name).toBe(name);
    expect(meta?.description).toMatch(/^Use (?:first )?(?:when|for|before) /);
    expect(meta!.description.length).toBeLessThanOrEqual(1024);
  });

  it("gives every look Studio can draw a skill, and no other look one", () => {
    const looks = names.filter((n) => n.startsWith("look-")).map((n) => n.slice(5));
    expect(looks.sort()).toEqual([...drawable].sort());
    const router = read("edit-video");
    for (const id of drawable) {
      expect(router).toContain(`\`look-${id}\``);
      expect(read(`look-${id}`)).toContain(
        `pnpm studio edit --brand <slug> --clip <file> --own --look ${id}\n`,
      );
    }
  });

  it.each(names)("%s names only looks and skills that exist", (name) => {
    const text = read(name);
    for (const [, id] of text.matchAll(/--look ([a-z]+)/g)) expect(drawable).toContain(id);
    for (const [, skill] of text.matchAll(/`((?:look|craft|edit)-[a-z-]+)`/g))
      expect(names).toContain(skill);
  });

  it.each(drawable)("look-%s quotes the limits in the code", (id) => {
    const { captions, cutaways } = LOOKS[LookId.parse(id)];
    const text = read(`look-${id}`);
    if (captions.mode !== "typography") {
      expect(text).toContain(`${captions.minWords} to ${captions.maxWords} words`);
      expect(text).toContain(`${captions.maxChars} characters`);
    }
    if (cutaways.minGapMs) {
      expect(text).toContain(`at most ${Math.round(cutaways.maxShare * 100)}%`);
      expect(text).toContain(`at least ${cutaways.minGapMs / 1000} s apart`);
    }
  });
});
