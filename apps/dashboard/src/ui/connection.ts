/** How this page stands with the server. Signed out is not a dead server: one link fixes it. */
export type Connection = "online" | "signed_out" | "offline";

/** Ask the server for the live fingerprint. The proxy answers 401 once the sign-in has ended. */
export async function ask(): Promise<{ connection: Connection; body?: LiveBody }> {
  try {
    const res = await fetch("/api/live", { cache: "no-store" });
    if (res.status === 401) return { connection: "signed_out" };
    if (!res.ok) return { connection: "offline" };
    return { connection: "online", body: (await res.json()) as LiveBody };
  } catch {
    return { connection: "offline" };
  }
}
export interface LiveBody {
  stamp: string;
  heartbeat: string | null;
  now: string;
}

/** Why a change did not go through, for the person who asked for it. */
export function failureWords(connection: Connection) {
  return {
    signed_out: "You are signed out. Sign in, then try again.",
    offline: "Studio is not answering. Try again when it is back.",
    online: "Studio could not save it. Refresh to see how things stand, then try again.",
  }[connection];
}
