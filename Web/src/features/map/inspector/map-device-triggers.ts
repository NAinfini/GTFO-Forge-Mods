/** 地图上的设备各有哪些自身时机（标准触发），以及选中的对象算哪一种设备。只是数据与查询，不画界面：
 *  触发页（map-object-triggers.tsx、map-trigger-page.tsx）和行为选择器（map-behavior-picker.tsx）都读这里。 */
import {createGraphDocument, graphDocumentRegistry, type GraphDocument} from '../../../forge/graph-document.ts';
import {deriveCapabilityStatus} from '../../../forge/graph-schema.ts';
import type {ForgeRegistry} from '../../../forge/registry.ts';
import type {LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {getLanguage, localized} from '../../../shared/i18n/i18n.ts';
import type {MapSelection} from '../state/map-selection.ts';

/** 原生设备 → 已有标准触发及表示该设备的输出。实体种类相同不代表原生设备发布相同事件：
 *  单台发电机不发布发电机组的事实，传送箱的投入事件也不等于插槽的取出事件。
 * 这里只选择目录已有的事件；绑定、宿主锁、挂载和执行仍走行为编辑器的同一路径。 */
const deviceTriggerPorts = {
    generator: {'forge.trigger.map.generator_cell': 'generator'},
    'generator-cluster': {'forge.trigger.map.generator_cluster': 'cluster'},
    terminal: {
        'forge.trigger.interaction.terminal_command': 'terminal',
        'forge.trigger.interaction.terminal_result': 'terminal',
        'forge.trigger.interaction.terminal_log_read': 'terminal',
        'forge.trigger.interaction.terminal_session': 'terminal'
    },
    door: {
        'forge.trigger.interaction.door_state': 'door',
        'forge.trigger.interaction.lock_state': 'door',
        'forge.trigger.interaction.door_scan': 'door',
        'forge.trigger.interaction.lock_broken': 'door',
        'forge.trigger.interaction.door_broken': 'door'
    },
    trigger_zone: {'forge.trigger.spatial.entered': 'zone', 'forge.trigger.spatial.exited': 'zone'},
    interaction_point: {
        'forge.trigger.interaction.hold_started': 'point',
        'forge.trigger.interaction.hold_progress': 'point',
        'forge.trigger.interaction.hold_cancelled': 'point',
        'forge.trigger.interaction.hold_completed': 'point'
    },
    model: {'forge.trigger.combat.shot_resolved': 'target'},
    item: {'forge.trigger.map.item_pickup': 'item'},
    // 定点敌人：事件里被击杀、被打、被惊醒的正是这一只时（ForgeMap 按作者地址认生成时登记的那一只）。
    enemy: {'forge.trigger.combat.killed': 'target', 'forge.trigger.combat.damage_applied': 'target', 'forge.trigger.enemy.awakened': 'enemy'},
    shuttlebox: {'forge.trigger.interaction.item_placed': 'host'},
    sentry: {
        'forge.trigger.equipment.fired': 'device',
        'forge.trigger.equipment.ammo_depleted': 'device',
        'forge.trigger.equipment.deploy_completed': 'deployed',
        'forge.trigger.equipment.recall_completed': 'deployed'
    },
    // 随机规则（M16）：宿主是这条规则生成的每个实例，时机与单个物品、单只敌人一致。
    'item-rule': {'forge.trigger.map.item_pickup': 'item', 'forge.trigger.interaction.item_placed': 'item', 'forge.trigger.interaction.item_removed': 'item'},
    'enemy-rule': {'forge.trigger.enemy.spawned': 'enemy', 'forge.trigger.enemy.death_started': 'enemy'},
    'model-rule': {'forge.trigger.combat.shot_resolved': 'target'},
    // 交互键开着的随机模型规则：按住时机的 point 是这条规则某个模型上的交互键（ForgeMap 按台账认它绑定的那个模型）。
    'model-rule-key': {
        'forge.trigger.combat.shot_resolved': 'target',
        'forge.trigger.interaction.hold_started': 'point',
        'forge.trigger.interaction.hold_progress': 'point',
        'forge.trigger.interaction.hold_cancelled': 'point',
        'forge.trigger.interaction.hold_completed': 'point'
    },
    hsu: {},
    'bulkhead-controller': {}
} as const;
/** 触发页里收进「更多时机」的少用时机。 */
export const mapDeviceMoreTimings: ReadonlySet<string> = new Set(['forge.trigger.combat.shot_resolved']);
export type MapDeviceTriggerKind = keyof typeof deviceTriggerPorts;
const triggerRegistry = graphDocumentRegistry(createGraphDocument('map-object-trigger-list', 'map'));

/** 触发页只提供有真实设备输出且已经实现的事件；标签、输出定义和可用性来自同一份目录与注册清单。 */
export function mapDeviceTriggerOptions(
    kind: MapDeviceTriggerKind,
    registry: ForgeRegistry = triggerRegistry
): {capabilityId: string; port: string; label: string}[] {
    return Object.entries(deviceTriggerPorts[kind]).flatMap(([capabilityId, port]) => {
        const capability = registry.getCapability(capabilityId);
        if (
            capability?.kind !== 'trigger' ||
            !capability.graph?.outputs.some(output => output.id === port && output.type === 'entity') ||
            deriveCapabilityStatus(registry.listBindings(capabilityId)) !== 'bound-implemented'
        )
            return [];
        return [{capabilityId, port, label: localized({zh: capability.label, en: capability.labelEn ?? capability.label})}];
    });
}

/** 摆放对象与可挂载规格分开判断：尚缺实例身份的设备也有原生事实，不能误写成“不发布事件”。 */
export function mapInspectorDeviceKind(project: MapProject, selection: MapSelection, spec: LevelObjectSpec | null): MapDeviceTriggerKind | null {
    if (selection.type === 'terminal') return 'terminal';
    if (selection.type === 'fixed-item') {
        const item = project.rooms.flatMap(room => room.fixedItems ?? []).find(row => row.id === selection.id);
        if (item?.kind === 'generator' || item?.kind === 'generator-cluster' || item?.kind === 'hsu' || item?.kind === 'bulkhead-controller') return item.kind;
        if (item?.kind === 'uplink-terminal' || item?.kind === 'download-terminal' || item?.kind === 'terminal') return 'terminal';
        if (item) return 'item';
    }
    if (spec?.category === 'model-rule' && (project.placedModelRules ?? []).some(rule => rule.id === spec.target && rule.interaction)) return 'model-rule-key';
    return spec && spec.category in deviceTriggerPorts ? (spec.category as MapDeviceTriggerKind) : null;
}

/** 这类设备在目录里登记过自身时机（不论现在能不能挂）。 */
export const mapDeviceDeclaresTriggers = (kind: MapDeviceTriggerKind): boolean => Object.keys(deviceTriggerPorts[kind]).length > 0;

/** 一份挂在宿主上的行为从哪个时机开始：宿主触发卡的能力 id；不是锁定到宿主的行为是 null。 */
export function mountedTriggerCapability(document: GraphDocument | null): string | null {
    const trigger = document?.layout.host?.trigger;
    return trigger ? (document!.graph.nodes.find(node => node.id === trigger)?.capabilityId ?? null) : null;
}
/** 一份挂在这里的行为归在表里哪一行：锁定到宿主的按锁定的触发卡；从行为工坊挂来的（不锁定）按第一张是这个对象时机的入口卡。 */
export function mountedTimingIn(document: GraphDocument | null, timings: ReadonlySet<string>): string | null {
    const locked = mountedTriggerCapability(document);
    if (locked) return timings.has(locked) ? locked : null;
    for (const id of document?.graph.entrypoints ?? []) {
        const capability = document!.graph.nodes.find(node => node.id === id)?.capabilityId;
        if (capability && timings.has(capability)) return capability;
    }
    return null;
}
