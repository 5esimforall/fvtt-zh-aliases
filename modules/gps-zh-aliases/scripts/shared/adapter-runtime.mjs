// Generated from shared/adapter-runtime.mjs. Edit the source, then run npm run build.
// @ts-check

import {installLookupFallback} from './medkit-lookup.mjs';

/**
 * @typedef {import('../../../../types/aliases.d.ts').AdapterApi} AdapterApi
 * @typedef {import('../../../../types/aliases.d.ts').AdapterReport} AdapterReport
 * @typedef {import('../../../../types/aliases.d.ts').AliasPlan} AliasPlan
 * @typedef {import('../../../../types/aliases.d.ts').AliasScope} AliasScope
 * @typedef {import('../../../../types/aliases.d.ts').CorpusSnapshot} CorpusSnapshot
 * @typedef {import('../../../../types/aliases.d.ts').MonsterCatalog} MonsterCatalog
 * @typedef {import('../../../../types/aliases.d.ts').MonsterEditionCatalog} MonsterEditionCatalog
 * @typedef {import('../../../../types/aliases.d.ts').MonsterLookupResolution} MonsterLookupResolution
 * @typedef {import('../../../../types/aliases.d.ts').NameEvidenceEntry} NameEvidenceEntry
 * @typedef {import('../../../../types/aliases.d.ts').NamePair} NamePair
 * @typedef {import('../../../../types/aliases.d.ts').PackFolderNameIndex} PackFolderNameIndex
 * @typedef {import('../../../../types/aliases.d.ts').RulesEdition} RulesEdition
 * @typedef {import('../../../../types/aliases.d.ts').TruesightNamesApi} TruesightNamesApi
 */

/**
 * @template {CorpusSnapshot} [TCorpus=CorpusSnapshot]
 * @typedef {{
 *   corpus: TCorpus,
 *   groups: Map<string, NameEvidenceEntry[]>,
 *   plans: Map<string, AliasPlan>,
 *   pairsCache: Map<number, { pairs: NamePair[], knownNames: Set<string> }>,
 *   monsterCatalogs: Map<number, MonsterCatalog>
 * }} ProviderRuntimeState
 */

/** @type {WeakMap<object, Map<string, Set<string>>>} */
const reverseTitleCache = new WeakMap();
/** @type {WeakMap<object, Map<string, string | null>>} */
const foldedFolderCache = new WeakMap();

/**
 * @param {unknown} value
 * @returns {string}
 */
function cleanText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

/**
 * @param {string} value
 * @returns {boolean}
 */
function hasHan(value) {
  return /\p{Script=Han}/u.test(value);
}

/**
 * @param {unknown} value
 * @returns {string}
 */
export function foldMonsterText(value) {
  return typeof value === 'string'
    ? value.trim().replace(/[’‘]/g, "'").replace(/[–—]/g, '-').replace(/\s+/g, ' ').toLowerCase()
    : '';
}

/**
 * Extract an explicit English suffix/parenthetical from a bilingual display name.
 * Returns empty string for monolingual Han or monolingual Latin inputs.
 * @param {string} value
 * @returns {string}
 */
function splitBilingualEnglish(value) {
  const text = cleanText(value);
  if (!text || !hasHan(text)) return '';
  const parenMatch = text.match(/^\s*[\p{Script=Han}\s·•・\-]+[\(（]\s*([A-Za-z][^\p{Script=Han}()（）]*)\s*[\)）]\s*$/u);
  if (parenMatch) return cleanText(parenMatch[1]);
  const tailMatch = text.match(/^(?=.*\p{Script=Han}).*?[\p{Script=Han}）\)·•・]\s+([A-Za-z][^\p{Script=Han}]*)$/u);
  return tailMatch ? cleanText(tailMatch[1]) : '';
}

/**
 * @param {any} actor
 * @returns {string}
 */
function babeleOriginalName(actor) {
  return cleanText(actor?.flags?.babele?.originalName ?? actor?.prototypeToken?.flags?.babele?.originalName);
}

/**
 * @param {object} corpus
 * @param {Record<string, { titles?: Record<string, unknown> } | undefined> | null | undefined} titleIndex
 * @returns {Map<string, Set<string>>}
 */
function reverseTitlesFor(corpus, titleIndex) {
  let index = reverseTitleCache.get(corpus);
  if (index) return index;
  index = new Map();
  for (const entry of Object.values(titleIndex ?? {})) {
    const titles = entry?.titles;
    if (!titles || typeof titles !== 'object') continue;
    for (const [englishName, translatedName] of Object.entries(titles)) {
      if (typeof englishName !== 'string' || typeof translatedName !== 'string') continue;
      const key = foldMonsterText(translatedName);
      if (!key) continue;
      let set = index.get(key);
      if (!set) {
        set = new Set();
        index.set(key, set);
      }
      set.add(englishName.trim());
    }
  }
  reverseTitleCache.set(corpus, index);
  return index;
}

/**
 * @param {MonsterEditionCatalog} editionCatalog
 * @returns {Map<string, string | null>}
 */
function foldedFoldersFor(editionCatalog) {
  let map = foldedFolderCache.get(editionCatalog);
  if (map) return map;
  map = new Map();
  for (const folderName of editionCatalog.keys()) {
    const key = foldMonsterText(folderName);
    if (!key) continue;
    const existing = map.get(key);
    if (existing === undefined) map.set(key, folderName);
    else if (existing !== null && existing !== folderName) map.set(key, null);
  }
  foldedFolderCache.set(editionCatalog, map);
  return map;
}

/**
 * @returns {MonsterCatalog}
 */
export function emptyMonsterCatalog() {
  return {'2014': new Map(), '2024': new Map()};
}

/**
 * @param {{ entries(): IterableIterator<[string, any]> } | null | undefined} packs
 * @param {string} [prefix]
 * @returns {PackFolderNameIndex}
 */
export function collectPackFolders(packs, prefix = '') {
  /** @type {PackFolderNameIndex} */
  const folders = new Map();
  if (!packs) return folders;
  const dotPrefix = prefix ? (prefix.endsWith('.') ? prefix : prefix + '.') : '';
  for (const [id, pack] of packs.entries()) {
    if ((dotPrefix && !id.startsWith(dotPrefix)) || !pack?.visible) continue;
    const rawFolders = typeof pack.folders?.values === 'function'
      ? pack.folders.values()
      : Array.isArray(pack.folders?.contents)
        ? pack.folders.contents
        : Array.isArray(pack.folders)
          ? pack.folders
          : [];
    /** @type {Map<string, string>} */
    const map = new Map();
    for (const folder of rawFolders) {
      if (typeof folder?.id === 'string' && typeof folder?.name === 'string') {
        map.set(folder.id, folder.name);
      }
    }
    folders.set(id, map);
  }
  return folders;
}

/**
 * @param {MonsterEditionCatalog} editionCatalog
 * @param {string} monsterName
 * @param {Iterable<string>} lookupKeys
 */
export function addMonsterFeature(editionCatalog, monsterName, lookupKeys) {
  if (!monsterName) return;
  let features = editionCatalog.get(monsterName);
  if (!features) {
    features = new Map();
    editionCatalog.set(monsterName, features);
  }
  for (const rawKey of lookupKeys) {
    if (typeof rawKey !== 'string') continue;
    const trimmed = rawKey.trim();
    const folded = foldMonsterText(trimmed);
    if (!folded) continue;
    const existing = features.get(folded);
    if (existing === undefined) features.set(folded, trimmed);
    else if (existing !== null && existing !== trimmed) features.set(folded, null);
  }
}

/**
 * @param {CorpusSnapshot['indexes']} indexes
 * @param {PackFolderNameIndex | undefined} foldersByPack
 * @param {readonly { rules: RulesEdition, packId: string, extraKeys?: (row: any, monsterName: string) => Iterable<string> }[]} packSpecs
 * @returns {MonsterCatalog}
 */
export function buildMonsterCatalogFromPacks(indexes, foldersByPack, packSpecs) {
  const catalog = emptyMonsterCatalog();
  if (!indexes || !foldersByPack) return catalog;
  for (const {rules, packId, extraKeys} of packSpecs) {
    const packFolders = foldersByPack.get(packId);
    const index = indexes.get(packId);
    if (!packFolders?.size || !index) continue;
    for (const row of index.values()) {
      if (typeof row?.folder !== 'string' || typeof row?.name !== 'string') continue;
      const monsterName = packFolders.get(row.folder);
      if (!monsterName) continue;
      const keys = extraKeys ? [row.name, ...extraKeys(row, monsterName)] : [row.name];
      addMonsterFeature(catalog[rules], monsterName, keys);
    }
  }
  return catalog;
}

/**
 * @param {any} item
 * @returns {boolean}
 */
export function isNpcMonsterItem(item) {
  if (!item || item.type === 'spell') return false;
  if (item.actor?.type !== 'npc') return false;
  return !item.actor?.items?.find?.((/** @type {any} */ entry) => entry?.type === 'class');
}

/**
 * Resolve a non-spell NPC monster feature using scoped monster folder matching
 * and authoritative English originals without inferring ambiguous monster identities.
 * @param {{ corpus: Pick<CorpusSnapshot, 'titleIndex'>, catalog: MonsterCatalog | null | undefined, item: any, options?: any, rules: RulesEdition }} input
 * @returns {MonsterLookupResolution | null}
 */
export function resolveMonsterLookup({corpus, catalog, item, options, rules}) {
  if (!corpus || !item || typeof item !== 'object') return null;
  const editionCatalog = catalog?.[rules];
  if (!editionCatalog?.size) return null;
  const foldedFolders = foldedFoldersFor(editionCatalog);
  const reverseTitles = () => reverseTitlesFor(corpus, corpus.titleIndex);

  /** @param {string} candidate @returns {string | null} */
  const matchFolder = candidate => foldedFolders.get(foldMonsterText(candidate)) ?? null;

  /** @param {string} displayName @returns {string | null} */
  const resolveFolderFromDisplay = displayName => {
    const clean = cleanText(displayName);
    if (!clean) return null;
    if (!hasHan(clean)) return matchFolder(clean);
    const bilingual = splitBilingualEnglish(clean);
    if (bilingual) return matchFolder(bilingual);
    const titleMatches = reverseTitles().get(foldMonsterText(clean));
    if (!titleMatches?.size) return null;
    /** @type {Set<string>} */
    const matchedFolders = new Set();
    for (const enName of titleMatches) {
      const folder = matchFolder(enName);
      if (folder) matchedFolders.add(folder);
    }
    return matchedFolders.size === 1 ? [...matchedFolders][0] : null;
  };

  const rawOptionId = cleanText(options?.identifier);
  const tokenName = cleanText(item.actor?.prototypeToken?.name);
  const actorName = cleanText(item.actor?.name);
  const hasExplicitOverride = Boolean(rawOptionId && rawOptionId !== tokenName);

  /** @type {string | null} */
  let monsterTarget = null;
  if (hasExplicitOverride) {
    monsterTarget = resolveFolderFromDisplay(rawOptionId);
  } else {
    const npMonster = cleanText(item.actor?.flags?.neptunium?.englishName);
    const babeleMonster = babeleOriginalName(item.actor);
    if (npMonster && babeleMonster && foldMonsterText(npMonster) !== foldMonsterText(babeleMonster)) return null;
    const explicitMonster = npMonster || babeleMonster;
    monsterTarget = explicitMonster
      ? matchFolder(explicitMonster)
      : resolveFolderFromDisplay(tokenName || actorName);
  }
  if (!monsterTarget) return null;

  const folderFeatures = editionCatalog.get(monsterTarget);
  if (!folderFeatures?.size) return null;

  /** @param {string} candidate @returns {string | null} */
  const matchFeature = candidate => folderFeatures.get(foldMonsterText(candidate)) ?? null;

  const npFeatureEn = cleanText(item.flags?.neptunium?.englishName);
  const npFeatureRaw = cleanText(item.flags?.neptunium?.rawEnglishName);
  const babeleFeature = cleanText(item.flags?.babele?.originalName);
  const npHasValue = Boolean(npFeatureEn || npFeatureRaw);
  if (npHasValue && babeleFeature) {
    const foldedBabele = foldMonsterText(babeleFeature);
    const matchesNp = (npFeatureRaw && foldMonsterText(npFeatureRaw) === foldedBabele) ||
      (npFeatureEn && foldMonsterText(npFeatureEn) === foldedBabele);
    if (!matchesNp) return null;
  }

  /** @type {string | null} */
  let featureTarget = null;
  if (npHasValue || babeleFeature) {
    for (const candidate of [babeleFeature, npFeatureRaw, npFeatureEn]) {
      if (!candidate) continue;
      featureTarget = matchFeature(candidate);
      if (featureTarget) break;
    }
  } else {
    const itemName = cleanText(item.name);
    if (!itemName) return null;
    if (!hasHan(itemName)) {
      featureTarget = matchFeature(itemName);
    } else {
      const bilingual = splitBilingualEnglish(itemName);
      if (bilingual) {
        featureTarget = matchFeature(bilingual);
      } else {
        const titleMatches = reverseTitles().get(foldMonsterText(itemName));
        if (!titleMatches?.size) return null;
        /** @type {Set<string>} */
        const matchedTargets = new Set();
        for (const enName of titleMatches) {
          const hit = matchFeature(enName);
          if (hit) matchedTargets.add(hit);
        }
        if (matchedTargets.size === 1) featureTarget = [...matchedTargets][0];
      }
    }
  }
  return featureTarget ? {name: featureTarget, monster: monsterTarget} : null;
}

/**
 * @param {boolean} [idle]
 * @param {number} [idleTimeout]
 * @returns {Promise<void>}
 */
export function yieldTurn(idle = false, idleTimeout = 1000) {
  return new Promise(resolve => {
    if (idle && typeof globalThis.requestIdleCallback === 'function') {
      globalThis.requestIdleCallback(() => resolve(), {timeout: idleTimeout});
    } else {
      setTimeout(resolve, 0);
    }
  });
}

/**
 * @param {readonly string[]} itemTypes
 * @returns {AliasScope[]}
 */
export function baselineScopes(itemTypes) {
  /** @type {AliasScope[]} */
  const scopes = [];
  for (const rules of /** @type {const} */ (['2014', '2024'])) {
    scopes.push(
      {rules, type: 'spell', types: ['spell']},
      {rules, type: 'feat', types: ['feat'], excludeCategories: ['monster'], actorType: 'character'},
      {rules, type: 'item', types: [...itemTypes], actorType: 'character'}
    );
  }
  return scopes;
}

/**
 * @template {CorpusSnapshot} [TCorpus=CorpusSnapshot]
 * @param {import('../../../../types/aliases.d.ts').ActivateProviderOptions<TCorpus>} options
 * @returns {Promise<AdapterApi>}
 */
export async function activateProvider({provider, core, cpr, loadCorpus, isActive = () => true}) {
  /** @type {AdapterApi} */
  const api = {report: {provider: provider.id, status: 'loading'}};
  if (core?.apiVersion !== 1 || typeof core.createRefreshQueue !== 'function') {
    api.report.status = 'unsupported-core';
    return api;
  }
  const utils = cpr?.utils;
  if (typeof utils?.compendiumUtils?.getAllAutomations !== 'function' ||
      typeof utils?.compendiumUtils?.[provider.lookupMethod] !== 'function' ||
      typeof utils?.genericUtils?.getCPRSetting !== 'function' || !Array.isArray(utils?.constants?.itemTypes)) {
    api.report.status = 'unsupported-' + provider.id + '-entry';
    return api;
  }
  const cprNames = core;
  const compendiumUtils = utils.compendiumUtils;
  const getCPRSetting = utils.genericUtils.getCPRSetting;
  const itemTypes = utils.constants.itemTypes;
  const getAppliedSourceFn = utils.itemUtils?.getSource;
  /** @type {ProviderRuntimeState<TCorpus> | null | undefined} */
  let state;
  /** @type {(() => void) | null | undefined} */
  let stop;
  /**
   * @param {ProviderRuntimeState<TCorpus>} targetState
   * @param {number} mode
   * @param {Set<string>} scopeNames
   * @returns {NamePair[]}
   */
  function pairsForMode(targetState, mode, scopeNames) {
    let cached = targetState.pairsCache.get(mode);
    if (!cached) {
      const allNames = new Set(scopeNames);
      for (const scope of baselineScopes(itemTypes)) {
        for (const name of provider.catalogNames(targetState.corpus, mode, scope)) allNames.add(name);
      }
      cached = {
        pairs: cprNames.collectNamePairs(targetState.corpus.sources, targetState.corpus.titleIndex, allNames),
        knownNames: allNames
      };
      targetState.pairsCache.set(mode, cached);
    } else {
      let missingIdKey = false;
      for (const name of scopeNames) {
        if (!cached.knownNames.has(name) && /^[A-Za-z0-9]{16}$/.test(name)) {
          cached.knownNames.add(name);
          missingIdKey = true;
        }
      }
      if (missingIdKey) {
        cached.pairs = cprNames.collectNamePairs(targetState.corpus.sources, targetState.corpus.titleIndex, cached.knownNames);
      }
    }
    return cached.pairs;
  }
  /**
   * @param {ProviderRuntimeState<TCorpus>} targetState
   * @param {AdapterReport} targetReport
   * @param {number} mode
   * @param {AliasScope} scope
   * @param {Set<string> | null} [precomputedNames]
   * @returns {AliasPlan}
   */
  function planFor(targetState, targetReport, mode, scope, precomputedNames = null) {
    const key = JSON.stringify([mode, scope.rules, scope.type, scope.category ?? null, scope.excludeCategories ?? null, scope.actorType ?? null]);
    const existing = targetState.plans.get(key);
    if (existing) return existing;
    const names = precomputedNames ?? provider.catalogNames(targetState.corpus, mode, scope);
    const pairs = pairsForMode(targetState, mode, names);
    const result = cprNames.planAliases({pairs, lookupNames: names, groups: targetState.groups, scope});
    targetState.plans.set(key, result);
    (targetReport.scopes ??= []).push({...result.report, mode});
    if (result.report.status === 'cluster-conflict') targetReport.status = 'cluster-conflict';
    return result;
  }
  /**
   * @param {any} item
   * @param {any} options
   * @returns {import('../../../../types/aliases.d.ts').LookupResolution}
   */
  function resolve(item, options) {
    const valid = state?.corpus.isAccessCurrent ? state.corpus.isAccessCurrent() : state?.corpus.isCurrent?.() !== false;
    if (state && !valid) state = null;
    if (!state) return null;
    const enabledSources = getCPRSetting('additionalCompendiums');
    if (!Object.hasOwn(enabledSources ?? {}, provider.source)) return null;
    const mode = getCPRSetting(provider.modeSetting);
    if (isNpcMonsterItem(item)) {
      if (typeof provider.monsterCatalog !== 'function') return null;
      const rules = cprNames.rulesEdition(options?.rules ?? 'legacy');
      if (!rules) return null;
      let catalog = state.monsterCatalogs.get(mode);
      if (!catalog) {
        catalog = provider.monsterCatalog(state.corpus, mode);
        state.monsterCatalogs.set(mode, catalog);
      }
      return resolveMonsterLookup({corpus: state.corpus, catalog, item, options, rules});
    }
    if (!/\p{Script=Han}/u.test(item.name)) return null;
    const scope = lookupScope(item, options, cprNames, itemTypes);
    if (!scope) return null;
    const planned = planFor(state, api.report, mode, scope);
    return (typeof cprNames.resolveItemAlias === 'function' ? cprNames.resolveItemAlias(planned, item) : planned.aliases.get(item.name)) ?? null;
  }
  const queue = cprNames.createRefreshQueue({
    invalidate: options => {
      if (options?.retract) {
        state = null;
        api.report = {provider: provider.id, status: 'loading'};
      }
    },
    build: async (isCurrent, options) => {
      try {
        const idle = Boolean(options?.idle);
        const corpus = await loadCorpus();
        if (!isCurrent() || corpus.isCurrent?.() === false) return;
        /** @type {ReturnType<TruesightNamesApi['itemGroups']>} */
        let groups;
        try {
          groups = cprNames.itemGroups(corpus.indexes, corpus.catalogFor, corpus.localItems);
        } catch (error) {
          throw Object.assign(new Error('Grouping unavailable', {cause: error}), {source: 'truesight'});
        }
        await yieldTurn(idle);
        if (!isCurrent() || corpus.isCurrent?.() === false) return;
        /** @type {ProviderRuntimeState<TCorpus>} */
        const nextState = {corpus, groups, plans: new Map(), pairsCache: new Map(), monsterCatalogs: new Map()};
        /** @type {AdapterReport} */
        const nextReport = {provider: provider.id, status: 'ready', grouping: 'truesight', scopes: []};
        // Validate every dictionary before enabling any fallback. Plans remain
        // scoped; the two editions never share a global display-name map.
        const mode = getCPRSetting(provider.modeSetting);
        const scopes = baselineScopes(itemTypes);
        const scopeNamesList = scopes.map(scope => provider.catalogNames(nextState.corpus, mode, scope));
        /** @type {Set<string>} */
        const allNames = new Set();
        for (const names of scopeNamesList) for (const name of names) allNames.add(name);
        nextState.pairsCache.set(mode, {
          pairs: cprNames.collectNamePairs(nextState.corpus.sources, nextState.corpus.titleIndex, allNames),
          knownNames: allNames
        });
        await yieldTurn(idle);
        if (!isCurrent() || corpus.isCurrent?.() === false) return;
        for (let i = 0; i < scopes.length; i++) {
          planFor(nextState, nextReport, mode, scopes[i], scopeNamesList[i]);
          if (i + 1 < scopes.length) {
            await yieldTurn(idle);
            if (!isCurrent() || corpus.isCurrent?.() === false) return;
          }
        }
        if (!isCurrent() || corpus.isCurrent?.() === false) return;
        if (!stop) stop = installLookupFallback({compendiumUtils, source: provider.source, resolve, isActive,
          getSourceOrder: () => Object.keys(getCPRSetting('additionalCompendiums') ?? {}),
          getAppliedSource: typeof getAppliedSourceFn === 'function' ? item => getAppliedSourceFn(item) : undefined,
          onError: error => { api.lastLookupError = {status: 'lookup-error', detail: String(error)}; }});
        if (!stop) {
          state = null;
          api.report = {provider: provider.id, status: 'unsupported-' + provider.id + '-entry'};
          return;
        }
        state = nextState;
        api.report = nextReport;
      } catch (error) {
        if (isCurrent()) {
          state = null;
          api.report = {provider: provider.id, ...cprNames.sourceError(error)};
        }
      }
    }
  });
  api.refresh = async options => { await queue.request(options); return api.report; };
  api.stop = () => {
    queue.stop();
    state = null;
    stop?.();
    stop = null;
    api.report = {provider: provider.id, status: 'stopped'};
  };
  await api.refresh();
  return api;
}

/**
 * @param {any} item
 * @param {any} options
 * @param {TruesightNamesApi} core
 * @param {readonly string[]} itemTypes
 * @returns {AliasScope | null}
 */
export function lookupScope(item, options, core, itemTypes) {
  const rules = core.rulesEdition(options.rules ?? 'legacy');
  if (!rules) return null;
  // Match Medkit's actor classification; monster identity translation is not
  // covered. NPC spells still use the ordinary spell catalog, as CPR does.
  let actorType = item.actor?.type ?? 'character';
  if (actorType !== 'character' && actorType !== 'npc') return null;
  if (item.actor?.items?.find((/** @type {any} */ entry) => entry.type === 'class')) actorType = 'character';
  if (actorType === 'npc' && item.type !== 'spell') return null;
  const type = item.type === 'spell' || item.type === 'feat' ? item.type
    : itemTypes.includes(item.type) ? 'item' : null;
  if (!type) return null;
  const rawCategory = type === 'feat' && typeof item.system?.type?.value === 'string'
    ? item.system.type.value.trim() : '';
  const category = rawCategory || undefined;
  const excludeCategories = type === 'feat' && actorType === 'character' && category !== 'monster'
    ? ['monster'] : undefined;
  const scopeActorType = type === 'spell' ? undefined : actorType;
  return {
    rules, type,
    types: type === 'item' ? [...itemTypes] : [type],
    ...(category ? {category} : {}),
    ...(excludeCategories ? {excludeCategories} : {}),
    ...(scopeActorType ? {actorType: scopeActorType} : {})
  };
}
