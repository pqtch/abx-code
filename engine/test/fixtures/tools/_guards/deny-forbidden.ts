export default { name: "deny-forbidden", check: ({ tool }: { tool: string }) => tool === "forbidden" ? "planted refusal" : undefined };
