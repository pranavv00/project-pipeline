import Link from "next/link";
import { Count } from "./parts";

/**
 * The brand filter at the top of a screen. The choice lives in the URL (?brand=), so it survives
 * a refresh, a shared link and moving between screens.
 */
export function BrandTabs({
  path,
  brands,
  selected,
}: {
  path: string;
  brands: { slug: string; name: string; waiting?: number }[];
  selected?: string;
}) {
  if (brands.length < 2) return null;
  return (
    <nav className="tabs brand-tabs" aria-label="Filter by brand">
      <Link
        className="tab"
        href={path}
        scroll={false}
        aria-current={!selected ? "true" : undefined}
      >
        All brands
      </Link>
      {brands.map((b) => (
        <Link
          key={b.slug}
          className="tab"
          scroll={false}
          href={path + "?brand=" + encodeURIComponent(b.slug)}
          aria-current={selected === b.slug ? "true" : undefined}
        >
          {b.name}
          {!!b.waiting && <Count value={b.waiting} hot label={b.waiting + " need you"} />}
        </Link>
      ))}
    </nav>
  );
}
