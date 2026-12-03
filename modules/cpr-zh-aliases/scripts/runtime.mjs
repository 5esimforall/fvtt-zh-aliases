// @ts-check

import {installLookupFallback} from './shared/medkit-lookup.mjs';
import {buildMonsterCatalogFromPacks, collectPackFolders, isNpcMonsterItem, lookupScope, resolveMonsterLookup, yieldTurn} from './shared/adapter-runtime.mjs';

/**
 * @typedef {import('../../../types/aliases.d.ts').AdapterReport} AdapterReport
 * @typedef {import('../../../types/aliases.d.ts').AliasPlan} AliasPlan
 * @typedef {import('../../../types/aliases.d.ts').AliasScope} AliasScope
 * @typedef {import('../../../types/aliases.d.ts').CorpusItemMetadata} CorpusItemMetadata
 * @typedef {import('../../../types/aliases.d.ts').CorpusItemRow} CorpusItemRow
 * @typedef {import('../../../types/aliases.d.ts').CorpusSnapshot} CorpusSnapshot
 * @typedef {import('../../../types/aliases.d.ts').CprActivateOptions} CprActivateOptions
 * @typedef {import('../../../types/aliases.d.ts').CprControllerApi} CprControllerApi
 * @typedef {import('../../../types/aliases.d.ts').CprControllerOptions} CprControllerOptions
 * @typedef {import('../../../types/aliases.d.ts').CprCorpus} CprCorpus
 * @typedef {import('../../../types/aliases.d.ts').CprGlobal} CprGlobal
 * @typedef {import('../../../types/aliases.d.ts').CprMacroMap} CprMacroMap
 * @typedef {import('../../../types/aliases.d.ts').MonsterCatalog} MonsterCatalog
 * @typedef {import('../../../types/aliases.d.ts').NameEvidenceEntry} NameEvidenceEntry
 * @typedef {import('../../../types/aliases.d.ts').NamePair} NamePair
 * @typedef {import('../../../types/aliases.d.ts').PackMapLike} PackMapLike
 * @typedef {import('../../../types/aliases.d.ts').RulesEdition} RulesEdition
 * @typedef {{ identifier?: string, rules?: unknown, aliases?: readonly string[] }} CprItemInfo
 * @typedef {{
 *   corpus: CprCorpus,
 *   groups: Map<string, NameEvidenceEntry[]>,
 *   pairs: NamePair[],
 *   pairKnownNames: Set<string>,
 *   externalAliases: Record<string, unknown>,
 *   plans: Map<string, AliasPlan>,
 *   sourcesCache: Map<string, Set<string>>,
 *   monsterCatalog?: MonsterCatalog
 * }} CprScopedState
 * @typedef {{ report: AdapterReport, aliases?: undefined } | {
 *   report: AdapterReport,
 *   aliases: Map<string, string>,
 *   corpus: CprCorpus,
 *   groups: Map<string, NameEvidenceEntry[]>,
 *   pairs: NamePair[],
 *   pairKnownNames: Set<string>
 * }} ComputeGlobalPlanResult
 */

const lookupPacks = [
  'spells', 'items', 'feats', 'classFeatures', 'actions', 'raceFeatures',
  'speciesFeatures', 'miscellaneous', 'otherFeatures', 'monsterFeatures'
];
const DEFAULT_ITEM_TYPES = ['weapon', 'equipment', 'consumable', 'tool', 'backpack', 'loot'];
export const CPR_FIELDS = ['flags.chris-premades.info.identifier', 'flags.chris-premades.info.rules',
  'flags.chris-premades.info.aliases', 'folder'];
const extraTranslations = ['chris-premades.CPRActions', 'chris-premades.CPRActions2024'];

/**
 * @param {CorpusItemRow | CorpusItemMetadata} row
 * @returns {CprItemInfo | undefined}
 */
function cprInfo(row) {
  const cprFlags = row.flags?.['chris-premades'];
  if (!cprFlags || typeof cprFlags !== 'object') return undefined;
  const info = /** @type {{ info?: unknown }} */ (cprFlags).info;
  return info && typeof info === 'object' ? /** @type {CprItemInfo} */ (info) : undefined;
}

/**
 * @param {CprGlobal} cpr
 * @param {PackMapLike | null | undefined} packs
 * @param {{ rules?: RulesEdition | null, includeMonster?: boolean }} [options]
 * @returns {Map<string, Set<CprMacroMap | undefined>>}
 */
function lookupSources(cpr, packs, {rules = null, includeMonster = true} = {}) {
  const roles = lookupPacks.filter(role => includeMonster || role !== 'monsterFeatures');
  if (cpr.utils?.genericUtils?.getCPRSetting?.('thirdParty')) {
    roles.push('thirdPartySpells', 'thirdPartyClassFeatures', 'thirdPartyFeats', 'thirdPartyItems');
  }
  /** @type {Map<string, Set<CprMacroMap | undefined>>} */
  const sources = new Map();
  const constants = cpr.utils?.constants;
  if (!constants) return sources;
  /** @type {Array<[Record<string, string | undefined> | undefined, CprMacroMap | undefined]>} */
  const editions = rules === '2014' ? [[constants.packs, cpr.legacyMacros]]
    : rules === '2024' ? [[constants.modernPacks, cpr.macros]]
    : [[constants.packs, cpr.legacyMacros], [constants.modernPacks, cpr.macros]];
  for (const [ids, macros] of editions) {
    if (!ids) continue;
    for (const role of roles) {
      const id = ids[role];
      if (!id) continue;
      const pack = packs?.get(id);
      if (!pack?.visible || pack.documentName !== 'Item') continue;
      let set = sources.get(id);
      if (!set) {
        set = new Set();
        sources.set(id, set);
      }
      set.add(macros);
    }
  }
  return sources;
}

/**
 * @param {CprGlobal} cpr
 * @param {PackMapLike | null | undefined} packs
 * @param {CorpusSnapshot['indexes']} indexes
 * @returns {MonsterCatalog}
 */
function buildCprMonsterCatalog(cpr, packs, indexes) {
  const folders = collectPackFolders(packs);
  /** @type {Array<{ rules: RulesEdition, packId: string, extraKeys: (row: CorpusItemRow) => string[] }>} */
  const specs = [];
  /** @type {Array<[RulesEdition, string | undefined, CprMacroMap | undefined]>} */
  const entries = [
    ['2014', cpr.utils?.constants?.packs?.monsterFeatures, cpr.legacyMacros],
    ['2024', cpr.utils?.constants?.modernPacks?.monsterFeatures, cpr.macros]
  ];
  for (const [rules, packId, macros] of entries) {
    if (!packId) continue;
    specs.push({
      rules,
      packId,
      extraKeys: row => {
        const info = cprInfo(row);
        /** @type {string[]} */
        const extra = [];
        for (const alias of Array.isArray(info?.aliases) ? info.aliases : []) {
          if (typeof alias === 'string') extra.push(alias);
        }
        const macro = info?.identifier ? macros?.[info.identifier] : undefined;
        if (typeof macro?.name === 'string') extra.push(macro.name);
        for (const alias of Array.isArray(macro?.aliases) ? macro.aliases : []) {
          if (typeof alias === 'string') extra.push(alias);
        }
        return extra;
      }
    });
  }
  return buildMonsterCatalogFromPacks(indexes, folders, specs);
}

/**
 * @param {Map<string, Set<CprMacroMap | undefined>>} sources
 * @param {CorpusSnapshot['indexes']} indexes
 * @param {readonly string[] | null} [types]
 * @returns {Set<string>}
 */
function lookupNames(sources, indexes, types = null) {
  /** @type {Set<string>} */
  const names = new Set();
  /** @param {{ name?: unknown, aliases?: unknown } | undefined} entry */
  function add(entry) {
    if (typeof entry?.name === 'string') names.add(entry.name);
    for (const alias of Array.isArray(entry?.aliases) ? entry.aliases : []) {
      if (typeof alias === 'string') names.add(alias);
    }
  }
  for (const [id, macros] of sources) for (const row of indexes.get(id)?.values() ?? []) {
    if (types && row.type && !types.includes(row.type)) continue;
    const info = cprInfo(row);
    add({name: row.name, aliases: info?.aliases});
    if (info?.identifier) for (const list of macros) add(list?.[info.identifier]);
  }
  return names;
}

/**
 * @param {CorpusItemRow | CorpusItemMetadata} row
 * @param {CprGlobal} cpr
 * @returns {string[]}
 */
export function macroNames(row, cpr) {
  const info = cprInfo(row);
  const identifier = info?.identifier;
  if (!identifier) return [];
  const edition = info.rules ?? row.system?.source?.rules;
  const lists = edition === 'legacy' || edition === '2014' ? [cpr.legacyMacros]
    : edition === 'modern' || edition === '2024' ? [cpr.macros] : [cpr.macros, cpr.legacyMacros];
  return [...new Set(lists.map(list => list?.[identifier]?.name).filter(name => typeof name === 'string'))];
}

/**
 * @param {Record<string, unknown> | null | undefined} renamedItems
 * @param {Map<string, string>} owned
 * @returns {Record<string, unknown>}
 */
function readExternalAliases(renamedItems, owned) {
  /** @type {Record<string, unknown>} */
  const external = Object.create(null);
  if (!renamedItems || ![null, Object.prototype].includes(Object.getPrototypeOf(renamedItems))) return external;
  for (const [key, value] of Object.entries(renamedItems)) {
    if (owned.get(key) === value) continue;
    external[key] = value;
  }
  return external;
}

/**
 * @param {CprControllerOptions} options
 * @returns {Promise<ComputeGlobalPlanResult>}
 */
async function computeGlobalPlan({core, cpr, renamedItems, existingAliases, packs, loadCorpus, isCurrent = () => true, idle = false, ...corpusOptions}) {
  const provider = 'cpr';
  if (core?.apiVersion !== 1) return {report: {provider, status: 'unsupported-core'}};
  if (!renamedItems || ![null, Object.prototype].includes(Object.getPrototypeOf(renamedItems)) ||
      !Object.isExtensible(renamedItems) || !cpr?.utils?.constants?.packs ||
      !cpr.utils.constants.modernPacks || typeof cpr.utils.genericUtils?.getCPRSetting !== 'function') {
    return {report: {provider, status: 'unsupported-cpr'}};
  }
  try {
    const sources = lookupSources(cpr, packs);
    if (!sources.size) return {report: {provider, status: 'no-visible-candidates'}};
    /** @type {CprCorpus} */
    let corpus;
    if (loadCorpus) {
      corpus = await loadCorpus({fields: CPR_FIELDS});
    } else {
      const {loadTitleIndex, loadGrouping, localItems} = corpusOptions;
      if (!packs || typeof loadTitleIndex !== 'function' || typeof loadGrouping !== 'function') {
        throw new TypeError('Missing corpus loader');
      }
      corpus = await core.readCorpus({
        packs,
        loadTitleIndex,
        loadGrouping,
        ...(localItems ? {localItems} : {}),
        fields: CPR_FIELDS
      });
    }
    if (!isCurrent() || corpus.isCurrent?.() === false) return {report: {provider, status: 'superseded'}};
    const names = lookupNames(sources, corpus.indexes);
    if (!names.size) return {report: {provider, status: 'no-visible-candidates'}};
    const pairs = core.collectNamePairs(corpus.sources, corpus.titleIndex, names, extraTranslations);
    await yieldTurn(idle);
    if (!isCurrent() || corpus.isCurrent?.() === false) return {report: {provider, status: 'superseded'}};
    /** @type {Map<string, NameEvidenceEntry[]>} */
    let groups;
    try {
      groups = core.itemGroups(corpus.indexes, corpus.catalogFor, corpus.localItems, row => macroNames(row, cpr));
    } catch (error) {
      return {report: {provider, ...core.sourceError(error, 'truesight')}};
    }
    await yieldTurn(idle);
    if (!isCurrent() || corpus.isCurrent?.() === false) return {report: {provider, status: 'superseded'}};
    // CPR's single exact-key table requires agreement across types and editions.
    const {aliases, report} = core.planAliases({pairs, lookupNames: names, existingAliases: existingAliases ?? renamedItems, groups});
    if (!isCurrent() || corpus.isCurrent?.() === false) return {report: {provider, status: 'superseded'}};
    return {report: {...report, provider, grouping: 'truesight'}, aliases, corpus, groups, pairs, pairKnownNames: names};
  } catch (error) {
    return {report: {provider, ...core.sourceError(error)}};
  }
}

/**
 * @param {CprActivateOptions} options
 * @returns {Promise<AdapterReport>}
 */
export async function activate({onRegister = () => {}, ...options}) {
  const result = await computeGlobalPlan(options);
  if (!result.aliases || !options.renamedItems) return result.report;
  let registered = 0;
  for (const [displayName, lookupName] of result.aliases) {
    if (displayName in options.renamedItems) continue;
    options.renamedItems[displayName] = lookupName;
    onRegister(displayName, lookupName);
    registered++;
  }
  return {...result.report, registered};
}

/** Retract only entries installed by this adapter. A late asynchronous build
 * cannot publish names based on a superseded review.
 * @param {CprControllerOptions} options
 * @returns {CprControllerApi}
 */
export function createController(options) {
  /** @type {Map<string, string>} */
  const owned = new Map();
  /** @type {CprScopedState | null} */
  let scopedState = null;
  /** @type {(() => void) | null} */
  let stopLookup = null;
  const clear = () => {
    for (const [key, value] of owned) if (options.renamedItems && options.renamedItems[key] === value) delete options.renamedItems[key];
    owned.clear();
  };
  /** @type {CprControllerApi} */
  const api = {
    report: {provider: 'cpr', status: 'loading'},
    refresh: async () => (api.report = {provider: 'cpr', status: 'unsupported-core'}),
    stop: () => { clear(); scopedState = null; api.report = {provider: 'cpr', status: 'stopped'}; }
  };
  if (typeof options.core?.createRefreshQueue !== 'function') {
    return api;
  }
  const core = options.core;
  /**
   * @param {CprScopedState} targetState
   * @param {CprGlobal} cpr
   * @param {unknown} thirdParty
   * @param {AliasScope} scope
   * @returns {AliasPlan}
   */
  function planScoped(targetState, cpr, thirdParty, scope) {
    const key = JSON.stringify([Boolean(thirdParty), scope.rules, scope.type,
      scope.category ?? null, scope.excludeCategories ?? null, scope.actorType ?? null]);
    const existing = targetState.plans.get(key);
    if (existing) return existing;
    const sourceKey = JSON.stringify([Boolean(thirdParty), scope.rules, scope.actorType ?? null, scope.types]);
    let names = targetState.sourcesCache.get(sourceKey);
    if (!names) {
      const sources = lookupSources(cpr, options.packs, {
        rules: scope.rules,
        includeMonster: scope.actorType !== 'character'
      });
      names = lookupNames(sources, targetState.corpus.indexes, scope.types);
      targetState.sourcesCache.set(sourceKey, names);
    }
    let missingIdKey = false;
    for (const name of names) {
      if (!targetState.pairKnownNames.has(name) && /^[A-Za-z0-9]{16}$/.test(name)) {
        targetState.pairKnownNames.add(name);
        missingIdKey = true;
      }
    }
    if (missingIdKey) {
      targetState.pairs = core.collectNamePairs(targetState.corpus.sources, targetState.corpus.titleIndex, targetState.pairKnownNames, extraTranslations);
    }
    const planned = core.planAliases({
      pairs: targetState.pairs,
      lookupNames: names,
      existingAliases: targetState.externalAliases,
      groups: targetState.groups,
      scope
    });
    targetState.plans.set(key, planned);
    return planned;
  }
  /**
   * @param {any} item
   * @param {any} lookupOptions
   * @returns {import('../../../types/aliases.d.ts').LookupResolution}
   */
  function resolve(item, lookupOptions) {
    const valid = scopedState?.corpus.isAccessCurrent
      ? scopedState.corpus.isAccessCurrent()
      : scopedState?.corpus.isCurrent?.() !== false;
    if (scopedState && !valid) scopedState = null;
    if (!scopedState) return null;
    const cpr = options.cpr;
    const utils = cpr?.utils;
    const getCPRSetting = utils?.genericUtils?.getCPRSetting;
    if (!cpr || !utils || typeof getCPRSetting !== 'function') return null;
    const enabledSources = getCPRSetting('additionalCompendiums');
    if (enabledSources && typeof enabledSources === 'object' && !Object.hasOwn(enabledSources, 'chris-premades')) return null;
    if (isNpcMonsterItem(item)) {
      const rules = core.rulesEdition(lookupOptions?.rules ?? 'legacy');
      if (!rules) return null;
      scopedState.monsterCatalog ??= buildCprMonsterCatalog(cpr, options.packs, scopedState.corpus.indexes);
      return resolveMonsterLookup({
        corpus: scopedState.corpus,
        catalog: scopedState.monsterCatalog,
        item,
        options: lookupOptions,
        rules
      });
    }
    if (!/\p{Script=Han}/u.test(item.name)) return null;
    const itemTypes = Array.isArray(utils.constants?.itemTypes) ? utils.constants.itemTypes : DEFAULT_ITEM_TYPES;
    const scope = lookupScope(item, lookupOptions, core, itemTypes);
    if (!scope) return null;
    const planned = planScoped(scopedState, cpr, getCPRSetting('thirdParty'), scope);
    return (typeof core.resolveItemAlias === 'function'
      ? core.resolveItemAlias(planned, item) : planned.aliases.get(item.name)) ?? null;
  }
  const queue = core.createRefreshQueue({
    invalidate: opts => {
      if (opts?.retract) {
        clear();
        scopedState = null;
        api.report = {provider: 'cpr', status: 'loading'};
      }
    },
    build: async (isCurrent, buildOptions) => {
      const externalAliases = readExternalAliases(options.renamedItems, owned);
      const result = await computeGlobalPlan({
        ...options, existingAliases: externalAliases, isCurrent, idle: Boolean(buildOptions?.idle)
      });
      if (!isCurrent() || result.report.status === 'superseded') return;
      if (!result.aliases || !options.renamedItems) {
        clear();
        scopedState = null;
        api.report = result.report;
        return;
      }
      const nextAliases = result.aliases;
      for (const [key, value] of [...owned]) {
        if (nextAliases.get(key) === value) continue;
        if (options.renamedItems[key] === value) delete options.renamedItems[key];
        owned.delete(key);
      }
      let registered = 0;
      for (const [displayName, lookupName] of nextAliases) {
        if (displayName in options.renamedItems) {
          if (owned.get(displayName) === lookupName) registered++;
          continue;
        }
        options.renamedItems[displayName] = lookupName;
        owned.set(displayName, lookupName);
        registered++;
      }
      /** @type {CprScopedState} */
      const nextScoped = {
        corpus: result.corpus,
        groups: result.groups,
        pairs: result.pairs,
        pairKnownNames: result.pairKnownNames,
        externalAliases,
        plans: new Map(),
        sourcesCache: new Map()
      };
      const compendiumUtils = options.cpr?.utils?.compendiumUtils;
      const getCPRSetting = options.cpr?.utils?.genericUtils?.getCPRSetting;
      const getSourceFn = options.cpr?.utils?.itemUtils?.getSource;
      if (typeof compendiumUtils?.getAllAutomations === 'function' && typeof getCPRSetting === 'function' && !stopLookup) {
        stopLookup = installLookupFallback({
          compendiumUtils,
          source: 'chris-premades',
          resolve,
          isActive: options.isActive ?? (() => true),
          getSourceOrder: () => Object.keys(getCPRSetting('additionalCompendiums') ?? {}),
          getAppliedSource: typeof getSourceFn === 'function' ? item => getSourceFn(item) : undefined,
          onError: error => { api.lastLookupError = {status: 'lookup-error', detail: String(error)}; }
        });
      }
      scopedState = nextScoped;
      api.report = {...result.report, registered};
    }
  });
  api.refresh = async opts => { await queue.request(opts); return api.report; };
  api.stop = () => {
    queue.stop();
    clear();
    scopedState = null;
    stopLookup?.();
    stopLookup = null;
    api.report = {provider: 'cpr', status: 'stopped'};
  };
  return api;
}
