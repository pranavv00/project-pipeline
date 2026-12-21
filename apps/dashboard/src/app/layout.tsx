import type { ReactNode } from "react";
import "../ui/layers.css";
import "../ui/fonts.css";
import "../ui/tokens.css";
import "../ui/base.css";
import "../ui/parts.css";
import "../ui/shell.css";

export const metadata = {
  title: { default: "Studio", template: "%s · Studio" },
  referrer: "no-referrer",
};
export const viewport = { themeColor: "#121211", colorScheme: "dark" };

/** The document. The console's shell lives in (console)/layout.tsx so it stays mounted. */
export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
