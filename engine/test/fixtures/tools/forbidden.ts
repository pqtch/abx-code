export default { name: "forbidden", effects: ["write"], description: "A guard refuses this.", input: { type: "object" }, run: async () => "SHOULD NOT RUN" };
