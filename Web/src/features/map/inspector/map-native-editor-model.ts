import {mapControl, mapControlChoices, mapGroupProps} from '../../../forge/map/map-fields.ts';
import {nativeZoneName, zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObjects, objectiveNames} from '../../../forge/map/map-native-values.ts';
import {referenceType} from '../../../forge/map/map-native-references.ts';
import {type NativeDataBlock, type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {isRecord, isFiniteNumber} from '../../../forge/json.ts';
import {resolveObjectiveContext, type ObjectiveContext} from '../../../forge/map/map-native-objective-context.ts';
import type {MapProject, NativeBlock, NativeMapProject} from '../../../forge/map/map-types.ts';
import {t} from '../../../shared/i18n/i18n.ts';

/** 原生编辑器外壳的纯判定：字段标签、托管路径、下拉选项、数组样例与引用修复行。 */
export type NativePath = (string | number)[];
export type NativeSelection = {type: string; id: number};
/** 一次原生编辑：块字段改在视图草稿上；波次库、扫描覆盖这类库写入改在同一次提交的工程副本上，
 *  两者由 `submitNativeEdit` 一起提交，任何一处抛错整次丢弃。 */
export type NativeEdit = (draft: NativeEditingDocument, project: MapProject) => void;
export type NativeMutate = (edit: NativeEdit) => boolean;

/** 路径取值：与旧 at(value,path) 同义（空路径返回原值）。 */
export function nativeAt(value: unknown, path: readonly (string | number)[]): unknown {
    let current = value;
    for (const key of path) {
        if (typeof key === 'number') {
            if (!Array.isArray(current)) return undefined;
            current = current[key];
        } else {
            if (!isRecord(current)) return undefined;
            current = current[key];
        }
    }
    return current;
}
const at = nativeAt;

export const eventNameKeys = mapControl('native.eventType').options!.map(row => row.labelKey!);

export function nativeFieldLabel(key: string): string {
    return mapGroupProps('native.label.' + key).title;
}

/** 区域在游戏里显示的编号：ZONE 3。 */
const zoneAliasLabel = (layout: NativeBlock | undefined, zone: NativeBlock): string => nativeZoneName(layout, zone);

interface ScalarOptionsInput {
    selected: NativeSelection;
    path: NativePath;
    value: unknown;
    view: NativeEditingDocument;
    data: NativeGameData;
    objectiveTarget?: ObjectiveContext;
    zoneName?: (index: number) => string;
}
export function scalarOptions({selected, path, view, data, objectiveTarget, zoneName}: ScalarOptionsInput): [number, string][] | null {
    const last = path.at(-1);
    const ref = referenceType(selected.type, path);
    let options: [number, string][] | null = null;
    if (path.includes('EnemySpawningInZone') && ['GroupType', 'Difficulty'].includes(String(last))) {
        const groups = [...(data.EnemyGroup?.Blocks ?? []), ...(view.blocks.EnemyGroup ?? [])].filter(
            group => group.internalEnabled !== false && (nativeNumber(group.RelativeWeight) ?? 0) > 0
        );
        const spawn = at(blockFor(view, data, 'LevelLayout', selected.id), path.slice(0, -1));
        const groupType = isRecord(spawn) && isFiniteNumber(spawn.GroupType) ? spawn.GroupType : undefined;
        const candidates = last === 'GroupType' ? groups : groups.filter(group => nativeNumber(group.Type) === groupType);
        const key = last === 'GroupType' ? 'Type' : 'Difficulty';
        const rows = new Map<number, [number, string]>();
        for (const group of candidates) {
            const id = nativeNumber(group[key]);
            if (id === undefined) continue;
            rows.set(id, [id, id + ' · ' + (group.name ?? id)]);
        }
        options = [...rows.values()];
    }
    if (selected.type === 'LevelLayout' && path.at(-2) === 'TerminalPuzzleZone' && last === 'LocalIndex') {
        const layout = blockFor(view, data, 'LevelLayout', selected.id);
        options = nativeObjects(layout?.Zones).flatMap(zone => {
            const localIndex = nativeNumber(zone.LocalIndex);
            if (localIndex === undefined) return [];
            const terminals = Array.isArray(zone.TerminalPlacements) ? zone.TerminalPlacements.length : 0;
            return [
                [localIndex, zoneAliasLabel(layout, zone) + ' · ' + t('mapGameUi.terminals') + ': ' + (zone.ForbidTerminalsInZone ? 0 : terminals)] as [
                    number,
                    string
                ]
            ];
        });
    }
    if (objectiveTarget && selected.type === 'WardenObjective' && path.includes('ReactorWaves') && last === 'ZoneForVerification') {
        const context = resolveObjectiveContext(view, data, objectiveTarget);
        options = nativeObjects(context.layout.Zones).flatMap(zone => {
            const localIndex = nativeNumber(zone.LocalIndex);
            return localIndex === undefined ? [] : [[localIndex, zoneName ? zoneName(localIndex) : zoneAliasLabel(context.layout, zone)] as [number, string]];
        });
    }
    if (last === 'Type' && selected.type === 'WardenObjective' && path.length === 1) {
        options = objectiveNames().map((name, index) => [index, index + ' · ' + name]);
    }
    if (last === 'Type' && path.some(key => typeof key === 'string' && key.includes('Events'))) {
        options = mapControlChoices('native.eventType').map(row => [Number(row.value), row.label]);
    }
    if (last === 'Trigger') options = mapControlChoices('native.eventTrigger').map(row => [Number(row.value), row.label]);
    if (last === 'SpecialCommandRule') options = mapControlChoices('native.commandRule').map(row => [Number(row.value), row.label]);
    if (last === 'PuzzleType' && path.includes('ProgressionPuzzleToEnter')) {
        options = mapControlChoices('native.puzzleType').map(row => [Number(row.value), row.label]);
    }
    if (ref && ['ChainedPuzzle', 'SurvivalWaveSettings', 'SurvivalWavePopulation', 'FogSettings'].includes(ref)) {
        const blocks = new Map<number, NativeDataBlock>();
        for (const block of [...(data[ref]?.Blocks ?? []), ...(view.blocks[ref] ?? [])]) {
            blocks.set(block.persistentID, block);
        }
        options = [
            [0, t('mapGameUi.none')],
            ...[...blocks.values()].map((block): [number, string] => [block.persistentID, (block.name ?? ref) + ' · ' + block.persistentID])
        ];
    }
    return options;
}

export interface ReferenceRepairRow {
    path: NativePath;
    kind: string;
    label: string;
    candidates: {id: string; name: string}[];
    replaceToken: 'zone' | 'terminal' | null;
    eventIndex: number;
}
interface RepairCandidate {
    id: string;
    name: string;
    type?: string;
    zoneId?: string;
}

function repairCandidate(id: string, name: unknown, type?: string, zoneId?: string): RepairCandidate {
    return {id, name: typeof name === 'string' && name ? name : id, ...(type ? {type} : {}), ...(zoneId ? {zoneId} : {})};
}

export function referenceRepairRows(project: MapProject | null): ReferenceRepairRow[] {
    if (!project?.native) return [];
    const nativeProject: NativeMapProject = {...project, native: project.native};
    const rows: ReferenceRepairRow[] = [];
    const terminals: RepairCandidate[] = nativeProject.zones.flatMap(zone =>
        nativeObjects(zone.nativeFields.TerminalPlacements).flatMap((terminal, index) => {
            const authorId = terminal.authorId;
            return typeof authorId === 'string'
                ? [repairCandidate(authorId, t('mapNativeChecks.terminalLabel', {zone: zoneTitle(project, zone.id), n: index + 1}), undefined, zone.id)]
                : [];
        })
    );
    const owners: Record<string, RepairCandidate[]> = {
        zone: nativeProject.zones.map(zone => repairCandidate(zone.id, zoneTitle(project, zone.id))),
        block: nativeProject.native.blocks.map(block => repairCandidate(block.id, block.id, block.type)),
        layout: nativeProject.native.layouts.map(layout => repairCandidate(layout.id, layout.id)),
        dimension: nativeProject.native.dimensions.map(dimension => repairCandidate(dimension.id, dimension.id)),
        'static-zone': nativeProject.native.dimensions.map(dimension => repairCandidate(dimension.id, dimension.id)),
        terminal: terminals
    };
    const repair = (
        path: NativePath,
        kind: string,
        candidates: readonly RepairCandidate[] = owners[kind] ?? [],
        replaceToken: 'zone' | 'terminal' | null = null
    ): void => {
        const eventIndex = path.findIndex((key, index) => {
            if (!/^\d+$/.test(String(key))) return false;
            const current = at(nativeProject, path.slice(0, index + 1));
            return (
                isRecord(current) &&
                current.Type !== undefined &&
                path.slice(0, index).some(name => typeof name === 'string' && (name.includes('Events') || name === 'CommandEvents'))
            );
        });
        rows.push({
            path,
            kind,
            label: path.join(' / '),
            candidates: candidates.map(owner => ({id: owner.id, name: owner.name})),
            replaceToken,
            eventIndex
        });
    };
    const visit = (value: unknown, path: NativePath = []): void => {
        if (Array.isArray(value)) {
            value.forEach((child, index) => visit(child, [...path, index]));
            return;
        }
        if (!isRecord(value)) return;
        const ref = typeof value.$ref === 'string' ? value.$ref : undefined;
        if (ref === 'missing-zone') {
            repair(path, 'zone', owners.zone, 'zone');
            return;
        }
        if (ref === 'missing-terminal') {
            const zoneId = typeof value.zoneId === 'string' ? value.zoneId : undefined;
            repair(
                path,
                'terminal',
                terminals.filter(terminal => terminal.zoneId === zoneId),
                'terminal'
            );
            return;
        }
        const id = typeof value.id === 'string' ? value.id : undefined;
        if (ref && id && owners[ref] && !owners[ref].some(owner => owner.id === id)) {
            let candidates = owners[ref];
            if (ref === 'terminal') {
                const parent = at(nativeProject, path.slice(0, -1));
                const localIndex =
                    isRecord(parent) && isRecord(parent.LocalIndex) && typeof parent.LocalIndex.id === 'string' ? parent.LocalIndex.id : undefined;
                candidates = terminals.filter(terminal => terminal.zoneId === localIndex);
            }
            if (ref === 'block') {
                const section = path[1];
                const blockIndex = path[2];
                const block = section === 'blocks' && typeof blockIndex === 'number' ? nativeProject.native.blocks[blockIndex] : undefined;
                const type =
                    path[0] === 'zones' || section === 'layouts' ? 'LevelLayout' : (block?.type ?? (section === 'dimensions' ? 'Dimension' : 'Rundown'));
                const start = path[0] === 'zones' ? 3 : ['blocks', 'layouts', 'dimensions'].includes(String(section)) ? 4 : 2;
                const target = referenceType(type, path[0] === 'zones' ? ['Zones', 0, ...path.slice(start)] : path.slice(start));
                if (target) candidates = candidates.filter(candidate => candidate.type === target);
            }
            repair([...path, 'id'], ref, candidates);
            return;
        }
        for (const [key, child] of Object.entries(value)) visit(child, [...path, key]);
    };
    visit(nativeProject.native, ['native']);
    nativeProject.zones.forEach((zone, index) => visit(zone.nativeFields, ['zones', index, 'nativeFields']));
    return rows;
}
