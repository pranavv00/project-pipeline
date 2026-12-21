import { Skeleton } from "../../../ui/parts";

/** Reserve the space for the header and the first posts while the server reads their results. */
export default function Loading() {
  return (
    <div className="screen" aria-busy="true">
      <header className="screen-head">
        <div className="screen-where">
          <span className="screen-name">Results</span>
        </div>
        <h1>Reading results…</h1>
      </header>
      {[1, 2, 3, 4, 5].map((i) => (
        <Skeleton height={80} key={i} />
      ))}
    </div>
  );
}
