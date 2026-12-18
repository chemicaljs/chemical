# Chemical

Easily create your own web proxy with no experience required. V3 uses Scramjet and is Svelte 5 only.

## Browser extensions

Chemical can run Chrome extensions inside proxied frames by emulating the `chrome.*` extension APIs.
The engine lives in `extensions/` and is based on [Sapphire](https://github.com/x8rr/sapphire) by x8rr,
carbon06 and decayed.

Enable it on `<Chemical>` and every frame created through `chemical.createFrame` (including `<Frame>`
and `<TabFrame>`) automatically gets extension support:

```svelte
<Chemical extensions ... />
<!-- or pass options / your own instance: -->
<Chemical extensions={{ host: { /* ExtensionsHostBindings overrides */ } }} ... />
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

Frames also present themselves to the Chrome Web Store as Chrome. When a frame
loads `https://chromewebstore.google.com` (or the legacy `chrome.google.com/webstore`
pages), Chemical overrides the `User-Agent` and client-hint headers and patches
`navigator` to match desktop Chrome, so the store shows its normal install UI
instead of telling you to switch browsers. The store's privileged
`chrome.webstorePrivate` and `chrome.management` APIs are bridged to the extension
engine, so "Add to Chrome" downloads the CRX from the Web Store and installs it
locally.

Extensions are not isolated the way they are in Chrome. Their pages and
background scripts run on your app's own origin, so an installed extension can
read the app's storage (browsing history included), the other extensions' files
and every proxied frame. CRX signatures are not verified. Only install
extensions you trust.

Without `<Chemical>`, create the plugin yourself and register each iframe before creating its Scramjet frame:

```js
import { ExtensionsPlugin } from "chemicaljs/ExtensionsPlugin";

const extensions = new ExtensionsPlugin({
  onNavigate: (tabId, url) => navigateMyTab(tabId, url),
  onCreateTab: (url, { active }) => openMyTab(url, active), // return its tab id
});
extensions.attachController(controller);
await extensions.init();

const { plugin, cleanup } = extensions.createFramePlugin(iframeEl);
controller.createFrame(iframeEl, { plugins: [plugin] });
// when the iframe goes away
cleanup();
```

## Devtools

`<Frame devtools>` (and the `devtools` prop on `<Tabs>`) opens a [Chii](https://github.com/liriliri/chii)
devtools panel next to the page. Install the optional peer dependencies to use it; Chemical's server and
Vite plugin serve their assets at `/chii/` and `/chobitsu/`:

```bash
pnpm add chii chobitsu
```

While devtools are attached, the page's Content-Security-Policy header is
dropped for that document so console expressions work on sites that forbid
`eval`, as they do in Chrome's own DevTools.

## Internal pages

`InternalUrlsPlugin` serves `internal://` pages. HTML routes render in an
unsandboxed `srcdoc` iframe on your app's origin, so escape anything you put
into `html` from `params` or `searchParams`: unescaped input there is an XSS on
the whole app.

## Adblock

`adblock` on `<Chemical>` or `<Frame>` accepts `true` (the bundled HaGeZi list), a raw ruleset string or
array, an options object (`{ rawRulesets, extraRulesets, includeDefault, onBlock, ... }`), a plugin
instance, or a function `({ chemical, AdblockPlugin }) => plugin`. The bundled list is loaded on demand
and shared by every frame.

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
