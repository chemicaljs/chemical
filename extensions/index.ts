export { ExtensionsEngine, type ExtensionsEngineOptions, type NewTabOverride, type DownloadItem } from "./engine";
export { ExtensionsFramePlugin, EXTENSIONS_PLUGIN_NAME, type FramePluginOptions } from "./framePlugin";
export { findMatchingCommand, triggerCommand, shortcutMatches, type MatchedCommand } from "./commands";
export { matchPattern, urlMatchesPatterns } from "./matchPatterns";
export { extensionOrigin, extensionUrl, parseExtensionUrl, displayExtensionUrl, normalizeExtensionUrl } from "./urls";
export { BLOCKED_HEADER } from "./network";
export { isChromeWebStore, chromeUserAgent } from "./webstore";
export type { InstalledExtensionSummary } from "./extensions";
export type { ContextInfo } from "./api/contextMenus";
export type {
  ChromeManifest,
  ContextMenuEntry,
  ContextMenuShowRequest,
  DNRDecision,
  DNRRule,
  NotificationOptions,
  ExtensionsHostBindings,
  TabInfo,
} from "./types";
