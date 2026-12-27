import type {formatVersion} from './forge-version.ts';
import type {ForgeEngineIdentity} from './runtime-contracts.ts';
/** One shipped assembly of a package, pinned by Mods/Release/export-content-pins. */
interface ForgeReleaseContentPinFile {
    path: string;
    sha256: string;
}
interface ForgeReleaseContentPinPlugin {
    packageName: string;
    pluginGuid: string;
    version: string;
    /** The package's shipped assemblies in the release identity's own order, so the first entry is the
     *  assembly that carries `pluginGuid` — the one the loadout policy locks by GUID and hash. */
    files: ForgeReleaseContentPinFile[];
}
/** What a player installs, as the machine that has the game and the built packages measured it: the game
 *  assembly the host accepts, and every player package's assemblies. The website only copies these bytes;
 *  it cannot produce them. They live in their own file, catalog/forge-release/content-pins.json, and never in
 *  forge-release.json: the assemblies embed forge-release.json, so a release description that held assembly
 *  hashes would have to contain the hash of the file that embeds it. */
export interface ForgeReleaseContentPins {
    gameAssembly: {gameBuild: string; sha256: string};
    plugins: ForgeReleaseContentPinPlugin[];
}

/** One base package of the release set. The assembly hashes live in content-pins.json. */
export interface ForgeReleasePackage {
    packageName: string;
    version: string;
    pluginGuid: string;
    audience: 'player' | 'author';
    /** The zip's root files, verbatim from the release identity, assemblies first. The website reads the
     *  content pins' file lists through this field: a pin may only name a file the package declares, and
     *  the first declared file is the assembly behind `pluginGuid`. */
    files: string[];
    /** Every provider id this package registers, ordinal ascending. The website maps a plan binding's
     *  providerId through this list; `forge.runtime` is the host identity, not a registry provider. */
    providerIds: string[];
    /** Plan mount kinds (`attachments[].kind`) this package's module registers a matcher for, ordinal
     *  ascending. The website reads every shipped plan's mount list through this field: a kind has
     *  exactly one owner, and the package that owns a kind a plan names becomes a dependency of the
     *  Rundown package even when no binding of the plan belongs to it. A package that matches no
     *  kind declares an empty list, which is not the same as a kind nobody declares — that one
     *  blocks the export. */
    attachmentKinds: string[];
    /** Exact Thunderstore dependency strings, including this release set's own packages. */
    dependencies: string[];
    /** Binding ids this package implements, read from the runtime manifest. */
    bindings: string[];
}

/** One public library (ForgeCore/UI/Audio/Visual) shipped with the set. A library is no base package: it has no provider,
 *  binding, attachment kind or content pin, and depends only on BepInExPack and ForgeCore. */
export interface ForgeReleaseLibrary {
    packageName: string;
    version: string;
    pluginGuid: string;
    audience: 'player';
    files: string[];
    dependencies: string[];
}

export interface ForgeReleaseDependency {
    dependency: string;
    provides?: string[];
}

export interface ForgeRelease {
    kind: 'forge-base-release';
    /** Packages carry their shipped file list. */
    schemaVersion: typeof formatVersion;
    author: string;
    websiteUrl: string;
    releaseIdentity: string;
    /** The runtime manifest's identity, verbatim: plans are locked to it. */
    runtime: ForgeEngineIdentity;
    runtimeApi: {id: string; apiVersion: string; fingerprint: string};
    baseDependencies: ForgeReleaseDependency[];
    packages: ForgeReleasePackage[];
    libraries: ForgeReleaseLibrary[];
}
