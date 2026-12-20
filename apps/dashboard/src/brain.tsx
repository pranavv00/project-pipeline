import { resolve } from "node:path";
import { brainGraph, loadBrain } from "../../../packages/agents/src/brain/brain";
import { readNoteUses, type Db } from "@studio/db";
import { root } from "./runtime";
import { stamp, words } from "./format";
import { Graph } from "./graph";

/** Resolve the note against the graph allowlist, never a user-supplied filesystem path. */
export async function Brain({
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
  const list = view === "list";
  const params = new URLSearchParams({ brand: brand ?? "", q, view: list ? "list" : "graph" });
  return (
    <>
      <form className="row">
        <input type="hidden" name="brand" value={brand} />
        <input type="hidden" name="view" value={view} />
        <input
          type="search"
          placeholder="Search notes"
          aria-label="Search notes"
          name="q"
          defaultValue={q}
        />
        <button>Search</button>
        <a
          href={
            "?" +
            new URLSearchParams({
              ...Object.fromEntries(params),
              view: list ? "graph" : "list",
              note: note ?? "",
            }).toString()
          }
        >
          {list ? "Graph" : "Plain list"}
        </a>
        <small>{nodes.length} notes · Tab to navigate · Enter to open</small>
      </form>
      <div className="split">
        <div className="scroll">
          {nodes.length === 0 ? (
            "No matching notes"
          ) : list ? (
            <ul>
              {nodes.map((n) => (
                <li key={n.id}>
                  <a href={"?" + params.toString() + "&note=" + encodeURIComponent(n.id) + "#note"}>
                    {n.folder} · {n.title}
                  </a>
                </li>
              ))}
            </ul>
          ) : (
            <Graph
              nodes={nodes}
              edges={graph.edges}
              params={params.toString()}
              selected={current?.id}
            />
          )}
        </div>
        <article id="note" tabIndex={-1}>
          {current ? (
            <>
              <small>{current.path}</small>
              <h2>{current.title}</h2>
              <pre>{current.body}</pre>
              <div className="row">
                {current.links
                  .filter((id) => graph.nodes.some((n) => n.id === id))
                  .map((id) => (
                    <a
                      key={id}
                      href={"?" + params.toString() + "&note=" + encodeURIComponent(id) + "#note"}
                    >
                      {id}
                    </a>
                  ))}
              </div>
              <h3>Recent decisions using this note</h3>
              {!uses.length && "No recorded uses."}
              {uses.map((u) => (
                <p key={u.id}>
                  {stamp(u.started_at, "Asia/Kolkata")} IST · {words(u.role)} · {u.mode} ·{" "}
                  {u.status}
                  <br />
                  {u.topic} {u.decision}
                </p>
              ))}
            </>
          ) : (
            "Open a note to read its markdown and see recent decisions."
          )}
        </article>
      </div>
    </>
  );
}
