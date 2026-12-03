import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import vm from 'node:vm';
import {core} from '../../truesight/module/scripts/names/api.mjs';
import {activate as activateGPS} from '../modules/gps-zh-aliases/scripts/runtime.mjs';
import {activate as activateMISC} from '../modules/misc-zh-aliases/scripts/runtime.mjs';
import {createController as createCprController} from '../modules/cpr-zh-aliases/scripts/runtime.mjs';
import {collectPackFolders} from '../modules/gps-zh-aliases/scripts/shared/adapter-runtime.mjs';
import {catalogContext as miscCatalogContext} from '../modules/misc-zh-aliases/scripts/catalog.mjs';
import {FoundryCollection} from './helpers/foundry-collection.mjs';

const modules = process.env.CPR_MODULES_DIR;
const gps = 'gambits-premades', misc = 'midi-item-showcase-community';

test('installed CPR title menu, Tidy header, Medkit and applied/preferred queries share alias candidates and source priority', {
  skip: !modules && 'set CPR_MODULES_DIR to a trusted Foundry Data/modules directory'
}, async () => {
  const map = JSON.parse(await readFile(join(modules, 'chris-premades/dist/main.js.map'), 'utf8'));
  const source = suffix => {
    const code = map.sourcesContent[map.sources.findIndex(path => path.endsWith(suffix))];
    assert.ok(code, suffix);
    return code;
  };
  const extract = (code, name) => {
    const match = code.match(new RegExp('^(?:export )?(?:async )?function ' + name + '\\([^]*?^\\}', 'm'));
    assert.ok(match, 'Update source replay for CPR: ' + name);
    return match[0].replace(/^export /, '');
  };
  const utilities = source('/compendiumUtils.js');
  const functions = ['getGPSAutomation', 'getMISCAutomation', 'getAllAutomations', 'getPreferredAutomation', 'getAppliedOrPreferredAutomation']
    .map(name => extract(utilities, name)).join('\n');
  const prepare = source('/medkit-item.js').match(/^    async readyData\(\) \{[^]*?^    \}/m);
  assert.ok(prepare, 'Medkit readyData');
  const titleIndex = JSON.parse(await readFile(join(modules, 'dnd-simplified-chinese-babele-patch/translation/cn/titles.json'), 'utf8'));

  for (const providers of [[gps], [misc], [gps, misc], [misc, gps]]) {
    // Both providers/editions are synthetic rows; no claim that these actual
    // packs contain Deflect Missiles in both rule editions.
    const directories = new Map(), documents = new Map(), packs = new FoundryCollection();
    for (const provider of [gps, misc]) {
      const entries = ['legacy', 'modern'].map((rules, i) => {
        const pack = provider + '.' + (provider === gps ? 'gps' : 'misc') + '-class-features' + (i ? '-2024' : '');
        const row = {_id: 'deflect', uuid: 'Compendium.' + pack + '.Item.deflect', name: 'Deflect Missiles', type: 'feat', rules,
          system: {source: {rules: i ? '2024' : '2014'}}, version: 'fixture-version'};
        documents.set(row.uuid, Object.freeze({uuid: row.uuid, name: row.name}));
        packs.set(pack, {visible: true, documentName: 'Item', getIndex: async () => new FoundryCollection([[row._id, row]])});
        return row;
      });
      directories.set(provider, entries);
    }
    const settings = {gambitPremades: 1, miscPremades: 1, additionalCompendiums: {[gps]: 10, [misc]: 20, 'chris-premades': 30}};
    const constants = {itemTypes: ['weapon', 'equipment', 'consumable', 'tool', 'backpack', 'loot']};
    let cprDocument;
    const itemUtils = {getVersion: () => 'fixture-version', isUpToDate: async () => -1};
    const genericUtils = {getCPRSetting: key => settings[key], getRules: item => item.rules, translate: key => key};
    const timers = [], icon = {style: {color: ''}};
    const ctx = vm.createContext({constants, itemUtils, genericUtils,
      gambitPremades: {gambitItems: directories.get(gps), gambitMonsters: []},
      miscPremades: {miscItems: directories.get(misc), miscMonsters: []},
      getCPRAutomation: async () => cprDocument, getACCAutomation: async () => undefined,
      getItemFromCompendium: async () => undefined, fromUuid: async uuid => documents.get(uuid),
      setTimeout: callback => timers.push(callback),
      foundry: {applications: {sidebar: {apps: {Compendium: class {}}}}},
      document: {querySelectorAll: () => [{innerText: 'CHRISPREMADES.Medkit.Medkit', querySelector: () => icon}]}
    });
    vm.runInContext(functions + '\n' + extract(source('/itemUtils.js'), 'getSource') + '\n' +
      extract(source('/extensions/titlebar.js'), 'appendHeaderControl') + '\n' +
      extract(source('/integrations/tidy5e.js'), 'renderTidyItemSheet') + '\n' +
      prepare[0].trim().replace('async readyData()', 'async function readyData()'), ctx);
    itemUtils.getSource = ctx.getSource;
    const compendiumUtils = Object.fromEntries(['getGPSAutomation', 'getMISCAutomation', 'getAllAutomations', 'getPreferredAutomation', 'getAppliedOrPreferredAutomation']
      .map(key => [key, ctx[key]]));
    ctx.compendiumUtils = compendiumUtils;
    const env = {core, cpr: {utils: {compendiumUtils, constants, genericUtils, itemUtils}},
      loadCorpus: () => core.readCorpus({packs, loadTitleIndex: () => titleIndex,
        loadGrouping: () => items => new Map(items.map(item => [item.uuid, {key: null}]))})};
    const makeItem = (name, rules = 'legacy', applied) => Object.freeze({name, rules, type: 'feat', documentName: 'Item',
      flags: Object.freeze({'chris-premades': {info: {source: applied}}})});
    const checkStatus = async (item, available) => {
      const app = {document: item, classList: {contains: () => false}};
      icon.style.color = '';
      ctx.appendHeaderControl(app, []);
      for (const timer of timers.splice(0)) await timer();
      assert.equal(icon.style.color, available ? 'yellow' : '');
      icon.style.color = '';
      await ctx.renderTidyItemSheet(app, {querySelector: () => icon}, {});
      assert.equal(icon.style.color, available ? 'yellow' : '');
      const medkit = {item};
      await ctx.readyData.call(medkit);
      assert.equal(medkit._prepared, true);
      assert.equal(medkit.availableAutomations.length > 0, available);
      return medkit.availableAutomations;
    };
    // Reproduce the native miss without changing the item display name.
    await checkStatus(makeItem('拨挡飞弹 Deflect Missiles'), false);
    const apis = [];
    for (const provider of providers) apis.push(await (provider === gps ? activateGPS : activateMISC)(env));
    assert.ok(apis.every(api => api.report.status === 'ready'));
    for (const rules of ['legacy', 'modern']) {
      const control = await compendiumUtils.getAllAutomations(makeItem('Deflect Missiles', rules), {rules});
      for (const name of ['拨挡飞弹', '拨挡飞弹 Deflect Missiles']) {
        const item = makeItem(name, rules), results = await checkStatus(item, true);
        assert.deepEqual(Array.from(results, entry => entry.source), [gps, misc].filter(provider => providers.includes(provider)));
        for (const row of results) assert.equal(row.document, control.find(entry => entry.source === row.source).document);
        assert.equal(await compendiumUtils.getPreferredAutomation(item, {rules}), results[0].document);
        assert.equal(await compendiumUtils.getAppliedOrPreferredAutomation(item, {rules}), results[0].document);
        for (const provider of providers) {
          assert.equal(await compendiumUtils.getAppliedOrPreferredAutomation(makeItem(name, rules, provider), {rules}),
            results.find(entry => entry.source === provider).document);
        }
        assert.equal(item.name, name);
      }
    }
    // Native CPR and provider priorities, not installation order, choose default.
    cprDocument = Object.freeze({uuid: 'fixture.cpr'});
    settings.additionalCompendiums['chris-premades'] = 1;
    assert.equal(await compendiumUtils.getPreferredAutomation(makeItem('拨挡飞弹')), cprDocument);
    cprDocument = undefined;
    await checkStatus(makeItem('未知译名'), false);
    for (const api of apis) api.stop();
    await checkStatus(makeItem('拨挡飞弹 Deflect Missiles'), false);
    await checkStatus(makeItem('Deflect Missiles'), true);
    for (const key of ['getAllAutomations', 'getPreferredAutomation', 'getAppliedOrPreferredAutomation']) assert.equal(compendiumUtils[key], ctx[key]);
  }
});

test('installed CPR ActorMedkit and all three automation lookups resolve Chinese monster actors and features end-to-end', {
  skip: !modules && 'set CPR_MODULES_DIR to a trusted Foundry Data/modules directory'
}, async () => {
  const map = JSON.parse(await readFile(join(modules, 'chris-premades/dist/main.js.map'), 'utf8'));
  const source = suffix => {
    const code = map.sourcesContent[map.sources.findIndex(path => path.endsWith(suffix))];
    assert.ok(code, suffix);
    return code;
  };
  const extract = (code, name) => {
    const match = code.match(new RegExp('^(?:export )?(?:async )?function ' + name + '\\([^]*?^\\}', 'm'));
    assert.ok(match, 'Update source replay for CPR: ' + name);
    return match[0].replace(/^export /, '');
  };
  const utilities = source('/compendiumUtils.js');
  const actorMedkitSrc = source('/medkit-actor.js');
  const actorReadyMatch = actorMedkitSrc.match(/^    async readyData\(\) \{[^]*?^    \}/m);
  const actorItemSourceMatch = actorMedkitSrc.match(/^    itemSource\(itemPack\) \{[^]*?^    \}/m);
  const actorCountSourceMatch = actorMedkitSrc.match(/^    countSource\([^]*?^    \}/m);
  const actorTooltipMatch = actorMedkitSrc.match(/^    generateTooltip\([^]*?^    \}/m);
  assert.ok(actorReadyMatch && actorItemSourceMatch && actorCountSourceMatch && actorTooltipMatch, 'ActorMedkit methods');

  const documents = new Map();
  const packs = new FoundryCollection();
  const cprRow = {
    _id: 'cprPseudo', uuid: 'Compendium.chris-premades.CPRMonsterFeatures.Item.cprPseudo',
    name: 'Pseudopod', type: 'weapon', folder: 'cpr-mimic',
    pack: 'chris-premades.CPRMonsterFeatures',
    flags: {'chris-premades': {info: {identifier: 'mimicPseudopod', version: '1.5.53'}}}
  };
  const gpsRow = {
    _id: 'gpsPseudo', uuid: 'Compendium.gambits-premades.gps-monster-features.Item.gpsPseudo',
    name: 'Pseudopod', type: 'weapon', folder: 'gps-mimic',
    pack: 'gambits-premades.gps-monster-features',
    system: {source: {custom: '2.1.44', rules: '2014'}}
  };
  const miscRow = {
    _id: 'miscPseudo', uuid: 'Compendium.midi-item-showcase-community.misc-monster-features.Item.miscPseudo',
    name: 'Pseudopod', type: 'weapon', folder: 'misc-mimic',
    pack: 'midi-item-showcase-community.misc-monster-features',
    system: {source: {rules: '2014'}}
  };
  for (const row of [cprRow, gpsRow, miscRow]) documents.set(row.uuid, Object.freeze({...row}));
  const makeCollection = list => Object.assign(new FoundryCollection(list.map(entry => [entry._id ?? entry.id, entry])), {
    contents: list,
    find: fn => list.find(fn)
  });
  packs.set('chris-premades.CPRMonsterFeatures', {
    visible: true, documentName: 'Item',
    folders: makeCollection([{id: 'cpr-mimic', name: 'Mimic'}]),
    getIndex: async () => makeCollection([cprRow]),
    getDocument: async () => documents.get(cprRow.uuid)
  });
  packs.set('gambits-premades.gps-monster-features', {
    visible: true, documentName: 'Item',
    folders: makeCollection([{id: 'gps-mimic', name: 'Mimic'}]),
    getIndex: async () => makeCollection([gpsRow])
  });
  packs.set('midi-item-showcase-community.misc-monster-features', {
    visible: true, documentName: 'Item',
    folders: makeCollection([{id: 'misc-mimic', name: 'Mimic'}]),
    getIndex: async () => makeCollection([miscRow])
  });

  const renamedItems = {};
  const legacyMacros = {mimicPseudopod: {name: 'Pseudopod', version: '1.5.53'}};
  const settings = {
    thirdParty: false, gambitPremades: 1, miscPremades: 1,
    additionalCompendiums: {'chris-premades': 10, [gps]: 20, [misc]: 30}
  };
  const constants = {
    packs: {monsterFeatures: 'chris-premades.CPRMonsterFeatures'},
    modernPacks: {},
    itemTypes: ['weapon', 'equipment', 'consumable', 'tool', 'backpack', 'loot']
  };
  const itemUtils = {getVersion: doc => doc?.flags?.['chris-premades']?.info?.version ?? doc?.version, isUpToDate: async () => -1};
  const genericUtils = {
    getCPRSetting: key => settings[key],
    getRules: () => 'legacy',
    translate: key => key,
    log: () => {},
    setProperty: (obj, path, val) => {
      const parts = path.split('.');
      let cur = obj;
      while (parts.length > 1) {
        const key = parts.shift();
        if (!cur[key] || typeof cur[key] !== 'object') cur[key] = {};
        cur = cur[key];
      }
      cur[parts[0]] = val;
    }
  };
  const ctx = vm.createContext({
    game: {packs},
    CONFIG: {
      chrisPremades: {renamedItems},
      'midi-item-showcase-community': {monsterAutomations: {legacy: {Mimic: {Pseudopod: {version: '1.6.15'}}}}}
    },
    legacyMacros, modernMacros: {}, customMacroList: [], registeredMacroList: [],
    constants, itemUtils, genericUtils,
    fromUuid: async uuid => documents.get(uuid),
    errors: {missingPack: () => {}, missingPackItem: () => {}},
    custom: {getMacro: (id, r) => (r === 'legacy' ? legacyMacros[id] : undefined)},
    acc: {accItems: []}, getACCAutomation: async () => undefined
  });
  vm.runInContext([
    extract(source('/genericUtils.js'), 'getIdentifier'),
    extract(source('/genericUtils.js'), 'getCPRIdentifiers'),
    extract(source('/itemUtils.js'), 'getSource'),
    'genericUtils.getIdentifier = getIdentifier;',
    'genericUtils.getCPRIdentifiers = getCPRIdentifiers;',
    'itemUtils.getSource = getSource;'
  ].join('\n'), ctx);
  // Load real gambitPremades & miscPremades modules in separate scopes (both define top-level `packs`)
  vm.runInContext('globalThis.gambitPremades = (() => {\n' +
    source('/integrations/gambitsPremades.js').replace(/^import .*;$/gm, '').replace('export let gambitPremades =', 'return') +
    '\n})();', ctx);
  vm.runInContext('globalThis.miscPremades = (() => {\n' +
    source('/integrations/miscPremades.js').replace(/^import .*;$/gm, '').replace('export let miscPremades =', 'return') +
    '\n})();', ctx);
  await ctx.gambitPremades.init(1);
  await ctx.miscPremades.init(1);
  vm.runInContext([
    extract(utilities, 'getItemFromCompendium'),
    extract(utilities, 'getCPRAutomation'),
    extract(utilities, 'getGPSAutomation'),
    extract(utilities, 'getMISCAutomation'),
    extract(utilities, 'getAllAutomations'),
    extract(utilities, 'getPreferredAutomation'),
    extract(utilities, 'getAppliedOrPreferredAutomation')
  ].join('\n'), ctx);
  const compendiumUtils = Object.fromEntries(
    ['getCPRAutomation', 'getGPSAutomation', 'getMISCAutomation', 'getAllAutomations', 'getPreferredAutomation', 'getAppliedOrPreferredAutomation']
      .map(key => [key, ctx[key]])
  );
  ctx.compendiumUtils = compendiumUtils;

  const titleIndex = JSON.parse(await readFile(join(modules, 'dnd-simplified-chinese-babele-patch/translation/cn/titles.json'), 'utf8'));
  const mimicActor = {
    type: 'npc', name: '拟身怪', prototypeToken: {name: '拟身怪'},
    flags: {neptunium: {englishName: 'Mimic'}},
    items: []
  };
  const pseudopodItem = Object.freeze({
    name: '伪足', type: 'weapon', actor: mimicActor, parent: mimicActor, documentName: 'Item',
    flags: Object.freeze({neptunium: {section: 'actions', englishName: 'Pseudopod'}})
  });
  mimicActor.items.push(pseudopodItem);

  const actorMedkitCode = `class ReplayActorMedkit {
    constructor(actor) {
      this.actor = actor;
      this.identifier = actor.flags['chris-premades']?.info?.identifier ?? actor.prototypeToken.name;
    }
    ${actorReadyMatch[0]}
    ${actorItemSourceMatch[0]}
    ${actorCountSourceMatch[0]}
    ${actorTooltipMatch[0]}
  }`;
  vm.runInContext(actorMedkitCode + '\nthis.ReplayActorMedkit = ReplayActorMedkit;', ctx);

  // Before activation: ActorMedkit finds 0 automations on Chinese NPC + feature
  const beforeMedkit = new ctx.ReplayActorMedkit(mimicActor);
  await beforeMedkit.readyData();
  assert.equal(beforeMedkit.amounts.available.value, 0);

  const cpr = {macros: {}, legacyMacros, utils: {compendiumUtils, constants, genericUtils, itemUtils}};
  const cprCtrl = createCprController({
    core, cpr, renamedItems, packs,
    loadCorpus: opts => core.readCorpus({
      ...opts, packs, localItems: [], loadTitleIndex: async () => titleIndex,
      loadGrouping: () => items => new Map(items.map(item => [item.uuid, {key: null}]))
    })
  });
  await cprCtrl.refresh();
  const gpsApi = await activateGPS({
    core, cpr,
    loadCorpus: async () => ({
      ...await core.readCorpus({
        packs, localItems: [], fields: ['folder'], loadTitleIndex: async () => titleIndex,
        loadGrouping: () => items => new Map(items.map(item => [item.uuid, {key: null}]))
      }),
      monsterFolders: collectPackFolders(packs, 'gambits-premades')
    })
  });
  const miscApi = await activateMISC({
    core, cpr,
    loadCorpus: async () => ({
      ...await core.readCorpus({
        packs, localItems: [], fields: ['folderId', 'folder'], loadTitleIndex: async () => titleIndex,
        loadGrouping: () => items => new Map(items.map(item => [item.uuid, {key: null}]))
      }),
      miscCatalog: miscCatalogContext(packs, ctx.CONFIG['midi-item-showcase-community'].automations)
    })
  });

  assert.equal(cprCtrl.report.status, 'ready', JSON.stringify(cprCtrl.report));
  assert.equal(gpsApi.report.status, 'ready', JSON.stringify(gpsApi.report));
  assert.equal(miscApi.report.status, 'ready', JSON.stringify(miscApi.report));
  assert.equal(Object.hasOwn(renamedItems, '伪足'), false);
  const all = await compendiumUtils.getAllAutomations(pseudopodItem, {rules: 'legacy'});
  assert.equal(cprCtrl.lastLookupError, undefined, JSON.stringify(cprCtrl.lastLookupError));
  assert.equal(gpsApi.lastLookupError, undefined, JSON.stringify(gpsApi.lastLookupError));
  assert.equal(miscApi.lastLookupError, undefined, JSON.stringify(miscApi.lastLookupError));
  assert.deepEqual(all.map(entry => entry.source), ['chris-premades', gps, misc]);
  assert.equal(await compendiumUtils.getPreferredAutomation(pseudopodItem, {rules: 'legacy'}), documents.get(cprRow.uuid));

  const afterMedkit = new ctx.ReplayActorMedkit(mimicActor);
  await afterMedkit.readyData();
  assert.equal(afterMedkit.amounts.available.value, 1);
  assert.equal(afterMedkit.amounts.available.items[0].source, 'chris-premades');

  cprCtrl.stop(); gpsApi.stop(); miscApi.stop();
  for (const key of ['getAllAutomations', 'getPreferredAutomation', 'getAppliedOrPreferredAutomation']) {
    assert.equal(compendiumUtils[key], ctx[key]);
  }
});
