"use client";

/** A screen failed; the shell, the rail and the kill switch stay usable. */
export default function ScreenError({ reset }: { reset: () => void }) {
  return (
    <div role="alert" className="screen" style={{ maxWidth: 560 }}>
      <header className="page-head">
        <div>
          <h1>This screen did not load</h1>
          <p className="page-summary">
            Current data could not be confirmed, so nothing is shown rather than something stale.
            Nothing was changed.
          </p>
        </div>
      </header>
      <p>
        <button className="btn btn-primary" onClick={reset}>
          Try again
        </button>
      </p>
    </div>
  );
}
