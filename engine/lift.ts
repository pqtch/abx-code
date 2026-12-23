// lift(code): a script's top-level declarations become globals, so the next run() in the same sandbox sees them.
// const/let/var NAMES at depth 0 become var, and a finally block copies every declared name to globalThis (vars are
// hoisted, so the copy never meets a TDZ, even when the script throws or returns early). function f(){} is hoisted
// and copied the same way; class C {} becomes var C = class C {}. Names inside destructuring are found by a token
// rule (an identifier not followed by ':' or '('), which can over-collect a default's identifier: copying that is
// harmless, since it already holds the same value. A scanner, not a parser: it tracks strings, template literals,
// comments and brackets; a regex literal holding an unbalanced bracket or quote can confuse it, and then a
// declaration is merely not lifted (that run still works; the name just won't persist).
const ID = /[A-Za-z_$][\w$]*/y;
const KW = new Set(["const", "let", "var", "function", "class", "async"]);

export function lift(code: string): string {
  const names = new Set<string>();
  let out = "", i = 0, depth = 0, atStmt = true;
  const n = code.length;
  const skipWs = (j: number) => { while (j < n && /\s/.test(code[j])) j++; return j; };
  const word = (j: number) => { ID.lastIndex = j; const m = ID.exec(code); return m ? m[0] : ""; };
  // skip a string, template or comment starting at j; returns the index after it, or -1 if none starts there
  const skipLit = (j: number): number => {
    const c = code[j];
    if (c === "/" && code[j + 1] === "/") { const e = code.indexOf("\n", j); return e < 0 ? n : e; }
    if (c === "/" && code[j + 1] === "*") { const e = code.indexOf("*/", j + 2); return e < 0 ? n : e + 2; }
    if (c === "'" || c === '"') { j++; while (j < n && code[j] !== c) { if (code[j] === "\\") j++; j++; } return j + 1; }
    if (c === "\x60") {
      j++;
      while (j < n && code[j] !== "\x60") {
        if (code[j] === "\\") { j += 2; continue; }
        if (code[j] === "$" && code[j + 1] === "{") { j = skipBalanced(j + 1); continue; }
        j++;
      }
      return j + 1;
    }
    return -1;
  };
  function skipBalanced(j: number): number { // j at an opening bracket; returns index after its match
    let d = 0;
    while (j < n) {
      const s = skipLit(j); if (s >= 0) { j = s; continue; }
      const c = code[j];
      if ("([{".includes(c)) d++;
      else if (")]}".includes(c)) { d--; if (d === 0) return j + 1; }
      j++;
    }
    return n;
  }
  // collect binding names from a declarator list that starts at j; returns where the statement's names end (best effort)
  const collect = (j: number) => {
    for (;;) {
      j = skipWs(j);
      if (code[j] === "{" || code[j] === "[") {
        const e = skipBalanced(j);
        const pat = code.slice(j + 1, e - 1);
        const re = /[A-Za-z_$][\w$]*/g; let m;
        while ((m = re.exec(pat))) {
          const after = pat.slice(re.lastIndex).trimStart()[0];
          const pre = pat.slice(0, m.index).trimEnd();
          if (after === ":" || after === "(" || (pre.endsWith(".") && !pre.endsWith("..."))) continue;
          names.add(m[0]);
        }
        j = e;
      } else { const w = word(j); if (!w) return; names.add(w); j += w.length; }
      // skip an initializer up to a comma at this level, or the end of the statement
      j = skipWs(j);
      if (code[j] === "=") {
        j++;
        let d = 0;
        while (j < n) {
          const s = skipLit(j); if (s >= 0) { j = s; continue; }
          const c = code[j];
          if ("([{".includes(c)) d++;
          else if (")]}".includes(c)) { if (d === 0) return; d--; }
          else if (d === 0 && (c === "," )) break;
          else if (d === 0 && (c === ";" || c === "\n" && !/^\s*[.?([+\-*/%&|^,=]/.test(code.slice(j + 1)) && !/[=,+\-*/%&|^?:(\[{.]\s*$/.test(code.slice(0, j)))) return;
          j++;
        }
      }
      if (code[j] !== ",") return;
      j++;
    }
  };
  while (i < n) {
    const s = skipLit(i);
    if (s >= 0) { out += code.slice(i, s); i = s; continue; }
    const c = code[i];
    if (depth === 0 && atStmt && /[A-Za-z_$]/.test(c)) {
      const w = word(i);
      if (w === "const" || w === "let" || w === "var") {
        const nx = skipWs(i + w.length);
        if (/[A-Za-z_$[{]/.test(code[nx] ?? "")) { collect(nx); out += "var"; i += w.length; atStmt = false; continue; }
      } else if (w === "function" || (w === "async" && word(skipWs(i + 5)) === "function")) {
        let j = skipWs(i + w.length); if (w === "async") j = skipWs(j + 8);
        if (code[j] === "*") j = skipWs(j + 1);
        const f = word(j); if (f) names.add(f);
      } else if (w === "class") {
        const f = word(skipWs(i + 5));
        if (f) {
          const b = code.indexOf("{", i); const e = b < 0 ? -1 : skipBalanced(b);
          if (e > 0) { names.add(f); out += "var " + f + " = " + code.slice(i, e) + ";"; i = e; continue; }
        }
      }
      if (!KW.has(w)) atStmt = false;
      out += w; i += w.length; continue;
    }
    if ("([{".includes(c)) { depth++; atStmt = c === "{"; }
    else if (")]}".includes(c)) { depth = Math.max(0, depth - 1); atStmt = c === "}"; }
    else if (c === ";" || c === "\n") atStmt = true;
    else if (!/\s/.test(c)) atStmt = false;
    out += c; i++;
  }
  if (!names.size) return code;
  const copy = [...names].map((k) => "try { globalThis[" + JSON.stringify(k) + "] = " + k + "; } catch {}").join(" ");
  return "try {\n" + out + "\n} finally { " + copy + " }";
}
