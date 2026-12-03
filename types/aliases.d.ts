import type {
  AliasClusterError,
  AliasConflictEntry,
  AliasPlan,
  AliasPlanReport,
  AliasScope,
  CatalogMembershipLookup,
  CatalogStatusState,
  CorpusItemMetadata,
  CorpusItemRow,
  CorpusSnapshot,
  DomainChangeEvent,
  PackIndexLike,
  PackMapLike,
  RawCorpusData,
  RefreshRequestOptions,
  RulesEdition,
  TitleIndex,
  TruesightApi,
  TruesightNamesApi
} from "../../truesight/types/api-v1.d.ts";

export type {
  AliasClusterError,
  AliasConflictEntry,
  AliasPlan,
  AliasPlanReport,
  AliasScope,
  CatalogMembershipLookup,
  CatalogStatusState,
  CorpusItemMetadata,
  CorpusItemRow,
  CorpusSnapshot,
  DomainChangeEvent,
  NameEvidenceEntry,
  NamePair,
  PackIndexLike,
  PackMapLike,
  RawCorpusData,
  RefreshRequestOptions,
  RulesEdition,
  SourceErrorReport,
  TitleIndex,
  TruesightApi,
  TruesightNamesApi
} from "../../truesight/types/api-v1.d.ts";

export interface TruesightChangedEvent extends DomainChangeEvent {
  status?: CatalogStatusState;
  reason?: string;
}

export interface CprMacroEntry {
  name?: string;
  aliases?: readonly string[];
}

export type CprMacroMap = Record<string, CprMacroEntry | undefined>;

export interface CprCompendiumUtils {
  getAllAutomations?: (item: any, options?: any) => Promise<any>;
  getGPSAutomation?: (item: any, options?: any) => Promise<any>;
  getMISCAutomation?: (item: any, options?: any) => Promise<any>;
  getPreferredAutomation?: (item: any, options?: any) => Promise<any>;
  getAppliedOrPreferredAutomation?: (item: any, options?: any) => Promise<any>;
  [key: string]: any;
}

export interface CprUtils {
  constants?: {
    packs?: Record<string, string | undefined>;
    modernPacks?: Record<string, string | undefined>;
    itemTypes?: readonly string[];
  };
  genericUtils?: {
    getCPRSetting?: (key: string) => any;
  };
  compendiumUtils?: CprCompendiumUtils;
  itemUtils?: {
    getSource?: (item: any) => string | undefined;
  };
}

export interface CprGlobal {
  macros?: CprMacroMap;
  legacyMacros?: CprMacroMap;
  utils?: CprUtils;
}

export interface MonsterLookupResolution {
  name: string;
  monster?: string;
}

export type LookupResolution = string | MonsterLookupResolution | null;

export interface LookupFallbackOptions {
  compendiumUtils: CprCompendiumUtils;
  source: string;
  resolve: (item: any, options: any) => LookupResolution;
  isActive?: () => boolean;
  onError?: (error: unknown) => void;
  getSourceOrder?: () => string[];
  getAppliedSource?: (item: any) => string | undefined;
}

export type MonsterFolderFeatureMap = Map<string, string | null>;
export type MonsterEditionCatalog = Map<string, MonsterFolderFeatureMap>;
export type MonsterCatalog = Record<RulesEdition, MonsterEditionCatalog>;
export type PackFolderNameIndex = Map<string, Map<string, string>>;

export interface ProviderDescriptor<TCorpus extends CorpusSnapshot = CorpusSnapshot> {
  id: string;
  source: string;
  lookupMethod: string;
  modeSetting: string;
  catalogNames: (corpus: TCorpus, mode: number, scope: AliasScope) => Set<string>;
  monsterCatalog?: (corpus: TCorpus, mode: number) => MonsterCatalog;
}

export interface AdapterReport {
  provider: string;
  status: string;
  grouping?: string;
  scopes?: Array<AliasPlanReport & { mode: number }>;
  source?: string | null;
  detail?: string;
  registered?: number;
  planned?: number;
  existing?: number;
  unsupported?: number;
  conflicts?: AliasConflictEntry[];
  clusterErrors?: AliasClusterError[];
  scope?: AliasScope | null;
}

export interface AdapterApi {
  report: AdapterReport;
  refresh?: (options?: RefreshRequestOptions) => Promise<AdapterReport>;
  stop?: () => void;
  lastLookupError?: { status: string; detail: string };
}

export interface CprControllerApi extends AdapterApi {
  refresh: (options?: RefreshRequestOptions) => Promise<AdapterReport>;
  stop: () => void;
}

export interface ActivateProviderOptions<TCorpus extends CorpusSnapshot = CorpusSnapshot> {
  provider: ProviderDescriptor<TCorpus>;
  core: TruesightNamesApi | null | undefined;
  cpr: CprGlobal | undefined;
  loadCorpus: () => Promise<TCorpus>;
  isActive?: () => boolean;
}

export interface GpsCorpusSnapshot extends CorpusSnapshot {
  monsterFolders?: PackFolderNameIndex;
}

export type MiscPackFolderIndex = Map<string, Map<string, string>>;

export interface MiscCatalogContext {
  folders?: MiscPackFolderIndex;
  monsterFolders?: PackFolderNameIndex;
  automations?: Record<string, Record<string, { factory?: unknown } | undefined> | undefined>;
}

export interface MiscCorpusSnapshot extends CorpusSnapshot {
  miscCatalog?: MiscCatalogContext;
  monsterFolders?: PackFolderNameIndex;
}

export type CprCorpus = RawCorpusData & Partial<Pick<CorpusSnapshot, "isCurrent" | "isAccessCurrent">>;

export interface CprControllerOptions {
  core: TruesightNamesApi | null | undefined;
  cpr: CprGlobal | undefined;
  renamedItems: Record<string, string> | undefined;
  existingAliases?: Record<string, unknown>;
  packs: PackMapLike | undefined;
  loadCorpus?: (options?: { fields?: readonly string[] }) => Promise<CprCorpus>;
  loadTitleIndex?: () => Promise<TitleIndex | null>;
  loadGrouping?: () => Promise<CatalogMembershipLookup>;
  localItems?: Iterable<CorpusItemRow>;
  isActive?: () => boolean;
  isCurrent?: () => boolean;
  idle?: boolean;
}

export interface CprActivateOptions extends CprControllerOptions {
  onRegister?: (displayName: string, lookupName: string) => void;
}
