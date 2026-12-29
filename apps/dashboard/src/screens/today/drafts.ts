import type { Asking } from "./card";

/** What was typed so far, by video and form. */
export type Drafts = Record<string, string>;
type Store = Pick<Storage, "length" | "key" | "getItem" | "setItem" | "removeItem">;

const PREFIX = "studio:draft:";
export const draftKey = (id: string, form: Asking) => id + ":" + form;

/**
 * Half-written reasons and change requests, kept in this tab until they are sent, so another
 * screen or a reload never loses them. A browser that refuses storage still keeps them in the page.
 */
export function readDrafts(store: () => Store): Drafts {
  const drafts: Drafts = {};
  try {
    const s = store();
    for (let i = 0; i < s.length; i++) {
      const name = s.key(i)!;
      if (name.startsWith(PREFIX)) drafts[name.slice(PREFIX.length)] = s.getItem(name) ?? "";
    }
  } catch {
    // Storage is blocked.
  }
  return drafts;
}

/** Keep one draft. Empty text forgets it. */
export function keepDraft(store: () => Store, key: string, text: string) {
  try {
    if (text) store().setItem(PREFIX + key, text);
    else store().removeItem(PREFIX + key);
  } catch {
    // Storage is blocked or full.
  }
}
