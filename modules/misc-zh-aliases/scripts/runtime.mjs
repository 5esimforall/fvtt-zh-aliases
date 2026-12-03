// @ts-check

import {catalogNames, monsterCatalog} from './catalog.mjs';
import {activateProvider} from './shared/adapter-runtime.mjs';

/**
 * @typedef {import('../../../types/aliases.d.ts').MiscCorpusSnapshot} MiscCorpusSnapshot
 * @typedef {import('../../../types/aliases.d.ts').ProviderDescriptor<MiscCorpusSnapshot>} MiscProviderDescriptor
 */

/** @type {MiscProviderDescriptor} */
const provider = {
  id: 'misc', source: 'midi-item-showcase-community', lookupMethod: 'getMISCAutomation', modeSetting: 'miscPremades',
  catalogNames: (corpus, mode, scope) => catalogNames(corpus.indexes, mode, scope, corpus.miscCatalog),
  monsterCatalog: (corpus, mode) => monsterCatalog(
    corpus.indexes, mode, corpus.miscCatalog ?? {monsterFolders: corpus.monsterFolders})
};

/**
 * @param {Omit<import('../../../types/aliases.d.ts').ActivateProviderOptions<MiscCorpusSnapshot>, 'provider'>} options
 * @returns {Promise<import('../../../types/aliases.d.ts').AdapterApi>}
 */
export function activate(options) {
  return activateProvider({...options, provider});
}
