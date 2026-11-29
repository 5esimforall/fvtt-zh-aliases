// Generated from shared/adapter-runtime.mjs. Edit the source, then run npm run build.
// @ts-check

import {installLookupFallback} from './medkit-lookup.mjs';

/**
 * @typedef {import('../../../../types/aliases.d.ts').AdapterApi} AdapterApi
 * @typedef {import('../../../../types/aliases.d.ts').AdapterReport} AdapterReport
 * @typedef {import('../../../../types/aliases.d.ts').AliasPlan} AliasPlan
 * @typedef {import('../../../../types/aliases.d.ts').AliasScope} AliasScope
 * @typedef {import('../../../../types/aliases.d.ts').CorpusSnapshot} CorpusSnapshot
 * @typedef {import('../../../../types/aliases.d.ts').NameEvidenceEntry} NameEvidenceEntry
 * @typedef {import('../../../../types/aliases.d.ts').NamePair} NamePair
 * @typedef {import('../../../../types/aliases.d.ts').TruesightNamesApi} TruesightNamesApi
 */

/**
 * @template {CorpusSnapshot} [TCorpus=CorpusSnapshot]
 * @typedef {{
 *   corpus: TCorpus,
 *   groups: Map<string, NameEvidenceEntry[]>,
 *   plans: Map<string, AliasPlan>,
 *   pairsCache: Map<number, { pairs: NamePair[], knownNames: Set<string> }>
 * }} ProviderRuntimeState
 */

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
   * @returns {string | null}
   */
  function resolve(item, options) {
    const valid = state?.corpus.isAccessCurrent ? state.corpus.isAccessCurrent() : state?.corpus.isCurrent?.() !== false;
    if (state && !valid) state = null;
    if (!state || !/\p{Script=Han}/u.test(item.name)) return null;
    const enabledSources = getCPRSetting('additionalCompendiums');
    if (!Object.hasOwn(enabledSources ?? {}, provider.source)) return null;
    const scope = lookupScope(item, options, cprNames, itemTypes);
    if (!scope) return null;
    const mode = getCPRSetting(provider.modeSetting);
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
        const nextState = {corpus, groups, plans: new Map(), pairsCache: new Map()};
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
