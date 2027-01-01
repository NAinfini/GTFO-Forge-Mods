/** What a card's own settings leave its inputs, kept equal to the handlers that refuse the rest. The card, the settings panel
 *  and the graph check all read these tables. `card-input-rules.test.ts` compares them with the sources.
 *
 *  The effect presets of `forge.action.presentation.effect_play` (`EffectMembers.cs`): the line effects run from the position to
 *  an end point, a few Forge effects take a size up to a limit, and some need a direction. */
export const lineEffects: ReadonlySet<unknown> = new Set([
    'bullet_tracer',
    'forge_energy_beam',
    'forge_lightning_arc',
    'forge_blast_tracer',
    'forge_plasma_discharge'
]);
/** The sized presets and the largest size each takes; the size is above 0. */
export const effectSizeLimits: ReadonlyMap<unknown, number> = new Map([
    ['forge_plasma_orb', 4],
    ['forge_plasma_explosion', 12],
    ['forge_explosion', 8],
    ['forge_flame', 30],
    ['forge_black_hole', 20]
]);
export const directedEffects: ReadonlySet<unknown> = new Set(['forge_flame']);
/** The level-wide light events take no transition, position or count (`EnvironmentActions.Lighting`). */
export const expeditionLightingRefused: readonly string[] = ['transition', 'position', 'count'];
