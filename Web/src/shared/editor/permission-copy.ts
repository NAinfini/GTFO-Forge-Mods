import {t} from '../i18n/i18n.ts';

/** What a plan is allowed to change, named by the part of the game it touches instead of the permission id the
 *  mod checks: `health.heal` and `health.damage` both read as "health". Ids with no group keep a plain
 *  "other game changes" line rather than showing the id. */
const permissionGroupKeys: readonly [string, string][] = [
    ['gtfo.enemy.', 'enemy'],
    ['gtfo.player.', 'player'],
    ['ai.', 'enemyAi'],
    ['attack.', 'enemyAi'],
    ['enemy.', 'enemy'],
    ['alarm.', 'alarm'],
    ['wave.', 'alarm'],
    ['ammo.', 'weapon'],
    ['weapon.', 'weapon'],
    ['inventory.', 'inventory'],
    ['attribute.', 'player'],
    ['stamina.', 'player'],
    ['infection.', 'player'],
    ['player.', 'player'],
    ['bot.', 'bot'],
    ['health.', 'health'],
    ['combat.', 'movement'],
    ['motion.', 'movement'],
    ['door.', 'door'],
    ['foam.', 'door'],
    ['terminal.', 'terminal'],
    ['objective.', 'objective'],
    ['expedition.', 'expedition'],
    ['extraction.', 'expedition'],
    ['session.', 'expedition'],
    ['scan.', 'scan'],
    ['spawn.', 'spawn'],
    ['power.', 'device'],
    ['device.', 'device'],
    ['map.', 'device'],
    ['marker.', 'presentation'],
    ['presentation.', 'presentation'],
    ['effect.', 'presentation'],
    ['status.', 'status']
];
export function permissionGroups(permissions: readonly string[], language?: string): string[] {
    const groups = new Set<string>();
    for (const permission of permissions) groups.add(permissionGroupKeys.find(([prefix]) => permission.startsWith(prefix))?.[1] ?? 'other');
    return [...groups].map(group => t('logic.permissionGroup.' + group, {}, language));
}
