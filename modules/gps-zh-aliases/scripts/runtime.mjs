// @ts-check

import {catalogNames} from './catalog.mjs';
import {activateProvider} from './shared/adapter-runtime.mjs';

/** @type {import('../../../types/aliases.d.ts').ProviderDescriptor} */
const provider = {
  id: 'gps', source: 'gambits-premades', lookupMethod: 'getGPSAutomation', modeSetting: 'gambitPremades',
  catalogNames: (corpus, mode, scope) => catalogNames(corpus.indexes, mode, scope)
};

/**
 * @param {Omit<import('../../../types/aliases.d.ts').ActivateProviderOptions, 'provider'>} options
 * @returns {Promise<import('../../../types/aliases.d.ts').AdapterApi>}
 */
export function activate(options) {
  return activateProvider({...options, provider});
}
