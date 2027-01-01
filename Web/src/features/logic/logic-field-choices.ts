import {graphDocumentRegistry, type GraphDocument} from '../../forge/graph-document.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {graphEnumSets} from '../../forge/generated/wire.ts';
import {enumMemberName, nodeCopy, nodeOptionLabel} from '../../forge/logic-node-copy.ts';

// 文字字段里其实只收几个固定值的：检查器给下拉，页面命令给同一份取值。

/** The events a wait can name: every trigger binding its provider declared waitable, shown by the trigger card's name. */
function waitableEvents(document: GraphDocument): {value: string; label: string}[] {
    const registry = graphDocumentRegistry(document);
    return registry
        .listCapabilities()
        .flatMap(capability => registry.listBindings(capability.id).flatMap(row => (row.waitable ? [{value: row.id, label: nodeCopy(capability).name}] : [])));
}
/** The values a candidate really carries on each split field (`ObservedSpaceNodes.PartitionField` in ForgeEngine). */
const partitionValues: Readonly<Record<string, readonly string[]>> = {
    kind: ['gtfo.player', 'gtfo.enemy', 'gtfo.map_object', 'gtfo.level_object', 'gtfo.equipment'],
    life_state: graphEnumSets.recipient_life_state,
    faction: ['player', 'enemy', 'map-object', 'level-object'],
    tag: ['player.bot', 'player.host', 'deployable']
};
/** 按所选的那一项列出取值；那一项还没选时列出全部，已填的值照样显示玩家语言的名字，不退回原始值的文本框。 */
function partitionKeys(field: string): {value: string; label: string}[] {
    return Object.entries(partitionValues)
        .filter(([name]) => !partitionValues[field] || name === field)
        .flatMap(([name, values]) =>
            values.map(value => ({
                value,
                label:
                    name === 'life_state'
                        ? enumMemberName('recipient_life_state', value)
                        : nodeOptionLabel({id: 'key'}, value, 'forge.selector.target.partition')
            }))
        );
}
/** 这个字段能选的值；不是这类字段时没有。 */
export const namedChoices = (
    capabilityId: string,
    field: string,
    document: GraphDocument | undefined,
    parameters: Readonly<Record<string, JsonValue>> | undefined
): {value: string; label: string}[] | undefined =>
    capabilityId === 'forge.control.flow.wait_event' && field === 'target' && document
        ? waitableEvents(document)
        : capabilityId === 'forge.selector.target.partition' && field === 'key'
          ? partitionKeys(String(parameters?.field ?? ''))
          : undefined;
