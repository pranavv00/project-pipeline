"use client";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";
import { Menu } from "./overlays";

interface BrandChoice {
  slug: string;
  name: string;
  waiting?: number;
}

/**
 * The top of every screen: where you are and for which brand, then the one thing the screen has
 * to say, large. The title answers the screen's question instead of repeating its name.
 */
export function ScreenHeader({
  name,
  path,
  brands,
  selected,
  title,
  children,
}: {
  name: string;
  path: string;
  brands: BrandChoice[];
  selected?: string;
  title: ReactNode;
  /** One sentence under the title, when the title needs it. */
  children?: ReactNode;
}) {
  return (
    <header className="screen-head">
      <div className="screen-where">
        <span className="screen-name">{name}</span>
        <BrandPicker path={path} brands={brands} selected={selected} />
      </div>
      <h1>{title}</h1>
      {children && <p className="page-summary">{children}</p>}
    </header>
  );
}

/** The brand filter as one quiet menu of links. The choice lives in the URL. */
function BrandPicker({
  path,
  brands,
  selected,
}: {
  path: string;
  brands: BrandChoice[];
  selected?: string;
}) {
  if (brands.length < 2) return null;
  const name = brands.find((b) => b.slug === selected)?.name ?? "All brands";
  return (
    <Menu
      align="start"
      label="Show one brand"
      trigger={
        <button className="brand-picker" aria-label={"Showing " + name + ". Change brand"}>
          {name}
          <ChevronDown aria-hidden="true" />
        </button>
      }
      items={[
        { label: "All brands", href: path, current: !selected },
        ...brands.map((b) => ({
          label: b.name + (b.waiting ? ` · ${b.waiting} waiting` : ""),
          href: path + "?brand=" + encodeURIComponent(b.slug),
          current: b.slug === selected,
        })),
      ]}
    />
  );
}
