import type { ReactNode } from "react";
import "./studio.css";
export const metadata = { title: "Studio · Operations", referrer: "no-referrer" };
/** Shared typography and language for the local operator console. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
