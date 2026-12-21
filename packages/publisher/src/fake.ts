import { type Account, type Publication } from "@studio/db";
import { HOUR, type Clock, type SourceItem } from "@studio/core";
import { Fault, type Health, type Instagram, type Job, type YouTube } from "./contracts";

type Script = "timeout_late" | "timeout_made" | "timeout_absent" | "quota" | "auth" | "private";
interface Post {
  account: string;
  key: string;
  id: string;
  at: Date;
  visible: boolean;
}

/** The fake deliberately accepts duplicates so that tests can detect them. */
export class FakeChannel implements YouTube, Instagram {
  readonly posts: Post[] = [];
  readonly calls: string[] = [];
  readonly script: Script[] = [];
  polls = 0;
  report: Health = { valid: true, permissions: true, ageDays: 0, remaining: 50 };
  private blocked = new Set<string>();
  private containers = 0;
  private delayed: Post[] = [];

  /** Make delayed platform indexing visible without another call to send. */
  finishDelayedUploads() {
    for (const post of this.delayed.splice(0)) this.posts.push({ ...post, at: this.clock.now() });
  }

  constructor(private readonly clock: Clock) {}

  private send(a: Account, p: Publication) {
    this.calls.push("send");
    const result = this.script.shift();
    if (result === "auth" || result === "quota") throw new Fault(result);
    const id = a.platform + "-" + (this.posts.length + this.delayed.length + 1);
    if (result === "private") this.blocked.add(id);
    if (result !== "timeout_absent")
      (result === "timeout_late" ? this.delayed : this.posts).push({
        account: a.id,
        key: p.idempotency_key,
        id,
        at: new Date(Math.max(+p.slot_at, +this.clock.now())),
        visible: a.platform === "instagram" && result !== "private",
      });
    if (result?.startsWith("timeout")) throw new Fault("unknown");
    return Promise.resolve(id);
  }
  upload(j: Job) {
    return this.send(j.account, j.publication);
  }
  async makePublic(j: Job, id: string) {
    await j.guard();
    const post = this.posts.find((p) => p.id === id && p.account === j.account.id);
    if (!post) throw new Fault("unknown");
    this.calls.push("public");
    if (!this.blocked.has(id) && !post.visible) {
      post.visible = true;
      post.at = this.clock.now();
    }
  }
  thumbnail() {
    this.calls.push("thumbnail");
    return Promise.resolve();
  }
  create() {
    this.calls.push("create");
    return Promise.resolve("container-" + ++this.containers);
  }
  ready() {
    this.calls.push("poll");
    const ready = this.polls <= 0;
    if (!ready) this.polls--;
    return Promise.resolve(ready);
  }
  publish(j: Job) {
    return this.send(j.account, j.publication);
  }
  find(a: Account, key: string) {
    this.calls.push("lookup");
    return Promise.resolve(this.posts.find((p) => p.account === a.id && p.key === key)?.id);
  }
  confirm(a: Account, id: string) {
    return Promise.resolve(
      this.posts.find((p) => p.account === a.id && p.id === id && p.visible)?.at,
    );
  }
  health() {
    return Promise.resolve(this.report);
  }
  readonly changes: { id: string; kind: "title" | "cover"; value: string }[] = [];
  readonly rates: number[] = [];
  private counters = new Map<string, { at: number; views: number; rate: number }>();
  async change(
    a: Account,
    id: string,
    kind: "title" | "cover",
    value: string,
    guard: () => Promise<void>,
  ) {
    await guard();
    const views = (await this.stats(a, id)).views;
    this.changes.push({ id, kind, value });
    this.counters.set(a.id + "/" + id, {
      at: +this.clock.now(),
      views,
      rate: this.rates.shift() ?? value.length + 1,
    });
  }
  stats(a: Account, id: string) {
    const counter = this.counters.get(a.id + "/" + id);
    const at = counter?.at ?? this.posts.find((p) => p.account === a.id && p.id === id)?.at;
    const hours = at === undefined ? 0 : Math.max(0, (+this.clock.now() - +at) / HOUR);
    const views = (counter?.views ?? 0) + Math.floor(hours * (counter?.rate ?? 12));
    return Promise.resolve({ views, likes: 1, comments: 0 });
  }
  discover() {
    return Promise.resolve<SourceItem[]>([]);
  }
}
