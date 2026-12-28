import "../podcast/podcast.css";
import "./clip.css";
import { LOOKS } from "@studio/core";
import { clips as store } from "../../clips";
import { runtime } from "../../runtime";
import { label } from "../../ui/format";
import { Banner } from "../../ui/parts";
import { ScreenHeader } from "../../ui/screen-header";
import { Snapshot } from "../../ui/shell-client";
import { ClipDesk } from "./desk";

/**
 * Your clip: one clip of you talking in, one finished reel out, with the pauses cut, captions and
 * graphics in the look you pick. It belongs to no brand and is never posted from here.
 */
export async function ClipScreen() {
  const now = (await runtime()).clock.now();
  const why = store.unavailable();
  const clips = why ? [] : await store.list();
  const working = clips.some((c) => c.state === "working");
  return (
    <div className="screen podcast">
      <Snapshot at={now.toISOString()} />
      <ScreenHeader
        name="Your clip"
        path="/clip"
        brands={[]}
        title={working ? "Editing your clip" : "Turn a clip into a reel"}
      >
        {working
          ? "You can leave this page. The edit carries on by itself."
          : "Talk to your phone, give Studio the clip. It cuts the pauses, adds captions and draws what you say."}
      </ScreenHeader>
      {why ? (
        <Banner tone="neutral">{why}</Banner>
      ) : (
        <ClipDesk
          clips={clips}
          looks={Object.entries(LOOKS).map(([id, { summary }]) => ({
            id: id as keyof typeof LOOKS,
            name: label(id),
            summary,
          }))}
        />
      )}
    </div>
  );
}
