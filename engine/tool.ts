// The shape of one tool module, and of a guard. A tool directory holds one *.ts per tool
// (default export: Tool) and an optional _guards/ folder (default export: Guard).

export type JSONSchema = Record<string, unknown>;

export interface Ctx {
  /** Run a command on the host (the server's permissions, not the sandbox's). It is killed, with its whole process
   *  group, when the call's signal aborts or after opts.timeoutMs; then timedOut is true. */
  sh(cmd: string[], opts?: { cwd?: string; stdin?: string; timeoutMs?: number }): Promise<{ code: number; stdout: string; stderr: string; timedOut?: boolean }>;
  /** Call another registered tool, through the guards. */
  call(name: string, input: unknown): Promise<unknown>;
  /** Where the call came from: "mcp" (a direct tool call) or "run" (inside a code-mode script). */
  via: "mcp" | "run";
  /** Say how a long call is going: sent to an MCP client that asked for progress, and into run()'s logs. */
  progress(message: string): void;
  /** Aborts when the call passes its timeout, or its caller gives up (run() timed out, the MCP request was cancelled). */
  signal: AbortSignal;
}

/** What a tool can do to the world. Required: the registry refuses a tool without it, so guards can key on effects
 *  and a tool no guard knows by name is still seen. */
/** shell = runs a fixed program of its own (a CLI it wraps); exec = runs a command line taken from its input. */
export type Effect = "read" | "write" | "delete" | "shell" | "exec" | "net" | "commit";
export const EFFECTS: readonly Effect[] = ["read", "write", "delete", "shell", "exec", "net", "commit"];

export interface Tool {
  name: string;            // [a-z][a-z0-9_]*, the function name in code mode
  effects: Effect[];       // what it can do; [] only for a pure function
  description: string;     // one or two lines; goes into the MCP listing and the run() types
  input: JSONSchema;       // JSON Schema of the input object
  /** Its own limit, for a tool that runs long (minutes): the call is aborted after it, a run() script waiting on it
   *  is given at least this long, and a heartbeat goes out as progress while it runs. Unset: no limit of its own. */
  timeoutMs?: number;
  run(input: any, ctx: Ctx): Promise<unknown>;
}

/** A guard's answer: nothing = allow; a string or {refuse} = refuse with that reason; {ask} = ask the person (MCP
 *  elicitation; refused when no one can be asked, e.g. the model-free CLI); {warn} = allow, and the warning comes back
 *  with the result. */
export type Verdict = void | undefined | string | { refuse: string } | { ask: string } | { warn: string };

/** A guard sees every call before it runs, with the tool's declared effects. */
export interface Guard {
  name: string;
  check(call: { tool: string; input: any; via: Ctx["via"]; effects: Effect[] }): Promise<Verdict> | Verdict;
}
