"use client";
/** Keep database and provider errors out of browser messages. */
export default function ErrorView({ reset }: { reset: () => void }) {
  return (
    <main role="alert">
      <h1>Studio unavailable</h1>
      <p>Could not confirm current data or publishing status.</p>
      <button onClick={reset}>Try again</button>
    </main>
  );
}
