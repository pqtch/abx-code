// A long tool: sleeps s seconds in a child of a shell (so a stop must reach the whole group), limit 2.5 s.
// Writes the sleeper's pid to input.pidfile, so a test can see it was stopped.
export default {
  name: "slow", effects: ["shell"], timeoutMs: 2500, description: "Sleep s seconds; its own limit is 2.5 s.",
  input: { type: "object", properties: { s: { type: "number" }, pidfile: { type: "string" } } },
  run: async (i: any, ctx: any) => {
    ctx.progress("starting");
    const r = await ctx.sh(["bash", "-c", `sleep ${Number(i.s ?? 1)} & echo $! > ${i.pidfile ?? "/dev/null"}; wait`]);
    return r.timedOut ? "timed out" : "slept";
  },
};
