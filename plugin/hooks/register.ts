import type { EngineInterface, Register } from 'claude-code';

const descriptions = {
  recall:
    'Use when you need the current decision, preference or thread for a topic. =topic opens exactly that one.',
  sessions: 'Use when asked about past conversations. Historical snippets may be outdated.',
  suggest:
    'Use when a user shares a lasting preference. Submit one complete short user turn verbatim for review, including exceptions. Requires recording.',
  note: 'Use when the user commits to open work. Save topic and next step for this facet.',
  checkpoint: 'Use when pausing unfinished work. Save the next step in one short sentence.',
};

async function call($: EngineInterface, action: string, data: Record<string, unknown> = {}) {
  const root = await $.env.get('CLAUDE_PROJECT_DIR') || await $.session.root();
  const r = await $.process.run([
    'python3',
    '-B',
    $.plugin.root + '/scripts/abx.py',
    '--root',
    root,
    'tool',
    JSON.stringify({ ...data, action, session_id: await $.session.id() }),
  ], { cwd: root, timeoutMs: 5000 });
  if (r.exitCode !== 0) throw new Error(r.stderr.trim() || 'ABX could not run');
  return r.stdout.trim();
}

// Block more executions inside the current batch. A warning alone arrives after it finishes.
export class Repeats {
  private state = new Map<string, { error: string; count: number }>();
  family(command: string) {
    return command.trim().replace(/^git\s+-C\s+\S+\s+/, 'git -C * ')
      .replace(/(\bmouse move)\s+[-.\d]+\s+[-.\d]+$/, '$1 * *');
  }
  blocked(command: string) {
    return (this.state.get(this.family(command))?.count ?? 0) >= 3;
  }
  record(command: string, error: string | null) {
    const key = this.family(command);
    if (error === null) {
      this.state.delete(key);
      return false;
    }
    const sig = error.slice(0, 160).replace(/\/[^\s]+/g, '<path>').replace(/\d+/g, '#');
    const prev = this.state.get(key);
    const count = prev?.error === sig ? prev.count + 1 : 1;
    this.state.set(key, { error: sig, count });
    return count === 3;
  }
}

export const register: Register = (on) => {
  let active = false;
  const turns = new Map<string, Repeats>();
  on('session.start', async ($, e, next) => {
    const r = await next(e);
    if (await $.env.get('ABX_DISABLE') === '1') return r;
    active = (await call($, 'enabled')) === 'active';
    if (!active) return r;
    for (const [name, description] of Object.entries(descriptions)) {
      const fields = name === 'suggest'
        ? ['quote']
        : name === 'note'
        ? ['topic', 'text']
        : name === 'checkpoint'
        ? ['text']
        : ['query'];
      const properties = Object.fromEntries(fields.map((k) => [k, { type: 'string' }]));
      await $.tool.register({
        name,
        description,
        inputSchema: { type: 'object', properties, required: fields },
      });
    }
    return r;
  });

  for (const name of Object.keys(descriptions)) {
    on(
      'tool.call',
      { tool: ('mcp__abx__' + name) as `mcp__abx__${keyof typeof descriptions}` },
      async ($, e) => {
        if (!active || e.agentId) {
          return { deny: 'Ask the supervising facet for the relevant project context.' };
        }
        const args = e as unknown as Record<string, unknown>;
        try {
          return {
            result: await call($, name, {
              quote: args.quote,
              query: args.query,
              topic: args.topic,
              text: args.text,
            }),
          };
        } catch (err) {
          return { deny: String(err) };
        }
      },
    );
  }

  on('turn.start', ($, e, next) => {
    turns.delete(e.agentId ?? 'main');
    return next(e);
  });
  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (!active) return next(e);
    const id = e.agentId ?? 'main';
    const state = turns.get(id) ?? new Repeats();
    turns.set(id, state);
    const command = (e as unknown as { command: string }).command;
    if (!command) return next(e);
    if (state.blocked(command)) {
      return {
        deny:
          'ABX paused this repeated failure for this turn. Inspect the first error or change the command.',
      };
    }
    const r = await next(e);
    const error = r.deny ?? (r.isError ? r.text ?? '' : null);
    if (!state.record(command, error) || r.deny !== undefined) return r;
    return { ...r, context: [...(r.context ?? []), 'ABX: same error three times. Change approach.'] };
  });
};
