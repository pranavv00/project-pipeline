"use client";
import { useRef, useState, useTransition, type ReactNode } from "react";
import { failureWords } from "./connection";
import { useToast } from "./overlays";
import { cx } from "./parts";
import { useLive } from "./shell-client";

type Action = (data: FormData) => Promise<void>;

/**
 * A setting that saves on one press: it dims while it saves, says so when it is saved, and says why
 * under itself when it is not, so a server that is down never takes the screen away. Without
 * JavaScript it is a plain form and still saves.
 */
export function SettingForm({
  action,
  saved,
  undo,
  className,
  label,
  children,
}: {
  action: Action;
  /** What to say once it is saved: one line, or one for each value its buttons can send. */
  saved: string | Record<string, string>;
  /** What puts it back as it was. */
  undo?: { action: Action; fields: Record<string, string> };
  className?: string;
  label?: string;
  children: ReactNode;
}) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string>();
  const busy = useRef(false);
  const toast = useToast();
  const { check } = useLive();

  const save = (data: FormData, title: string) => {
    if (busy.current) return;
    busy.current = true;
    setError(undefined);
    start(async () => {
      try {
        await action(data);
        toast({ tone: "done", title, action: undo && { label: "Undo", run: () => putBack(undo) } });
      } catch {
        setError("Not saved. " + failureWords(await check()));
      } finally {
        busy.current = false;
      }
    });
  };
  // A pause takes its own form off the screen, so what Undo has to say is always a toast.
  const putBack = ({ action: back, fields }: NonNullable<typeof undo>) => {
    const before = new FormData();
    for (const [name, value] of Object.entries(fields)) before.set(name, value);
    start(async () => {
      try {
        await back(before);
        toast({ tone: "neutral", title: "Put back as it was" });
      } catch {
        toast({ tone: "danger", title: "Not put back", body: failureWords(await check()) });
      }
    });
  };

  return (
    <form
      action={action}
      className={cx("setting", className)}
      aria-label={label}
      aria-busy={pending || undefined}
      onSubmit={(e) => {
        e.preventDefault();
        const button = e.nativeEvent.submitter as HTMLButtonElement | null;
        save(
          new FormData(e.currentTarget, button),
          typeof saved === "string" ? saved : (saved[button?.value ?? ""] ?? "Saved"),
        );
      }}
    >
      {children}
      {error && (
        <p role="alert" className="setting-error">
          {error}
        </p>
      )}
    </form>
  );
}
