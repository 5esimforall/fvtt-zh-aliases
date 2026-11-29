/**
 * Minimal Foundry configuration augmentations for fvtt-zh-aliases.
 * Core Foundry globals and types are provided by `fvtt-types`.
 */

import type {
  AdapterApi,
  CprGlobal,
  MiscCatalogContext,
  TruesightApi,
  TruesightChangedEvent
} from "./aliases.d.ts";

declare module "fvtt-types/configuration" {
  interface ModuleConfig {
    truesight: {
      api?: TruesightApi;
    };
    "cpr-zh-aliases": {
      api?: AdapterApi;
    };
    "gps-zh-aliases": {
      api?: AdapterApi;
    };
    "misc-zh-aliases": {
      api?: AdapterApi;
    };
  }

  namespace Hooks {
    interface HookConfig {
      cprReady: () => void | Promise<void>;
      truesightChanged: (change?: TruesightChangedEvent) => void;
    }
  }
}

declare global {
  interface CONFIG {
    chrisPremades?: {
      renamedItems?: Record<string, string>;
    };
    "midi-item-showcase-community"?: {
      automations?: MiscCatalogContext["automations"];
    };
  }

  var chrisPremades: CprGlobal | undefined;
}
