import type { ExtensionContext, ExtensionState } from "../registry";
import type { ExtensionsEngine } from "../engine";

export interface Env {
  s: ExtensionsEngine;
  ctx: ExtensionContext;
  ext: ExtensionState;
}

export type Namespace = Record<string, unknown>;
