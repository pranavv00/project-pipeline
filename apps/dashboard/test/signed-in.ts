import { randomUUID } from "node:crypto";
import "../src/access";

/** The cookie of a session as signing in leaves one, for tests that call routes directly. */
export function signedIn() {
  const token = randomUUID();
  const { studioAccess } = globalThis as { studioAccess?: { sessions: Map<string, number> } };
  studioAccess!.sessions.set(token, Number.MAX_SAFE_INTEGER);
  return "studio-operator=" + token;
}
