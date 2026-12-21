import { resolve } from "node:path";
import Form from "next/form";
import Link from "next/link";
import { readNoteUses, type Db } from "@studio/db";
import { brainGraph, loadBrain } from "../../../../../packages/agents/src/brain/brain";
import { root } from "../../runtime";
import { label, stamp, words } from "../../ui/format";
import { EmptyState } from "../../ui/parts";
import { Graph } from "./graph";

/**
 * The brain's notes: search, a graph or a plain list, and the open note with the recent agent
 * decisions that read it. A note is resolved against the graph's own list, never a path from the
 * URL.
 */
export async function Notes({
  db,
  brand,
  note,
  q = "",
  view,
}: {
  db: Db;
  brand?: string;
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
        <span className="segmented" role="group" aria-label="View">
          <Link
            className="segment"
            aria-pressed={list}
            href={keep({ view: undefined, note })}
            scroll={false}
          >
            List
          </Link>
          <Link
            className="segment"
            aria-pressed={!list}
            href={keep({ view: "graph", note })}
            scroll={false}
          >
            Graph
          </Link>
        </span>
        <span className="faint notes-count">
          <span className="figure">{nodes.length}</span> notes
        </span>
      </div>
      <div className="notes-split">
        <div className="notes-map">
          {nodes.length === 0 ? (
            <EmptyState title="No note matches">
              Try a shorter word, or clear the search.
            </EmptyState>
          ) : list ? (
            <ul className="notes-list" role="list">
              {nodes.map((n) => (
                <li key={n.id}>
                  <Link
                    href={href(n.id) + "#note"}
                    aria-current={current?.id === n.id ? "true" : undefined}
                    scroll={false}
                  >
                    <span className="faint">{n.folder}</span> {n.title}
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Graph
              nodes={nodes}
              edges={graph.edges}
              hrefs={Object.fromEntries(nodes.map((n) => [n.id, href(n.id)]))}
              selected={current?.id}
            />
          )}
        </div>
        <article id="note" tabIndex={-1} className="note-reader">
          {current ? (
            <>
              <span className="faint figure note-path">{current.path}</span>
              <h2>{current.title}</h2>
              <pre className="note-body">{current.body}</pre>
              {current.links.some((id) => graph.nodes.some((n) => n.id === id)) && (
                <div className="note-links">
                  <span className="faint">Links to</span>
                  {current.links
                    .filter((id) => graph.nodes.some((n) => n.id === id))
                    .map((id) => (
                      <Link key={id} className="tag" href={href(id) + "#note"} scroll={false}>
                        {id}
                      </Link>
                    ))}
                </div>
              )}
              <h3>Recent decisions that read this note</h3>
              {!uses.length && <p className="faint">No recorded uses.</p>}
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
            </>
          ) : (
            <EmptyState title="Open a note">
              Pick one on the left to read its markdown and see which recent decisions used it.
            </EmptyState>
          )}
        </article>
      </div>
    </div>
  );
}
