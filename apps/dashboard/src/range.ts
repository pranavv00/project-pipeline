/** The bytes one Range header asks for: "all" when it is not one we read, null when it is past the end. */
export function rangeOf(header: string, size: number) {
  const [, from = "", to = ""] = /^bytes=(\d*)-(\d*)$/.exec(header.trim()) ?? [];
  if (!from && !to) return "all";
  const start = from ? Number(from) : Math.max(0, size - Number(to));
  const end = from && to ? Math.min(Number(to), size - 1) : size - 1;
  return start <= end ? { start, end } : null;
}

/** How to answer a player's request for a video of `size` bytes: which bytes, and the headers. */
export function videoAnswer(request: Request, size: number) {
  const asked = rangeOf(request.headers.get("range") ?? "", size);
  if (!asked)
    return new Response(null, { status: 416, headers: { "Content-Range": "bytes */" + size } });
  const { start, end } = asked === "all" ? { start: 0, end: size - 1 } : asked;
  const headers = new Headers({
    "Content-Type": "video/mp4",
    "Content-Length": String(end - start + 1),
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-store",
    "X-Content-Type-Options": "nosniff",
  });
  if (asked !== "all") headers.set("Content-Range", `bytes ${start}-${end}/${size}`);
  return { start, end, status: asked === "all" ? 200 : 206, headers };
}
