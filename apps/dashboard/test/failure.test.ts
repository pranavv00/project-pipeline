import { expect, it } from "vitest";
import { failure, postHold } from "../src/ui/failure";

it("says what happened first and folds paths and error names away", () => {
  const recorded =
    "writer agent unavailable: no recording at /private/tmp/world/fixtures/writer/demo_en_1a2b.json and no offline answer";
  expect(failure(recorded)).toEqual({ said: "The writer did not answer.", technical: recorded });

  // The card starts every reason with a capital.
  expect(failure("Writer" + recorded.slice(6)).said).toBe("The writer did not answer.");

  const packaging =
    'Packaging failed after retries. scene_planner agent gave invalid output after 3 attempts: [{"path":[]}]';
  expect(failure(packaging)).toEqual({
    said: "Packaging failed after retries. The scene planner gave an answer Studio cannot use.",
    technical: packaging,
  });
  expect(failure("Rendering failed after retries. ENOENT: open '/var/x/y'").said).toBe(
    "Rendering failed after retries.",
  );
  expect(failure("TypeError: cannot read x of undefined").said).toBe("This step could not finish.");
  expect(failure("Duplicate of 0b7f1c52-1111-4000-8000-000000000001").said).toBe(
    "The same story as another item.",
  );
});

it("never cuts a reason written for people", () => {
  for (const text of [
    "The closing caption obscures the source credit.",
    "Named allegation in the source requires verification. Ask the desk first.",
    "Averages can hide the one error that sends a parcel across town. Publish the counts and/or the model version.",
    "Over today's limit of 2 topics; it ranked below the ones approved.",
    "",
  ])
    expect(failure(text)).toEqual({ said: text });
  expect(failure(null)).toEqual({ said: "" });
});

it("explains a held post without its stored code", () => {
  for (const code of ["auth", "lookup_failed", "unconfirmed", "preflight"]) {
    expect(postHold(code)).not.toContain(code);
    expect(postHold(code)).toMatch(/^[A-Z].*\.$/);
  }
});
