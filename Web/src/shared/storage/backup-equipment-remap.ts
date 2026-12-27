import {isRecord} from '../../forge/json.ts';
import {isConsumableProject, type EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import {equipmentBlockIdSchema} from '../../forge/equipment/equipment-authoring.ts';
import {localDocumentKey} from './equipment-heads.ts';
import {rebindNewEquipmentProject} from './workshop-projects.ts';
import {t} from '../i18n/i18n.ts';
import {sentryToolLockValid, type SentryToolLock} from '../../forge/map/map-sentry-equipment.ts';

/** Follow the work through an explicit restore mapping. */
export async function remapBackupSentryTool(lock: unknown, source: EquipmentProject, restored: EquipmentProject, documentKey: string): Promise<SentryToolLock> {
    if (
        !sentryToolLockValid(lock) ||
        isConsumableProject(source) ||
        isConsumableProject(restored) ||
        source.equipmentType !== 'tool' ||
        restored.equipmentType !== 'tool'
    )
        throw Error(t('settings.backupRemapUnsafe'));
    return {...lock, reference: {...lock.reference, documentKey}};
}

export interface BackupNumberMapping {
    name: string;
    from: number;
    to: number;
}
export function remapBackupEquipment(
    input: {weapons: EquipmentProject[]; weaponIds?: string[]; rundowns: string[]; enemies: unknown[]; behaviors: unknown[]},
    occupied: ReadonlySet<number>
) {
    const used = new Set([...occupied, ...input.weapons.map(row => row.blockId)]),
        mapping: BackupNumberMapping[] = [];
    const changes = new Map<number, number>(),
        keys = new Map<string, {from: number; to: number}>();
    for (const [index, row] of input.weapons.entries()) {
        if (!occupied.has(row.blockId)) continue;
        if (!input.weaponIds || changes.has(row.blockId)) throw Error(t('settings.backupRemapUnsafe'));
        let next = row.blockId;
        while (used.has(next) && next <= 4294967295) next++;
        equipmentBlockIdSchema.parse(next);
        used.add(next);
        changes.set(row.blockId, next);
        keys.set(localDocumentKey(input.weaponIds[index]!), {from: row.blockId, to: next});
        mapping.push({name: row.name, from: row.blockId, to: next});
    }
    const check = (value: unknown): void => {
        if ((typeof value === 'number' && changes.has(value)) || (typeof value === 'string' && [...changes.keys()].some(id => String(id) === value)))
            throw Error(t('settings.backupRemapUnsafe'));
        if (Array.isArray(value)) for (const child of value) check(child);
        else if (isRecord(value)) for (const child of Object.values(value)) check(child);
    };
    // Numeric references without the source document cannot be attributed to an imported work.
    check(input.enemies);
    check(input.behaviors);
    for (const row of input.weapons) check(row.behaviors?.definitions.map(({document}) => document.graph));
    const rundowns = input.rundowns.map(text => {
        const value: unknown = JSON.parse(text);
        if (!isRecord(value) || !Array.isArray(value.expeditions)) throw Error('INVALID_BACKUP');
        for (const level of value.expeditions) {
            if (!isRecord(level) || !isRecord(level.project)) throw Error('INVALID_BACKUP');
            const project = level.project;
            for (const [key, part] of Object.entries(project)) if (!['rooms', 'native', 'behaviors'].includes(key)) check(part);
            if (isRecord(project.native)) check([project.native.levelFields, project.native.blocks, project.native.layouts, project.native.dimensions]);
            if (isRecord(project.behaviors) && Array.isArray(project.behaviors.definitions))
                for (const row of project.behaviors.definitions) if (isRecord(row) && isRecord(row.document)) check(row.document.graph);
            if (!Array.isArray(project.rooms)) throw Error('INVALID_BACKUP');
            for (const room of project.rooms) {
                if (!isRecord(room)) throw Error('INVALID_BACKUP');
                if (Array.isArray(room.fixedItems))
                    for (const item of room.fixedItems) {
                        if (!isRecord(item)) throw Error('INVALID_BACKUP');
                        const reference = item.reference;
                        const change =
                            isRecord(reference) && reference.kind === 'workshop' && typeof reference.documentKey === 'string'
                                ? keys.get(reference.documentKey)
                                : undefined;
                        if (change) {
                            if (item.kind !== 'item' || item.itemId !== change.from) throw Error(t('settings.backupRemapUnsafe'));
                            item.itemId = change.to;
                        } else check(item.itemId);
                    }
            }
        }
        return JSON.stringify(value);
    });
    return {
        mapping,
        rundowns,
        weapons: input.weapons.map((row, index) =>
            changes.has(row.blockId) ? rebindNewEquipmentProject(row, changes.get(row.blockId)!, input.weaponIds![index]!) : row
        )
    };
}
