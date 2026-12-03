import { ManagedPlugin } from "@mercuryworkshop/scramjet-controller";
import type { Frame } from "@mercuryworkshop/scramjet-controller";
import { onInitPost, onInitPre, type FrameKind, type FramePluginInfo } from "./frames";
import { onFetchPreresponse, onFetchRequest, onFetchResponse } from "./network";
import type { ExtensionsEngine } from "./engine";

/** The one plugin identity Chemical uses for browser-extension support. */
export const EXTENSIONS_PLUGIN_NAME = "chemical-extensions";

export interface FramePluginOptions {
  tabId?: number | null;
  kind?: FrameKind;
}

/**
 * One per Scramjet Frame. Browser tabs pass the Chemical tab id; the engine
 * creates its own instances for background pages, popups and offscreen
 * documents. Wires Scramjet's frame-init hooks (extension contexts, content
 * scripts, navigation tracking) and fetch hooks (extension resources,
 * declarativeNetRequest, webRequest).
 */
export class ExtensionsFramePlugin extends ManagedPlugin {
  readonly extensions: ExtensionsEngine;
  readonly info: FramePluginInfo;

  constructor(extensions: ExtensionsEngine, tabIdOrOptions: number | null | FramePluginOptions = null) {
    super(EXTENSIONS_PLUGIN_NAME, []);
    this.extensions = extensions;
    this.info =
      tabIdOrOptions !== null && typeof tabIdOrOptions === "object"
        ? { kind: tabIdOrOptions.kind ?? "tab", tabId: tabIdOrOptions.tabId ?? null }
        : { kind: "tab", tabId: tabIdOrOptions };
  }

  install(frame: Frame): void {
    super.install(frame);
    const s = this.extensions;
    this.tap(frame.hooks.init.pre, (ctx) => {
      if (!ctx?.window) return;
      try {
        onInitPre(s, this.info, ctx);
      } catch (e) {
        console.error("[chemical:extensions] frame init (pre) failed", e);
      }
    });
    this.tap(frame.hooks.init.post, (ctx) => {
      if (!ctx?.window) return;
      try {
        onInitPost(s, this.info, ctx);
      } catch (e) {
        console.error("[chemical:extensions] frame init (post) failed", e);
      }
    });
    this.tap(frame.hooks.fetch.request, async (ctx, props) => {
      try {
        await onFetchRequest(s, this.info, ctx as never, props as never);
      } catch (e) {
        console.error("[chemical:extensions] request hook failed", e);
      }
    });
    this.tap(frame.hooks.fetch.preresponse, (ctx, props) => {
      try {
        onFetchPreresponse(s, ctx as never, props as never);
      } catch (e) {
        console.error("[chemical:extensions] preresponse hook failed", e);
      }
    });
    this.tap(frame.hooks.fetch.response, (ctx, props) => {
      try {
        onFetchResponse(s, ctx as never, props as never);
      } catch (e) {
        console.error("[chemical:extensions] response hook failed", e);
      }
    });
  }
}
