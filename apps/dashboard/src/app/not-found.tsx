import Link from "next/link";

export default function NotFound() {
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
