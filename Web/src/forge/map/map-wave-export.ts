import {blockFor, nativeDataBlock} from './map-native-lookup.ts';
import {jsonEqual} from '../json.ts';
import {inheritedNativeReferences, nativeReferenceSources, walkReferences} from './map-native-references.ts';
import {stripNativeAuthorIds} from './map-native-codec.ts';
import {waveBlockIdLimit, waveBlockTypes} from './map-native-ids.ts';
import type {NativeGameData, NativeGameDocument, NativeEditingDocument, NativeDataBlock, NativeDataFile, NativeOwnedBlock} from './map-native-types.ts';
import type {MapWaveResource} from './map-wave-resources.ts';
import type {MapWave} from './map-types.ts';
import {getLanguage, t, localized} from '../../shared/i18n/i18n.ts';

export interface WaveExportBlock {
    type: string;
    block: NativeDataBlock;
    owned: NativeOwnedBlock;
}

interface WaveReferenceRoot {
    wave: string;
    name: string;
    type: string;
    id: number | string;
    resource?: string;
}
interface WaveReferenceIssue extends WaveReferenceRoot {
    chain: {type: string; id: number | string; path: (string | number)[]}[];
}

/** Every saved wave is a picker choice, but only native origins, host compositions and definitions
 * explicitly referenced by a shipped behavior are package roots. Keep native members with their host. */
export function selectWaveExportResources(resources: readonly MapWaveResource[], referenced: ReadonlySet<string> = new Set()): MapWaveResource[] {
    return resources.filter(row => !row.composition || row.assignment !== undefined || referenced.has(row.address));
}

/** The library and the package close the same typed references. String IDs are unresolved authored
 * owners, never guessed native numbers. Keep each origin even when several waves share a bad block. */
export function waveReferenceClosure(
    roots: readonly WaveReferenceRoot[],
    game: Pick<NativeGameDocument, 'blocks' | 'bindings'>,
    data: NativeGameData
): {
    blocks: Map<string, {type: string; block: NativeDataBlock}>;
    issues: WaveReferenceIssue[];
} {
    const blocks = new Map<string, {type: string; block: NativeDataBlock}>(),
        issues: WaveReferenceIssue[] = [];
    const sourceOf = nativeReferenceSources(game, data);
    type Reference = WaveReferenceIssue['chain'][number] & {inherited: boolean};
    const nodes = new Map<string, {block?: NativeDataBlock; references: Reference[]}>();
    for (const root of roots) {
        const seen = new Set<string>();
        const visit = (type: string, id: number | string, chain: WaveReferenceIssue['chain'], inherited = false): void => {
            const key = JSON.stringify([type, id]);
            let node = nodes.get(key);
            if (!node) {
                const block = typeof id === 'number' ? blockFor(game, data, type, id) : undefined,
                    references: Reference[] = [];
                if (block) {
                    const inherited = inheritedNativeReferences(sourceOf(type, block.persistentID), type);
                    walkReferences(block, type, (type, id, _parent, _field, path) => references.push({type, id, path, inherited: inherited(type, id, path)}));
                }
                node = {block, references};
                nodes.set(key, node);
            }
            // Missing edges must be checked before node deduplication: another path to this same
            // absent target can be newly authored even when an earlier path inherited it.
            if (!node.block) {
                if (!inherited) issues.push({...root, type, id, chain});
                return;
            }
            if (seen.has(key)) return;
            seen.add(key);
            blocks.set(`${type}:${id}`, {type, block: node.block});
            for (const {inherited, ...reference} of node.references) visit(reference.type, reference.id, [...chain, reference], inherited);
        };
        visit(root.type, root.id, [{type: root.type, id: root.id, path: []}]);
    }
    const distinct = new Map<string, WaveReferenceIssue>();
    for (const issue of issues) {
        const key = JSON.stringify([issue.wave, issue.name, issue.type, issue.id]),
            previous = distinct.get(key);
        if (!previous || issue.chain.length < previous.chain.length) distinct.set(key, issue);
    }
    return {blocks, issues: [...distinct.values()]};
}

export function waveLibraryReferenceRoots(wave: MapWave, settings: number | string, name = wave.name): WaveReferenceRoot[] {
    const root = (type: string, id: number | string): WaveReferenceRoot => ({wave: wave.id, name, type, id});
    return [
        root('SurvivalWaveSettings', settings),
        ...(wave.mode === 'random' && wave.population !== undefined ? [root('SurvivalWavePopulation', wave.population)] : []),
        ...(wave.mode === 'exact' ? (wave.roster ?? []) : []).map(row => root('Enemy', row.enemy))
    ];
}

export function waveReferenceIssueText(issue: WaveReferenceIssue, language = getLanguage()): string {
    return t(
        'mapWaves.check.missingReference',
        {name: issue.name, type: issue.type, id: issue.id, chain: issue.chain.map(row => `${row.type} ${row.id}`).join(' → ')},
        language
    );
}

/** Before export use the original owners; after preparation use its private clones. Both modes
 * include every native origin, library composition, and role pool enemy from the resource reader. */
export function waveResourceReferenceRoots(
    resources: readonly MapWaveResource[],
    game: NativeEditingDocument,
    prepared = false,
    language = getLanguage()
): WaveReferenceRoot[] {
    const roots: WaveReferenceRoot[] = [];
    // After preparation a resource without a native carrier ships one private sub-wave per roster row;
    // each of them is a root of its own, named by the composition it belongs to.
    const rows = prepared
        ? resources.flatMap(row => [
              {row, origin: undefined as MapWaveResource | undefined},
              ...(row.syntheticMembers ?? []).map(member => ({row: member, origin: row}))
          ])
        : resources.map(row => ({row, origin: undefined}));
    for (const {row, origin: parent} of rows) {
        const origin =
            parent ?? (row.composition ? row : (resources.find(composition => composition.members?.some(member => member.address === row.address)) ?? row));
        const root = (type: string, id: number | string) =>
            roots.push({
                wave: origin.composition?.id ?? origin.address,
                name: localized({zh: origin.nameZh, en: origin.name}, language),
                type,
                id,
                resource: origin.address
            });
        const owner = prepared ? row.cloneOwner : row.settingsOwner,
            settings = owner ? game.bindings.blocks[owner] : undefined;
        root('SurvivalWaveSettings', settings?.type === 'SurvivalWaveSettings' ? settings.id : (owner ?? (prepared ? String(row.settingsId) : row.settingsId)));
        const population = row.populationOwner ? game.bindings.blocks[row.populationOwner] : undefined;
        // A library role pool has no native population until export preparation creates its projection.
        if (prepared || row.populationId || row.populationOwner)
            root(
                'SurvivalWavePopulation',
                row.populationOwner ? (population?.type === 'SurvivalWavePopulation' ? population.id : row.populationOwner) : row.populationId
            );
        for (const enemy of row.composition?.roster ?? []) root('Enemy', enemy.enemy);
    }
    return roots;
}

/** Resource-only waves (including scan steps) are roots too. Extend the existing package numbering
 * after all ordinary levels have reserved their IDs; reuse the schema's reference walker.
 */
export function completeWaveExport(
    levels: readonly {id: string; game: NativeEditingDocument; resources: readonly MapWaveResource[]}[],
    data: NativeGameData,
    ids: Map<string, number>[]
): WaveExportBlock[] {
    const reserved = new Map<string, Set<number>>(),
        extra: WaveExportBlock[] = [];
    for (const [type, file] of Object.entries(data)) reserved.set(type, new Set(file?.Blocks.map(row => row.persistentID) ?? []));
    for (const map of ids)
        for (const [key, id] of map) {
            const type = key.split(':')[0];
            (reserved.get(type) ?? reserved.set(type, new Set()).get(type)!).add(id);
        }
    for (const [index, level] of levels.entries()) {
        const map = ids[index],
            roots = waveResourceReferenceRoots(level.resources, level.game, true);
        const {blocks: closure, issues} = waveReferenceClosure(roots, level.game, data);
        if (issues.length) throw Error([...new Set(issues.map(issue => waveReferenceIssueText(issue)))].join('\n'));
        const missing = [...closure].filter(([key, {type, block}]) => !map.has(key) && !jsonEqual(nativeDataBlock(data, type, block.persistentID), block));
        for (const [key, {type}] of missing) {
            const used = reserved.get(type) ?? new Set<number>();
            reserved.set(type, used);
            let id = waveBlockTypes.includes(type) ? 1 : 1_000_000;
            while (used.has(id)) id++;
            if (id > (waveBlockTypes.includes(type) ? waveBlockIdLimit : 0xffffffff)) throw Error(t('authoringMessages.waveExport.idsUsedUp'));
            used.add(id);
            map.set(key, id);
        }
        for (const [key, {type, block}] of missing) {
            const sourceId = block.persistentID,
                id = map.get(key)!,
                copy = stripNativeAuthorIds(block) as NativeDataBlock;
            walkReferences(copy, type, (target, reference, parent, field) => {
                if (parent && field !== null) (parent as Record<string | number, unknown>)[field] = map.get(`${target}:${reference}`) ?? reference;
            });
            copy.persistentID = id;
            extra.push({type, block: copy, owned: {type, id, sourceId, expeditionId: level.id}});
        }
    }
    return extra;
}

/** Merge into the same native table and stable-content input, never create a second table of a type.
 *  `tables` are the export's own (exportNativeRundown): their row lists grow in place. */
export function appendWaveExportBlocks(
    tables: Record<string, NativeDataFile>,
    owned: NativeOwnedBlock[],
    extra: readonly WaveExportBlock[],
    data: NativeGameData
): void {
    for (const row of extra) {
        const template = data[row.type];
        if (!tables[row.type] && !template) throw Error(t('authoringMessages.waveExport.tableHeader', {type: row.type}));
        const table = (tables[row.type] ??= {...template!, Blocks: []});
        if (table.Blocks.some(block => block.persistentID === row.block.persistentID)) throw Error(t('authoringMessages.waveExport.idDuplicate'));
        table.Blocks.push(row.block);
        table.LastPersistentID = Math.max(table.LastPersistentID ?? 0, row.block.persistentID);
        owned.push(row.owned);
    }
}
