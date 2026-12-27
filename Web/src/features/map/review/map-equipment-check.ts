import {t} from '../../../shared/i18n/i18n.ts';
import type {EditorProblem} from '../../../shared/editor/problems.tsx';
import {
    equipmentReferenceKey,
    formatRundownEquipmentIssue,
    resolveRundownEquipment,
    rundownEquipmentIssue,
    validateWeaponReferences,
    type RundownEquipmentIssue,
    type WorkshopEquipmentItem
} from '../../../forge/rundown-equipment-reference.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {mapRundownEquipmentReferences, mapFixedItemEquipmentSource, mapConsumableAliasConflicts} from '../../../forge/map/map-consumables.ts';
import {isConsumableProject, type EquipmentProject, type WorkshopCatalog} from '../../../forge/equipment/workshop-data.ts';
import {loadoutIssues, rundownLoadoutMode, rundownOfficialGear} from '../../../forge/map/rundown-loadout.ts';
import {equipmentPackageIssues} from '../../workshop/package-writer.ts';
import {encodeSelection} from '../state/map-selection.ts';
import {rundownProblemField} from './map-problem-navigation.ts';
import {fixedItemEquipmentField} from './map-repair-target.ts';
import {mapConsumableItemIds} from '../../../forge/map/map-item-references.ts';
import {errorMessage} from '../../../forge/json.ts';

export interface MapEquipmentLibrary {
    /** A fresh read attempt, even when it retains failed rows. */ version?: object;
    /** Identities included in the last completed read, even when absent from its rows. */ checkedReferences?: readonly string[];
    catalog: WorkshopCatalog | null;
    items: WorkshopEquipmentItem[];
    loading: boolean;
    error: string;
}
export interface MapEquipmentProblem extends EditorProblem {
    referenceIssue?: RundownEquipmentIssue;
    referenceKey?: string;
}
/** Retain actual failures on refresh, but do not turn a new reference into a failure
 * merely because older query data has a catalog or a different locked revision. */
export function mapEquipmentReferenceReadState(library: MapEquipmentLibrary, key: string): 'loading' | 'failed' | undefined {
    if (
        library.checkedReferences?.includes(key) ||
        library.items.some(item => {
            try {
                return equipmentReferenceKey(item.reference) === key;
            } catch {
                return false;
            }
        })
    )
        return;
    return library.loading ? 'loading' : library.error ? 'failed' : undefined;
}
const message = (error: unknown) => errorMessage(error);
const equipmentField = (key: string) => ({object: null, page: 'settings' as const, field: 'map-equipment:' + key});
export const isMapEquipmentField = (field: string) => field.startsWith('map-equipment:');

/** Resolve each selected identity independently. One unreadable work must not hide its neighbours
 * or suppress the writer's native-field checks on the remaining readable works. */
export interface EquipmentProblemFact extends MapEquipmentProblem {
    rundownName?: true;
    levelName?: string;
    targetLevel?: string;
}
export function collectMapEquipmentProblems(rundown: MapRundown, library: MapEquipmentLibrary): EquipmentProblemFact[] {
    const problems: EquipmentProblemFact[] = [],
        resolved: {key: string; state: EquipmentProject}[] = [];
    try {
        validateWeaponReferences(rundown.weapons ?? []);
    } catch (error) {
        problems.push({id: 'equipment:selection-invalid', severity: 'blocker', message: message(error)});
    }
    let references: ReturnType<typeof mapRundownEquipmentReferences>;
    try {
        references = mapRundownEquipmentReferences(rundown);
    } catch (error) {
        return [...problems, {id: 'equipment:references-invalid', severity: 'blocker', message: message(error)}];
    }
    const location = (key: string, preferFixed = false) => {
        if (preferFixed || !(rundown.weapons ?? []).some(reference => equipmentReferenceKey(reference) === key)) {
            for (const level of rundown.expeditions)
                for (const room of level.project.rooms)
                    for (const item of room.fixedItems ?? []) {
                        if (item.kind !== 'item' || !item.reference || equipmentReferenceKey(item.reference) !== key) continue;
                        const field = {
                            object: encodeSelection({type: 'fixed-item', id: item.id, roomId: room.id}),
                            page: 'settings' as const,
                            field: fixedItemEquipmentField
                        };
                        return {field, targetLevel: level.id};
                    }
        }
        return {field: equipmentField(key)};
    };
    const awaitingReference = (key: string) => mapEquipmentReferenceReadState(library, key) !== undefined;
    for (const reference of references) {
        let key: string;
        try {
            key = equipmentReferenceKey(reference);
        } catch {
            continue;
        }
        // A previous query may have a catalog and older identities. Neither is evidence
        // that this newly selected exact reference failed while its own read is unfinished.
        if (awaitingReference(key)) continue;
        try {
            resolved.push({key, state: resolveRundownEquipment({weapons: [reference]}, library.items)[0]!});
        } catch (error) {
            const issue = rundownEquipmentIssue(error),
                row = issue ? formatRundownEquipmentIssue(issue) : undefined;
            problems.push({
                id: 'equipment:reference:' + key,
                severity: 'blocker',
                message: row ? row.message + ' ' + row.action : message(error),
                rundownName: true,
                ...location(key),
                referenceKey: key,
                ...(issue ? {referenceIssue: issue} : {})
            });
        }
    }
    // The writer first resolves each exact fixed source and then examines actual Item aliases.
    // Copy only the placement numbers we resolve, not the entire room archive / behavior graph.
    // The native Item reader is read-only; every mutable fixed placement stays private.
    const projected = {
        ...rundown,
        expeditions: rundown.expeditions.map(level => ({
            ...level,
            project: {...level.project, rooms: level.project.rooms.map(room => ({...room, fixedItems: room.fixedItems?.map(item => ({...item}))}))}
        }))
    };
    if (!library.loading || library.catalog || library.items.length) {
        for (const level of projected.expeditions)
            for (const room of level.project.rooms)
                for (const item of room.fixedItems ?? []) {
                    if (item.kind !== 'item' || !item.reference) continue;
                    const key = equipmentReferenceKey(item.reference);
                    if (awaitingReference(key)) continue;
                    try {
                        item.itemId = mapFixedItemEquipmentSource(item, library.items)!.state.blockId;
                    } catch (error) {
                        // The exact-reference pass already owns missing/changed/invalid source problems.
                        // Keep those once, while recording every independently wrong-kind placement.
                        if (rundownEquipmentIssue(error) && problems.some(row => row.referenceKey === key && row.referenceIssue)) continue;
                        const field = {
                            object: encodeSelection({type: 'fixed-item', id: item.id, roomId: room.id}),
                            page: 'settings' as const,
                            field: fixedItemEquipmentField
                        };
                        problems.push({
                            id: 'equipment:fixed-source:' + JSON.stringify([level.id, room.id, item.id]),
                            severity: 'blocker',
                            message: message(error),
                            levelName: level.id,
                            field,
                            targetLevel: level.id,
                            referenceKey: key
                        });
                    }
                }
        try {
            const used = new Set(projected.expeditions.flatMap(level => [...mapConsumableItemIds(level.project)]));
            const items = resolved.flatMap(row => (isConsumableProject(row.state) && used.has(row.state.blockId) ? [row.state] : []));
            for (const conflict of mapConsumableAliasConflicts(items)) {
                const message = t('mapExport.conflictTitle') + ' ' + conflict.states.map(state => state.name).join(t('mapExport.conflictSeparator'));
                for (const state of conflict.states) {
                    const source = resolved.find(row => row.state === state)!;
                    problems.push({
                        id: 'equipment:item-alias:' + source.key,
                        severity: 'blocker',
                        message,
                        where: state.name,
                        ...location(source.key, true),
                        referenceKey: source.key
                    });
                }
            }
        } catch (error) {
            problems.push({id: 'equipment:item-usage-unavailable', severity: 'blocker', message: message(error)});
        }
    }
    // Preserve original selection positions after dropping unresolved states, including duplicate
    // block checks across all readable states. Resolution and writer validation remain fail closed.
    for (const issue of equipmentPackageIssues(
        library.catalog,
        resolved.map(row => row.state)
    )) {
        const source = resolved[issue.index]!;
        issue.messages.forEach((message, index) =>
            problems.push({
                id: 'equipment:package:' + source.key + ':' + index,
                severity: 'blocker',
                message,
                where: issue.name,
                ...location(source.key),
                referenceKey: source.key
            })
        );
    }
    try {
        const mode = rundownLoadoutMode(rundown),
            states = resolved.map(row => row.state);
        const official = library.catalog ? rundownOfficialGear(rundown, library.catalog) : rundown.loadout.officialGear;
        for (const issue of library.loading || library.error ? [] : loadoutIssues(library.catalog, states, mode, official))
            problems.push({id: 'equipment:' + issue.code, severity: issue.level === 'error' ? 'blocker' : 'warning', message: issue.message});
    } catch (error) {
        problems.push({id: 'equipment:loadout-invalid', severity: 'blocker', message: message(error)});
    }
    // Still reading: it holds the export like any blocker, but it is pending (readState), so lists and page commands report it as waiting.
    if (library.loading) problems.push({id: 'equipment:loading', severity: 'blocker', message: t('mapExport.equipmentLoading'), readState: 'loading'});
    if (library.error) problems.push({id: 'equipment:read-failed', severity: 'blocker', message: t('map.weaponPage.loadFailed')});
    return problems;
}

/** Names and the currently open level only affect presentation, never equipment validity. */
export function presentMapEquipmentProblems(facts: readonly EquipmentProblemFact[], rundown: MapRundown, expeditionId?: string): MapEquipmentProblem[] {
    return facts.map(({rundownName, levelName, targetLevel, ...fact}) => {
        // These small mutable addresses/issues belong to the caller, never to the cached facts.
        const problem = structuredClone(fact);
        return {
            ...problem,
            ...(rundownName ? {where: rundown.name} : levelName ? {where: rundown.expeditions.find(level => level.id === levelName)?.project.name} : {}),
            ...(targetLevel && problem.field ? {field: targetLevel === expeditionId ? problem.field : rundownProblemField(targetLevel, problem.field)} : {})
        };
    });
}
export function mapEquipmentProblems(rundown: MapRundown, library: MapEquipmentLibrary, expeditionId?: string): MapEquipmentProblem[] {
    return presentMapEquipmentProblems(collectMapEquipmentProblems(rundown, library), rundown, expeditionId);
}
