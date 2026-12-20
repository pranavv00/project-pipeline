import { createHash } from "node:crypto";
import { EMBEDDING_DIMENSIONS, type Embedder } from "@studio/core";
import { z } from "zod";
import { checkedJson, fetchHttp, type PostClient } from "./http";

const stop = new Set(
  "a an the of to and for by in on at is are its with from has have new how why what this it".split(
    " ",
  ),
);
const aliases = new Map(
  [
    "launch launches launched unveils unveiled announces announced releases released introduces debuts rollout",
    "cut cuts reduces slashes",
    "ai artificialintelligence",
    "phone phones smartphone smartphones",
    "india indian",
  ].flatMap((group) => {
    const words = group.split(" ");
    return words.map((w) => [w, words[0]!] as const);
  }),
);

/** Produce deterministic normalized headline vectors offline. */
export class FakeEmbedder implements Embedder {
  readonly name = "fake";
  embed(texts: readonly string[]) {
    return Promise.resolve(
      texts.map((t) => {
        const normalized = t
          .normalize("NFKC")
          .toLowerCase()
          .replace(/artificial intelligence/g, "artificialintelligence")
          .replace(/['’]s\b/g, "");
        const words = (normalized.match(/[\p{L}\p{M}\p{N}]+/gu) ?? []).filter((w) => !stop.has(w));
        const vector = Array<number>(EMBEDDING_DIMENSIONS).fill(0);
        for (const word of new Set(words.length ? words : [normalized])) {
          const hash = createHash("sha256")
            .update(aliases.get(word) ?? word)
            .digest();
          const index = hash.readUInt16BE() % vector.length;
          vector[index] = vector[index]! + 1;
        }
        const norm = Math.hypot(...vector);
        return vector.map((n) => n / norm);
      }),
    );
  }
}

/** Request Voyage vectors in batches and restore input order. */
export class VoyageEmbedder implements Embedder {
  readonly name = "voyage-4-lite";
  constructor(
    private readonly key: string,
    private readonly http: PostClient = fetchHttp(),
  ) {}
  async embed(texts: readonly string[]) {
    const result: number[][] = [];
    for (let i = 0; i < texts.length; i += 128) {
      const input = texts.slice(i, i + 128);
      // https://docs.voyageai.com/reference/embeddings-api
      const response = await this.http.post(
        "https://api.voyageai.com/v1/embeddings",
        JSON.stringify({ input, model: this.name, output_dimension: EMBEDDING_DIMENSIONS }),
        { Authorization: "Bearer " + this.key, "Content-Type": "application/json" },
      );
      const { data } = z
        .object({
          data: z
            .array(
              z.object({
                index: z.int(),
                embedding: z.array(z.number()).length(EMBEDDING_DIMENSIONS),
              }),
            )
            .length(input.length),
        })
        .parse(checkedJson(response));
      data
        .sort((a, b) => a.index - b.index)
        .forEach((row, index) => {
          if (row.index !== index || !row.embedding.some(Boolean))
            throw new Error("Invalid embedding response");
          result.push(row.embedding);
        });
    }
    return result;
  }
}
/** Choose the offline embedder by default or require a key for Voyage. */
export function createEmbedder(env: Record<string, string | undefined> = process.env): Embedder {
  const provider = env.EMBEDDINGS_PROVIDER?.trim() || "fake";
  if (provider === "fake") return new FakeEmbedder();
  if (provider === "voyage" && env.VOYAGE_API_KEY) return new VoyageEmbedder(env.VOYAGE_API_KEY);
  throw new Error("Expected fake or voyage with VOYAGE_API_KEY");
}
