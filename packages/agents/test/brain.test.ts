import { describe, expect, it } from "vitest";
import { brainGraph, loadBrain, notesForRole, ROLE_NOTES } from "../src/index";

describe("brain", () => {
  it("has the controller and demo notes the roles rely on, with no broken links", async () => {
    const notes = await loadBrain();
    const ids = notes.map((n) => n.id);
    for (const id of [
      "controller/rules",
      "controller/review-rubric",
      "controller/sensitive-topics",
      "controller/styles",
      "demo/index",
      "demo/context",
      "demo/niche",
      "demo/competitors",
      "demo/how-we-make-videos",
      "demo/tasks",
      "demo/lessons",
      "demo/topics-covered",
    ]) {
      expect(ids).toContain(id);
    }
    expect(notes.filter((n) => n.brokenLinks.length).map((n) => [n.id, n.brokenLinks])).toEqual([]);
  });

  it("gives each research role the notes it lists, for the brand asked", async () => {
    for (const role of ["scout", "analyst", "editor_in_chief"] as const) {
      const notes = await notesForRole(role, "demo");
      expect(notes.map((n) => n.id)).toEqual(
        ROLE_NOTES[role]!.map((id) => id.replace("brand/", "demo/")),
      );
    }
  });

  it("links a brand's notes to the controller in the graph", async () => {
    const graph = await brainGraph({ brandSlug: "demo" });
    expect(graph.nodes.find((n) => n.id === "demo/niche")?.title).toBe(
      "Niche: daily tech and AI news",
    );
    expect(graph.edges).toContainEqual({ from: "demo/index", to: "controller/index" });
    expect(graph.edges).toContainEqual({ from: "demo/index", to: "demo/niche" });
  });
});
