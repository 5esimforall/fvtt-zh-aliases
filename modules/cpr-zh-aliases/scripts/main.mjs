// @ts-check

import {createController} from './runtime.mjs';

const id = 'cpr-zh-aliases';
/** @param {import('../../../types/aliases.d.ts').AdapterApi} api */
function setModuleApi(api) {
  const mod = typeof game !== 'undefined' ? game.modules?.get(id) : undefined;
  if (mod && mod.active !== false) mod.api = api;
}

Hooks.once('init', () => {
  setModuleApi({report: {provider: 'cpr', status: 'waiting-for-cpr'}});
});
Hooks.once('cprReady', async () => {
  const foundation = typeof game !== 'undefined' ? game.modules?.get('truesight') : undefined;
  const core = foundation?.active && foundation.api?.apiVersion === 1 ? foundation.api.names : null;
  const api = createController({core, cpr: globalThis.chrisPremades,
    renamedItems: CONFIG.chrisPremades?.renamedItems, packs: typeof game !== 'undefined' ? game.packs : undefined,
    loadCorpus: core ? options => core.loadCorpus(options) : undefined,
    isActive: () => ['truesight', id, 'chris-premades'].every(moduleId => Boolean(typeof game !== 'undefined' && game.modules?.get(moduleId)?.active))});
  setModuleApi(api);
  const refresh = api.refresh, stop = api.stop;
  const hooks = Hooks;
  const hook = hooks.on('truesightChanged', change => {
    if (core?.affects && !core.affects(change, ['names', 'access', 'review', 'sources'])) return;
    if (typeof game !== 'undefined' && game.modules?.get(id)?.active) {
      const retract = Boolean(core?.affects?.(change, ['access'])) || !['ready', 'unreviewed'].includes(change?.status ?? '');
      const immediate = retract || Boolean(core?.affects?.(change, ['review', 'sources']));
      void refresh(immediate ? {retract, delay: 0} : {retract: false, delay: 400, idle: true});
    }
  });
  api.stop = () => { hooks.off('truesightChanged', hook); stop(); };
  await refresh();
  if (api.report.status !== 'ready') console.warn(id, api.report);
});
