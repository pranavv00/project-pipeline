import { z } from "zod";

// https://developers.openai.com/api/docs/guides/structured-outputs/
// Codex uses strict Structured Outputs: closed objects, every field required.
// Preserve the original Zod contract. For optional fields or unsupported schema
// keywords use a strict one-string envelope and validate its contents locally.
const envelope = {
  type: "object",
  properties: { json: { type: "string" } },
  required: ["json"],
  additionalProperties: false,
};
const record = z.record(z.string(), z.unknown());
function closeObjects(value: unknown): boolean {
  if (!record.safeParse(value).success) return false;
  const node = value as Record<string, unknown>;
  if (
    [
      "allOf",
      "oneOf",
      "not",
      "patternProperties",
      "default",
      "prefixItems",
      "if",
      "then",
      "else",
    ].some((k) => k in node)
  )
    return false;
  if (node.type === "object") {
    const fields = record.safeParse(node.properties).data;
    const required = z.array(z.string()).safeParse(node.required).data ?? [];
    if (
      !fields ||
      !Object.keys(fields).every((k) => required.includes(k)) ||
      !Object.values(fields).every(closeObjects)
    )
      return false;
    node.additionalProperties = false;
  }
  if (node.items && !closeObjects(node.items)) return false;
  if (Array.isArray(node.anyOf) && !node.anyOf.every(closeObjects)) return false;
  return true;
}

/** Prepare the schema for the wire without changing the role's local validator. */
export function wireSchema(schema: z.ZodType, strict: boolean) {
  const original = z.toJSONSchema(schema, {
    target: "draft-07",
    io: "input",
    unrepresentable: "any",
  });
  const text = JSON.stringify(original);
  if (strict && (original.type !== "object" || !closeObjects(original))) {
    return {
      schema: JSON.stringify(envelope),
      note:
        "\nReturn the answer as a JSON-encoded string in the json field. Its decoded value must match " +
        text,
      wrapped: true,
    };
  }
  return { schema: strict ? JSON.stringify(original) : text, note: "", wrapped: false };
}
