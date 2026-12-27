import {ForgeRegistry, type ResolvedForgeUsage} from './registry.ts';
import type {CapabilityUse} from './contracts.ts';
import type {ResourceComposition, ResourceDefinition, ResourceReference} from './resource-contracts.ts';
import {validateResourceDefinition, validateResourceReference} from './resource-schema.ts';
import {resolveResourceComposition, type ResolvedResourceComposition} from './resource-composition.ts';
import {isImmutableForgeJson} from './json.ts';
import {isRelative} from './lib/posix-path.ts';

/** Server-reviewed snapshots only. An uploader cannot approve their own package. */
export interface ContentPackage {
    /** Exact Thunderstore identity, separate from a BepInEx GUID. */
    pin: string;
    sha256: string;
    dependencies: readonly string[];
    review: 'approved' | 'pending' | 'withdrawn';
    /** New executable behavior must name reviewed bindings; dependencies alone are not compatibility. */
    kind: 'content' | 'extension';
    extensionBindings: readonly CapabilityUse[];
}
interface FrameworkProfile {
    id: string;
    runtimePackage: string;
    /** Many content packs reuse these SAME base-framework bindings. */
    bindings: readonly CapabilityUse[];
}
type ContentAssetKind = 'geomorph' | 'mapPart' | 'enemy' | 'weaponPart';
export interface ContentAsset {
    id: string;
    label: string;
    kind: ContentAssetKind;
    packagePin: string;
    /** AssetBundle/prefab or configuration identity, NOT the converted preview URL. */
    sourcePath: string;
    frameworkProfiles: readonly string[];
    /** Missing runtime mapping never becomes a spawnable model by implication. */
    runtimeRef: string | null;
    runtimeStatus: 'preview-only' | 'configured' | 'game-verified';
    preview: {url: string; sha256: string; revision: string} | null;
    /** Evidence recorded by review, not an author's self-approved license flag. */
    previewPermissionRef: string;
    /** Imported composition/source evidence; absence never fabricates a resource identity. */
    resource?: ResourceDefinition;
}
export interface ContentPackSnapshot {
    packages: readonly ContentPackage[];
    profiles: readonly FrameworkProfile[];
    assets: readonly ContentAsset[];
    /** Trusted native evidence and device-private author documents share this catalog. */
    resources?: readonly CatalogResourceRecord[];
}
export interface CatalogResourceRecord {
    label: string;
    kind: ContentAssetKind;
    access: 'local' | 'public' | 'unavailable';
    resource: ResourceDefinition;
}
interface ResolvedContentUsage extends ResolvedForgeUsage {
    assetIds: string[];
    packagePins: string[];
    warnings: string[];
}
const PIN = /^([A-Za-z0-9_]+-[A-Za-z0-9_]+)-((?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*))$/;
const ID = /^[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+$/;
const HASH = /^[a-f0-9]{64}$/;
const sort = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
function check(value: unknown, message: string): asserts value {
    if (!value) throw new Error(message);
}
function text(value: unknown): value is string {
    return typeof value === 'string' && !!value.trim();
}
function sourcePath(value: string) {
    return text(value) && value.length <= 1024 && !/[\x00-\x1f:]/.test(value) && isRelative(value);
}
function unique<T>(rows: readonly T[], key: (row: T) => string, label: string): Map<string, T> {
    check(Array.isArray(rows), `Missing ${label} list`);
    const map = new Map<string, T>();
    for (const row of rows) {
        check(row && typeof row === 'object', `Invalid ${label}`);
        const id = key(row);
        check(text(id), `Missing ${label} identity`);
        check(!map.has(id), `Duplicate ${label}: ${id}`);
        map.set(id, row);
    }
    return map;
}

/**
 * Resolve reviewed content against shared framework adapters. This does not unpack
 * Unity bundles, approve uploads, generate new AI, or claim game-side support.
 * It consumes the review service's immutable version/hash snapshot; never raw uploads.
 */
export class ForgeContentCatalog {
    private readonly packages: Map<string, ContentPackage>;
    private readonly profiles: Map<string, FrameworkProfile>;
    private readonly assets: Map<string, ContentAsset>;
    private readonly resourceAssets = new Map<string, string>();
    private readonly resources = new Map<string, CatalogResourceRecord>();
    constructor(
        snapshot: ContentPackSnapshot,
        private readonly registry: ForgeRegistry
    ) {
        // Large room compositions already owned by the room resolver are deeply
        // immutable. Keep that ownership rather than copying every part twice.
        // Mutable caller records still enter through a private copy below.
        const data = {...structuredClone({packages: snapshot.packages, profiles: snapshot.profiles, assets: snapshot.assets}), resources: snapshot.resources};
        this.packages = unique(data.packages, row => row.pin, 'package');
        this.profiles = unique(data.profiles, row => row.id, 'profile');
        this.assets = unique(data.assets, row => row.id, 'asset');
        for (const pkg of this.packages.values()) {
            check(PIN.test(pkg.pin) && HASH.test(pkg.sha256), `Invalid package pin/hash: ${pkg.pin}`);
            check(['approved', 'pending', 'withdrawn'].includes(pkg.review), `Invalid review state: ${pkg.pin}`);
            check(['content', 'extension'].includes(pkg.kind), `Invalid package kind: ${pkg.pin}`);
            check(Array.isArray(pkg.dependencies) && Array.isArray(pkg.extensionBindings), `Invalid package dependencies: ${pkg.pin}`);
            check(pkg.kind !== 'content' || pkg.extensionBindings.length === 0, `Content package cannot register new handlers: ${pkg.pin}`);
            check(pkg.kind !== 'extension' || pkg.extensionBindings.length > 0, `Extension needs explicit reviewed bindings: ${pkg.pin}`);
            for (const pin of pkg.dependencies) check(this.packages.has(pin), `Missing locked package: ${pin}`);
        }
        for (const profile of this.profiles.values()) {
            check(ID.test(profile.id) && this.packages.has(profile.runtimePackage), `Invalid framework profile: ${profile.id}`);
            check(Array.isArray(profile.bindings) && profile.bindings.length > 0, `Framework needs explicit bindings: ${profile.id}`);
        }
        for (const asset of this.assets.values()) {
            check(ID.test(asset.id) && text(asset.label), `Invalid asset identity: ${asset.id}`);
            check(this.packages.has(asset.packagePin), `Missing asset package: ${asset.id}`);
            check(['geomorph', 'mapPart', 'enemy', 'weaponPart'].includes(asset.kind), `Invalid asset kind: ${asset.id}`);
            check(sourcePath(asset.sourcePath), `Unsafe asset source path: ${asset.id}`);
            check(Array.isArray(asset.frameworkProfiles), `Missing framework requirements: ${asset.id}`);
            for (const id of asset.frameworkProfiles) check(this.profiles.has(id), `Missing framework profile: ${id}`);
            check(['preview-only', 'configured', 'game-verified'].includes(asset.runtimeStatus), `Invalid runtime state: ${asset.id}`);
            check(asset.runtimeRef === null || text(asset.runtimeRef), `Invalid runtime reference: ${asset.id}`);
            check(asset.runtimeStatus === 'preview-only' || text(asset.runtimeRef), `Missing runtime reference: ${asset.id}`);
            // Only same-origin processed preview paths. No user-supplied code/URL execution.
            check(
                asset.preview === null
                    ? !!asset.resource && asset.resource.preview?.location.kind !== 'site'
                    : typeof asset.preview?.url === 'string' &&
                          /^\/(?!\/)[A-Za-z0-9_./-]+$/.test(asset.preview.url) &&
                          !asset.preview.url.split('/').some(segment => segment === '.' || segment === '..') &&
                          HASH.test(asset.preview.sha256) &&
                          text(asset.preview.revision),
                `Invalid processed preview: ${asset.id}`
            );
            check(text(asset.previewPermissionRef), `Missing reviewed preview permission: ${asset.id}`);
            if (asset.resource) {
                const resource = asset.resource;
                validateResourceDefinition(resource);
                const pkg = this.packages.get(asset.packagePin)!;
                check(
                    resource.source.kind === 'package' &&
                        resource.source.packagePin === asset.packagePin &&
                        resource.source.archiveSha256 === pkg.sha256 &&
                        resource.source.assetPath === asset.sourcePath,
                    `Resource source does not match content package: ${asset.id}`
                );
                check(
                    [...resource.dependencies].sort().join('\n') === [...pkg.dependencies].sort().join('\n'),
                    `Resource dropped or changed original package dependencies: ${asset.id}`
                );
                const key = resource.reference.id + '@' + resource.reference.revision;
                check(!this.resourceAssets.has(key), `Duplicate imported resource identity: ${resource.reference.id}`);
                this.resourceAssets.set(key, asset.id);
                this.resources.set(key, {label: asset.label, kind: asset.kind, access: pkg.review === 'approved' ? 'public' : 'unavailable', resource});
            }
        }
        for (const record of data.resources ?? []) {
            check(
                record &&
                    text(record.label) &&
                    ['geomorph', 'mapPart', 'enemy', 'weaponPart'].includes(record.kind) &&
                    ['local', 'public', 'unavailable'].includes(record.access),
                'Invalid catalog resource record'
            );
            const resource = record.resource;
            validateResourceDefinition(resource);
            check(resource.source.kind !== 'package', 'Package resources must enter through reviewed content assets');
            check(resource.source.kind !== 'author' || record.access !== 'public', 'Public author definitions require a reviewed publication contract');
            for (const pin of resource.dependencies) check(this.packages.has(pin), `Missing locked package: ${pin}`);
            const key = resource.reference.id + '@' + resource.reference.revision;
            check(!this.resources.has(key), `Duplicate resource revision: ${resource.reference.id}`);
            this.resources.set(
                key,
                isImmutableForgeJson(record)
                    ? record
                    : {...structuredClone({...record, resource: null}), resource: isImmutableForgeJson(resource) ? resource : structuredClone(resource)}
            );
        }
        const visiting = new Set<string>(),
            visited = new Set<string>();
        const visit = (pin: string) => {
            check(!visiting.has(pin), `Content dependency cycle: ${pin}`);
            if (visited.has(pin)) return;
            visiting.add(pin);
            this.packages.get(pin)!.dependencies.forEach(visit);
            visiting.delete(pin);
            visited.add(pin);
        };
        for (const pin of this.packages.keys()) visit(pin);
    }
    listAssets(target: 'library' | 'map' | 'room' | 'enemy' | 'weapon' | 'tool' | 'consumable' = 'library'): ContentAsset[] {
        check(['library', 'map', 'room', 'enemy', 'weapon', 'tool', 'consumable'].includes(target), `Unknown editor target: ${target}`);
        return [...this.assets.values()]
            .filter(
                asset =>
                    asset.preview !== null &&
                    this.packages.get(asset.packagePin)!.review === 'approved' &&
                    !asset.resource?.blockers.preview.length &&
                    (target === 'library' ||
                        (asset.resource
                            ? asset.resource.domains.includes(target)
                            : ['weapon', 'tool', 'consumable'].includes(target)
                              ? asset.kind === 'weaponPart'
                              : target === 'enemy'
                                ? asset.kind === 'enemy'
                                : target === 'room'
                                  ? asset.kind === 'geomorph'
                                  : asset.kind !== 'weaponPart'))
            )
            .sort((a, b) => sort(a.id, b.id))
            .map(asset => structuredClone(asset));
    }
    /** The constructor owns this snapshot; only public copy-returning methods expose its records. */
    private resourceRecord(reference: ResourceReference): CatalogResourceRecord {
        validateResourceReference(reference);
        const record = this.resources.get(reference.id + '@' + reference.revision);
        // The diagnostic scan belongs to a miss, not every successful lookup in a large catalog.
        if (!record)
            check(
                record,
                [...this.resources.values()].some(r => r.resource.reference.id === reference.id)
                    ? `Resource revision mismatch: ${reference.id}`
                    : `Unknown imported resource: ${reference.id}`
            );
        return record;
    }
    /** Metadata inspection does not grant preview, publication, or game execution permission. */
    getResourceDefinition(reference: ResourceReference): ResourceDefinition {
        return structuredClone(this.resourceRecord(reference).resource);
    }
    listResources(domain?: ResourceComposition['domain'], identities?: ReadonlySet<string>): CatalogResourceRecord[] {
        const rows: CatalogResourceRecord[] = [];
        for (const [key, row] of this.resources) {
            if (identities && !identities.has(key)) continue;
            if (!domain || row.resource.domains.includes(domain)) rows.push(structuredClone(row));
        }
        return rows;
    }
    assertResourceAvailable(reference: ResourceReference, purpose: 'preview' | 'runtime'): ResourceDefinition {
        const resource = this.getResourceDefinition(reference),
            record = this.resources.get(reference.id + '@' + reference.revision)!;
        check(record.access !== 'unavailable', `Resource access is unavailable: ${reference.id}`);
        const blockers = purpose === 'runtime' ? resource.blockers.runtime : resource.blockers.preview;
        check(!blockers.length, `Resource ${purpose} is blocked: ${reference.id}: ${blockers.join(', ')}`);
        return resource;
    }
    resolveResourceComposition(composition: ResourceComposition): ResolvedResourceComposition {
        // The resolver validates and copies each definition once. Do not copy before that copy.
        const result = resolveResourceComposition(composition, reference => this.resourceRecord(reference).resource);
        const packages = new Set<string>();
        const collect = (pin: string) => {
            if (packages.has(pin)) return;
            packages.add(pin);
            this.packages.get(pin)!.dependencies.forEach(collect);
        };
        result.packagePins.forEach(collect);
        result.packagePins = [...packages].sort(sort);
        const byName = new Map<string, string[]>();
        for (const pin of result.packagePins) {
            const name = PIN.exec(pin)![1].toLowerCase();
            if (!byName.has(name)) byName.set(name, []);
            byName.get(name)!.push(pin);
        }
        result.packageConflicts = [...byName].filter(([, pins]) => pins.length > 1).map(([name, pins]) => ({name, pins}));
        return result;
    }
    resolveResourceUsage(composition: ResourceComposition, baseDependencies: readonly string[] = []): ResolvedContentUsage {
        const resolved = this.resolveResourceComposition(composition);
        check(!resolved.packageConflicts.length, `Resource dependency versions conflict: ${resolved.packageConflicts.map(p => p.pins.join(' / ')).join(', ')}`);
        for (const resource of resolved.definitions) this.assertResourceAvailable(resource.reference, 'runtime');
        return this.resolveUsage(
            resolved.definitions.map(r => this.resourceAssets.get(r.reference.id + '@' + r.reference.revision)).filter((id): id is string => !!id),
            baseDependencies
        );
    }
    /** Resolve requirements only; actual config compilation and in-game tests remain mandatory. */
    resolveUsage(assetIds: readonly string[], baseDependencies: readonly string[] = []): ResolvedContentUsage {
        const selected = new Set<string>(),
            packages = new Set<string>(),
            uses: CapabilityUse[] = [],
            warnings: string[] = [];
        const collect = (pin: string) => {
            if (packages.has(pin)) return;
            const pkg = this.packages.get(pin);
            check(pkg, `Missing locked package: ${pin}`);
            check(pkg.review === 'approved', `Package is not approved: ${pin}`);
            packages.add(pin);
            pkg.dependencies.forEach(collect);
            uses.push(...pkg.extensionBindings);
        };
        for (const id of assetIds) {
            if (selected.has(id)) continue;
            const asset = this.assets.get(id);
            check(asset, `Unknown selected asset: ${id}`);
            check(!asset.resource?.blockers.runtime.length, `Resource runtime is blocked: ${id}: ${asset.resource?.blockers.runtime.join(', ')}`);
            check(asset.runtimeStatus !== 'preview-only' && asset.runtimeRef, `Asset has preview only: ${id}`);
            selected.add(id);
            collect(asset.packagePin);
            // Check the asset's OWN package closure, not another selected asset's dependencies.
            const closure = new Set<string>();
            const ownDependencies = (pin: string) => {
                if (closure.has(pin)) return;
                closure.add(pin);
                this.packages.get(pin)!.dependencies.forEach(ownDependencies);
            };
            ownDependencies(asset.packagePin);
            for (const profileId of asset.frameworkProfiles) {
                const profile = this.profiles.get(profileId)!;
                check(closure.has(profile.runtimePackage), `Framework not declared by content package: ${id} -> ${profile.runtimePackage}`);
                uses.push(...profile.bindings);
            }
            if (asset.runtimeStatus !== 'game-verified') warnings.push(`${id}: runtime mapping configured; in-game validation pending`);
        }
        const resolved = this.registry.resolveUsage(uses, [...baseDependencies, ...packages]);
        return {...resolved, assetIds: [...selected].sort(sort), packagePins: [...packages].sort(sort), warnings: warnings.sort(sort)};
    }
}
