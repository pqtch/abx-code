// JSON Schema -> a TypeScript declaration of the abx namespace, pasted into run()'s description.
// Idea from Cloudflare's @cloudflare/codemode (MIT), written fresh and much smaller.
import type { JSONSchema, Tool } from "./tool.ts";

export function tsType(s: any): string {
  if (!s || typeof s !== "object") return "unknown";
  if (s.enum) return s.enum.map((v: unknown) => JSON.stringify(v)).join(" | ");
  switch (s.type) {
    case "string": return "string";
    case "number": case "integer": return "number";
    case "boolean": return "boolean";
    case "array": return `Array<${tsType(s.items)}>`;
    case "object": {
      const req = new Set<string>(s.required ?? []);
      const props = Object.entries(s.properties ?? {}).map(([k, v]: [string, any]) =>
        `${v.description ? `/** ${v.description} */ ` : ""}${k}${req.has(k) ? "" : "?"}: ${tsType(v)}`);
      return props.length ? `{ ${props.join("; ")} }` : "Record<string, unknown>";
    }
  }
  return "unknown";
}

export function declare(tools: Iterable<Tool>): string {
  const lines = [...tools].map((t) => `  /** ${t.description.replace(/\*\//g, "*\\/")} */\n  ${t.name}(input: ${tsType(t.input as JSONSchema)}): Promise<any>;`);
  return `declare const abx: {\n${lines.join("\n")}\n};`;
}
