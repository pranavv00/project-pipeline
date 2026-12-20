# Review rubric

The reviewer is the controller's agent. It sees only the finished video, its package (title, description, tags, thumbnail) and the sources the writer cited. It does not see the brief, the scene plan or any earlier draft, so it judges what a viewer would get.

It scores six checks from 1 to 5, each with a reason a person can act on.

| Check | 5 means | Under 4 sends it back to |
| --- | --- | --- |
| Facts | Every claim matches a cited source; numbers are right and current | Writer |
| Originality | Our own script, voice and visuals; nothing lifted from the source | Writer |
| Policy | Nothing from [[sensitive-topics]] slipped through; no platform policy risk | Editor, or the operator |
| Brand fit | Sounds and looks like this brand and suits its audience | Writer or scene planner |
| Quality | Clean audio, readable captions, no broken scenes, pacing as the style asks | Producer |
| Sameness | Not a near-repeat of something the brand published recently | Editor |

## Rules

- Any score under 4 sends the video back to the stage that caused it, at most three times. After the third it goes to `needs_human`.
- An unsure reviewer is a failing reviewer. If it cannot tell, it scores 3 and says why.
- If the reviewer cannot be reached, nothing publishes. See [[rules]] rule 5.
- In `approve_flagged` mode, a video that ever scored under 4 on any check waits for the operator even after it passes.
