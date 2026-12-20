"use client";
import type { BrainGraph } from "../../../packages/agents/src/brain/brain";

/** Lay out controller notes between two banks of brand clusters, keeping real links visible. */
export function Graph({
  nodes,
  edges,
  params,
  selected,
}: BrainGraph & { params: string; selected?: string }) {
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
          const x = a.x === b.x ? a.x + 204 : (a.x + b.x) / 2 + 80;
          return (
            <path
              key={from + to}
              d={`M ${a.x + 80} ${a.y + 22} C ${x} ${a.y + 22}, ${x} ${b.y + 22}, ${b.x + 80} ${b.y + 22}`}
              fill="none"
              stroke={selected === from || selected === to ? "#087467" : "#b8c6c8"}
              strokeWidth="1.5"
            />
          );
        })}
      </svg>
      {nodes.map((n) => {
        const p = positions.get(n.id)!;
        return (
          <a
            key={n.id}
            className={n.folder === "controller" ? "hub" : ""}
            aria-current={selected === n.id ? "true" : undefined}
            title={n.title}
            style={{ top: p.y, left: p.x }}
            href={"?" + params + "&note=" + encodeURIComponent(n.id) + "#note"}
          >
            <small>{n.folder}</small>
            {n.id.split("/")[1]}
          </a>
        );
      })}
    </div>
  );
}
