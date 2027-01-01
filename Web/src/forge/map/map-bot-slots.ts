import {formatVersion} from '../forge-version.ts';
import {isRecord, rowListProblems, deepCopyForgeJson} from '../json.ts';
import type {WorkshopCatalog} from '../equipment/workshop-data.ts';
import {officialGearCatalog, type OfficialGearSlot} from './rundown-official-equipment.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import type {MapProject} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** Native SNet_PlayerSlotManager has four player and character slots (build 20403457).
 * Omitted slots keep the lobby setting; false submits Forbidden and lets UpdateSpawnBots remove a bot. */
export const nativeBotSlotIndices = [0, 1, 2, 3] as const;
export const botLoadoutSlots: readonly OfficialGearSlot[] = ['GearStandard', 'GearSpecial', 'GearClass', 'GearMelee'];
export interface MapBotSlot {
    slot: number;
    bot: boolean;
    character?: number;
    loadout?: Partial<Record<OfficialGearSlot, number>>;
}
const botSlotsDocumentPath = mapPluginFolder + '/forge/bot-slots.forge';

export function botSlotsProblems(value: unknown): string[] {
    const seen = new Set<number>();
    return rowListProblems(value, ['slot', 'bot', 'character', 'loadout'], (row, problems) => {
        if (!nativeBotSlotIndices.some(slot => slot === row.slot)) problems.push('slot');
        else if (seen.has(row.slot as number)) problems.push('duplicate_slot');
        else seen.add(row.slot as number);
        if (typeof row.bot !== 'boolean') problems.push('permission');
        if (row.character !== undefined && (!row.bot || !nativeBotSlotIndices.some(index => index === row.character))) problems.push('character');
        if (row.loadout !== undefined) {
            if (!row.bot || !isRecord(row.loadout)) problems.push('loadout');
            else
                for (const [slot, id] of Object.entries(row.loadout)) {
                    if (!botLoadoutSlots.includes(slot as OfficialGearSlot)) problems.push('loadout_slot');
                    if (typeof id !== 'number' || !Number.isInteger(id) || id <= 0 || id > 0xffffffff) problems.push('gear');
                }
        }
    });
}
export function botSlotProblemText(problem: string): string {
    return t('mapLevel.botSlotsErrors.' + problem);
}

/** The editor and tutorial builder commit the same complete slot row. No JSON field is edited in the UI. */
export function setMapBotSlot(project: MapProject, setting: MapBotSlot): void {
    const rows = (project.botSlots ?? []).filter(row => row.slot !== setting.slot);
    rows.push(deepCopyForgeJson(setting));
    const problems = botSlotsProblems(rows);
    if (problems.length) throw Error(problems.map(botSlotProblemText).join('\n'));
    project.botSlots = rows;
}
export function removeMapBotSlot(project: MapProject, slot: number): void {
    const rows = (project.botSlots ?? []).filter(row => row.slot !== slot);
    if (rows.length) project.botSlots = rows;
    else delete project.botSlots;
}

/** Stable vanilla PlayerOfflineGear IDs are saved, never session-specific GearManager keys.
 * ForgeMap resolves these against the loaded native inventory before submitting any permission. */
export function collectBotSlotDocuments(levels: readonly {project: MapProject; reference: string}[], catalog: WorkshopCatalog | null): Record<string, string> {
    const gears = catalog ? officialGearCatalog(catalog) : [];
    for (const {project} of levels)
        if (project.botSlots !== undefined) {
            const problems = botSlotsProblems(project.botSlots);
            if (problems.length) throw Error(problems.map(botSlotProblemText).join('\n'));
        }
    const rows = levels
        .filter(level => level.project.botSlots?.length)
        .map(({project, reference}) => {
            for (const row of project.botSlots!)
                for (const [slot, id] of Object.entries(row.loadout ?? {})) {
                    if (!catalog) throw Error(t('mapLevel.botSlotsCatalogMissing'));
                    if (!gears.some(gear => gear.id === id && gear.slot === slot))
                        throw Error(t('mapLevel.botSlotsGearUnavailable', {slot: t('mapLevel.botSlotsGear.' + slot), id}));
                }
            return {level: reference, slots: deepCopyForgeJson(project.botSlots!)};
        });
    return rows.length ? {[botSlotsDocumentPath]: JSON.stringify({schemaVersion: formatVersion, levels: rows}) + '\n'} : {};
}
