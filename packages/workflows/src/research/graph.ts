import {
  checkedJson,
  requestWithin,
  type GraphReader,
  type HttpResponse,
  type Ledger,
} from "@studio/agents";
import type { AccountId } from "@studio/core";
import { getAccount, type Brand } from "@studio/db";
import type { ObjectStore } from "@studio/storage";
import { z } from "zod";
import { vault, fb } from "../../../publisher/src/vault";
import { Fault } from "../../../publisher/src/contracts";

/** Bind the publisher's discovery grant to read-only Graph edges. Credentials stay in the vault transport. */
export function graphReader(ledger: Ledger, store: ObjectStore) {
  const { db, clock } = ledger;
  return async (brand: Brand): Promise<GraphReader | undefined> => {
    const row = (
      await db.query<{ id: AccountId }>(
        "SELECT id FROM accounts WHERE brand_id=$1 AND platform='instagram' AND mode='live' AND status='active'",
        [brand.id],
      )
    ).rows[0];
    if (!row) return;
    const account = await getAccount(db, row.id);
    const context = {
      db,
      clock,
      store,
      mode: "live" as const,
      project: ledger.project ?? "default",
      uploads: 0,
      units: 0,
      posts: 0,
    };
    async function get(path: string, params: Record<string, string>) {
      let result: HttpResponse | undefined;
      // The existing publisher prefixes the discovery node. Hashtag endpoints are Graph roots.
      const transport: typeof fetch = async (input, init) => {
        if (typeof input !== "string") throw new Error("Expected Graph URL");
        const base = input;
        const node = base.slice(fb.length);
        if (!base.startsWith(fb) || !/^\d+$/.test(node)) throw new Error("Invalid discovery node");
        if (
          path &&
          path !== node &&
          path !== node + "/media" &&
          path !== "ig_hashtag_search" &&
          !/^\d+\/(top_media|recent_media)$/.test(path)
        )
          throw new Error("Invalid edge");
        const response = await fetch(
          fb + (path || node) + "?" + new URLSearchParams(params).toString(),
          {
            ...init,
            method: "GET",
            redirect: "error",
            signal: AbortSignal.timeout(10000),
          },
        );
        result = {
          status: response.status,
          body: await response.clone().text(),
          headers: Object.fromEntries(response.headers),
        };
        return response;
      };
      try {
        const response = await vault(context, transport, {}).authorized(account, "", {}, true);
        await response.body?.cancel();
      } catch (e) {
        if (!result)
          throw new Error(
            e instanceof Fault && e.kind === "auth" ? "HTTP 401" : "Graph unavailable",
            { cause: e },
          );
      }
      if (!result) throw new Error("Graph unavailable");
      return result;
    }
    const response = await requestWithin(ledger, "ig:" + account.id, 4800, () =>
      get("", { fields: "id" }),
    );
    const { id: node } = z.object({ id: z.string().regex(/^\d+$/) }).parse(checkedJson(response));
    return { node, get, bucket: account.id };
  };
}
