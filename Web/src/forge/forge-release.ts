import {t as authoringText} from '../shared/i18n/i18n.ts';
/** The published Forge base release set. `catalog/forge-release/` is generated from the mod
 *  repository's release identity and from the runtime manifest its export tool writes, so the
 *  website answers "which package, which exact version, which plugin GUID, which bindings" from
 *  one generated source instead of a hand-written table.
 *
 *  Three facts live here and nowhere else in the website: the dependency strings a Rundown package
 *  may declare, the runtime identity a compiled plan is locked to, and the content pins a strict
 *  loadout policy locks an installation to. A version typed into website code is a version that can
 *  drift from the release the mod actually ships. */
import release from '../../../catalog/forge-release/forge-release.json' with {type: 'json'};
import mtfo from '../../../catalog/forge-release/mtfo-dependencies.json' with {type: 'json'};
import type {ForgeRelease, ForgeReleaseContentPins, ForgeReleaseLibrary, ForgeReleasePackage} from './forge-release-types.ts';
import {assertForgeJson, isRecord} from './json.ts';
import {forgeVersionMeets} from './forge-version.ts';
import {formatVersion} from './forge-version.ts';

/** The generated release-set row shapes; site code takes them from here, not from the builder. */
export type {ForgeRelease, ForgeReleaseContentPins, ForgeReleaseLibrary, ForgeReleasePackage};

function requireRelease(ok: unknown, message: string): asserts ok {
    if (!ok) throw Error(message);
}
function strings(value: unknown, path: string): string[] {
    requireRelease(Array.isArray(value) && value.every(row => typeof row === 'string'), `Invalid release ${path}`);
    return [...value];
}
function readForgeRelease(value: unknown): ForgeRelease {
    assertForgeJson(value, 'forge release');
    requireRelease(isRecord(value) && value.kind === 'forge-base-release' && value.schemaVersion === formatVersion, 'Unsupported Forge release');
    requireRelease(
        typeof value.author === 'string' && typeof value.websiteUrl === 'string' && typeof value.releaseIdentity === 'string',
        'Invalid Forge release identity'
    );
    const api = value.runtimeApi;
    requireRelease(
        isRecord(api) &&
            typeof api.id === 'string' &&
            api.id.length > 0 &&
            typeof api.apiVersion === 'string' &&
            /^\d+\.\d+\.\d+$/.test(api.apiVersion) &&
            typeof api.fingerprint === 'string' &&
            /^[a-f0-9]{64}$/.test(api.fingerprint),
        'Invalid Forge Engine API pin'
    );
    const runtimeApi = {id: api.id, apiVersion: api.apiVersion, fingerprint: api.fingerprint};
    const host = value.runtime;
    requireRelease(
        isRecord(host) &&
            host.id === api.id &&
            typeof host.version === 'string' &&
            /^\d+\.\d+\.\d+$/.test(host.version) &&
            typeof host.apiVersion === 'string' &&
            typeof host.gameBuild === 'string' &&
            host.gameBuild.length > 0,
        'Invalid Forge runtime identity'
    );
    const runtime = {id: host.id, version: host.version, apiVersion: host.apiVersion as ForgeRelease['runtime']['apiVersion'], gameBuild: host.gameBuild};
    requireRelease(Array.isArray(value.baseDependencies), 'Invalid Forge release dependencies');
    const baseDependencies = value.baseDependencies.map((row, index) => {
        requireRelease(isRecord(row) && typeof row.dependency === 'string', `Invalid Forge release dependency ${index}`);
        return {dependency: row.dependency, ...(row.provides === undefined ? {} : {provides: strings(row.provides, `dependency ${index} provides`)})};
    });
    requireRelease(Array.isArray(value.packages), 'Invalid Forge release packages');
    const packages: ForgeReleasePackage[] = value.packages.map((row, index) => {
        requireRelease(
            isRecord(row) &&
                typeof row.packageName === 'string' &&
                typeof row.version === 'string' &&
                typeof row.pluginGuid === 'string' &&
                (row.audience === 'player' || row.audience === 'author'),
            `Invalid Forge release package ${index}`
        );
        return {
            packageName: row.packageName,
            version: row.version,
            pluginGuid: row.pluginGuid,
            audience: row.audience,
            files: strings(row.files, `package ${index} files`),
            providerIds: strings(row.providerIds, `package ${index} providers`),
            attachmentKinds: strings(row.attachmentKinds, `package ${index} attachment kinds`),
            dependencies: strings(row.dependencies, `package ${index} dependencies`),
            bindings: strings(row.bindings, `package ${index} bindings`)
        };
    });
    requireRelease(Array.isArray(value.libraries), 'Invalid Forge release libraries');
    const libraries: ForgeReleaseLibrary[] = value.libraries.map((row, index) => {
        requireRelease(
            isRecord(row) &&
                typeof row.packageName === 'string' &&
                typeof row.version === 'string' &&
                typeof row.pluginGuid === 'string' &&
                row.audience === 'player',
            `Invalid Forge release library ${index}`
        );
        return {
            packageName: row.packageName,
            version: row.version,
            pluginGuid: row.pluginGuid,
            audience: 'player',
            files: strings(row.files, `library ${index} files`),
            dependencies: strings(row.dependencies, `library ${index} dependencies`)
        };
    });
    return {
        kind: 'forge-base-release',
        schemaVersion: formatVersion,
        author: value.author,
        websiteUrl: value.websiteUrl,
        releaseIdentity: value.releaseIdentity,
        runtime,
        runtimeApi,
        baseDependencies,
        packages,
        libraries
    };
}
export const forgeRelease = readForgeRelease(release);
/** Runtime identity (id / version / apiVersion / gameBuild), which the release generator copies from the
 *  runtime manifest, so pages that need only these numbers do not load the manifest. Plans are locked to it. */
export const forgeEngineIdentity = forgeRelease.runtime;
/** The host identity id: the kernel is constructed with it, and no module registers it as a provider. */
export const forgeHostProviderId = forgeEngineIdentity.id;
/** Every dependency string the release set allows a package to declare, verbatim. */
export const forgeBaseDependencies: readonly string[] = Object.freeze(forgeRelease.baseDependencies.map(row => row.dependency));
const dependencyShape = /^([A-Za-z0-9_]+)-([A-Za-z0-9_]+)-(\d+\.\d+\.\d+)$/;

/** Whether a dependency string names something this release provides: a base (third-party) dependency verbatim, or a
 *  player-facing Forge package at the same major whose minor this release has (contract 1.4: a pin is a minimum). */
export function forgeReleaseProvides(pin: string): boolean {
    if (forgeBaseDependencies.includes(pin)) return true;
    const match = dependencyShape.exec(pin);
    const provided = match ? forgeRelease.packages.find(row => row.audience === 'player' && row.packageName === match[1] + '-' + match[2]) : undefined;
    return provided !== undefined && forgeVersionMeets(provided.version, match![3]);
}

/** One package of the release set by its full Thunderstore name (`NAinfini-ForgeEngine`). */
export function forgeReleasePackage(packageName: string): ForgeReleasePackage | undefined {
    return forgeRelease.packages.find(row => row.packageName === packageName);
}

/** The package that registers a provider id, from the release set's own provider list. */
export function forgeReleasePackageByProvider(providerId: string): ForgeReleasePackage | undefined {
    return forgeRelease.packages.find(row => row.providerIds.includes(providerId));
}

/** The package whose module registers the matcher for a plan mount kind, from the release set's own
 *  `attachmentKinds` list. A kind has exactly one owner (the release-set check refuses two), so the
 *  first match is the only match; an unowned kind returns undefined and the caller decides whether
 *  that blocks the export. */
export function forgeReleasePackageByAttachmentKind(kind: string): ForgeReleasePackage | undefined {
    return forgeRelease.packages.find(row => row.attachmentKinds.includes(kind));
}

/** The exact dependency string of one base dependency, named by its Thunderstore package segment
 *  (the middle of `Author-Package-Version`). Ambiguity and absence both stop the caller instead
 *  of picking a version. */
export function forgeBaseDependency(packageSegment: string): string {
    const matches = forgeBaseDependencies.filter(dependency => dependencyShape.exec(dependency)?.[2] === packageSegment);
    if (matches.length !== 1)
        throw Error(authoringText('authoringMessages.forgeRelease.the_release_contains_matches_for_d4aa8c', {value1: packageSegment, value2: matches.length}));
    return matches[0];
}

export function nativeExportBaseDependencies(recordProgress = false): string[] {
    const dependencies = [forgeBaseDependency('BepInExPack_GTFO'), forgeBaseDependency('MTFO')];
    if (recordProgress) dependencies.push(mtfo.progression.dependency);
    return dependencies;
}

const hostPackage = forgeRelease.packages.find(row => row.providerIds.includes(forgeHostProviderId));
if (!hostPackage) throw Error(authoringText('authoringMessages.forgeRelease.missingHost', {package: forgeHostProviderId}));
/** The Runtime dependency every package with behavior plans declares, at the released version. */
export const forgeEngineDependency = hostPackage.packageName + '-' + hostPackage.version;
export const forgeEnginePluginGuid = hostPackage.pluginGuid;
