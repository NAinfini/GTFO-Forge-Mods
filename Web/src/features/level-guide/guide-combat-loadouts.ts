import {queryOptions} from '@tanstack/react-query';
import {defineDataResource} from '../../forge/lib/data-resource.ts';
import type {GuideCombatEquipment, GuideCombatText} from './guide-combat-data.ts';

export interface GuideCombatLoadout {
    id: string;
    title: GuideCombatText;
    reason: GuideCombatText;
    /** Examples with matching documented encounters, not a claim that every objective uses this plan. */
    examples: GuideCombatText;
    players: Array<{role: GuideCombatText; mainId: number; specialId: number; toolId: number; meleeId: number; reason: GuideCombatText}>;
    substitutions: GuideCombatText[];
}
/** Each recommendation is a complete four-player team chosen before deployment.
 * Multiple entries are explicit objective/branch alternatives, never in-run equipment swaps.
 * Source anchors and reference IDs (maintainer-only) live in catalog/level-guides/combat-evidence.json.
 * Encounter facts are catalog evidence; the equipment assignments are recommendations. */
export interface GuideCombatLevelProfile {
    profileId: string;
    scope: GuideCombatText;
    title?: GuideCombatText;
    players?: GuideCombatLoadout['players'];
}
/** Recommendations are team plans, not balance facts. IDs point to native PlayerOfflineGear templates.
 * Source: catalog/level-guides/combat-loadouts.json (the base plans and each level's teams). */
export interface GuideCombatPlans {
    loadouts: GuideCombatLoadout[];
    levels: Record<string, GuideCombatLevelProfile[]>;
}
const guideCombatPlans = defineDataResource('data/level-guides/reference/combat-loadouts.json', value => value as GuideCombatPlans);
/** 配装页、关卡页的配装按钮和弹窗取同一份缓存。 */
export const guideCombatPlansQuery = queryOptions({
    queryKey: ['level-guide', 'combat-plans'],
    queryFn: ({signal}) => guideCombatPlans.load(signal),
    staleTime: Infinity
});

/** Each slot is resolved against the same current native roster as the statistics table. */
export function validateGuideCombatLoadouts(equipment: readonly GuideCombatEquipment[], loadouts: readonly Pick<GuideCombatLoadout, 'players'>[]): void {
    const rows = new Map(equipment.map(row => [row.id, row]));
    for (const loadout of loadouts) {
        if (loadout.players.length !== 4) throw Error('A tutorial team requires four players');
        for (const player of loadout.players)
            for (const [key, slot] of [
                ['mainId', 'main'],
                ['specialId', 'special'],
                ['toolId', 'tool'],
                ['meleeId', 'melee']
            ] as const) {
                if (rows.get(player[key])?.slot !== slot) throw Error('Tutorial loadout has a missing or wrong-slot item');
            }
    }
}

export const guideCombatMeleeLoadoutNote = 'guideCombatLoadouts.select_each_plan_before_deployment_all';
export const guideCombatAlternativeNote = 'guideCombatLoadouts.choose_four_player_equipment_and_duties';
