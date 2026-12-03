// @ts-check

import {catalogNames, monsterCatalog} from './catalog.mjs';
import {activateProvider} from './shared/adapter-runtime.mjs';

/**
 * @typedef {import('../../../types/aliases.d.ts').GpsCorpusSnapshot} GpsCorpusSnapshot
 * @typedef {import('../../../types/aliases.d.ts').ProviderDescriptor<GpsCorpusSnapshot>} GpsProviderDescriptor
 */

/** @type {GpsProviderDescriptor} */
const provider = {
  id: 'gps', source: 'gambits-premades', lookupMethod: 'getGPSAutomation', modeSetting: 'gambitPremades',
  catalogNames: (corpus, mode, scope) => catalogNames(corpus.indexes, mode, scope),
  monsterCatalog: (corpus, mode) => monsterCatalog(corpus.indexes, mode, corpus.monsterFolders)
};

/**
 * @param {Omit<import('../../../types/aliases.d.ts').ActivateProviderOptions<GpsCorpusSnapshot>, 'provider'>} options
 * @returns {Promise<import('../../../types/aliases.d.ts').AdapterApi>}
 */
export function activate(options) {
  return activateProvider({...options, provider});
}
