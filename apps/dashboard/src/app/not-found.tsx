import Link from "next/link";
import { connection } from "next/server";

/** Rendered per request: a prerendered page cannot carry the nonce its scripts need. */
export default async function NotFound() {
  await connection();
  return (
    <main className="main" style={{ maxWidth: 560 }}>
      <h1 style={{ fontSize: "var(--text-2xl)" }}>No such screen</h1>
      <p className="page-summary">
        <Link className="link" href="/today">
          Go to Today
        </Link>
      </p>
    </main>
  );
}
