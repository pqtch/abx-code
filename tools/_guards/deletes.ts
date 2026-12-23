// A seatbelt, not a sandbox: it reads the command text of exec tools and refuses the two classic disasters
// (a recursive rm of a broad target, a forced git push). A command built in a variable, hidden in a script file, or
// done another way (find -delete) gets past it. Real containment is the permissionless sandbox plus the OS.
import type { Guard } from "../../engine/tool.ts";

const BROAD = new Set(["/", "~", "$HOME", "${HOME}", "~/", "/*", "~/*", ".", "..", "*", "./", "../", "./*"]);
const unquote = (s: string) => s.replace(/^["']|["']$/g, "");

const guard: Guard = {
  name: "deletes",
  check({ input, effects }) {
    if (!effects.includes("exec") || input?.command === undefined) return;
    if (typeof input.command !== "string") return "command must be a string"; // bash -c would run an array's text unread
    const bare = (t: string) => t.replace(/\/+$/, "");
    const own = [Deno.env.get("ABX_ROOT") ?? Deno.cwd(), Deno.env.get("HOME")].filter((d): d is string => !!d).map(bare);
    const broad = (t: string) => BROAD.has(t) || BROAD.has(bare(t)) || own.includes(bare(t));
    for (const seg of input.command.split(/[;&|\n]+|\$\(|`/)) {
      const w = seg.trim().split(/\s+/).map(unquote).filter(Boolean);
      const rm = w.findIndex((x) => x === "rm" || x.endsWith("/rm"));
      if (rm >= 0) {
        const rest = w.slice(rm + 1);
        const recursive = rest.some((x) => x === "--recursive" || /^-[a-zA-Z]*[rR]/.test(x));
        const bad = rest.find((x) => !x.startsWith("-") && broad(x));
        if (recursive && bad) return `recursive rm of ${bad} is refused`;
      }
      const git = w.indexOf("git");
      if (git >= 0 && w.slice(git).includes("push") && w.slice(git).some((x) => x === "--force" || /^-[a-zA-Z]*f/.test(x) || x.startsWith("--force-with-lease") || /^\+./.test(x)))
        return "a forced git push is refused";
    }
  },
};
export default guard;
