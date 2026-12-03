import {connectCatalog} from '../../truesight/module/scripts/catalog/api.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {core} from '../../truesight/module/scripts/names/api.mjs';
import {BASE_ITEM_PACKS} from '../../truesight/module/scripts/names/translations.mjs';
import {activate} from '../modules/gps-zh-aliases/scripts/runtime.mjs';
import {installLookupFallback as installSharedLookup} from '../modules/gps-zh-aliases/scripts/shared/medkit-lookup.mjs';
const installLookupFallback = options => installSharedLookup({...options, source: 'gambits-premades'});
import {activate as activateCPR} from '../modules/cpr-zh-aliases/scripts/runtime.mjs';
import {CatalogService} from '../../truesight/module/scripts/catalog/service.mjs';

function client() {
  const docs = ['2014', '2024'].map((rules, i) => ({_id: 'indomitable' + i, name: 'Indomitable', type: 'feat',
    uuid: 'Compendium.gambits-premades.gps-class-features' + (i ? '-2024' : '') + '.Item.indomitable' + i,
    system: {source: {rules}}}));
  const packs = new Map(docs.map((doc, i) => ['gambits-premades.gps-class-features' + (i ? '-2024' : ''),
    {visible: true, documentName: 'Item', getIndex: async () => new Map([[doc._id, doc]])}]));
  const titleIndex = Object.fromEntries(BASE_ITEM_PACKS.map(id => [id, {titles: {}}]));
  titleIndex['dnd5e.classfeatures'].titles = {Indomitable: '不屈'};
  const settings = {gambitPremades: 1, additionalCompendiums: {'chris-premades': 0, 'gambits-premades': 10}};
  const calls = [];
  const itemTypes = ['weapon', 'equipment', 'consumable', 'tool', 'backpack', 'loot'];
  const native = async (item, options = {}) => {
    calls.push({name: item.name, rules: options.rules, actor: item.actor});
    if (!Object.hasOwn(settings.additionalCompendiums, 'gambits-premades')) return [];
    const doc = docs.find(doc => doc.name === item.name && doc.system.source.rules === core.rulesEdition(options.rules ?? 'legacy'));
    return doc ? [{document: doc, source: 'gambits-premades', priority: 10, version: 'fixture'}] : [];
  };
  const preferred = async (item, options) => (await native(item, options))[0]?.document;
  const compendiumUtils = {getAllAutomations: native, getGPSAutomation: async () => {},
    getPreferredAutomation: preferred, getAppliedOrPreferredAutomation: preferred};
  const cpr = {utils: {compendiumUtils, itemUtils: {getSource: () => undefined}, constants: {itemTypes}, genericUtils: {getCPRSetting: key => settings[key]}}};
  const localItems = [];
  const loadCorpus = () => core.readCorpus({packs, localItems, loadTitleIndex: async () => titleIndex,
    loadGrouping: () => items => new Map(items.map(i => [i.uuid, {key: null}]))});
  return {core, cpr, loadCorpus, packs, titleIndex, settings, calls, docs, compendiumUtils, native, localItems};
}
const feat = name => Object.freeze({name, type: 'feat'});

for (const reviewMode of ['automatic', 'name-decision']) test(`${reviewMode} feature review shares English evidence without changing GPS source or UUID`, async t => {
  const env = client();
  env.titleIndex['dnd5e.classfeatures'].titles = {};
  const native = [];
  for (const [i, rules] of ['2014', '2024'].entries()) {
    const system = {identifier: 'indomitable', source: {rules}, type: {value: 'class'},
      requirements: 'Fighter', prerequisites: {level: 9}};
    env.docs[i].system = structuredClone(system);
    native.push({_id: 'native' + rules, name: '不屈', type: 'feat', system: {...system, prerequisites: {level: reviewMode==='name-decision'?13:9}}},
      {_id: 'bilingual' + rules, name: '不屈 Indomitable', type: 'feat', system: structuredClone(system)},
      {_id: 'fighter' + rules, name: 'Fighter', type: 'class', system: {identifier: 'fighter', source: {rules}}});
  }
  env.packs.set('fixture.features', {visible: true, documentName: 'Item', getIndex: async () => new Map(native.map(row => [row._id, row]))});
  const rows = [];
  for (const [packageId, pack] of env.packs) {
    pack.index = await pack.getIndex();
    for (const row of pack.index.values()) rows.push({item: {...row, uuid: `Compendium.${packageId}.Item.${row._id}`,
      package: packageId, documentType: 'Item', subType: row.type}});
  }
  const catalog = new CatalogService({index: () => ({results: rows}), environment: () => ({system: {id: 'dnd5e'}, packs: env.packs}),
    load: () => null, save: async state => state});
  t.after(() => catalog.dispose());
  env.loadCorpus = () => core.readCorpus({packs: env.packs, loadTitleIndex: () => env.titleIndex,
    loadGrouping: () => items => catalog.read(items.map(item => item.uuid)).entries});
  const before = await activate(env);
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈')), []);
  before.stop();
  await catalog.apply(catalog.preview().id);
  if(reviewMode==='name-decision')for(const rules of ['2014','2024']) {
    const left=`Compendium.fixture.features.Item.native${rules}`,right=`Compendium.fixture.features.Item.bilingual${rules}`;
    const preview=catalog.previewNameDecision({left,right,kind:'same',reason:'Compared the rule text; prerequisite level differs between implementations'});
    assert.equal(catalog.getMember(left).key,null,'a name-review preview does not publish membership');
    await catalog.apply(preview.id);
    assert.equal(catalog.getMember(left).key,catalog.getMember(right).key);
  }
  assert.equal(catalog.read().groups.size, 2);
  for (const doc of env.docs) assert.equal(catalog.getMember(doc.uuid).status, 'member');
  const api = await activate(env);
  t.after(() => api.stop());
  for (const [i, rules] of ['legacy', 'modern'].entries()) {
    const [control] = await env.compendiumUtils.getAllAutomations(feat('Indomitable'), {rules});
    for (const name of ['不屈', '不屈 Indomitable']) {
      const item = feat(name), [result] = await env.compendiumUtils.getAllAutomations(item, {rules});
      assert.ok(result, `${rules}: ${name}`);
      assert.equal(result.document.uuid, env.docs[i].uuid);
      assert.equal(result.document, control.document);
      assert.equal(result.source, 'gambits-premades');
      assert.equal(item.name, name);
    }
  }
  api.stop();
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈')), []);
});

test('GPS alone recognizes Chinese and bilingual Indomitable with native UUIDs, rules and display names unchanged', async () => {
  for (let clientNumber = 0; clientNumber < 2; clientNumber++) {
    const env = client(), api = await activate(env);
    assert.equal(api.report.status, 'ready');
    assert.equal(api.report.scopes.length, 6);
    for (const [i, rules] of ['legacy', 'modern'].entries()) {
      const lookup = name => env.compendiumUtils.getAllAutomations(feat(name), {rules});
      const [control] = await lookup('Indomitable');
      assert.equal(control.document.uuid, env.docs[i].uuid);
      for (const name of ['不屈', '不屈 Indomitable']) {
        const item = feat(name);
        const [result] = await env.compendiumUtils.getAllAutomations(item, {rules});
        assert.equal(result.document, control.document);
        assert.equal(await env.compendiumUtils.getPreferredAutomation(item, {rules}), control.document);
        assert.equal(await env.compendiumUtils.getAppliedOrPreferredAutomation(item, {rules}), control.document);
        assert.equal(result.source, 'gambits-premades');
        assert.equal(result.version, 'fixture');
        assert.equal(item.name, name);
      }
    }
    assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('未知不屈')), []);
    assert.equal(await env.compendiumUtils.getPreferredAutomation(feat('未知不屈')), undefined);
    api.stop();
    assert.equal(env.compendiumUtils.getAllAutomations, env.native);
    assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈'), {}), []);
  }
});

test('GPS preserves native hits and existing aliases without consulting the fallback', async () => {
  const existing = [{source: 'gambits-premades', document: {uuid: 'native-alias'}}];
  const utils = {getAllAutomations: async () => existing};
  const stop = installLookupFallback({compendiumUtils: utils, resolve: () => {throw Error('must not resolve');}});
  assert.equal(await utils.getAllAutomations(feat('既有名称')), existing);
  stop();
});

test('retry contributes only GPS, retains existing providers and priority, and does not mutate options', async () => {
  const originalDoc = {uuid: 'cpr.original'}, otherDoc = {uuid: 'misc.retry'}, gpsDoc = {uuid: 'gps'};
  const options = Object.freeze({rules: 'modern'});
  const utils = {getAllAutomations: async (item, opts) => {
    opts.type = 'character';
    return item.name === '不屈' ? [{source: 'chris-premades', priority: 20, document: originalDoc}]
      : [{source: 'gambits-premades', priority: 10, document: gpsDoc}, {source: 'misc', priority: 0, document: otherDoc}];
  }};
  const stop = installLookupFallback({compendiumUtils: utils, resolve: () => 'Indomitable'});
  const results = await utils.getAllAutomations(feat('不屈'), options);
  assert.deepEqual(results.map(x => x.source), ['gambits-premades', 'chris-premades']);
  assert.equal(results[0].document, gpsDoc);
  assert.equal(results[1].document, originalDoc);
  assert.deepEqual(options, {rules: 'modern'});
  stop();
});

test('a fallback error keeps original behavior, while an original lookup error is not swallowed', async () => {
  const errors = [], original = [];
  const utils = {getAllAutomations: async item => {if (item.name === 'Indomitable') throw Error('retry failed'); return original;}};
  const stop = installLookupFallback({compendiumUtils: utils, resolve: () => 'Indomitable', onError: e => errors.push(e.message)});
  assert.equal(await utils.getAllAutomations(feat('不屈')), original);
  assert.deepEqual(errors, ['retry failed']);
  await assert.rejects(utils.getAllAutomations(feat('Indomitable')), /retry failed/);
  stop();
});

test('conflicting translations fail closed and a failed refresh discards the previous plan', async () => {
  const env = client();
  env.titleIndex['dnd5e.classes24'].titles = {'Other Feature': '不屈'};
  const api = await activate(env);
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈')), []);
  assert.equal(api.report.scopes.find(s => s.scope.type === 'feat' && s.scope.rules === '2014').conflicts[0].reason, 'ambiguous-name');
  assert.equal(await env.compendiumUtils.getPreferredAutomation(feat('不屈')), undefined);
  assert.equal(await env.compendiumUtils.getAppliedOrPreferredAutomation(feat('不屈')), undefined);
  delete env.titleIndex['dnd5e.classes24'].titles['Other Feature'];
  await api.refresh();
  assert.equal((await env.compendiumUtils.getAllAutomations(feat('不屈')))[0].document, env.docs[0]);
  delete env.titleIndex[BASE_ITEM_PACKS[0]];
  await api.refresh();
  assert.equal(api.report.status, 'source-error');
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈')), []);
  api.stop();
});

test('missing core, missing GPS entry, read-only namespace and missing grouping keep native entry intact', async () => {
  const env = client();
  assert.equal((await activate({...env, core: null})).report.status, 'unsupported-core');
  assert.equal((await activate({...env, cpr: {}})).report.status, 'unsupported-gps-entry');
  const bad = await activate({...env, loadCorpus: async () => {throw Object.assign(Error('missing'), {source: 'truesight'});}});
  assert.equal(bad.report.source, 'truesight');
  assert.equal(env.compendiumUtils.getAllAutomations, env.native);
  Object.freeze(env.compendiumUtils);
  assert.equal((await activate(env)).report.status, 'unsupported-gps-entry');
  assert.equal(env.compendiumUtils.getAllAutomations, env.native);
});

test('disabled source, unknown edition/type, monsters and inactive adapter do not receive GPS fallbacks', async () => {
  const env = client();
  let active = true;
  const api = await activate({...env, isActive: () => active});
  for (const [item, options] of [[feat('不屈'), {rules: 'future'}],
    [{name: '不屈', type: 'race'}, {}], [{name: '不屈', type: 'feat', actor: {type: 'npc'}}, {}]]) {
    assert.deepEqual(await env.compendiumUtils.getAllAutomations(item, options), []);
  }
  env.settings.additionalCompendiums = {};
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈')), []);
  env.settings.additionalCompendiums = {'gambits-premades': 10};
  active = false;
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈')), []);
  active = true;
  assert.equal((await env.compendiumUtils.getAllAutomations(feat('不屈'))).length, 1);
  api.stop();
});

test('GPS uses current integration mode and respects hidden packs, not CPR thirdParty setting', async () => {
  const env = client();
  const homebrew = {...env.docs[0], name: 'Homebrew', uuid: 'gps.homebrew'};
  env.docs.push(homebrew);
  env.packs.set('gambits-premades.gps-homebrew-features', {visible: true, documentName: 'Item', getIndex: async () => [homebrew]});
  env.titleIndex['dnd5e.classfeatures'].titles.Homebrew = '自制能力';
  env.packs.set('gambits-premades.gps-race-features', {visible: false, documentName: 'Item', getIndex: () => {throw Error('hidden');}});
  const api = await activate(env);
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('自制能力')), []);
  env.settings.gambitPremades = 3;
  assert.equal((await env.compendiumUtils.getAllAutomations(feat('自制能力')))[0].document, homebrew);
  env.settings.gambitPremades = 1;
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('自制能力')), []);
  api.stop();
});

test('native GPS initialization can complete after adapter startup; misses are not cached', async () => {
  const env = client(), native = env.native;
  let ready = false;
  env.compendiumUtils.getAllAutomations = async (...args) => ready ? native(...args) : [];
  const api = await activate(env);
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈')), []);
  ready = true;
  assert.equal((await env.compendiumUtils.getAllAutomations(feat('不屈')))[0].document, env.docs[0]);
  api.stop();
});

test('stopping a wrapper preserves a later extension and blocks further fallback through its chain', async () => {
  const utils = {getAllAutomations: async item => item.name === 'Indomitable' ? [{source: 'gambits-premades'}] : []};
  const stop = installLookupFallback({compendiumUtils: utils, resolve: () => 'Indomitable'});
  assert.equal(installLookupFallback({compendiumUtils: utils, resolve: () => 'Indomitable'}), null);
  const wrapped = utils.getAllAutomations, later = (...args) => wrapped(...args);
  utils.getAllAutomations = later;
  stop();
  assert.equal(utils.getAllAutomations, later);
  assert.deepEqual(await later(feat('不屈')), []);
});

test('stop during asynchronous loading cannot install a late wrapper', async () => {
  const env = client(), api = await activate(env);
  api.stop();
  // A refresh after stop is explicit; stop again before its snapshot resolves.
  const refreshing = api.refresh();
  api.stop();
  await refreshing;
  assert.equal(api.report.status, 'stopped');
  assert.equal(env.compendiumUtils.getAllAutomations, env.native);
});

test('GPS entry point starts on a non-GM client without the CPR alias adapter and respects Foundry routes', async t => {
  const env = client(), events = new Map(), self = {};
  const modules = new Map([['truesight', {active: true, api: {apiVersion:1,names:core}}], ['gps-zh-aliases', self],
    ...['chris-premades', 'gambits-premades'].map(id => [id, {active: true}])]);
  self.active = true;
  modules.set('dnd-simplified-chinese-babele-patch', {active:true});
  connectCatalog({getStatus:()=>({status:'unreviewed'}),whenReady: async () => {}, read: ids => ({apiVersion:1,status:'unreviewed',entries:new Map(ids.map(uuid => [uuid,{key:null}]))})});
  const dependencies = {Hooks: {once: (event, cb) => events.set(event, cb), on: (event, cb) => events.set(event, cb), off: event => events.delete(event)},
    game: {modules, packs: env.packs, user: {isGM: false}, i18n: {localize: key => key}},
    CONFIG: {}, chrisPremades: env.cpr, location: {href: 'http://localhost/table/game'},
    foundry: {utils: {getRoute: path => '/table/' + path}},
    fetch: async path => {
      assert.equal(path, '/table/modules/dnd-simplified-chinese-babele-patch/translation/cn/titles.json');
      return {ok: true, json: async () => env.titleIndex};
    }};
  for (const [key, value] of Object.entries(dependencies)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, {value, configurable: true});
    t.after(() => before ? Object.defineProperty(globalThis, key, before) : delete globalThis[key]);
  }
  await import('../modules/gps-zh-aliases/scripts/main.mjs');
  events.get('init')();
  assert.equal(self.api.report.status, 'waiting-for-cpr');
  assert.equal(env.compendiumUtils.getAllAutomations, env.native);
  await events.get('cprReady')();
  t.after(() => self.api.stop());
  assert.equal(self.api.report.status, 'ready');
  assert.equal((await env.compendiumUtils.getAllAutomations(feat('不屈')))[0].document, env.docs[0]);
  modules.get('gambits-premades').active = false;
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈')), []);
});

test('both adapters share evidence but keep provider output and disabling independent', async () => {
  const env = client(), renamedItems = {}, spell = {name: 'Misty Step', type: 'spell', uuid: 'fixture.cpr.misty'};
  env.packs.set('fixture.cpr', {visible: true, documentName: 'Item', getIndex: async () => [spell]});
  Object.assign(env.cpr.utils.constants, {packs: {spells: 'fixture.cpr'}, modernPacks: {spells: 'fixture.cpr'}});
  Object.assign(env.titleIndex, {'chris-premades.CPRActions': {titles: {}}, 'chris-premades.CPRActions2024': {titles: {}}});
  env.titleIndex['dnd5e.spells'].titles = {'Misty Step': '迷踪步'};
  env.compendiumUtils.getAllAutomations = async (item, options = {}) =>
    (renamedItems[item.name] ?? item.name) === 'Misty Step'
      ? [{document: spell, source: 'chris-premades', priority: 0}]
      : env.native(item, options);
  const original = env.compendiumUtils.getAllAutomations;
  const [cprReport, gps] = await Promise.all([activateCPR({...env, renamedItems}), activate(env)]);
  assert.equal(cprReport.status, 'ready');
  assert.equal(renamedItems.迷踪步, 'Misty Step');
  assert.equal(Object.hasOwn(renamedItems, '不屈'), false);
  assert.equal((await env.compendiumUtils.getAllAutomations(feat('不屈')))[0].document, env.docs[0]);
  assert.equal((await env.compendiumUtils.getAllAutomations({name: '迷踪步', type: 'spell'}))[0].document, spell);
  gps.stop();
  assert.equal(env.compendiumUtils.getAllAutomations, original);
  assert.equal(renamedItems.迷踪步, 'Misty Step');
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈')), []);
});


test('GPS refresh bursts share one in-flight task and only publish the latest scoped plans', async () => {
  const env=client();let calls=0,plans=0,release,gate=false;
  const loadCorpus=async()=>{calls++;if(calls===2||gate){gate=false;await new Promise(resolve=>{release=resolve;});}return env.loadCorpus();};
  const api=await activate({...env,loadCorpus,core:{...core,planAliases:args=>{plans++;return core.planAliases(args);}}});
  const initialPlans=plans;
  const burst=Array.from({length:40},()=>api.refresh());
  assert.equal((await env.compendiumUtils.getAllAutomations(feat('不屈')))[0].document, env.docs[0], 'non-retracting refresh keeps lookups live');
  while(!release)await new Promise(resolve=>setTimeout(resolve,0));assert.equal(calls,2);
  for(let i=0;i<40;i++)burst.push(api.refresh());release();await Promise.all(burst);
  assert.equal(calls,3);assert.equal(plans,initialPlans*2);assert.equal(api.report.status,'ready');
  // Retracting refresh withdraws immediately until the rebuild settles
  release=null;gate=true;
  const retracting=api.refresh({retract:true});
  assert.deepEqual(await env.compendiumUtils.getAllAutomations(feat('不屈')), []);
  while(!release)await new Promise(resolve=>setTimeout(resolve,0));
  release();await retracting;
  assert.equal((await env.compendiumUtils.getAllAutomations(feat('不屈')))[0].document, env.docs[0]);
  api.stop();
});

test('GPS resolves Indomitable despite monster and racial collisions and disambiguates same-scope conflicts', async () => {
  const env = client();
  env.packs.set('blade-bone-and-benefit.racial-traits', {visible: true, documentName: 'Item', getIndex: async () => [
    {_id: 'unf', name: '不屈', type: 'feat', flags: {babele: {originalName: 'Unflinching'}}, system: {identifier: 'unflinching', type: {value: 'race'}, source: {rules: '2024'}}}
  ]});
  env.packs.set('mcdm-flee-mortals.features', {visible: true, documentName: 'Item', getIndex: async () => [
    {_id: 'rel', name: '不屈', type: 'feat', flags: {babele: {originalName: 'Relentless'}}, system: {identifier: 'relentless', type: {value: 'monster'}, source: {rules: '2014'}}}
  ]});
  env.packs.set('dnd5e.classes24', {visible: true, documentName: 'Item', getIndex: async () => [
    {_id: 'ind24', name: '不屈', type: 'feat', flags: {babele: {originalName: 'Indomitable'}}, system: {identifier: 'indomitable', type: {value: 'class'}, source: {rules: '2024'}}}
  ]});
  env.titleIndex['blade-bone-and-benefit.racial-traits'] = {titles: {Unflinching: '不屈'}};
  env.titleIndex['mcdm-flee-mortals.features'] = {titles: {Relentless: '不屈'}};
  env.titleIndex['dnd5e.classes24'] = {titles: {Indomitable: '不屈'}};
  const api = await activate(env);
  const classFeat = {name: '不屈', type: 'feat', actor: {type: 'character'}, system: {type: {value: 'class'}}};
  assert.equal((await env.compendiumUtils.getAllAutomations(classFeat, {rules: 'modern'}))[0].document, env.docs[1]);

  // Same-category conflict: item-level originalName, identifier, and compendiumSource disambiguate cleanly
  env.titleIndex['dnd5e.classes24'].titles['Other Class Feature'] = '不屈';
  await api.refresh();
  assert.equal((await env.compendiumUtils.getAllAutomations({
    name: '不屈', type: 'feat', actor: {type: 'character'},
    flags: {babele: {originalName: 'Indomitable'}}, system: {type: {value: 'class'}}
  }, {rules: 'modern'}))[0].document, env.docs[1]);
  assert.equal((await env.compendiumUtils.getAllAutomations({
    name: '不屈', type: 'feat', actor: {type: 'character'},
    system: {type: {value: 'class'}, identifier: 'indomitable'}
  }, {rules: 'modern'}))[0].document, env.docs[1]);
  assert.equal((await env.compendiumUtils.getAllAutomations({
    name: '不屈', type: 'feat', actor: {type: 'character'},
    _stats: {compendiumSource: 'Compendium.dnd5e.classes24.Item.ind24'}, system: {type: {value: 'class'}}
  }, {rules: 'modern'}))[0].document, env.docs[1]);
  assert.deepEqual(await env.compendiumUtils.getAllAutomations({
    name: '不屈', type: 'feat', actor: {type: 'character'},
    flags: {babele: {originalName: 'Relentless'}}, system: {type: {value: 'class'}, identifier: 'indomitable'}
  }, {rules: 'modern'}), []);
  api.stop();
});

test('GPS collects name pairs at most once per mode across all baseline scopes', async () => {
  const env = client();
  let pairCalls = 0;
  const api = await activate({
    ...env,
    core: {
      ...core,
      collectNamePairs: (...args) => { pairCalls++; return core.collectNamePairs(...args); }
    }
  });
  assert.equal(pairCalls, 1);
  assert.equal(api.report.scopes.length, 6);
  api.stop();
});

test('GPS resolves fresh NPC and colliding Neptunium items directly while skipping fallback pack noise', async t => {
  const docs = {
    fireball: {
      _id: 'fb1', name: 'Fireball', type: 'spell',
      uuid: 'Compendium.gambits-premades.gps-spells.Item.fb1',
      system: {source: {rules: '2014'}}
    },
    mistyStep: {
      _id: 'ms1', name: 'Misty Step', type: 'spell',
      uuid: 'Compendium.gambits-premades.gps-spells.Item.ms1',
      system: {source: {rules: '2014'}}
    }
  };
  const packs = new Map([
    ['gambits-premades.gps-spells', {
      visible: true, documentName: 'Item',
      getIndex: async () => new Map([['fb1', docs.fireball], ['ms1', docs.mistyStep]])
    }],
    ['dnd5e.spells', {visible: true, documentName: 'Item', getIndex: async () => new Map()}],
    ['neptunium.spells', {
      visible: true, documentName: 'Item',
      metadata: {flags: {truesight: {delivery: 'fallback'}}},
      getIndex: async () => { throw new Error('fallback pack getIndex must not be called'); }
    }]
  ]);
  const titleIndex = Object.fromEntries(BASE_ITEM_PACKS.map(id => [id, {titles: {}}]));
  titleIndex['dnd5e.spells'].titles = {'Misty Step': '迷踪步'};
  const settings = {gambitPremades: 1, additionalCompendiums: {'chris-premades': 0, 'gambits-premades': 10}};
  const native = async (item, options = {}) => {
    const rules = core.rulesEdition(options.rules ?? 'legacy');
    const doc = Object.values(docs).find(d => d.name === item.name && d.system.source.rules === rules);
    return doc ? [{document: doc, source: 'gambits-premades', priority: 10, version: 'fixture'}] : [];
  };
  const preferred = async (item, options) => (await native(item, options))[0]?.document;
  const compendiumUtils = {
    getAllAutomations: native,
    getGPSAutomation: async () => {},
    getPreferredAutomation: preferred,
    getAppliedOrPreferredAutomation: preferred
  };
  const cpr = {
    utils: {
      compendiumUtils,
      itemUtils: {getSource: () => undefined},
      constants: {itemTypes: ['weapon', 'equipment']},
      genericUtils: {getCPRSetting: key => settings[key]}
    }
  };
  const api = await activate({
    core, cpr, packs,
    loadCorpus: opts => core.readCorpus({
      ...opts, packs, localItems: [],
      loadTitleIndex: async () => titleIndex,
      loadGrouping: () => items => new Map(items.map(i => [i.uuid, {key: null}]))
    })
  });
  t.after(() => api.stop());

  // 1. Freshly imported NPC spell not in localItems/titleIndex resolves immediately
  const npcSpell = {
    name: '火球术', type: 'spell', actor: {type: 'npc'},
    flags: {neptunium: {englishName: 'Fireball'}},
    system: {source: {rules: '2014'}}
  };
  assert.equal((await compendiumUtils.getAllAutomations(npcSpell, {rules: 'legacy'}))[0]?.document, docs.fireball);

  // 2. Display-name collision ("迷踪步" -> plan.aliases "Misty Step") yields to flags.neptunium.englishName
  const colliding = {
    name: '迷踪步', type: 'spell',
    flags: {neptunium: {englishName: 'Fireball'}},
    system: {source: {rules: '2014'}}
  };
  assert.equal(await compendiumUtils.getPreferredAutomation(colliding, {rules: 'legacy'}), docs.fireball);

  // 3. Unsupported provenance fails closed without falling back to "Misty Step"
  const unsupported = {
    name: '迷踪步', type: 'spell',
    flags: {neptunium: {englishName: 'Homebrew Blink'}},
    system: {source: {rules: '2014'}}
  };
  assert.deepEqual(await compendiumUtils.getAllAutomations(unsupported, {rules: 'legacy'}), []);
  assert.equal(await compendiumUtils.getPreferredAutomation(unsupported, {rules: 'legacy'}), undefined);
});

test('GPS resolves scoped monster features from authoritative originals, bilingual names, titleIndex, and explicit overrides', async t => {
  const {collectPackFolders} = await import('../modules/gps-zh-aliases/scripts/shared/adapter-runtime.mjs');
  const mimic2014 = {
    _id: 'gp14', name: 'Pseudopod', type: 'weapon', folder: 'f-mimic-14',
    uuid: 'Compendium.gambits-premades.gps-monster-features.Item.gp14',
    system: {source: {rules: '2014'}}
  };
  const breath2014 = {
    _id: 'gb14', name: 'Fire Breath (Recharge 5-6)', type: 'feat', folder: 'f-dragon-14',
    uuid: 'Compendium.gambits-premades.gps-monster-features.Item.gb14',
    system: {source: {rules: '2014'}}
  };
  const mimic2024 = {
    _id: 'gp24', name: 'Pseudopod', type: 'weapon', folder: 'f-mimic-24',
    uuid: 'Compendium.gambits-premades.gps-monster-features-2024.Item.gp24',
    system: {source: {rules: '2024'}}
  };
  const trollBite2014 = {
    _id: 'gt14', name: 'Bite', type: 'weapon', folder: 'f-troll-14',
    uuid: 'Compendium.gambits-premades.gps-monster-features.Item.gt14',
    system: {source: {rules: '2014'}}
  };
  const allDocs = [mimic2014, breath2014, mimic2024, trollBite2014];
  const packs = new Map([
    ['gambits-premades.gps-monster-features', {
      visible: true, documentName: 'Item',
      folders: [{id: 'f-mimic-14', name: 'Mimic'}, {id: 'f-dragon-14', name: 'Adult Red Dragon'}, {id: 'f-troll-14', name: 'Troll'}],
      getIndex: async () => new Map([['gp14', mimic2014], ['gb14', breath2014], ['gt14', trollBite2014]])
    }],
    ['gambits-premades.gps-monster-features-2024', {
      visible: true, documentName: 'Item',
      folders: [{id: 'f-mimic-24', name: 'Mimic'}],
      getIndex: async () => new Map([['gp24', mimic2024]])
    }]
  ]);
  const titleIndex = Object.fromEntries(BASE_ITEM_PACKS.map(id => [id, {titles: {}}]));
  titleIndex['dnd5e.monsters'] = {titles: {Mimic: '拟身怪', Troll: '巨魔'}};
  titleIndex['dnd5e.monsterfeatures'] = {titles: {Pseudopod: '伪足', Bite: '啃咬'}};
  const settings = {gambitPremades: 1, additionalCompendiums: {'gambits-premades': 10}};
  const native = async (item, options = {}) => {
    const rules = core.rulesEdition(options.rules ?? 'legacy');
    const monster = options.identifier ?? item.actor?.prototypeToken?.name;
    const folderId = monster === 'Mimic' ? (rules === '2024' ? 'f-mimic-24' : 'f-mimic-14')
      : monster === 'Adult Red Dragon' && rules === '2014' ? 'f-dragon-14'
      : monster === 'Troll' && rules === '2014' ? 'f-troll-14'
      : null;
    if (!folderId) return [];
    const hit = allDocs.find(d => d.folder === folderId && d.name === item.name && d.system.source.rules === rules);
    return hit ? [{document: hit, source: 'gambits-premades', priority: 10, version: '2.1.44'}] : [];
  };
  const preferred = async (item, options) => (await native(item, options))[0]?.document;
  const compendiumUtils = {
    getAllAutomations: native, getGPSAutomation: async () => {},
    getPreferredAutomation: preferred, getAppliedOrPreferredAutomation: preferred
  };
  const cpr = {
    utils: {
      compendiumUtils, itemUtils: {getSource: () => undefined},
      constants: {itemTypes: ['weapon', 'equipment']},
      genericUtils: {getCPRSetting: key => settings[key]}
    }
  };
  const api = await activate({
    core, cpr,
    loadCorpus: async () => ({
      ...await core.readCorpus({
        packs, localItems: [], fields: ['folder'],
        loadTitleIndex: async () => titleIndex,
        loadGrouping: () => items => new Map(items.map(i => [i.uuid, {key: null}]))
      }),
      monsterFolders: collectPackFolders(packs, 'gambits-premades')
    })
  });
  t.after(() => api.stop());

  // 1. Neptunium pure-Chinese actor + feature (2014 & 2024)
  const npActor = Object.freeze({
    type: 'npc', name: '拟身怪', prototypeToken: Object.freeze({name: '拟身怪'}),
    items: Object.freeze([]), flags: Object.freeze({neptunium: {englishName: 'Mimic'}})
  });
  const npFeat = Object.freeze({
    name: '伪足', type: 'weapon', actor: npActor,
    flags: Object.freeze({neptunium: {section: 'actions', englishName: 'Pseudopod'}})
  });
  assert.equal(await compendiumUtils.getPreferredAutomation(npFeat, {rules: 'legacy'}), mimic2014);
  assert.equal(await compendiumUtils.getPreferredAutomation(npFeat, {rules: 'modern'}), mimic2024);

  // 2. Neptunium rawEnglishName vs cleaned englishName
  const dragonActor = Object.freeze({
    type: 'npc', prototypeToken: Object.freeze({name: '成年红龙'}),
    items: Object.freeze([]), flags: Object.freeze({neptunium: {englishName: 'Adult Red Dragon'}})
  });
  const breathFeat = Object.freeze({
    name: '火焰吐息', type: 'feat', actor: dragonActor,
    flags: Object.freeze({neptunium: {section: 'actions', englishName: 'Fire Breath', rawEnglishName: 'Fire Breath (Recharge 5-6)'}})
  });
  assert.equal(await compendiumUtils.getPreferredAutomation(breathFeat, {rules: 'legacy'}), breath2014);

  // 3. Babele actor + feature, bilingual names, pure-Chinese titleIndex, and English feature on Chinese NPC
  const babeleActor = {type: 'npc', prototypeToken: {name: '拟身怪'}, items: [], flags: {babele: {originalName: 'Mimic'}}};
  assert.equal(await compendiumUtils.getPreferredAutomation({
    name: '伪足', type: 'weapon', actor: babeleActor, flags: {babele: {originalName: 'Pseudopod'}}
  }, {rules: 'legacy'}), mimic2014);
  assert.equal(await compendiumUtils.getPreferredAutomation({
    name: '伪足 Pseudopod', type: 'weapon', actor: {type: 'npc', prototypeToken: {name: '拟身怪 (Mimic)'}, items: []}
  }, {rules: 'legacy'}), mimic2014);
  assert.equal(await compendiumUtils.getPreferredAutomation({
    name: '伪足', type: 'weapon', actor: {type: 'npc', prototypeToken: {name: '拟身怪'}, items: []}
  }, {rules: 'legacy'}), mimic2014);
  assert.equal(await compendiumUtils.getPreferredAutomation({
    name: 'Pseudopod', type: 'weapon', actor: npActor
  }, {rules: 'legacy'}), mimic2014);

  // 4. Explicit English GM identifier override takes precedence over actor flags
  assert.equal(await compendiumUtils.getPreferredAutomation({
    name: '啃咬', type: 'weapon', actor: npActor, flags: {neptunium: {englishName: 'Bite'}}
  }, {rules: 'legacy', identifier: 'Troll'}), trollBite2014);
  assert.deepEqual(await compendiumUtils.getAllAutomations(npFeat, {rules: 'legacy', identifier: 'Troll'}), []);

  // 5. Conflicting flags fail closed; unsupported monsters/features return []
  assert.deepEqual(await compendiumUtils.getAllAutomations({
    name: '伪足', type: 'weapon', actor: npActor,
    flags: {neptunium: {englishName: 'Pseudopod'}, babele: {originalName: 'Bite'}}
  }, {rules: 'legacy'}), []);
  assert.deepEqual(await compendiumUtils.getAllAutomations({
    name: '未知爪击', type: 'weapon',
    actor: {type: 'npc', prototypeToken: {name: '不存在的怪'}, items: [], flags: {neptunium: {englishName: 'Unknown Monster'}}},
    flags: {neptunium: {englishName: 'Claw'}}
  }, {rules: 'legacy'}), []);
});
