import type {ForgeGraphNode, GraphParameter} from '../../forge/contracts.ts';
import {effectSizeLimits, expeditionLightingRefused, lineEffects} from '../../forge/card-setting-inputs.ts';
import {enumMembersOf} from '../../forge/graph-schema.ts';

/** Inputs that a card's current settings leave without effect in game. The card and the inspector both hide them while they
 *  are empty (no wire and no typed value), so an author never fills a value the game ignores; a value already there keeps
 *  its row, because the graph check points at it. The capability contract has no condition for host-action
 *  inputs yet; until it does, the rule for each card lives here, in one place. */
const rules: readonly {capabilityId: string; applies: (node: ForgeGraphNode) => boolean; inputs: readonly string[]}[] = [
    // Level-wide lights have only the native on / off events: no transition, position or count.
    {capabilityId: 'forge.action.presentation.lighting', applies: node => node.parameters.scope === 'expedition', inputs: expeditionLightingRefused},
    // Only a line effect takes an end point, and only a few Forge effects take a size; the game refuses the others.
    {capabilityId: 'forge.action.presentation.effect_play', applies: node => !lineEffects.has(node.parameters.preset), inputs: ['end']},
    {capabilityId: 'forge.action.presentation.effect_play', applies: node => !effectSizeLimits.has(node.parameters.preset), inputs: ['size']}
];
const none: ReadonlySet<string> = new Set();

export function inactiveInputs(node: ForgeGraphNode): ReadonlySet<string> {
    const hidden = rules
        .filter(rule => rule.capabilityId === node.capabilityId && rule.applies(node))
        .flatMap(rule => rule.inputs)
        .filter(input => (node.inputs?.[input] ?? null) === null);
    return hidden.length ? new Set(hidden) : none;
}

/** Parameters the inspector does not list as rows: the custom-position settings of a HUD value exist only at that position, and
 *  the placement field edits its box itself; the text template's value slots (`type_N`, `set_N`) are written by its template field. */
const hudScreenBox: ReadonlySet<string> = new Set(['anchor', 'x', 'y', 'width', 'height', 'text_px']);
const hudScreenOnly: ReadonlySet<string> = new Set([...hudScreenBox, 'element', 'low_color', 'low_below', 'rate']);
const textSlots: ReadonlySet<string> = new Set(Array.from({length: 8}, (_, index) => ['type_' + (index + 1), 'set_' + (index + 1)]).flat());
/** A setting with one possible value that the card already holds: there is nothing to choose, so neither the card nor the
 *  settings panel lists it. A card that lost the value still shows the row, so it can be put back. */
export const settledParameter = (parameter: GraphParameter, value: unknown): boolean => {
    if (parameter.type !== 'enum') return false;
    const members = enumMembersOf(parameter);
    return members.length === 1 && members[0] === value;
};
export function inactiveParameters(node: ForgeGraphNode): ReadonlySet<string> {
    if (node.capabilityId === 'forge.modifier.value.text') return textSlots;
    if (node.capabilityId !== 'forge.action.presentation.hud_value') return none;
    return node.parameters.placement === 'screen' ? hudScreenBox : hudScreenOnly;
}
