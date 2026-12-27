import {z} from 'zod';
import type {ForgeGraph} from '../contracts.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** References to the game's resident equipment flows, not Primitive definitions or executable nodes.
 * The owning work supplies the native gear/archetype or item definition. Only additions are lowered. */
const fire = {id: 'fire', trigger: 'forge.trigger.combat.shot_committed'} as const;
const hit = {id: 'shot-result', trigger: 'forge.trigger.combat.shot_resolved'} as const;
const damage = {id: 'damage', trigger: 'forge.trigger.combat.damage_applied'} as const;
const kill = {id: 'kill', trigger: 'forge.trigger.combat.killed'} as const;
const meleeHit = {id: 'hit', trigger: 'forge.trigger.combat.melee_hit'} as const;
const use = {id: 'use', trigger: 'forge.trigger.equipment.use_started'} as const;
const useFailed = {id: 'use-failed', trigger: 'forge.trigger.equipment.use_failed'} as const;
const deployed = {id: 'deploy', trigger: 'forge.trigger.equipment.deploy_completed'} as const;
const recalled = {id: 'recall', trigger: 'forge.trigger.equipment.recall_completed'} as const;
const fired = {id: 'fire', trigger: 'forge.trigger.equipment.fired'} as const;
const reload = [
    {id: 'reload-start', trigger: 'forge.trigger.combat.reload_started'},
    {id: 'reload-transfer', trigger: 'forge.trigger.combat.reload_transferred'},
    {id: 'reload-end', trigger: 'forge.trigger.combat.reload_completed'}
] as const;
export interface NativeEquipmentStage {
    readonly id: string;
    readonly trigger: string;
}
export const nativeEquipmentFlows = {
    handheld: {domain: 'weapon', definition: 'gear', stages: [fire, hit, damage, kill, ...reload]},
    melee: {domain: 'weapon', definition: 'gear', stages: [use, meleeHit, damage, kill]},
    deploySentry: {
        domain: 'tool',
        definition: 'gear',
        stages: [use, useFailed, deployed, fired, {id: 'ammo-depleted', trigger: 'forge.trigger.equipment.ammo_depleted'}, recalled, damage, kill]
    },
    placeMine: {
        domain: 'tool',
        definition: 'gear',
        stages: [use, useFailed, deployed, {id: 'detonate', trigger: 'forge.trigger.equipment.detonated'}, recalled, damage, kill]
    },
    sprayFoam: {domain: 'tool', definition: 'gear', stages: [use, useFailed, fired]},
    scan: {domain: 'tool', definition: 'gear', stages: [use, useFailed]},
    consumable: {domain: 'consumable', definition: 'item', stages: [use, useFailed]},
    hackingTool: {domain: 'tool', definition: 'item', stages: [use, useFailed]}
} as const;
export const nativeEquipmentFlowSchema = z.strictObject({
    schemaVersion: z.literal('1.0.0'),
    id: z.enum(['handheld', 'melee', 'deploySentry', 'placeMine', 'sprayFoam', 'scan', 'consumable', 'hackingTool'])
});
export type NativeEquipmentFlowReference = z.infer<typeof nativeEquipmentFlowSchema>;
export const nativeEquipmentFlowReference = (id: string): NativeEquipmentFlowReference => nativeEquipmentFlowSchema.parse({schemaVersion: '1.0.0', id});
const flowNames = {
    handheld: 'equipmentAuthoring.flow.handheld',
    melee: 'equipmentAuthoring.flow.melee',
    deploySentry: 'equipmentAuthoring.flow.deploySentry',
    placeMine: 'equipmentAuthoring.flow.placeMine',
    sprayFoam: 'equipmentAuthoring.flow.sprayFoam',
    scan: 'equipmentAuthoring.flow.scan',
    consumable: 'equipmentAuthoring.flow.consumable',
    hackingTool: 'equipmentAuthoring.flow.hackingTool'
} as const satisfies Record<keyof typeof nativeEquipmentFlows, string>;
/** The player-facing name of a resident flow; the timeline and the behavior canvas show the same one. */
export const nativeEquipmentFlowName = (id: keyof typeof nativeEquipmentFlows): string => t(flowNames[id]);
/** A view of one resident stage. Its trigger is an ordinary editable behavior entry, never a Fire/damage action. */
const nativeHookSchema = nativeEquipmentFlowSchema.extend({stage: z.string().min(1), node: z.string().min(1)});
export type NativeEquipmentHook = z.infer<typeof nativeHookSchema>;
export function nativeEquipmentFlowProblem(): string {
    return t('equipmentAuthoring.nativeFlowMismatch');
}
export function readNativeEquipmentHook(input: unknown, graph: ForgeGraph): NativeEquipmentHook {
    const parsed = nativeHookSchema.safeParse(input);
    if (!parsed.success) throw Error(nativeEquipmentFlowProblem());
    const hook = parsed.data,
        flow = nativeEquipmentFlows[hook.id];
    const stage: NativeEquipmentStage | undefined = flow.stages.find(row => row.id === hook.stage);
    const node = graph.nodes.find(row => row.id === hook.node);
    if (!stage || graph.domain !== flow.domain || !node || node.capabilityId !== stage.trigger || !graph.entrypoints.includes(node.id))
        throw Error(nativeEquipmentFlowProblem());
    return hook;
}
