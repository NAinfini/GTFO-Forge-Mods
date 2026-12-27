import {sha256Bytes} from './lib/hash.ts';
import {forgeReleaseProvides} from './forge-release.ts';
import {isRecord} from './json.ts';

// 导出检查（合同 §3.2 I-RESOLVE「检查放在网站导出」，M27c）：包里 `forge/resources/` 下只许 `<哈希>.<扩展名>`，
// 按字节命名的文件（房间、软装、贴图、网格、声音、动作）哈希与内容一致，地图引用的房间与软装文件都在包里，没有谁引用的按字节命名文件不随包。
// 运行资源文档 `<revision>.resource.forge` 核对文件名就是它声明的 revision。声音（`<revision>.ogg`）和动作（`<revision>.glb`，revision 都是字节哈希）由计划的
// 音频字面量与敌人档案按 revision 引用（游戏端在本包和依赖包里按哈希找）：引用了而本包没有、包也没声明作者依赖的算 resource-missing，
// 带了而没人引用的算 resource-unused；其余种类（区域、属性档）按种类被发现，不按哈希引用。

const resourcePath = /\/forge\/resources\/([0-9a-f]{64})\.(resource\.forge|room\.forge|furnishing\.forge|png|fmesh|ogg|glb)$/;
const byteNamed = new Set(['room.forge', 'furnishing.forge', 'png', 'fmesh', 'ogg', 'glb']);
const sha256 = /^[0-9a-f]{64}$/;
/** The map documents that list hash-named files by `rooms[].sha256`, and the extension of the files they name. */
const referenceDocuments: Readonly<Record<string, string>> = {'room-build.forge': '.room.forge', 'room-furnishings.forge': '.furnishing.forge'};

/** The revisions a document needs as files: plan audio/animation literals `{id, revision}` and enemy profile `sounds`/`actions` values. */
function needed(value: unknown, into: Map<string, string>, key = ''): void {
    if (Array.isArray(value)) {
        for (const row of value) needed(row, into);
        return;
    }
    if (!isRecord(value)) return;
    if (typeof value.id === 'string' && /^(audio|animation):/.test(value.id) && typeof value.revision === 'string' && sha256.test(value.revision))
        into.set(value.revision, value.id.startsWith('audio:') ? 'ogg' : 'glb');
    for (const [name, row] of Object.entries(value)) {
        if ((key === 'sounds' || key === 'actions') && typeof row === 'string' && sha256.test(row)) into.set(row, key === 'sounds' ? 'ogg' : 'glb');
        needed(row, into, name);
    }
}

export type PackageResourceProblemCode = 'resource-path' | 'resource-hash' | 'resource-missing' | 'resource-unused';
export interface PackageResourceProblem {
    code: PackageResourceProblemCode;
    path: string;
}

const text = (value: string | Uint8Array) => (typeof value === 'string' ? value : new TextDecoder().decode(value));

/** Every problem of the package's hash-named files; empty when the package is consistent. */
export async function packageResourceProblems(files: Readonly<Record<string, string | Uint8Array>>): Promise<PackageResourceProblem[]> {
    const problems: PackageResourceProblem[] = [],
        resources = new Map<string, {path: string; extension: string}>();
    for (const [path, contents] of Object.entries(files)) {
        if (!path.includes('/forge/resources/')) continue;
        const match = resourcePath.exec(path);
        if (!match) {
            problems.push({code: 'resource-path', path});
            continue;
        }
        const [, hash, extension] = match as unknown as [string, string, string];
        resources.set(hash, {path, extension});
        if (byteNamed.has(extension)) {
            const bytes = typeof contents === 'string' ? new TextEncoder().encode(contents) : contents;
            if ((await sha256Bytes(bytes)) !== hash) problems.push({code: 'resource-hash', path});
            continue;
        }
        let revision: unknown;
        try {
            const document: unknown = JSON.parse(text(contents));
            revision = isRecord(document) && isRecord(document.reference) ? document.reference.revision : undefined;
        } catch {
            revision = undefined;
        }
        if (revision !== hash) problems.push({code: 'resource-hash', path});
    }
    const referenced = new Set<string>(),
        required = new Map<string, {plugin: string; extension: string}>();
    let authorDependencies = false;
    for (const [path, contents] of Object.entries(files)) {
        if (!/\.(forge|json)$/.test(path)) continue;
        const value = text(contents);
        const plugin = /^(.*\/plugins\/[^/]+)\//.exec(path)?.[1] ?? '';
        // The package's one manifest sits at its root and covers every plugin folder it ships.
        if (path === 'manifest.json') {
            let dependencies: unknown;
            try {
                dependencies = JSON.parse(value).dependencies;
            } catch {
                dependencies = undefined;
            }
            // 平台与 Forge 基础包（每个内容包都依赖）不带作者的声音和动作，只有作者自己声明的依赖包能补上缺的文件。
            authorDependencies =
                Array.isArray(dependencies) && dependencies.some(row => typeof row === 'string' && !row.startsWith('NAinfini-') && !forgeReleaseProvides(row));
        }
        if (path.includes('/forge/') && !path.includes('/forge/resources/')) {
            const needs = new Map<string, string>();
            try {
                needed(JSON.parse(value), needs);
            } catch {
                /* a document that does not parse is the reader's refusal, not a reference */
            }
            for (const [hash, extension] of needs) required.set(hash, {plugin, extension});
        }
        // One pass over each document's 64-hex tokens; a file does not reference itself.
        const own = resourcePath.exec(path)?.[1];
        for (const [hash] of value.matchAll(/[0-9a-f]{64}/g)) if (hash !== own) referenced.add(hash);
        const name = path.slice(path.lastIndexOf('/') + 1),
            extension = referenceDocuments[name];
        if (!extension || !path.endsWith('/forge/' + name)) continue;
        const folder = path.slice(0, -name.length - 1);
        const rooms: unknown = JSON.parse(value).rooms;
        for (const row of Array.isArray(rooms) ? rooms : [])
            if (isRecord(row) && typeof row.sha256 === 'string' && !Object.hasOwn(files, folder + '/resources/' + row.sha256 + extension))
                problems.push({code: 'resource-missing', path: folder + '/resources/' + row.sha256 + extension});
    }
    for (const [hash, {path, extension}] of resources) if (byteNamed.has(extension) && !referenced.has(hash)) problems.push({code: 'resource-unused', path});
    for (const [hash, {plugin, extension}] of required)
        if (!resources.has(hash) && !authorDependencies) problems.push({code: 'resource-missing', path: plugin + '/forge/resources/' + hash + '.' + extension});
    return problems.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.code < b.code ? -1 : a.code > b.code ? 1 : 0));
}

/** Export refuses a package whose hash-named files do not match what it ships and references. */
export async function assertPackageResources(files: Readonly<Record<string, string | Uint8Array>>): Promise<void> {
    const problem = (await packageResourceProblems(files))[0];
    if (problem) throw Error(problem.code + ': ' + problem.path);
}
