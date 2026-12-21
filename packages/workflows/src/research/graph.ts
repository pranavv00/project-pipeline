import { checkedJson, requestWithin, type GraphReader, type Ledger } from "@studio/agents";
import type { AccountId } from "@studio/core";
import type { Brand } from "@studio/db";
import type { ObjectStore } from "@studio/storage";
import { z } from "zod";
import { discoveryReader } from "@studio/publisher";

/** Bind the publisher's discovery grant to read-only Graph edges. Credentials stay in the vault transport. */
export function graphReader(ledger: Ledger, store: ObjectStore) {
  const { db, clock } = ledger;
  const reader = discoveryReader({ db, clock, store, project: ledger.project });
  return async (brand: Brand): Promise<GraphReader | undefined> => {
    const row = (
      await db.query<{ id: AccountId }>(
        "SELECT id FROM accounts WHERE brand_id=$1 AND platform='instagram' AND mode='live' AND status='active'",
        [brand.id],
      )
    ).rows[0];
    if (!row) return;
    const get = reader(row.id);
    const response = await requestWithin(ledger, "ig:" + row.id, 4800, () =>
      get("", { fields: "id" }),
    );
    const { id: node } = z.object({ id: z.string().regex(/^\d+$/) }).parse(checkedJson(response));
    return { node, get, bucket: row.id };
  };
}
