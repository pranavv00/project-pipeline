import "./podcast.css";
import { podcasts as store } from "../../podcasts";
import { runtime } from "../../runtime";
import { Banner } from "../../ui/parts";
import { ScreenHeader } from "../../ui/screen-header";
import { Snapshot } from "../../ui/shell-client";
import { PodcastDesk } from "./desk";

/**
 * Podcast: one wide recording in, one edit out that shows whoever is talking. The newest edit
 * plays at the top with its cuts drawn below it.
 */
export async function PodcastScreen() {
  const now = (await runtime()).clock.now();
  const why = store.unavailable();
  const podcasts = why ? [] : await store.list();
  const working = podcasts.filter((p) => p.state === "working" || p.state === "waiting").length;
  return (
    <div className="screen podcast">
      <Snapshot at={now.toISOString()} />
      <ScreenHeader
        name="Podcast"
        path="/podcast"
        brands={[]}
        title={working ? "Editing your podcast" : "Show whoever is talking"}
      >
        {working
          ? "You can leave this page. The edit carries on by itself."
          : "Give Studio one wide recording of two people. It works out who speaks when and cuts to them."}
      </ScreenHeader>
      {why ? <Banner tone="neutral">{why}</Banner> : <PodcastDesk podcasts={podcasts} />}
    </div>
  );
}
