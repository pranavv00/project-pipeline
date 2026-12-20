import { open } from "node:fs/promises";

/** Walk only container headers and track metadata, skipping the encoded media payload. */
export async function inspectBoxes(file: string, size: number) {
  const handle = await open(file, "r");
  let movie = Infinity;
  let media = Infinity;
  let editList = false;
  const header = Buffer.alloc(16);
  async function scan(offset: number, end: number, depth: number) {
    while (offset + 8 <= end) {
      const { bytesRead } = await handle.read(header, 0, 16, offset);
      if (bytesRead < 8) break;
      const type = header.toString("ascii", 4, 8);
      const length = header.readUInt32BE();
      const prefix = length === 1 ? 16 : 8;
      if (bytesRead < prefix) break;
      const span = length === 1 ? Number(header.readBigUInt64BE(8)) : length || end - offset;
      if (span < prefix || offset + span > end) break;
      if (depth === 0 && type === "moov") movie = offset;
      if (depth === 0 && type === "mdat") media = Math.min(media, offset);
      if (type === "elst") editList = true;
      if (type === ["moov", "trak", "edts"][depth])
        await scan(offset + prefix, offset + span, depth + 1);
      offset += span;
    }
  }
  try {
    await scan(0, size, 0);
    return { fastStart: movie < media, editList };
  } finally {
    await handle.close();
  }
}
