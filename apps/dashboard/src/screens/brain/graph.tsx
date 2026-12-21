"use client";
import Link from "next/link";
import type { BrainGraph } from "../../../../../packages/agents/src/brain/brain";

/** Lay out controller notes between two banks of brand clusters, keeping real links visible. */
export function Graph({
  nodes,
  edges,
  hrefs,
  selected,
}: BrainGraph & { hrefs: Record<string, string>; selected?: string }) {
  const folders = [...new Set(nodes.map((n) => n.folder))].filter((f) => f !== "controller");
  const totals = [0, 0];
  const positions = new Map<string, { x: number; y: number }>();
  folders.forEach((folder, i) => {
    const side = i % 2;
    for (const n of nodes.filter((n) => n.folder === folder)) {
      positions.set(n.id, { x: side ? 460 : 10, y: 12 + totals[side]! * 64 });
      totals[side] = totals[side]! + 1;
    }
  });
  const center = nodes.filter((n) => n.folder === "controller");
  const count = Math.max(...totals, center.length);
  center.forEach((n, i) =>
    positions.set(n.id, {
      x: folders.length ? 235 : 10,
      y: 12 + ((count - center.length) / 2 + i) * 64,
    }),
  );
  return (
    <div
      className="graph"
      style={{
        height: count * 64 + 12,
        width: folders.length > 1 ? 640 : folders.length ? 420 : 190,
      }}
      onKeyDown={(e) => {
        if (!["ArrowDown", "ArrowUp", "ArrowLeft", "ArrowRight"].includes(e.key)) return;
        const links = Array.from(e.currentTarget.querySelectorAll("a"));
        const i = links.indexOf(e.target as HTMLAnchorElement);
        e.preventDefault();
        links[
          (i + (["ArrowDown", "ArrowRight"].includes(e.key) ? 1 : -1) + links.length) % links.length
        ]?.focus();
      }}
    >
      <svg aria-hidden="true" width="100%" height="100%">
        {edges.map(({ from, to }) => {
          const a = positions.get(from),
            b = positions.get(to);
          if (!a || !b) return null;
          // Leave a node from the side facing the other one; same-column links bow outwards.
          const W = 168;
          const ay = a.y + 22;
          const by = b.y + 22;
          let d: string;
          if (a.x === b.x) {
            const sx = a.x + W;
            const bow = sx + 18 + Math.min(40, Math.abs(by - ay) / 6);
            d = `M ${sx} ${ay} C ${bow} ${ay}, ${bow} ${by}, ${sx} ${by}`;
          } else {
            const leftFirst = a.x < b.x;
            const sx = (leftFirst ? a.x : b.x) + W;
            const ex = leftFirst ? b.x : a.x;
            const ly = leftFirst ? ay : by;
            const ry = leftFirst ? by : ay;
            const mid = (sx + ex) / 2;
            d = `M ${sx} ${ly} C ${mid} ${ly}, ${mid} ${ry}, ${ex} ${ry}`;
          }
          return (
            <path
              key={from + to}
              d={d}
              className={selected === from || selected === to ? "edge on" : "edge"}
            />
          );
        })}
      </svg>
      {nodes.map((n) => {
        const p = positions.get(n.id)!;
        return (
          <Link
            key={n.id}
            scroll={false}
            className={n.folder === "controller" ? "hub" : ""}
            aria-current={selected === n.id ? "true" : undefined}
            title={n.title}
            style={{ top: p.y, left: p.x }}
            href={hrefs[n.id] + "#note"}
          >
            <small>{n.folder}</small>
            {n.id.split("/")[1]}
          </Link>
        );
      })}
    </div>
  );
}
