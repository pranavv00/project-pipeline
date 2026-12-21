"use client";
import "../ui/layers.css";

/** Keep database and provider errors out of browser messages. */
export default function ErrorView({ reset }: { reset: () => void }) {
  return (
    <main role="alert" className="main" style={{ maxWidth: 560 }}>
      <h1 style={{ fontSize: "var(--text-2xl)" }}>Studio could not load this screen</h1>
      <p className="page-summary">
        Current data and publishing status could not be confirmed. Nothing was changed.
      </p>
      <p style={{ marginTop: 20 }}>
        <button className="btn btn-primary" onClick={reset}>
          Try again
        </button>
      </p>
    </main>
  );
}
