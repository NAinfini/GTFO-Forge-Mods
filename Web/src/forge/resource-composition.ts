import type {ResourceComposition, ResourceDefinition, ResourceReference} from './resource-contracts.ts';
import {isImmutableForgeJson} from './json.ts';
import {requireResource, validateResourceComposition, validateResourceDefinition} from './resource-schema.ts';

export interface ResolvedResourceComposition {
    composition: ResourceComposition;
    definitions: ResourceDefinition[];
    packagePins: string[];
    packageConflicts: {name: string; pins: string[]}[];
    blockers: {resource: ResourceReference; reasons: string[]}[];
}
/** Shared traversal for locked definitions and installed-game reference dependencies. */
export function resolveResourceClosure<R, T>(
    roots: readonly R[],
    key: (reference: R) => string,
    resolve: (reference: R, existing: T | undefined) => T,
    children: (reference: R, value: T) => readonly R[],
    options: {maxDefinitions: number; allowCycles?: boolean}
): T[] {
    const definitions = new Map<string, T>(),
        visiting = new Set<string>();
    const visit = (reference: R) => {
        const id = key(reference);
        requireResource(options.allowCycles || !visiting.has(id), `Resource definition cycle: ${id}`);
        const value = resolve(reference, definitions.get(id));
        if (definitions.has(id)) return;
        requireResource(visiting.size < 64, 'Resource definition nesting budget exceeded');
        requireResource(definitions.size < options.maxDefinitions, 'Resource definition closure exceeds budget');
        definitions.set(id, value);
        visiting.add(id);
        for (const child of children(reference, value)) visit(child);
        visiting.delete(id);
    };
    roots.forEach(visit);
    return [...definitions.values()];
}
/** The resolver is ForgeContentCatalog, not an editor-local asset registry. */
export function resolveResourceComposition(
    value: ResourceComposition,
    getResource: (reference: ResourceReference) => ResourceDefinition
): ResolvedResourceComposition {
    validateResourceComposition(value);
    const packages = new Map<string, Set<string>>(),
        revisions = new Map<string, string>();
    const pin = (p: string) => {
        const name = p.replace(/-\d+\.\d+\.\d+$/, '').toLowerCase();
        if (!packages.has(name)) packages.set(name, new Set());
        packages.get(name)!.add(p);
    };
    type Root = {reference: ResourceReference; domain: ResourceComposition['domain'] | null};
    const definitions = resolveResourceClosure<Root, ResourceDefinition>(
        value.instances.map(instance => ({reference: instance.resource, domain: value.domain})),
        ({reference}) => reference.id + '@' + reference.revision,
        ({reference, domain}, existing) => {
            const resource = existing ?? getResource(reference);
            if (!existing) validateResourceDefinition(resource);
            requireResource(
                resource.reference.id === reference.id && resource.reference.revision === reference.revision,
                `Resource revision mismatch: ${reference.id}`
            );
            const priorRevision = revisions.get(reference.id);
            requireResource(priorRevision === undefined || priorRevision === reference.revision, `Resource revisions conflict: ${reference.id}`);
            revisions.set(reference.id, reference.revision);
            if (domain) requireResource(resource.domains.includes(domain), `Resource does not support ${domain}: ${reference.id}`);
            return existing ?? (isImmutableForgeJson(resource) ? resource : structuredClone(resource));
        },
        (_reference, resource) => {
            if (resource.source.kind === 'package') pin(resource.source.packagePin);
            resource.dependencies.forEach(pin);
            return (resource.composition?.instances ?? []).map(child => ({reference: child.resource, domain: resource.composition!.domain}));
        },
        {maxDefinitions: 16384}
    );
    return {
        composition: structuredClone(value),
        definitions: definitions.sort((a, b) => a.reference.id.localeCompare(b.reference.id)),
        packagePins: [...packages.values()].flatMap(p => [...p]).sort(),
        packageConflicts: [...packages].filter(([, p]) => p.size > 1).map(([name, p]) => ({name, pins: [...p].sort()})),
        blockers: definitions.filter(r => r.blockers.runtime.length).map(r => ({resource: structuredClone(r.reference), reasons: [...r.blockers.runtime]}))
    };
}
