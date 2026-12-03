// @ts-check

import {buildMonsterCatalogFromPacks, collectPackFolders, emptyMonsterCatalog} from './shared/adapter-runtime.mjs';

// CPR 1.5.49 assigns editions by pack suffix for its standard MISC packs.
const standard = ['misc-items', 'misc-class-features', 'misc-feats', 'misc-spells', 'misc-race-features', 'misc-actions'];
const provider = 'midi-item-showcase-community';
const monsterPack = provider + '.misc-monster-features';

/**
 * @param {import('../../../types/aliases.d.ts').CorpusSnapshot['indexes']} indexes
 * @param {number} mode
 * @param {import('../../../types/aliases.d.ts').AliasScope} scope
 * @param {import('../../../types/aliases.d.ts').MiscCatalogContext} [context]
 * @returns {Set<string>}
 */
export function catalogNames(indexes, mode, scope, {folders = new Map(), automations = {}} = {}) {
  if (![1, 2, 3, 4].includes(mode)) return new Set();
  /** @type {Set<string>} */
  const names = new Set();
  /**
   * @param {any} row
   * @param {import('../../../types/aliases.d.ts').RulesEdition} rules
   */
  const add = (row, rules) => {
    const edition = rules === '2024' ? 'modern' : 'legacy';
    if (scope.rules === rules && scope.types?.includes(/** @type {string} */ (row.type)) && typeof row.name === 'string' &&
        !automations[edition]?.[row.name]?.factory) names.add(row.name);
  };
  for (const rules of /** @type {const} */ (['2014', '2024'])) {
    const suffix = rules === '2024' ? '-2024' : '';
    for (const key of standard) for (const row of indexes.get(provider + '.' + key + suffix)?.values() ?? []) add(row, rules);
    if ([2, 4].includes(mode)) {
      const id = provider + '.misc-homebrew' + suffix;
      const folder = folders.get(id)?.get('Items');
      if (folder) for (const row of indexes.get(id)?.values() ?? []) {
        if (row.folderId === folder) add(row, rules);
      }
    }
    if ([3, 4].includes(mode)) {
      const id = provider + '.misc-unearthed-arcana' + suffix;
      const folder = folders.get(id)?.get('Spells');
      if (folder) for (const row of indexes.get(id)?.values() ?? []) {
        // CPR's UA spell branch uses the row edition, unlike standard packs.
        if (row.folderId === folder) add(row, row.system?.source?.rules === '2024' ? '2024' : '2014');
      }
      // CPR 1.5.49 stores UUID as type in the UA class-feature branch.
      // Those rows cannot match getMISCAutomation; do not invent a repair here.
    }
  }
  return names;
}

/**
 * @param {import('../../../types/aliases.d.ts').MiscPackFolderIndex} folders
 * @returns {import('../../../types/aliases.d.ts').PackFolderNameIndex}
 */
function invertFolders(folders) {
  /** @type {import('../../../types/aliases.d.ts').PackFolderNameIndex} */
  const inverted = new Map();
  for (const [packId, nameToId] of folders) {
    /** @type {Map<string, string>} */
    const idToName = new Map();
    for (const [name, id] of nameToId) idToName.set(id, name);
    inverted.set(packId, idToName);
  }
  return inverted;
}

/**
 * @param {import('../../../types/aliases.d.ts').CorpusSnapshot['indexes']} indexes
 * @param {number} mode
 * @param {import('../../../types/aliases.d.ts').MiscCatalogContext} [context]
 * @returns {import('../../../types/aliases.d.ts').MonsterCatalog}
 */
export function monsterCatalog(indexes, mode, {folders = new Map(), monsterFolders} = {}) {
  if (![1, 2, 3, 4].includes(mode)) return emptyMonsterCatalog();
  const folderNames = monsterFolders ?? invertFolders(folders);
  return buildMonsterCatalogFromPacks(indexes, folderNames, [
    {rules: '2014', packId: monsterPack},
    {rules: '2024', packId: monsterPack + '-2024'}
  ]);
}

/**
 * @param {{ entries(): IterableIterator<[string, any]> } | null | undefined} packs
 * @param {import('../../../types/aliases.d.ts').MiscCatalogContext['automations']} automations
 * @returns {import('../../../types/aliases.d.ts').MiscCatalogContext}
 */
export function catalogContext(packs, automations) {
  /** @type {import('../../../types/aliases.d.ts').MiscPackFolderIndex} */
  const folders = new Map();
  const monsterFolders = collectPackFolders(packs, provider);
  if (!packs) return {folders, monsterFolders, automations};
  for (const [id, pack] of packs.entries()) {
    if (!id.startsWith(provider + '.') || !pack.visible) continue;
    folders.set(id, new Map([...(pack.folders?.values() ?? [])].map((/** @type {any} */ folder) => [folder.name, folder.id])));
  }
  return {folders, monsterFolders, automations};
}
