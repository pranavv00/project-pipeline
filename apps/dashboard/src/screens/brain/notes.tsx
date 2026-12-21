import { resolve } from "node:path";
import Form from "next/form";
import Link from "next/link";
import { readNoteUses, type Db } from "@studio/db";
import { brainGraph, loadBrain } from "@studio/agents/brain";
import { root } from "../../runtime";
import { label, stamp, words } from "../../ui/format";
import { EmptyState } from "../../ui/parts";
import { Prose } from "../../ui/prose";
import { Graph } from "./graph";

/**
 * The brain's notes: search, a graph or a plain list, and the open note with the recent agent
 * decisions that read it. A note is resolved against the graph's own list, never a path from the
 * URL.
 */
export async function Notes({
  db,
  brand,
  names,
  note,
  q = "",
  view,
}: {
  db: Db;
  brand?: string;
  /** Brand names by folder, so a list never shows a slug. */
  names: Map<string, string>;
  note?: string;
  q?: string;
  view?: string;
}) {
  const dir = resolve(root, "brain");
  const [graph, notes] = await Promise.all([
    brainGraph({ brandSlug: brand, root: dir }),
    loadBrain(dir),
  ]);
  const nodes = graph.nodes.filter((n) =>
    (n.title + " " + n.id + " " + notes.find((t) => t.id === n.id)?.body)
      .toLowerCase()
      .includes(q.toLowerCase()),
  );
  const current = notes.find((n) => n.id === note && graph.nodes.some((v) => v.id === n.id));
  const uses = current ? await readNoteUses(db, current.path) : [];
  // The plain list is the default; the graph is there when asked for.
  const list = view !== "graph";
  const keep = (extra: Record<string, string | undefined>) => {
    const p = new URLSearchParams();
    for (const [k, v] of Object.entries({
      brand,
      q: q || undefined,
      view: list ? undefined : "graph",
      ...extra,
    }))
      if (v) p.set(k, v);
    const s = p.toString();
    return "/brain" + (s ? "?" + s : "");
  };
  const folders = [...new Set(nodes.map((n) => n.folder))].map(
    (folder) => [folder, nodes.filter((n) => n.folder === folder)] as const,
  );
  const href = (id: string) => keep({ note: id });
  return (
    <div className="notes">
      <div className="notes-bar">
        <Form action="/brain" className="notes-search" role="search">
          {brand && <input type="hidden" name="brand" value={brand} />}
          {!list && <input type="hidden" name="view" value="graph" />}
          <input
            className="input"
            type="search"
            placeholder="Search notes"
            aria-label="Search notes"
            name="q"
            defaultValue={q}
          />
        </Form>
        <Link
          className="link notes-view"
          href={keep({ view: list ? "graph" : undefined, note })}
          scroll={false}
        >
          {list ? "See how they link" : "Back to the list"}
        </Link>
      </div>
      <div className={current ? "notes-split" : undefined}>
        <div className="notes-map">
          {nodes.length === 0 ? (
            <EmptyState title="No note matches">
              Try a shorter word, or clear the search.
            </EmptyState>
          ) : list ? (
            folders.map(([folder, inside]) => (
              <details
                key={folder}
                className="disclosure notes-folder"
                open={!!q || folder === current?.folder || folders.length === 1}
              >
                <summary>
                  {folder === "controller" ? "Every brand" : (names.get(folder) ?? label(folder))}
                  <span className="faint">{inside.length}</span>
                </summary>
                <ul className="notes-list" role="list">
                  {inside.map((n) => (
                    <li key={n.id}>
                      <Link
                        href={href(n.id) + "#note"}
                        aria-current={current?.id === n.id ? "true" : undefined}
                        scroll={false}
                      >
                        {n.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              </details>
            ))
          ) : (
            <Graph
              nodes={nodes}
              edges={graph.edges}
              hrefs={Object.fromEntries(nodes.map((n) => [n.id, href(n.id)]))}
              selected={current?.id}
            />
          )}
        </div>
        {current && (
          <article id="note" tabIndex={-1} className="note-reader">
            <span className="faint figure note-path">{current.path}</span>
            <h2>{current.title}</h2>
            <Prose text={current.body} skipTitle />
            {current.links.some((id) => graph.nodes.some((n) => n.id === id)) && (
              <div className="note-links">
                <span className="faint">Links to</span>
                {current.links
                  .filter((id) => graph.nodes.some((n) => n.id === id))
                  .map((id) => (
                    <Link key={id} className="tag" href={href(id) + "#note"} scroll={false}>
                      {graph.nodes.find((n) => n.id === id)?.title}
                    </Link>
                  ))}
              </div>
            )}
            <h3>Recent decisions that used it</h3>
            {!uses.length && <p className="faint">None recorded yet.</p>}
            <ul className="note-uses" role="list">
              {uses.map((u) => (
                <li key={u.id}>
                  <span className="figure faint">{stamp(u.started_at, "Asia/Kolkata")} IST</span>
                  <span>
                    {label(u.role)} · {words(u.mode)} · {words(u.status)}
                  </span>
                  {(u.topic || u.decision) && (
                    <small>
                      {u.topic} {u.decision}
                    </small>
                  )}
                </li>
              ))}
            </ul>
          </article>
        )}
      </div>
    </div>
  );
}
