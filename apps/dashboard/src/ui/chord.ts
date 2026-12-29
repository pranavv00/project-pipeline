// The G-then-key jump between screens, kept free of React so it can be tested on its own.

interface Press {
  key: string;
  /** A held key repeating itself. */
  repeat?: boolean;
  /** Cmd, Ctrl or Alt is down: a browser or palette shortcut, never ours. */
  modified?: boolean;
  /** The focus is in a field, a menu or a dialog, which reads its own keys. */
  typing?: boolean;
}

/**
 * What one key press does to the jump. From G until the next key the chord is pending and owns
 * that key, whatever it is and however late it comes, so a card's own A can never approve on the
 * second half of G then A. The caller must stop an owned key before anything else hears it.
 */
export function chord<Screen extends { jump: string }>(
  pending: boolean,
  press: Press,
  screens: readonly Screen[],
): { pending: boolean; owned: boolean; go?: Screen } {
  if (press.modified || press.typing) return { pending: false, owned: false };
  if (press.key === "g") return { pending: true, owned: true };
  if (!pending) return { pending: false, owned: false };
  // Shift alone is on its way to another key.
  if (["Shift", "CapsLock"].includes(press.key) || press.repeat)
    return { pending: true, owned: true };
  return {
    pending: false,
    owned: true,
    go: screens.find((s) => s.jump === press.key.toLowerCase()),
  };
}
