import {isRecord} from '../../forge/json.ts';
import type {GuideCombatEquipment} from './guide-combat-data.ts';
import {validateGuideCombatLoadouts, type GuideCombatLoadout, type GuideCombatPlans} from './guide-combat-loadouts.ts';

function combatLevelSections(level: string, guide: unknown): Record<string, unknown> {
    if (!isRecord(guide)) throw Error(`Combat level ${level}: guide data missing`);
    const code = isRecord(guide.summary) ? guide.summary.code : guide.level;
    if (code !== level) throw Error(`Combat level ${level}: wrong guide ${String(code)}`);
    return isRecord(guide.sections) ? guide.sections : guide;
}
function combatOverviewPlayers(level: string, guide: unknown): Array<{player: number; tool: string}> {
    const sections = combatLevelSections(level, guide),
        overview = sections.overview;
    if (!isRecord(overview) || !Array.isArray(overview.team)) throw Error(`Combat level ${level}: overview party missing`);
    const players = overview.team.flatMap(group => {
        if (!isRecord(group) || !Array.isArray(group.players)) throw Error(`Combat level ${level}: invalid overview group`);
        return group.players.map(player => {
            if (!isRecord(player) || typeof player.player !== 'number' || typeof player.tool !== 'string')
                throw Error(`Combat level ${level}: invalid overview player`);
            return {player: player.player, tool: player.tool};
        });
    });
    if (players.length !== 4 || new Set(players.map(player => player.player)).size !== 4 || players.some(player => ![1, 2, 3, 4].includes(player.player)))
        throw Error(`Combat level ${level}: overview requires exactly P1–P4`);
    return players.sort((a, b) => a.player - b.player);
}
/** Resolve level-specific assignments before arranging the first plan for its P1–P4; every slot must name current native equipment.
 * Move the entire weapon/tool/duty assignment together, keeping already matching players.
 * A different tool composition requires a catalog decision; never invent a replacement. */
export function buildGuideCombatLevelLoadouts(
    level: string,
    guide: unknown,
    {loadouts, levels}: GuideCombatPlans,
    equipment: readonly GuideCombatEquipment[]
): GuideCombatLoadout[] {
    const party = combatOverviewPlayers(level, guide),
        plans = levels[level];
    if (!plans?.length) throw Error(`Combat level ${level}: primary loadout missing`);
    const toolName = (id: number) => {
        const tool = equipment.find(row => row.id === id);
        if (!tool || tool.slot !== 'tool') throw Error(`Combat level ${level}: missing loadout tool ${id}`);
        return tool.internalName;
    };
    const result = plans.map((plan, index) => {
        const base = loadouts.find(row => row.id === plan.profileId);
        if (!base) throw Error(`Combat level ${level}: unknown loadout ${plan.profileId}`);
        const loadout = {
            ...base,
            title: plan.title ?? base.title,
            players: plan.players ?? base.players,
            substitutions: ['guideCombatData.select_this_equipment_before_deployment_firearms']
        };
        if (
            index !== 0 ||
            loadout.players
                .map(player => toolName(player.toolId))
                .sort()
                .join(',') !==
                party
                    .map(player => player.tool)
                    .sort()
                    .join(',')
        )
            return loadout;
        const ordered = party.map((player, i) => (toolName(loadout.players[i]!.toolId) === player.tool ? loadout.players[i] : undefined));
        const available = loadout.players.filter(player => !ordered.includes(player));
        return {
            ...loadout,
            players: ordered.map((player, i) => {
                if (player) return player;
                const match = available.findIndex(candidate => toolName(candidate.toolId) === party[i]!.tool);
                if (match < 0) throw Error(`Combat level ${level}: cannot arrange P${i + 1}`);
                return available.splice(match, 1)[0]!;
            })
        };
    });
    validateGuideCombatLoadouts(equipment, result);
    return result;
}
