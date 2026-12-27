import {formatVersion} from './forge-version.ts';
import type {graphEnumSets} from './generated/wire.ts';
/** Explicit recipient semantics shared by every Forge domain. No GTFO hooks here. The members are the
 *  wire's `recipient_relation`, `recipient_life_state` and `recipient_anchor` sets. */
export type TargetRelation = (typeof graphEnumSets.recipient_relation)[number];
export type TargetLifeState = (typeof graphEnumSets.recipient_life_state)[number];
export type TargetAnchor = (typeof graphEnumSets.recipient_anchor)[number];
export interface EntityReference {
    /** Game IDs remain strings, including values beyond JavaScript's safe integer range. */
    id: string;
    worldEpoch: number;
    lifeEpoch: number;
}
export interface TargetEntity {
    ref: EntityReference;
    /** A kind is not an allegiance. Custom kinds require no framework code branch. */
    kind: string;
    faction: string | null;
    lifeState: TargetLifeState;
    tags: readonly string[];
    receives: readonly string[];
    position: readonly [number, number, number];
}
export interface FactionRelation {
    from: string;
    to: string;
    relation: Exclude<TargetRelation, 'self' | 'unknown'>;
}
export interface TargetWorld {
    worldEpoch: number;
    entities: readonly TargetEntity[];
    /** Directional, explicit rules. Absent entries are unknown, not hostile. */
    relations: readonly FactionRelation[];
    actors: Partial<Record<TargetAnchor, EntityReference>>;
}
export interface RecipientPolicy {
    schemaVersion: typeof formatVersion;
    anchor: TargetAnchor;
    kinds: 'any' | readonly string[];
    relations: readonly TargetRelation[];
    lifeStates: readonly TargetLifeState[];
    requireTags: readonly string[];
    excludeTags: readonly string[];
    sort: 'stable-id' | 'nearest' | 'farthest';
    maxTargets: number;
}
export const targetingBudgets = {
    entities: 4096,
    candidates: 4096,
    relations: 4096,
    targets: 256,
    labels: 128,
    text: 256
} as const;
