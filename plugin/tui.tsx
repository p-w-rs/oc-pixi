// oc-pixi in the OpenCode TUI: /pixi opens what Settings > Pixi shows in OpenCode Desktop.
import { define, settingItems } from "./tui-admin.js"
import { PixiRpc, type StateView } from "./rpc.js"

const LABELS: Record<string, string> = {
  guide: "Pixi first (agents use Pixi for Python and toolchains)",
  hints: "Hints when agents bypass Pixi",
  docs: "Pixi documentation (pixi_docs)",
}

export default define<StateView>({
  id: "oc-pixi.tui",
  title: "Pixi",
  slash: "pixi",
  description: "Agents use Pixi for Python and toolchains: settings",
  rpc: PixiRpc,
  menu: (state, admin) => [
    ...(state.pixi ? [] : [{ title: "Pixi is not on OpenCode's PATH", description: "install it: curl -fsSL https://pixi.sh/install.sh | sh", category: "Setup", disabled: true, run: () => undefined }]),
    ...settingItems(admin, state.settings, LABELS),
    {
      title: `oc-pixi ${state.version}`, category: "About", disabled: true, run: () => undefined,
      description: `Pixi ${state.pixi ? `${state.pixi.version}` : "not found"} · docs for Pixi ${state.docs.version} (${state.docs.pages} pages)`,
    },
  ],
})
