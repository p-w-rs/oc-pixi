// oc-pixi in OpenCode Desktop: the Pixi settings page.
import plugin from "@opencode/plugin"
import ui from "@opencode/ui"

const ADMIN = "oc-pixi.admin"

type Feature = "guide" | "hints" | "docs"
interface StateView {
  version: string
  settings: Record<Feature, boolean>
  dataDirectory: string
  pixi?: { path: string; version: string }
  docs: { version: string; pages: number }
  hinted: Record<string, number>
}

const message = (error: unknown) => (error instanceof Error ? error.message : String(error)).replace(/^.*?Error: /, "")

export default plugin.defineWindow(ctx => {
  const Server = ctx.GetService("Server")
  const Toast = ctx.GetService("Toast")

  /** Calls the server part; throws with its message when it fails. */
  async function rpc<T>(method: string, input: object): Promise<T> {
    const res = await Server.RpcAsync(ADMIN, method, input)
    if (!res.ok) throw new Error(res.json?.message ?? res.json?.error?.message ?? res.error ?? `HTTP ${res.status}`)
    const json = res.json as { output?: unknown } | undefined
    return (json && typeof json === "object" && "output" in json ? json.output : json) as T
  }

  const changed = ctx.CreateSignal()
  let state: StateView | undefined
  let stateError: string | undefined
  let loading = false
  async function refresh() {
    if (loading) return
    loading = true
    try { state = await rpc<StateView>("state", {}); stateError = undefined }
    catch (cause) { stateError = message(cause) }
    finally { loading = false; changed.Fire() }
  }
  async function update(patch: Partial<Record<Feature, boolean>>) {
    try { state = await rpc<StateView>("update", patch) }
    catch (cause) { Toast.Error("Pixi", message(cause)) }
    changed.Fire()
  }

  const note = (text: string, color: Color = "text-weak") => ui.text(text, { size: 12, color, wrap: true })
  const row = (key: Feature, title: string, description: string) => ui.settingsRow({ id: key, title, description },
    ui.switch({ checked: !!state?.settings[key], label: key, onChange: event => void update({ [key]: event.checked ?? !state?.settings[key] }) }))

  ctx.AddSettingsPage({
    id: "pixi", title: "Pixi", icon: "cube",
    description: "Helps agents use Pixi for reproducible environments. OpenCode's own tools are never changed or blocked.",
    entries: [{ id: "pixi", title: "Pixi", description: "Agents use Pixi for Python and toolchains; hints; bundled docs", keywords: "oc-pixi pixi python pip uv conda venv environment toolchain" }],
    render: view => {
      if (!state && !stateError && !loading) task.defer(() => void refresh())
      return view.Memo("pixi", `${changed.Version()}:${view.dark}`, () => {
        if (!state) return stateError
          ? note(`oc-pixi is not answering: ${stateError}. Is it installed on this server?`, "status-danger")
          : ui.loader({})
        const s = state
        const hinted = Object.values(s.hinted ?? {}).reduce((a, b) => a + b, 0)
        return ui.col({ gap: 12, w: "full" }, [
          ...(s.pixi ? [] : [note("Pixi was not found on OpenCode's PATH. Install it from pixi.sh (curl -fsSL https://pixi.sh/install.sh | sh), then restart OpenCode.", "status-warning")]),
          ui.settingsList({ title: "Features" }, [
            row("guide", "Pixi first", "Agents are told to use Pixi for Python (standalone scripts with inline dependencies, workspaces for projects) and for other toolchains (C/C++, Rust, Go, Node, R, CUDA …), and get a pixi skill with tested recipes."),
            row("hints", "Hints when agents bypass Pixi", "When an agent runs pip, uv, python, conda, venv or poetry directly, the command runs as usual and the agent gets a one-line Pixi equivalent with the result. Nothing is ever blocked."),
            row("docs", "Pixi documentation", "Adds pixi_docs: agents search and read the full Pixi documentation bundled with this plugin (works offline)."),
          ]),
          note(`oc-pixi ${s.version} · Pixi ${s.pixi ? `${s.pixi.version} (${s.pixi.path})` : "not found"} · bundled docs for Pixi ${s.docs.version} (${s.docs.pages} pages)${hinted ? ` · ${hinted} hints given since OpenCode started` : ""}`),
        ])
      })
    },
  })
})
