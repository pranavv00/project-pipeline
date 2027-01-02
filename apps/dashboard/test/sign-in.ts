/**
 * The server a tool measures and the session it measures with. Give --sign-in with the link the
 * server printed at startup, or --base for one that lets the tool in some other way.
 */
export async function operator(argv = process.argv) {
  const arg = (name: string) => {
    const i = argv.indexOf("--" + name);
    return i > 0 ? argv[i + 1] : undefined;
  };
  const link = arg("sign-in");
  if (!link) return { base: arg("base") ?? "http://127.0.0.1:3210", cookie: "" };
  const signed = await fetch(link, { redirect: "manual" });
  const cookie = signed.headers.get("set-cookie")?.split(";")[0] ?? "";
  if (signed.status !== 303 || !cookie)
    throw new Error("That sign-in link was used already. Use the newest one the server printed.");
  return { base: new URL(link).origin, cookie };
}

/** The same session for a headless browser, as Storage.setCookies takes it. */
export const browserCookie = (base: string, cookie: string) => {
  const [name = "", value = ""] = cookie.split("=");
  return { name, value, url: base, httpOnly: true, sameSite: "Strict" };
};
