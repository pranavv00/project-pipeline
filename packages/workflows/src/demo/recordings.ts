import {
  allowRehearsalScripts,
  createOfflineRunner,
  type AgentRequest,
  type ResearchSource,
} from "@studio/agents";
import { SOURCE_KINDS, HOUR, Script, ScenePlan, type Clock, type SourceItem } from "@studio/core";
import { getLatestArtifact, type Db } from "@studio/db";
import { edition, evidence, illustrate } from "./editions";
import demo from "../../../agents/fixtures/http/world/demo.json";
import samjho from "../../../agents/fixtures/http/world/samjho.json";
import orbit from "../../../agents/fixtures/http/world/orbit.json";
import raasta from "../../../agents/fixtures/http/world/raasta.json";
import socket from "../../../agents/fixtures/http/world/socket.json";
import evalDaily from "../../../agents/fixtures/http/world/eval.json";

const feeds: Record<string, typeof demo> = { demo, samjho, orbit, raasta, socket, eval: evalDaily };

/** Expand compact normalized recordings. The first page rotates, older entries refresh. */
export function recordings(clock: Clock) {
  const titles = new Map<string, string>();
  const pages = new Map<string, string>();
  const sources: ResearchSource[] = SOURCE_KINDS.map((kind, k) => ({
    kind,
    origin: "recorded",
    isConfigured: () => true,
    poll(brand) {
      const feed = feeds[brand.slug]!;
      const day = Math.floor(+clock.now() / (24 * HOUR));
      const count = feed.counts[kind] + ((day * 3 + k * 2 + brand.slug.length) % 7) - 3;
      return Promise.resolve(
        Array.from({ length: count }, (_, i): SourceItem => {
          const lead = k === 0 && i < 18;
          // A rolling back catalogue keeps the same publication time across polls.
          const age = Math.floor(i / 4);
          const n = lead ? day * 19 + i : (day - age) * 4 + (i % 4) + k * 53;
          const subject = feed.subjects[n % 24]!;
          const desk = feed.desks[(Math.floor(n / 144) + n + Math.floor(n / 24)) % 6]!;
          const angle = feed.angles[(Math.floor(n / 24) + n) % 6]!;
          const title = desk + " · " + subject + " " + angle;
          const sourceItemId = `world-${brand.slug}-${kind}-${n}`;
          const url = "https://" + brand.slug + ".example/" + sourceItemId;
          const summary = lead
            ? brand.profile.niche + " in India. " + brand.profile.audience
            : "Community digest from " + desk;
          titles.set(sourceItemId, title);
          pages.set(url, title + ". " + summary + " " + evidence(brand.slug));
          return {
            source: kind,
            sourceItemId,
            url,
            title,
            summary,
            author: desk,
            authorId: lead ? "features-" + (i % 3) : desk,
            publishedAt: new Date(
              +clock.now() - (lead ? 1 + i / 8 : 24 + age * 24 + (i % 4)) * HOUR,
            ).toISOString(),
            stats: lead
              ? { views: 90000 - i * 3800 }
              : kind === "rss"
                ? {}
                : kind === "reddit" || kind === "hackernews"
                  ? { points: 15 + (n % 100) + age * 3 }
                  : { views: 350 + (n % 3400) + age * 52 },
          };
        }),
      );
    },
  }));
  return { titles, sources, readSource: (url: string) => Promise.resolve(pages.get(url)) };
}

const suffixes = [
  " — what to check",
  " explained",
  " in context",
  " at a glance",
  " in focus",
  " in practice",
  " up close",
  " for beginners",
  " today",
  " step by step",
];

/** Supply offline agent answers through the normal schema, checks, budgets and audit log. */
export function studioAgents(db: Db, clock: Clock, titles: Map<string, string>, slug: string) {
  // Only the simulated desks use a rehearsal script as the basis for their editions.
  const agents = allowRehearsalScripts(createOfflineRunner({ db, clock }));
  const run = agents.run.bind(agents);
  const slate = { topic: "", sequence: 0, fail: false, language: "en", today: false };
  agents.run = <T>(req: AgentRequest<T>) => {
    const { role, schema, offline } = req;
    const answer = async () => {
      if (role === "scout")
        return {
          fit: req.prompt.includes("Community digest") ? 3 : 9,
          reason: "Simulated desk fit based on subject and local coverage.",
        };
      if (role === "editor_in_chief") {
        const result = (await offline!()) as { decisions: { sourceItemId: string }[] };
        return {
          decisions: result.decisions.map(({ sourceItemId }, rank) => {
            const topic = titles.get(sourceItemId)!;
            const sensitive = slate.today && rank === 5;
            return {
              sourceItemId,
              topic,
              verdict: "approve",
              angle: sensitive
                ? "Check a named allegation before using this lead."
                : "Show the local impact of " + topic,
              reason: sensitive
                ? "Named allegation in the source requires verification."
                : "Strong local interest and a clear visual example.",
              sensitive,
              freshnessHours: 96,
              breaking: false,
            };
          }),
        };
      }
      if (role === "writer") return edition(Script.parse(await offline!()), slug);
      if (role === "scene_planner") {
        const plan = ScenePlan.parse(await offline!());
        // Vary the cadence of title cards and spoken captions across the series.
        const script = Script.parse(
          (await getLatestArtifact(db, req.scope.videoId!, "script"))?.content,
        );
        for (const [i, s] of plan.scenes.entries()) {
          if (i === plan.scenes.length - 1) break;
          const narration = script.lines[i]!.text;
          const text = narration.split(" — ").at(-1)!.replace(" milliseconds", " ms");
          if (Boolean(slate.sequence & (1 << (Math.floor(i / 2) % 4))) === (i % 2 === 0)) {
            // Reserve large kinetic type for short words. Source cards have smaller type.
            if (narration.split(/\s+/).some((word) => word.length > 6)) {
              s.component = "source_card";
              s.props = { publisher: script.sources[0]!.publisher, headline: text };
            } else {
              s.component = "kinetic_captions";
              s.props = { highlight: [] };
            }
          } else {
            s.component = "headline_card";
            s.props = { headline: text };
          }
        }
        illustrate(plan, slug, script);
        return plan;
      }
      if (role === "vision_check")
        return {
          aspect: req.prompt.startsWith("Aspect 9:16") ? "9:16" : "16:9",
          scenes: Array.from(req.prompt.matchAll(/"sceneId":"(S[0-9]+)"/g), ([, sceneId]) => ({
            sceneId,
            ok: true,
            issues: [],
          })),
        };
      if (role === "packager") {
        // The editor's topic is a source headline. Package the narration instead.
        const { summary } = (await offline!()) as { summary: string };
        const headline = slate.topic.split(" · ").at(-1)!;
        const subject = feeds[slug]!.subjects.find((item) => headline.startsWith(item + " "));
        if (!subject) throw new Error("Unknown simulated subject: " + headline);
        return {
          titles: suffixes.map((s, i) => ({ title: subject + s, score: 96 - i * 3 })),
          summary,
          tags: [subject],
          hashtags: ["#Studio"],
          thumbnails: [
            subject.split(" ").slice(0, 2).join(" "),
            slate.language === "hi" ? "कैसे देखें" : "Field guide",
            slate.language === "hi" ? "एक नज़र" : "Closer look",
          ],
        };
      }
      if (role === "reviewer") {
        const score = (reason: string, score = 5) => ({ score, reason });
        return {
          confident: true,
          thumbnail: 1 + Math.abs(slate.sequence % 3),
          originalityIn: "script",
          summary: "Simulated review of " + slate.topic,
          scores: {
            facts: score("Matches the supplied brief."),
            originality: score("Original narration."),
            policy: score("No restricted material."),
            brand_fit: score("Matches the desk voice.", 4),
            quality: slate.fail
              ? score("The closing caption obscures the source credit.", 2)
              : score("Captions clear.", 4),
            sameness: score("Distinct sequence.", 4),
          },
        };
      }
      if (role === "performance_analyst") {
        // The analyst has no recording for simulated trends. Select the view trends,
        // which code then binds to the stored seven-day evidence.
        const data = /<data source="measured trends">\n([\s\S]*)\n<\/data>/.exec(req.prompt)![1]!;
        const trends = JSON.parse(
          data.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&"),
        ) as { trend: number; platform: string; metric: string; direction: string }[];
        return {
          lessons: trends
            .filter((t) => t.metric === "views")
            .slice(0, 3)
            .map(({ trend, platform, metric, direction }) => ({
              trend,
              platform,
              metric,
              direction,
            })),
        };
      }
      return offline!();
    };
    return run({ ...req, offline: async () => schema.parse(await answer()) });
  };
  return { agents, slate };
}
