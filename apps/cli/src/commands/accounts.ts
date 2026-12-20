import { DAY, type AccountId } from "@studio/core";
import { getAccount } from "@studio/db";
import type { Command } from "../command";
export const accountsCommand: Command = {
  name: "accounts",
  usage: "accounts",
  summary: "Show account status, token age and last reported quota.",
  async run({ rt, out }) {
    const { rows } = await rt.db.query<{ id: AccountId; slug: string }>(
      "SELECT a.id,b.slug FROM accounts a JOIN brands b ON b.id=a.brand_id ORDER BY b.slug,a.platform",
    );
    if (!rows.length) out("No accounts");
    for (const { id, slug } of rows) {
      const a = await getAccount(rt.db, id);
      const age = a.token_obtained_at
        ? (+rt.clock.now() - +a.token_obtained_at) / DAY
        : a.health.ageDays;
      const quota = typeof a.health.remaining === "number" ? a.health.remaining : "unknown";
      out(
        `${slug} ${a.platform} ${a.mode}  ${a.status} ${a.status_reason ?? ""}  token age ${typeof age === "number" ? Math.floor(age) + "d" : "unknown"}  quota remaining ${quota}  last health check ${a.last_health_check_at?.toISOString() ?? "never"}`,
      );
    }
    return 0;
  },
};
