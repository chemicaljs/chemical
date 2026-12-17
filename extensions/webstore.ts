// Chrome Web Store compatibility. The store refuses to show the install UI to
// anything it doesn't recognise as Chrome, so requests to its pages are given a
// Chrome user agent / client hints and the page's `navigator` is patched to
// match. Only the store's own hosts are affected.
//
// The store also drives installation through privileged `chrome.webstorePrivate`
// APIs. Those are normally provided by Chrome itself, so store pages get a small
// bridge that installs CRX packages through the extension engine.

import type { ExtensionsEngine } from "./engine";
import type { ChromeManifest } from "./types";
import { extensionUrl } from "./urls";

const CHROME_VERSION = "140.0.0.0";
const CHROME_OS = "Chrome OS";
const WINDOWS = "Windows";
const MACOS = "macOS";
const LINUX = "Linux";

export type ChromePlatform =
  typeof WINDOWS | typeof MACOS | typeof LINUX | typeof CHROME_OS;

export interface ChromeSpoofOptions {
  /** Full Chrome version, e.g. "140.0.0.0". */
  version?: string;
  /** Platform to report. Defaults to the host platform. */
  platform?: string;
}

export type RawHeaders = [string, string][];

/** True for chromewebstore.google.com and the legacy chrome.google.com/webstore pages. */
export function isChromeWebStore(input: URL | string): boolean {
  let url: URL;
  try {
    url = input instanceof URL ? input : new URL(String(input));
  } catch {
    return false;
  }
  const host = url.hostname.toLowerCase();
  if (host === "chromewebstore.google.com") return true;
  if (host === "chrome.google.com" && /(^|\/)webstore(\/|$)/.test(url.pathname))
    return true;
  return false;
}

function normalizePlatform(platform?: string): ChromePlatform {
  const value = String(platform ?? "").toLowerCase();
  if (value.startsWith("win")) return WINDOWS;
  if (value.startsWith("mac")) return MACOS;
  if (value.includes("cros") || value.includes("chrome os")) return CHROME_OS;
  if (value.startsWith("linux") || value === "x11") return LINUX;
  return detectPlatform();
}

function detectPlatform(): ChromePlatform {
  const nav = typeof navigator !== "undefined" ? navigator : undefined;
  const source = `${nav?.platform ?? ""} ${nav?.userAgent ?? ""}`;
  if (/CrOS/i.test(source)) return CHROME_OS;
  if (/Win/i.test(source)) return WINDOWS;
  if (/Mac/i.test(source)) return MACOS;
  return LINUX;
}

function userAgentPlatform(platform: ChromePlatform): string {
  switch (platform) {
    case WINDOWS:
      return "Windows NT 10.0; Win64; x64";
    case MACOS:
      return "Macintosh; Intel Mac OS X 10_15_7";
    case CHROME_OS:
      return "X11; CrOS x86_64 14541.0.0";
    default:
      return "X11; Linux x86_64";
  }
}

function navigatorPlatform(platform: ChromePlatform): string {
  switch (platform) {
    case WINDOWS:
      return "Win32";
    case MACOS:
      return "MacIntel";
    default:
      return "Linux x86_64";
  }
}

function majorVersion(version: string): string {
  return version.split(".")[0] || version;
}

/** A Chrome desktop user agent string. Exported so hosts can keep their own UI consistent. */
export function chromeUserAgent(options: ChromeSpoofOptions = {}): string {
  const version = options.version ?? CHROME_VERSION;
  const platform = normalizePlatform(options.platform);
  return `Mozilla/5.0 (${userAgentPlatform(platform)}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${version} Safari/537.36`;
}

export function chromeBrands(
  version = CHROME_VERSION,
): { brand: string; version: string }[] {
  const major = majorVersion(version);
  return [
    { brand: "Not/A)Brand", version: "99" },
    { brand: "Chromium", version: major },
    { brand: "Google Chrome", version: major },
  ];
}

function clientHints(options: ChromeSpoofOptions): Record<string, string> {
  const version = options.version ?? CHROME_VERSION;
  const platform = normalizePlatform(options.platform);
  const brands = chromeBrands(version)
    .map(({ brand, version: v }) => `"${brand}";v="${v}"`)
    .join(", ");
  return {
    "sec-ch-ua": brands,
    "sec-ch-ua-mobile": "?0",
    "sec-ch-ua-platform": `"${platform}"`,
  };
}

const HEADER_CASING: Record<string, string> = {
  "user-agent": "User-Agent",
  "sec-ch-ua": "Sec-CH-UA",
  "sec-ch-ua-mobile": "Sec-CH-UA-Mobile",
  "sec-ch-ua-platform": "Sec-CH-UA-Platform",
};

/**
 * Replace (or add) the handful of headers the store checks for Chrome. Returns a
 * new array so callers don't have to worry about mutating the original.
 */
export function spoofChromeHeaders(
  headers: RawHeaders = [],
  options: ChromeSpoofOptions = {},
): RawHeaders {
  const version = options.version ?? CHROME_VERSION;
  const replacement = new Map<string, string>([
    ["user-agent", chromeUserAgent({ ...options, version })],
    ...Object.entries(clientHints({ ...options, version })),
  ]);
  const written = new Set<string>();
  const out: RawHeaders = [];
  for (const [name, value] of headers) {
    const key = name.toLowerCase();
    if (!replacement.has(key)) {
      out.push([name, value]);
      continue;
    }
    if (written.has(key)) continue;
    written.add(key);
    out.push([HEADER_CASING[key] ?? name, replacement.get(key)!]);
  }
  for (const [key, value] of replacement) {
    if (!written.has(key)) out.push([HEADER_CASING[key] ?? key, value]);
  }
  return out;
}

function define(target: object, property: string, get: () => unknown): void {
  try {
    Object.defineProperty(target, property, { configurable: true, get });
  } catch {
    // Some properties are non-configurable in hardened browsers.
  }
}

/**
 * Patch `navigator` inside a Web Store page so scripts that sniff the browser
 * see desktop Chrome (user agent, vendor, platform, client hints).
 */
export function spoofChromeNavigator(
  win: Window,
  options: ChromeSpoofOptions = {},
): void {
  const version = options.version ?? CHROME_VERSION;
  const platform = normalizePlatform(options.platform);
  const nav = win.navigator;
  if (!nav) return;
  const userAgent = chromeUserAgent({ ...options, version, platform });
  const brands = chromeBrands(version);

  define(nav, "userAgent", () => userAgent);
  define(nav, "appVersion", () => userAgent.replace(/^Mozilla\//, ""));
  define(nav, "vendor", () => "Google Inc.");
  define(nav, "platform", () => navigatorPlatform(platform));
  define(nav, "userAgentData", () => ({
    brands,
    mobile: false,
    platform,
    getHighEntropyValues: async (hints: string[] = []) => {
      const values: Record<string, unknown> = {
        brands,
        mobile: false,
        platform,
      };
      if (hints.includes("platformVersion")) values.platformVersion = "10.0.0";
      if (hints.includes("architecture")) values.architecture = "x86";
      if (hints.includes("bitness")) values.bitness = "64";
      if (hints.includes("model")) values.model = "";
      if (hints.includes("uaFullVersion") || hints.includes("fullVersionList"))
        values.uaFullVersion = version;
      if (hints.includes("fullVersionList")) values.fullVersionList = brands;
      if (hints.includes("wow64")) values.wow64 = false;
      return values;
    },
    toJSON() {
      return { brands, mobile: false, platform };
    },
  }));

  const realm = win as Window & typeof globalThis & { chrome?: unknown };
  if (!realm.chrome) {
    try {
      realm.chrome = {
        runtime: {},
        app: {
          isInstalled: false,
          InstallState: {
            DISABLED: "disabled",
            INSTALLED: "installed",
            NOT_INSTALLED: "not_installed",
          },
          RunningState: {
            CANNOT_RUN: "cannot_run",
            READY_TO_RUN: "ready_to_run",
            RUNNING: "running",
          },
        },
      };
    } catch {
      // ignore
    }
  }
}

const EXTENSION_ID_RE = /^[a-p]{32}$/;

export interface WebStoreInstallDetails {
  id?: string;
  manifest?: string;
  iconUrl?: string;
  localizedName?: string;
  locale?: string;
  [key: string]: unknown;
}

interface StoreExtension {
  id: string;
  manifest: ChromeManifest;
  enabled: boolean;
}

interface TransportResponse {
  body: BodyInit | null;
  headers: [string, string][];
  status: number;
  statusText: string;
}

interface Transport {
  request(
    url: URL,
    method: string,
    body: BodyInit | null,
    headers: [string, string][],
    signal?: AbortSignal,
  ): Promise<TransportResponse>;
}

type Listener = (...args: unknown[]) => void;

function normalizeExtensionId(value: unknown): string | null {
  const id = String(value ?? "").toLowerCase();
  return EXTENSION_ID_RE.test(id) ? id : null;
}

/** The update service URL Chrome itself uses to download a Web Store CRX. */
export function webStoreCrxUrl(id: string, version = CHROME_VERSION): string {
  return `https://clients2.google.com/service/update2/crx?response=redirect&acceptformat=crx2,crx3&prodversion=${encodeURIComponent(version)}&x=id%3D${encodeURIComponent(id)}%26installsource%3Dondemand%26uc`;
}

function createEvent() {
  const listeners = new Set<Listener>();
  return {
    addListener(listener: Listener) {
      if (typeof listener === "function") listeners.add(listener);
    },
    removeListener(listener: Listener) {
      listeners.delete(listener);
    },
    hasListener(listener: Listener) {
      return listeners.has(listener);
    },
    dispatch(...args: unknown[]) {
      for (const listener of [...listeners]) {
        try {
          listener(...args);
        } catch (e) {
          console.error("[sapphire] web store listener failed", e);
        }
      }
    },
  };
}

function toWinRealm<T>(win: Window, value: T): T {
  const realm = win as Window & typeof globalThis;
  if (Array.isArray(value)) {
    const arr = new realm.Array();
    for (const item of value) arr.push(toWinRealm(win, item));
    return arr as unknown as T;
  }
  if (value && typeof value === "object") {
    const obj = new realm.Object() as Record<string, unknown>;
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      obj[k] = toWinRealm(win, v);
    }
    return obj as T;
  }
  return value;
}

function storeExtensionInfo(ext: StoreExtension) {
  const icons = Object.entries(ext.manifest.icons ?? {}).map(
    ([size, path]) => ({
      size: Number(size),
      url: extensionUrl(ext.id, path),
    }),
  );
  return {
    id: ext.id,
    name: ext.manifest.name,
    shortName: ext.manifest.short_name ?? ext.manifest.name,
    description: ext.manifest.description ?? "",
    version: ext.manifest.version ?? "",
    mayDisable: true,
    mayEnable: true,
    enabled: ext.enabled,
    ...(ext.enabled ? {} : { disabledReason: "unknown" }),
    isApp: false,
    type: "extension",
    homepageUrl:
      typeof ext.manifest.homepage_url === "string"
        ? ext.manifest.homepage_url
        : "",
    updateUrl: "",
    offlineEnabled: false,
    optionsUrl: "",
    icons,
    permissions: [],
    hostPermissions: [],
    installType: "normal",
  };
}

function chromeObject(win: Window): Record<string, unknown> {
  const realm = win as Window &
    typeof globalThis & { chrome?: Record<string, unknown> };
  let chrome = realm.chrome;
  if (!chrome || typeof chrome !== "object") {
    chrome = {};
    try {
      realm.chrome = chrome;
    } catch {
      // ignore
    }
  }
  return chrome;
}

function assign(
  target: Record<string, unknown>,
  key: string,
  value: unknown,
): void {
  try {
    Object.defineProperty(target, key, {
      value,
      configurable: true,
      enumerable: true,
      writable: true,
    });
  } catch {
    try {
      target[key] = value;
    } catch {
      // ignore
    }
  }
}

function setLastError(runtime: Record<string, unknown>, message: string): void {
  try {
    runtime.lastError = { message };
  } catch {
    // ignore
  }
}

function clearLastError(runtime: Record<string, unknown>): void {
  try {
    delete runtime.lastError;
  } catch {
    // ignore
  }
}

function finish<T>(
  win: Window,
  runtime: Record<string, unknown>,
  callback: Listener | null | undefined,
  work: () => Promise<T> | T,
): Promise<T> | undefined {
  const realm = win as Window & typeof globalThis;
  if (callback) {
    void Promise.resolve()
      .then(work)
      .then(
        (result) => {
          clearLastError(runtime);
          if (result === undefined) callback();
          else callback(toWinRealm(win, result));
        },
        (err) => {
          setLastError(
            runtime,
            err instanceof Error ? err.message : String(err),
          );
          callback();
        },
      );
    return undefined;
  }
  return new realm.Promise<T>((resolve, reject) => {
    void Promise.resolve()
      .then(work)
      .then(
        (result) => {
          clearLastError(runtime);
          resolve(toWinRealm(win, result));
        },
        (err) => {
          const message = err instanceof Error ? err.message : String(err);
          setLastError(runtime, message);
          reject(new realm.Error(message));
        },
      );
  });
}

async function transportFor(s: ExtensionsEngine): Promise<Transport | null> {
  const controller = s.controller ?? (await s.waitForController());
  return (controller?.transport as Transport | undefined) ?? null;
}

async function fetchWebStoreCrx(
  s: ExtensionsEngine,
  id: string,
): Promise<ArrayBuffer> {
  const transport = await transportFor(s);
  if (!transport) throw new Error("install_error");
  let url = webStoreCrxUrl(id);
  for (let redirects = 0; redirects < 6; redirects++) {
    const res = await transport.request(new URL(url), "GET", null, []);
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.find(
        ([name]) => name.toLowerCase() === "location",
      )?.[1];
      if (!location) throw new Error("install_error");
      url = new URL(location, url).href;
      continue;
    }
    if (res.status !== 200)
      throw new Error(res.status === 204 ? "unknown_error" : "install_error");
    const buffer = await new Response(res.body, {
      headers: res.headers,
    }).arrayBuffer();
    if (!buffer.byteLength) throw new Error("install_error");
    return buffer;
  }
  throw new Error("install_error");
}

async function installFromWebStore(
  s: ExtensionsEngine,
  id: string,
): Promise<string> {
  if (s.registry.get(id)) return "already_installed";
  const buffer = await fetchWebStoreCrx(s, id);
  const installedId = await s.installExtension(buffer, `${id}.crx`);
  if (installedId !== id) {
    await s.uninstallExtension(installedId);
    return "install_error";
  }
  return "";
}

export function installChromeWebStoreApi(
  s: ExtensionsEngine,
  win: Window,
  _pageUrl?: string,
): void {
  const chrome = chromeObject(win);
  const runtime = (
    chrome.runtime && typeof chrome.runtime === "object" ? chrome.runtime : {}
  ) as Record<string, unknown>;
  assign(chrome, "runtime", runtime);

  const onInstalled = createEvent();
  const onUninstalled = createEvent();
  const onEnabled = createEvent();
  const onDisabled = createEvent();

  let snapshot = new Map<string, boolean>(
    s.registry.list().map((ext) => [ext.id, ext.enabled]),
  );
  const pendingInstalls = new Set<string>();
  let offChange: (() => void) | null = null;

  const isAlive = () => {
    try {
      return !win.closed && Boolean(win.document);
    } catch {
      return false;
    }
  };

  const syncEvents = () => {
    if (!isAlive()) {
      offChange?.();
      offChange = null;
      return;
    }

    const next = new Map<string, boolean>();
    const byId = new Map<string, StoreExtension>();
    for (const ext of s.registry.list()) {
      next.set(ext.id, ext.enabled);
      byId.set(ext.id, ext);
    }

    for (const [id] of snapshot) {
      if (!next.has(id)) {
        snapshot.delete(id);
        onUninstalled.dispatch(id);
      }
    }

    for (const [id, enabled] of next) {
      if (pendingInstalls.has(id)) continue;
      const prevEnabled = snapshot.get(id);
      const ext = byId.get(id)!;
      if (prevEnabled === undefined) {
        snapshot.set(id, enabled);
        onInstalled.dispatch(toWinRealm(win, storeExtensionInfo(ext)));
      } else if (prevEnabled !== enabled) {
        snapshot.set(id, enabled);
        (enabled ? onEnabled : onDisabled).dispatch(
          toWinRealm(win, storeExtensionInfo(ext)),
        );
      }
    }
  };

  offChange = s.onChange(syncEvents);
  win.addEventListener(
    "pagehide",
    () => {
      offChange?.();
      offChange = null;
    },
    { once: true },
  );

  const webstorePrivate = {
    getExtensionStatus(
      id: unknown,
      manifestOrCallback?: unknown,
      maybeCallback?: unknown,
    ) {
      const callback =
        typeof manifestOrCallback === "function"
          ? (manifestOrCallback as Listener)
          : typeof maybeCallback === "function"
            ? (maybeCallback as Listener)
            : null;
      return finish(win, runtime, callback, async () => {
        await s.init();
        const extId = normalizeExtensionId(id);
        const ext = extId ? s.registry.get(extId) : null;
        return ext ? (ext.enabled ? "enabled" : "disabled") : "installable";
      });
    },
    beginInstallWithManifest3(
      details: WebStoreInstallDetails,
      callback?: Listener,
    ) {
      return finish(win, runtime, callback, async () => {
        await s.init();
        const extId = normalizeExtensionId(details?.id);
        if (!extId) return "invalid_id";
        if (s.registry.get(extId)) return "already_installed";
        pendingInstalls.add(extId);
        try {
          const result = await installFromWebStore(s, extId);
          if (result) pendingInstalls.delete(extId);
          return result;
        } catch {
          pendingInstalls.delete(extId);
          return "install_error";
        }
      });
    },
    completeInstall(id: unknown, callback?: Listener) {
      return finish(win, runtime, callback, () => {
        const extId = normalizeExtensionId(id);
        if (extId && pendingInstalls.delete(extId)) {
          queueMicrotask(() => syncEvents());
        }
        return undefined;
      });
    },
    getReferrerChain(callback?: Listener) {
      return finish(win, runtime, callback, () => "EgIIAA==");
    },
    isInIncognitoMode(callback?: Listener) {
      return finish(win, runtime, callback, () => false);
    },
    getFullChromeVersion(callback?: Listener) {
      return finish(win, runtime, callback, () => ({
        version: CHROME_VERSION,
        version_number: CHROME_VERSION,
      }));
    },
    shouldShowEnterprisePromotionBanner(callback?: Listener) {
      return finish(win, runtime, callback, () => false);
    },
    ExtensionStatus: {
      CAN_REQUEST: "can_request",
      REQUEST_PENDING: "request_pending",
      BLOCKED_BY_POLICY: "blocked_by_policy",
      INSTALLABLE: "installable",
      ENABLED: "enabled",
      DISABLED: "disabled",
      TERMINATED: "terminated",
      BLACKLISTED: "blacklisted",
      CUSTODIAN_APPROVAL_REQUIRED: "custodian_approval_required",
      FORCE_INSTALLED: "force_installed",
      DEPRECATED_MANIFEST_VERSION: "deprecated_manifest_version",
      CORRUPTED: "corrupted",
    },
    Result: {
      EMPTY_STRING: "",
      SUCCESS: "success",
      USER_GESTURE_REQUIRED: "user_gesture_required",
      UNKNOWN_ERROR: "unknown_error",
      FEATURE_DISABLED: "feature_disabled",
      UNSUPPORTED_EXTENSION_TYPE: "unsupported_extension_type",
      MISSING_DEPENDENCIES: "missing_dependencies",
      INSTALL_ERROR: "install_error",
      USER_CANCELLED: "user_cancelled",
      INVALID_ID: "invalid_id",
      BLACKLISTED: "blacklisted",
      BLOCKED_BY_POLICY: "blocked_by_policy",
      INSTALL_IN_PROGRESS: "install_in_progress",
      LAUNCH_IN_PROGRESS: "launch_in_progress",
      MANIFEST_ERROR: "manifest_error",
      ICON_ERROR: "icon_error",
      INVALID_ICON_URL: "invalid_icon_url",
      ALREADY_INSTALLED: "already_installed",
      BLOCKED_FOR_CHILD_ACCOUNT: "blocked_for_child_account",
      BLOCKED_BY_EXTENSION_REQUESTS: "blocked_by_extension_requests",
    },
  };

  const management = {
    get(id: unknown, callback?: Listener) {
      return finish(win, runtime, callback, async () => {
        await s.init();
        const extId = String(id ?? "");
        const ext = s.registry.get(extId);
        if (!ext) throw new Error(`Failed to find extension with id ${extId}.`);
        return storeExtensionInfo(ext);
      });
    },
    getAll(callback?: Listener) {
      return finish(win, runtime, callback, async () => {
        await s.init();
        return s.registry.list().map((item) => storeExtensionInfo(item));
      });
    },
    setEnabled(id: unknown, enabled: unknown, callback?: Listener) {
      return finish(win, runtime, callback, async () => {
        await s.init();
        const extId = String(id ?? "");
        const ext = s.registry.get(extId);
        const value = !!enabled;
        if (!ext) throw new Error(`Failed to find extension with id ${extId}.`);
        if (ext.enabled !== value) {
          await s.setExtensionEnabled(extId, value);
          syncEvents();
        }
        return undefined;
      });
    },
    uninstall(
      id: unknown,
      optionsOrCallback?: unknown,
      maybeCallback?: unknown,
    ) {
      const callback =
        typeof optionsOrCallback === "function"
          ? (optionsOrCallback as Listener)
          : typeof maybeCallback === "function"
            ? (maybeCallback as Listener)
            : null;
      return finish(win, runtime, callback, async () => {
        await s.init();
        const extId = String(id ?? "");
        if (!s.registry.get(extId))
          throw new Error(`Failed to find extension with id ${extId}.`);
        await s.uninstallExtension(extId);
        syncEvents();
        return undefined;
      });
    },
    install() {},
    onInstalled,
    onUninstalled,
    onEnabled,
    onDisabled,
    ExtensionType: {
      EXTENSION: "extension",
      HOSTED_APP: "hosted_app",
      PACKAGED_APP: "packaged_app",
      LEGACY_PACKAGED_APP: "legacy_packaged_app",
      THEME: "theme",
      LOGIN_SCREEN_EXTENSION: "login_screen_extension",
    },
    ExtensionInstallType: {
      ADMIN: "admin",
      DEVELOPMENT: "development",
      NORMAL: "normal",
      SIDELOAD: "sideload",
      OTHER: "other",
    },
    ExtensionDisabledReason: {
      UNKNOWN: "unknown",
      PERMISSIONS_INCREASE: "permissions_increase",
    },
    LaunchType: {
      OPEN_AS_REGULAR_TAB: "OPEN_AS_REGULAR_TAB",
      OPEN_AS_PINNED_TAB: "OPEN_AS_PINNED_TAB",
      OPEN_AS_WINDOW: "OPEN_AS_WINDOW",
      OPEN_FULL_SCREEN: "OPEN_FULL_SCREEN",
    },
  };

  assign(chrome, "webstorePrivate", webstorePrivate);
  assign(chrome, "management", management);
}
