export default { name: "by-effect", check: ({ tool, effects }: { tool: string; effects: string[] }) =>
  effects.includes("delete") ? { ask: `${tool} deletes` } : tool === "noisy" ? { warn: "noisy was called" } : undefined };
