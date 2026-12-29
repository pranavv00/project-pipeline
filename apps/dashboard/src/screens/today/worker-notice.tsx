import { Moon } from "lucide-react";
import { Banner } from "../../ui/parts";

/** Nothing is made or posted while the worker is off: what that means, and how to start it. */
export function WorkerNotice({ shared }: { shared: boolean }) {
  return (
    <div className="worker-off">
      <Banner tone="neutral" icon={Moon}>
        <b>The worker is not running.</b> Your decisions are saved. Nothing is made or posted until
        it starts.
      </Banner>
      <details className="disclosure">
        <summary>How to start it</summary>
        <p>
          {shared
            ? "Open a terminal in the Studio folder and run"
            : "This dashboard uses the built-in database, which only one program can open at a time. Stop the dashboard, open a terminal in the Studio folder and run"}{" "}
          <code className="code-note">pnpm stack:up</code> then{" "}
          <code className="code-note">pnpm worker</code>.{" "}
          {shared
            ? "This notice goes away by itself."
            : "To see its work, stop the worker and start the dashboard again. To run both together, use the shared database described in apps/dashboard/README.md."}
        </p>
      </details>
    </div>
  );
}
