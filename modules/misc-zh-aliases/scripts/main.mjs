// @ts-check

import {activate} from './runtime.mjs';
import {catalogContext} from './catalog.mjs';

const id = 'misc-zh-aliases';
/** @param {import('../../../types/aliases.d.ts').AdapterApi} api */
function setModuleApi(api) {
  const mod = typeof game !== 'undefined' ? game.modules?.get(id) : undefined;
  if (mod && mod.active !== false) mod.api = api;
}

Hooks.once('init', () => {
  setModuleApi({report: {provider: 'misc', status: 'waiting-for-cpr'}});
});
Hooks.once('cprReady', async () => {
  const foundation = typeof game !== 'undefined' ? game.modules?.get('truesight') : undefined;
  const core = foundation?.active && foundation.api?.apiVersion === 1 ? foundation.api.names : null;
  /** @type {import('../../../types/aliases.d.ts').AdapterApi | undefined} */
  let api;
  let changedDuringLoad = false, retractDuringLoad = false, immediateDuringLoad = false;
  const hooks = Hooks;
  const hook = hooks.on('truesightChanged', change => {
    if (core?.affects && !core.affects(change, ['names', 'access', 'review', 'sources'])) return;
    if (!(typeof game !== 'undefined' && game.modules?.get(id)?.active)) return;
    const retract = Boolean(core?.affects?.(change, ['access'])) || !['ready', 'unreviewed'].includes(change?.status ?? '');
    const immediate = retract || Boolean(core?.affects?.(change, ['review', 'sources']));
    if (api?.refresh) void api.refresh(immediate ? {retract, delay: 0} : {retract: false, delay: 400, idle: true});
    else { changedDuringLoad = true; retractDuringLoad ||= retract; immediateDuringLoad ||= immediate; }
  });
  api = await activate({core, cpr: globalThis.chrisPremades,
    loadCorpus: async () => {
      if (!core) throw new Error('Truesight unavailable');
      return {
        ...await core.loadCorpus({fields: ['folderId', 'folder']}),
        miscCatalog: catalogContext(typeof game !== 'undefined' ? game.packs : undefined, CONFIG['midi-item-showcase-community']?.automations)
      };
    },
    isActive: () => ['truesight', id, 'chris-premades', 'midi-item-showcase-community']
      .every(moduleId => Boolean(typeof game !== 'undefined' && game.modules?.get(moduleId)?.active))});
  setModuleApi(api);
  if (api.refresh) {
    const stop = api.stop;
    api.stop = () => { hooks.off('truesightChanged', hook); stop?.(); };
    if (changedDuringLoad) {
      await api.refresh(immediateDuringLoad ? {retract: retractDuringLoad, delay: 0} : {retract: false, delay: 400, idle: true});
    }
  } else hooks.off('truesightChanged', hook);
  if (api.report.status === 'ready') console.info(id, {status: 'ready', scopes: api.report.scopes?.length ?? 0});
  else console.warn(id, api.report);
});
