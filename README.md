# Chemical

Easily create your own web proxy with no experience required. V3 uses Scramjet and is Svelte 5 only.

## Browser extensions

Chemical ships first-class Chrome-extension support, built on [Sapphire](https://github.com/x8rr/sapphire)
(`@x8r/sapphire`, a Scramjet plugin that emulates the `chrome.*` extension APIs inside proxied frames).

Enable it on `<Chemical>` and every frame created through `chemical.createFrame` (including `<Frame>`
and `<TabFrame>`) automatically gets extension support:

```svelte
<Chemical extensions ... />
<!-- or pass options / your own instance: -->
<Chemical extensions={{ host: { /* SapphireHostBindings overrides */ } }} ... />
```

```js
const chemical = ...; // bound <Chemical> instance
const extensions = chemical.extensions; // null unless `extensions` is set

// install a Chrome extension (.crx or a zipped extension directory)
const extId = await extensions.installExtension(
  await file.arrayBuffer(),
  file.name,
);

extensions.getInstalledExtensions(); // InstalledExtensionSummary[]
await extensions.setExtensionEnabled(extId, false);
await extensions.uninstallExtension(extId);

extensions.onChange(() => rerenderExtensionList());
```

Per-frame control and host wiring are available without the `<Chemical>` `extensions` prop:

```js
import { ExtensionsPlugin } from "chemicaljs/ExtensionsPlugin";

const extensions = new ExtensionsPlugin({
  // controller passed here or via extensions.attachController(controller)
  onNavigate: (tabId, url) => navigateMyTab(tabId, url),
  onCreateTab: (url, { active }) => openMyTab(url, active), // return its tab id
});
extensions.attachController(controller);
await extensions.init();

const tabId = extensions.registerFrame(iframeEl);
controller.createFrame(iframeEl, { plugins: [extensions.pluginFor(tabId)] });
extensions.setActiveTab(tabId);
extensions.unregisterFrame(iframeEl);
```

`ExtensionsPlugin` re-exports Sapphire's pieces (`Sapphire`, `SapphirePlugin`, `SapphireContentScriptPlugin`,
`matchPattern`, `extensionUrl`, …) for hosts that need the underlying APIs, and is also available as
`chemical.plugins.ExtensionsPlugin`. When using it standalone, load your Scramjet controller's
`controller.api.js` before importing.

## Docs

Full documentation is at https://chemicaljs.github.io.

## Dev Server

The repo includes a local dev environment for testing Chemical and building new features.

```bash
pnpm install

# Start Vite dev server (http://localhost:5173)
pnpm dev

# Build the dev app for production
pnpm build

# Serve the production build through Chemical's own Express server
pnpm start
```

## License

Chemical uses the AGPL 3.0 license.
