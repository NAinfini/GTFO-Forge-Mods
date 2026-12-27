import {sha256Bytes} from './lib/hash.ts';
import {mtfoRowAt, mtfoSetupPath} from './mtfo.ts';
import {readExtraDependencyLocks} from './extra-dependency-locks.ts';
import {contentPackVersionPattern, packIdPattern} from './content-identity.ts';
import type {ContentPackOutput} from './content-pack.ts';
import {runtimeFields} from './runtime-fields.ts';
import {
    assertPackageFormatFields,
    dependencyNamePattern,
    packageFormatFields,
    thunderstoreManifestKeys,
    thunderstoreManifestProblem
} from './content-identity.ts';
import {readStoredZip, storedZipLimits} from './lib/zip-codec.ts';
import {forgeRelease} from './forge-release.ts';
import {isRelativeFile} from './lib/posix-path.ts';
import {scanJsonKeys} from './json.ts';

// Author-side files (project copy) ship beside the zip, never in it.
function isContentTestArtifact(path: string): boolean {
    return /(^|\/)(?:[^/]+\.project\.forge|projects\/rundown\.forge)$/i.test(path) || /(^|\/)forge\/test(?:\/|$)/i.test(path);
}
/** Every player export and import rejects developer-only payloads before packing or scanning. */
export function assertPlayerPackageFiles(paths: Iterable<string>): void {
    for (const path of paths) if (isContentTestArtifact(path)) throw Error('player-package-test-artifact: ' + path);
}

/** Package files use installed canonical paths. A manager owns the outer Team-Pack directory:
 * its GTFO plugins rule places plugins/X at BepInEx/plugins/Team-Pack/X. Never give this
 * single-owner transport an installed aggregate or add that owner directory a second time. */
const metadata = new Set(['manifest.json', 'icon.png', 'README.md', 'CHANGELOG.md']);
/** A package ships no MTFO data tables (its native rows ride in its own Forge documents), so everything but the root metadata is plugins/. */
const archiveName = (relative: string) => 'plugins/' + relative;
const identityPath = 'plugins/forge/content/pack.forge';
/** The Thunderstore manifest carries no team: the identity document's `package` (Team-Pack) names it, the manifest's `name` must equal its second half. */
function checkedManifest(bytes: Uint8Array | undefined, pack: string, version: string, dependencies?: readonly unknown[]): void {
    const manifest = readContentPackJson(bytes, 'manifest');
    runtimeFields(manifest, thunderstoreManifestKeys, 'package manifest');
    if (
        manifest.name !== pack.slice(pack.indexOf('-') + 1) ||
        manifest.version_number !== version ||
        typeof manifest.website_url !== 'string' ||
        typeof manifest.description !== 'string' ||
        !Array.isArray(manifest.dependencies) ||
        (dependencies !== undefined && JSON.stringify(manifest.dependencies) !== JSON.stringify(dependencies)) ||
        thunderstoreManifestProblem({
            team: pack.slice(0, pack.indexOf('-')),
            name: manifest.name,
            version,
            description: manifest.description,
            websiteUrl: manifest.website_url,
            dependencies: manifest.dependencies as string[]
        }) !== null
    )
        fail('manifest identity');
}
function fail(detail: string): never {
    throw Error('content-pack-transport: ' + detail);
}
const bytesOf = (value: string | Uint8Array) => (typeof value === 'string' ? new TextEncoder().encode(value) : value);
const exact = (pattern: RegExp, value: string) => pattern.exec(value)?.[0] === value;
function checkedBudget(files: Record<string, string | Uint8Array>): void {
    // One entry is measured at a time, so a text entry's encoding is not held for the whole package.
    const values = Object.values(files);
    let total = 0;
    if (values.length > storedZipLimits.maxEntries) fail('budget');
    for (const value of values) {
        const size = bytesOf(value).byteLength;
        total += size;
        if (size > storedZipLimits.maxEntryBytes || total > storedZipLimits.maxTotalBytes) fail('budget');
    }
}

/** Path grammar every package archive shares: no traversal, reserved names, case aliases or file/directory collisions. */
export function checkedPaths(paths: Iterable<string>): void {
    paths = [...paths];
    assertPlayerPackageFiles(paths);
    const components = new Map<string, string>(),
        files = new Set<string>();
    for (const path of paths) {
        if (!isRelativeFile(path) || path.length > 1024 || path.includes('\u007f') || path.normalize('NFC') !== path) fail('path');
        const parts = path.split('/');
        if (parts.some(part => part.length > 255)) fail('path');
        for (let index = 1; index <= parts.length; index++) {
            const component = parts.slice(0, index).join('/'),
                key = component.toLowerCase(),
                previous = components.get(key);
            if (previous !== undefined && previous !== component) fail('case alias');
            components.set(key, component);
        }
        const key = path.toLowerCase();
        if (files.has(key)) fail('duplicate path');
        files.add(key);
    }
    for (const path of files) {
        const parts = path.split('/');
        for (let index = 1; index < parts.length; index++) if (files.has(parts.slice(0, index).join('/'))) fail('file directory collision');
    }
}
export function readContentPackJson(bytes: Uint8Array | undefined, label: string): unknown {
    if (!bytes) fail('missing ' + label);
    let source: string, value: unknown;
    try {
        source = new TextDecoder('utf-8', {fatal: true, ignoreBOM: true}).decode(bytes);
        value = JSON.parse(source);
    } catch {
        return fail('JSON ' + label);
    }
    scanJsonKeys(source, problem => fail(problem === 'depth' ? 'JSON depth' : 'duplicate JSON key'));
    return value;
}
function transportIdentity(files: ReadonlyMap<string, Uint8Array>): {package: string; version: string} {
    checkedPaths(files.keys());
    for (const path of files.keys()) {
        if (metadata.has(path)) continue;
        if (!path.startsWith('plugins/')) fail('mixed or non-manager layout');
        const first = path.slice('plugins/'.length).split('/')[0];
        if (['bepinex', 'plugins', 'gamedata'].includes(first.toLowerCase()) || exact(packIdPattern, first)) fail('embedded owner root');
    }
    for (const path of metadata) if (!files.has(path)) fail('missing ' + path);
    const identity = readContentPackJson(files.get(identityPath), 'package identity');
    runtimeFields(identity, ['format', 'package', 'version', 'dependencies', 'plans', 'ids'], 'content package', [
        'extraDependencyLocks',
        ...packageFormatFields
    ]);
    assertPackageFormatFields(identity, 'content package');
    if (
        identity.format !== 'forge-content-pack' ||
        typeof identity.package !== 'string' ||
        !exact(packIdPattern, identity.package) ||
        typeof identity.version !== 'string' ||
        !exact(contentPackVersionPattern, identity.version) ||
        !Array.isArray(identity.dependencies) ||
        !Array.isArray(identity.plans)
    )
        fail('package identity');
    const names = new Set<string>();
    for (const pin of identity.dependencies) {
        if (typeof pin !== 'string') fail('dependency');
        const match = dependencyNamePattern.exec(pin);
        if (!match || match[0] !== pin || names.has(match[1].toLowerCase())) fail('dependency');
        names.add(match[1].toLowerCase());
    }
    readExtraDependencyLocks(identity.extraDependencyLocks, identity.package, identity.dependencies as string[]);
    checkedManifest(files.get('manifest.json'), identity.package, identity.version, identity.dependencies);
    contentPackZipFilename({pack: identity.package, version: identity.version});
    return {package: identity.package, version: identity.version};
}

export function contentPackZipFilename(pack: Pick<ContentPackOutput, 'pack' | 'version'>): string {
    if (!exact(packIdPattern, pack.pack) || !exact(contentPackVersionPattern, pack.version)) fail('package identity');
    if (forgeRelease.packages.some(base => base.packageName.toLowerCase() === pack.pack.toLowerCase())) fail('reserved base package identity');
    const filename = pack.pack + '-' + pack.version + '.zip';
    if (filename.length > 255) fail('filename length');
    return filename;
}
export function contentPackTransportFiles(pack: Pick<ContentPackOutput, 'pack' | 'version' | 'files'>): Record<string, string | Uint8Array> {
    contentPackZipFilename(pack);
    checkedPaths(Object.keys(pack.files));
    const prefix = 'BepInEx/plugins/' + pack.pack + '/',
        projected: Record<string, string | Uint8Array> = {};
    for (const path of Object.keys(pack.files).sort()) {
        const value = pack.files[path];
        if (metadata.has(path)) projected[path] = value;
        else if (path.startsWith(prefix)) projected[archiveName(path.slice(prefix.length))] = value;
        else fail('foreign owner or non-canonical file');
    }
    const identity = transportIdentity(new Map(Object.entries(projected).map(([path, value]) => [path, bytesOf(value)])));
    if (identity.package !== pack.pack || identity.version !== pack.version) fail('output identity');
    checkedBudget(projected);
    return projected;
}

/** Rundown and single-level archives use the same Thunderstore layout as content packs: the four
 * root metadata files and one plugins/ or GameData/ tree owned by this package. Returns each installed path's
 * archive name; only the manifest is read, every other file is only measured. */
export function rundownPackTransportNames(
    pack: {pack: string; version: string},
    paths: readonly string[],
    read: (path: string) => Uint8Array,
    size: (path: string) => number
): Map<string, string> {
    contentPackZipFilename(pack);
    checkedPaths(paths);
    const prefix = 'BepInEx/plugins/' + pack.pack + '/',
        dataPrefix = 'BepInEx/GameData/' + pack.pack + '/',
        native = paths.some(path => path.startsWith(dataPrefix)),
        names = new Map<string, string>();
    for (const path of [...paths].sort()) {
        if (metadata.has(path)) names.set(path, path);
        else if (native && path.startsWith(dataPrefix)) {
            const entry = 'GameData/' + path.slice(dataPrefix.length);
            if (entry !== mtfoSetupPath && !mtfoRowAt(entry)) fail('unexpected MTFO path ' + path);
            names.set(path, entry);
        } else if (!native && path.startsWith(prefix)) names.set(path, archiveName(path.slice(prefix.length)));
        else fail(path.startsWith('BepInEx/plugins/') ? 'foreign plugin folder ' + path : 'non-package file');
    }
    checkedManifest(names.has('manifest.json') ? read('manifest.json') : undefined, pack.pack, pack.version);
    for (const path of ['manifest.json', 'icon.png', 'README.md']) if (!names.has(path)) fail('missing ' + path);
    checkedPaths(names.values());
    let total = 0;
    if (names.size > storedZipLimits.maxEntries) fail('budget');
    for (const path of names.keys()) {
        const bytes = size(path);
        total += bytes;
        if (bytes > storedZipLimits.maxEntryBytes || total > storedZipLimits.maxTotalBytes) fail('budget');
    }
    return names;
}
/** Reconstruct only keys, never JSON or payload bytes. Reports and source-file pins continue to
 * describe canonical installed paths; callers hash the original input for archive provenance. */
export function readContentPackZip(input: Uint8Array): ReadonlyMap<string, Uint8Array> {
    const files = readStoredZip(input),
        identity = transportIdentity(files),
        prefix = 'BepInEx/plugins/' + identity.package + '/';
    const canonical = new Map<string, Uint8Array>();
    for (const [path, bytes] of files) canonical.set(metadata.has(path) ? path : prefix + path.slice(path.indexOf('/') + 1), bytes);
    checkedPaths(canonical.keys());
    return canonical;
}
