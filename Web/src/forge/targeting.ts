import {assertForgeJson, isFiniteNumber} from './json.ts';
import {requireValue, fields, text, epoch, labels, reference} from './target-schema.ts';
import {graphEnumSets} from './generated/wire.ts';
import {targetingBudgets} from './target-contracts.ts';
import type {TargetEntity, TargetRelation, TargetWorld, FactionRelation} from './target-contracts.ts';

const relationKey = (from: string, to: string) => JSON.stringify([from, to]);

/** Validate a bounded current-world snapshot supplied by the owning runtime, not a client graph. */
export function indexTargetWorld(input: TargetWorld) {
    fields(input, ['worldEpoch', 'entities', 'relations', 'actors'], 'targetWorld');
    requireValue(Array.isArray(input.entities) && input.entities.length <= targetingBudgets.entities, 'Target world entity budget exceeded');
    requireValue(Array.isArray(input.relations) && input.relations.length <= targetingBudgets.relations, 'Target relation budget exceeded');
    assertForgeJson(input, 'targetWorld');
    epoch(input.worldEpoch, 'targetWorld.worldEpoch');
    fields(input.actors, graphEnumSets.recipient_anchor, 'targetWorld.actors');
    for (const [role, ref] of Object.entries(input.actors)) reference(ref, 'targetWorld.actors.' + role);
    const entities = new Map<string, TargetEntity>();
    for (const entity of input.entities as readonly TargetEntity[]) {
        fields(entity, ['ref', 'kind', 'faction', 'lifeState', 'tags', 'receives', 'position'], 'targetWorld.entity');
        reference(entity.ref, 'targetWorld.entity.ref');
        requireValue(entity.ref.worldEpoch === input.worldEpoch, 'Cross-world entity in current snapshot');
        requireValue(!entities.has(entity.ref.id), 'Duplicate current entity identity: ' + entity.ref.id);
        text(entity.kind, 'targetWorld.entity.kind');
        if (entity.faction !== null) text(entity.faction, 'targetWorld.entity.faction');
        requireValue(graphEnumSets.recipient_life_state.includes(entity.lifeState), 'Invalid target entity life state');
        labels(entity.tags, 'targetWorld.entity.tags');
        labels(entity.receives, 'targetWorld.entity.receives');
        requireValue(
            Array.isArray(entity.position) && entity.position.length === 3 && entity.position.every(n => isFiniteNumber(n)),
            'Invalid target position'
        );
        entities.set(entity.ref.id, entity);
    }
    const relations = new Map<string, TargetRelation>();
    for (const rule of input.relations as readonly FactionRelation[]) {
        fields(rule, ['from', 'to', 'relation'], 'targetWorld.relation');
        text(rule.from, 'relation.from');
        text(rule.to, 'relation.to');
        requireValue(['ally', 'hostile', 'neutral'].includes(rule.relation), 'Invalid faction relation');
        const key = relationKey(rule.from, rule.to);
        requireValue(!relations.has(key), 'Duplicate faction relationship: ' + key);
        relations.set(key, rule.relation);
    }
    return {entities, relations};
}
