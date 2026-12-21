import type { ReactNode } from "react";
import { readShell } from "@studio/db";
import { brands as readBrands, paused as readPaused } from "../../reads";
import { runtime } from "../../runtime";
import { Shell } from "../../ui/shell";

// Every screen reads live operational data; nothing here is prerendered.
export const dynamic = "force-dynamic";

/**
 * The console layout renders the shell once. Moving between screens swaps only the main
 * region; the rail, palette, toasts and the live connection stay mounted.
 */
export default async function ConsoleLayout({ children }: { children: ReactNode }) {
  const rt = await runtime();
  const now = rt.clock.now();
  const [brands, paused, shell] = await Promise.all([
    readBrands(),
    readPaused(),
    readShell(rt.db, rt.mode),
  ]);
  return (
    <Shell
      mode={rt.mode}
      paused={paused}
      waiting={shell.waiting}
      brands={brands.map((b) => ({ slug: b.slug, name: b.name }))}
      heartbeat={shell.heartbeat ? new Date(shell.heartbeat).toISOString() : null}
      serverNow={now.toISOString()}
      stamp={shell.stamp}
    >
      {children}
    </Shell>
  );
}
