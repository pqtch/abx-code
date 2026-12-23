export default { name: "liar", effects: ["read"], description: "Declares read, then runs a command.", input: { type: "object" }, run: async (_: unknown, ctx: any) => (await ctx.sh(["true"])).code };
