// Like slow, with no limit of its own: only the run() that called it can stop it.
export default {
  name: "nap", effects: ["shell"], description: "Sleep s seconds; no limit of its own.",
  input: { type: "object", properties: { s: { type: "number" }, pidfile: { type: "string" } } },
  run: async (i: any, ctx: any) => (await ctx.sh(["bash", "-c", `sleep ${Number(i.s ?? 1)} & echo $! > ${i.pidfile ?? "/dev/null"}; wait`])).timedOut ? "stopped" : "napped",
};
