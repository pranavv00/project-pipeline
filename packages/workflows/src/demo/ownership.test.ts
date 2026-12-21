import { expect, it } from "vitest";
import { createTwoWorkspaces } from "@studio/db/testing";
import { removeRows } from "./ownership";

it("never removes another workspace's rows, whatever the list says", async () => {
  const two = await createTwoWorkspaces();
  try {
    const theirs = async () =>
      (await two.b.db.query<{ id: string }>("SELECT id FROM brands")).rows.map((r) => r.id);
    const { rows } = await two.b.db.query<{ k: string }>(
      "SELECT jsonb_build_array(brand_id,style_id)::text AS k FROM brand_styles",
    );
    expect(rows.length).toBeGreaterThan(0);
    const forged = {
      brand_styles: rows.map((r) => r.k),
      brands: [JSON.stringify([two.b.brandId])],
    };
    await two.admin.transaction((tx) => removeRows(tx, forged, two.a.workspaceId));
    expect(await theirs()).toEqual([two.b.brandId]);
    await two.admin.transaction((tx) => removeRows(tx, forged, two.b.workspaceId));
    expect(await theirs()).toEqual([]);
  } finally {
    await two.close();
  }
});
