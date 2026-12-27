import type {MapProject} from './map-types.ts';
import type {MapPlacedModel, PlacedModelShotCollider} from './map-placed-model.ts';
import {mountDefinition, mountedDocument} from './map-mounts.ts';
import {parseMapObjectReference} from '../map-object-address.ts';

const shotTrigger = 'forge.trigger.combat.shot_resolved';

/** The placed models that a mounted behavior listens to shots on: a `shot_resolved` entry whose address names the model.
 *  A model with such a behavior has to be hittable, so the website turns its shot collider on for the author. */
export function placedModelsWithShotBehavior(project: Pick<MapProject, 'id' | 'behaviors'> & Partial<Pick<MapProject, 'mounts'>>): Set<string> {
    const models = new Set<string>();
    for (const mount of project.mounts ?? []) {
        const definition = mountDefinition(project, mount.behavior);
        if (!definition) continue;
        let graph;
        try {
            graph = mountedDocument(definition.document, mount).graph;
        } catch {
            continue;
        }
        for (const node of graph.nodes) {
            if (node.capabilityId !== shotTrigger) continue;
            const reference = parseMapObjectReference(node.parameters.address);
            // A random model rule hosts every model it places; its id stands for all of its slots.
            if ((reference?.category === 'model' || reference?.category === 'model-rule') && reference.levelId === project.id) models.add(reference.objectId);
        }
    }
    return models;
}

/** What the game gets: the author's own switch once they touched it (`manual`) or turned it on; otherwise the box is on
 *  exactly when a mounted behavior listens to shots on this model. The box keeps the author's centre and size. */
export function effectivePlacedModelShotCollider(
    model: Pick<MapPlacedModel, 'id' | 'shotCollider'>,
    withShotBehavior: ReadonlySet<string>
): PlacedModelShotCollider {
    const own = model.shotCollider ?? ({enabled: false, center: [0, 0, 0], size: [1, 1, 1]} as PlacedModelShotCollider);
    const enabled = own.enabled || (!own.manual && withShotBehavior.has(model.id));
    return {enabled, center: [...own.center], size: [...own.size]};
}
