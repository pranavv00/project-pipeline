import { PageHeader, Skeleton } from "../../../ui/parts";

/** Reserve the space for the first few posts while the server reads their results. */
export default function Loading() {
  return (
    <div className="screen" aria-busy="true">
      <PageHeader title="Results" summary="Loading confirmed posts…" />
      <Skeleton height={32} />
      {[1, 2, 3, 4].map((i) => (
        <Skeleton height={80} key={i} />
      ))}
    </div>
  );
}
