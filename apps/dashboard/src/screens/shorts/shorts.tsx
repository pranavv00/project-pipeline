import "../podcast/podcast.css";
import "../clip/clip.css";
import "./shorts.css";
import { LOOKS, type LookId } from "@studio/core";
import { runtime } from "../../runtime";
import { shorts as store } from "../../shorts";
import { setup } from "../../speech";
import { label } from "../../ui/format";
import { Banner } from "../../ui/parts";
import { ScreenHeader } from "../../ui/screen-header";
import { Snapshot } from "../../ui/shell-client";
import { ClipSetup } from "../clip/setup";
import { ShortsDesk } from "./desk";

/**
 * Shorts from a long video: one long recording of you in, its best moments out, each a finished
 * short. They belong to no brand and are never posted from here.
 */
export async function ShortsScreen() {
  const now = (await runtime()).clock.now();
  const why = store.barred();
  const needs = !why && store.unavailable() ? await setup() : null;
  const recordings = why || needs ? [] : await store.list();
  const working = recordings.some((r) => r.state === "working" || r.state === "waiting");
  return (
    <div className="screen podcast">
      <Snapshot at={now.toISOString()} />
      <ScreenHeader
        name="Shorts"
        path="/shorts"
        brands={[]}
        title={
          working ? "Making your shorts" : needs ? "Set up shorts" : "Shorts from a long video"
        }
      >
        {working
          ? "You can leave this page. Each short plays here as soon as it is finished."
          : "Give Studio a podcast, class or livestream of you. It finds the moments that stand on their own and makes each a finished short."}
      </ScreenHeader>
      {why ? (
        <Banner tone="neutral">{why}</Banner>
      ) : needs ? (
        <ClipSetup first={needs} />
      ) : (
        <ShortsDesk
          recordings={recordings}
          looks={Object.keys(LOOKS).map((id) => ({ id: id as LookId, name: label(id) }))}
        />
      )}
    </div>
  );
}
