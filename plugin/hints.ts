// Just-in-time Pixi hints: when an agent runs Python tooling directly (pip, uv, python, conda, venv, poetry), the
// command still runs unchanged; a short note with the Pixi way is appended to its result. Pure functions, no I/O.

export interface Hint { readonly kind: string; readonly text: string }

/**
 * The simple commands in a command line, as lists of words with the quotes removed, roughly as the shell sees them:
 * split at unquoted `;`, `&`, `|`, newlines and parentheses; command substitutions (`$(…)` and backticks, also inside
 * double quotes) are commands of their own; comments and here-document bodies are skipped. Good enough for detection.
 */
export function commands(line: string): string[][] {
  const out: string[][] = []
  const heredocs: { delim: string; tabs: boolean }[] = []
  let i = 0
  /** Text up to the closing single quote (`$'…'` strings also honor backslash escapes). */
  const single = (escapes: boolean) => {
    let text = ""
    while (i < line.length && line[i] !== "'") { if (escapes && line[i] === "\\") i++; text += line[i] ?? ""; i++ }
    i++
    return text
  }
  /** Text up to the closing double quote; substitutions inside run as commands of their own. */
  const double = (level: number) => {
    let text = ""
    while (i < line.length && line[i] !== '"') {
      const c = line[i]!
      if (c === "\\" && /["\\$`\n]/.test(line[i + 1] ?? "")) { if (line[i + 1] !== "\n") text += line[i + 1]; i += 2 }
      else if (c === "$" && line[i + 1] === "(" && level < 32) { i += 2; text += list(")", level + 1) }
      else if (c === "`" && level < 32) { i++; text += list("`", level + 1) }
      else { text += c; i++ }
    }
    i++
    return text
  }
  /** After `<<`: notes the here-document's delimiter; its body starts on the next line. */
  const heredoc = () => {
    const tabs = line[i] === "-"
    if (tabs) i++
    while (line[i] === " " || line[i] === "\t") i++
    let delim = ""
    while (i < line.length && !/[\s;&|<>()]/.test(line[i]!)) {
      const c = line[i++]!
      if (c === "'") delim += single(false)
      else if (c === '"') { const close = line.indexOf('"', i), stop = close < 0 ? line.length : close; delim += line.slice(i, stop); i = stop + 1 }
      else if (c === "\\") delim += line[i++] ?? ""
      else delim += c
    }
    if (delim) heredocs.push({ delim, tabs })
  }
  /** Skips the bodies of the here-documents started on the line that just ended. */
  const bodies = () => {
    for (const doc of heredocs.splice(0)) {
      while (i < line.length) {
        const newline = line.indexOf("\n", i), stop = newline < 0 ? line.length : newline
        const text = line.slice(i, stop)
        i = stop + 1
        if ((doc.tabs ? text.replace(/^\t+/, "") : text) === doc.delim) break
      }
    }
  }
  /** Commands up to `end` (the `)` of `$(…)` or a closing backtick) or the end of the line; returns a placeholder word. */
  function list(end: ")" | "`" | undefined, level: number): string {
    let words: string[] = [], word: string | undefined, depth = 0
    const take = () => { if (word !== undefined) words.push(word); word = undefined }
    const flush = () => { take(); if (words.length) out.push(words); words = [] }
    while (i < line.length) {
      const c = line[i]!, next = line[i + 1]
      if (c === "`" && end === "`" || c === ")" && end === ")" && depth === 0) { i++; break }
      if (c === "\\") { if (next !== "\n") word = (word ?? "") + (next ?? ""); i += 2 }
      else if (c === "'") { i++; word = (word ?? "") + single(false) }
      else if (c === "$" && next === "'") { i += 2; word = (word ?? "") + single(true) }
      else if (c === '"') { i++; word = (word ?? "") + double(level) }
      else if (c === "$" && next === "{") { const close = line.indexOf("}", i), stop = close < 0 ? line.length : close + 1; word = (word ?? "") + line.slice(i, stop); i = stop }
      else if (c === "$" && next === "(" && level < 32) { i += 2; word = (word ?? "") + list(")", level + 1) }
      else if (c === "`" && level < 32) { i++; word = (word ?? "") + list("`", level + 1) }
      else if (c === "#" && word === undefined) { const newline = line.indexOf("\n", i); i = newline < 0 ? line.length : newline }
      else if (c === "<" && next === "<" && line[i + 2] !== "<") { take(); i += 2; heredoc() }
      else if (c === "\n") { flush(); i++; bodies() }
      else if (c === "&" && !/[<>]/.test(line[i - 1] ?? "") && next !== ">" || c === ";" || c === "|") { flush(); i++ }
      else if (c === "(") { flush(); depth++; i++ }
      else if (c === ")") { flush(); depth = Math.max(0, depth - 1); i++ }
      else if (c === " " || c === "\t") { take(); i++ }
      else { word = (word ?? "") + c; i++ }
    }
    flush()
    return end === ")" ? "$(…)" : end === "`" ? "`…`" : ""
  }
  list(undefined, 0)
  return out
}

/** Keywords that can come before a command. */
const KEYWORDS = new Set(["!", "{", "then", "do", "else", "elif", "if", "while", "until"])
/** Wrappers that run the command after them, with their options that take a value. */
const WRAPPERS = new Map<string, RegExp>([["sudo", /^-[ugCDpRTU]$/], ["env", /^-[uC]$/], ["nice", /^-n$/], ["nohup", /^$/], ["exec", /^-a$/], ["time", /^-[of]$/]])

/** The program a simple command runs (its file name) and its arguments, after assignments, keywords and wrappers. */
function program(words: readonly string[]): { tool: string; rest: string } {
  let at = 0
  while (at < words.length) {
    const word = words[at]!, wrapper = WRAPPERS.get(word)
    if (/^[A-Za-z_]\w*=/.test(word) || KEYWORDS.has(word)) at++
    else if (wrapper) { at++; while (at < words.length && words[at]!.startsWith("-")) at += wrapper.test(words[at]!) ? 2 : 1 }
    else break
  }
  return { tool: (words[at] ?? "").replace(/^.*\//, ""), rest: words.slice(at + 1).join(" ") }
}

/** Commands already going through Pixi, or inside a Pixi environment, are fine. */
const VIA_PIXI = /(^|\s|\/)pixi\s+(run|exec|x|r|shell|shell-hook|global|add|init|install|lock|update|upgrade|remove|task|list|tree|search|info|clean|workspace|import)\b|\.pixi\/envs\//

export function detect(command: string): Hint[] {
  if (!command || VIA_PIXI.test(command) && !/\bpixi\s+run\s+(?:python\s+-m\s+)?pip3?\s+install\b/.test(command)) return []
  const hints = new Map<string, Hint>()
  const add = (kind: string, text: string) => { if (!hints.has(kind)) hints.set(kind, { kind, text }) }
  if (/\bpixi\s+run\s+(?:python3?\s+-m\s+)?pip3?\s+install\b/.test(command)) add("pip-in-pixi", "`pixi run pip install` bypasses the lock file: use `pixi add <pkg>` (conda-forge) or `pixi add --pypi <pkg>` instead.")
  for (const words of commands(command)) {
    const { tool, rest } = program(words)
    if (/^pip3?$/.test(tool) || /^python[\d.]*$/.test(tool) && /^-m\s+pip\b/.test(rest)) {
      if (/\binstall\b/.test(rest)) add("pip", "Instead of pip install: in a project `pixi add <pkg>` (conda-forge) or `pixi add --pypi <pkg>` (PyPI only), then `pixi run …`; for one script, put the dependencies in it: `pixi add --script file.py <pkg>` and `pixi run --script file.py`; for a quick one-off: `pixi exec --spec <pkg> --spec python …`.")
      else if (/\b(freeze|list|show)\b/.test(rest)) add("pip-list", "To see what is installed: `pixi list` (or `pixi tree <pkg>` for why).")
    } else if (tool === "uv" || tool === "uvx") {
      if (/^(run)\b/.test(rest) && /--script|\.py\b/.test(rest)) add("uv-script", "Instead of uv run for a script: `pixi run --script file.py` (PEP 723 inline dependencies work as-is; add conda packages with `pixi add --script file.py <pkg>`).")
      else if (/^(add|pip|sync|lock|venv|init)\b/.test(rest)) add("uv", "Instead of uv: `pixi init` (or `pixi init --format pyproject` for an existing pyproject.toml), `pixi add <pkg>` / `pixi add --pypi <pkg>`, `pixi run <cmd>`, `pixi lock`. An existing uv project: see docs switching_from/uv.md (pixi_docs).")
      else if (tool === "uvx" || /^tool\b/.test(rest)) add("uvx", "Instead of uvx: `pixi exec <tool> …` runs a tool in a temporary environment (`pixi exec --spec ruff ruff check .`).")
      else add("uv", "Prefer Pixi over uv here: `pixi run <cmd>` in a workspace, `pixi run --script file.py` for a single file.")
    } else if (/^(conda|mamba|micromamba)$/.test(tool)) {
      add("conda", "Instead of conda environments: `pixi init` + `pixi add <pkg>` (same conda-forge packages, locked per project), `pixi run <cmd>`; `pixi init --import environment.yml` converts an existing file.")
    } else if (tool === "poetry" || tool === "pipenv" || tool === "pipx" || tool === "virtualenv" || tool === "pyenv") {
      add(tool, tool === "pipx" ? "Instead of pipx: `pixi global install <tool>` (only when the user wants a tool installed globally) or `pixi exec <tool>` for a one-off." : `Instead of ${tool}: a Pixi workspace (\`pixi init\`, \`pixi add\`, \`pixi run\`); Pixi manages the Python version too (\`pixi add python=3.12\`).`)
    } else if (/^python[\d.]*$/.test(tool)) {
      if (/^-m\s+venv\b/.test(rest)) add("venv", "No virtual environments needed: `pixi init` then `pixi add python=3.12 <pkgs>`; Pixi keeps the environment in .pixi/ and `pixi run …` uses it.")
      else if (/(^|\s)-[cV]\b|--version/.test(rest) && !/import\s+\w/.test(rest)) add("python-c", "System Python may differ between machines: `pixi exec --spec python=3.12 python -c …` (add `--spec <pkg>` for imports) or `pixi run python …` in a workspace.")
      else add("python", "Run Python through Pixi so the interpreter and packages are pinned: `pixi run python …` in a workspace (pixi.toml / [tool.pixi]), or `pixi run --script file.py` for a standalone script with inline dependencies (`pixi init --script file.py`).")
    } else if (/^(brew|apt|apt-get|port)$/.test(tool) && /\binstall\b/.test(rest)) {
      add("system", "For a project's toolchain, prefer `pixi add <pkg>` (conda-forge has compilers, cmake, node, go, rust, R, …) over system packages, so it builds the same on every machine. Only install system packages if the user asks.")
    }
  }
  return [...hints.values()]
}

/** The note appended to the command's result. */
export const hintText = (hints: readonly Hint[]) => hints.length ? `\n\n[oc-pixi] This command ran as given. Next time: ${hints.map(hint => hint.text).join(" ")} (Load the pixi skill for details.)` : ""
