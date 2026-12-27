import {sha256Bytes} from '../../forge/lib/hash.ts';
import type {ExtraDependencyLock} from '../../forge/extra-dependency-locks.ts';
import {buildPackageDocuments, type PackageDocumentContext} from '../../forge/package-documents.ts';
import {t as authoringText, readyLanguage, t as translate} from '../../shared/i18n/i18n.ts';
import {mapPluginFolder} from '../../forge/map/map-plugin-folder.ts';
import {PackedZipFiles} from '../../forge/lib/zip-codec.ts';
import {forgeEngineDependency, forgeEnginePluginGuid, nativeExportBaseDependencies} from '../../forge/forge-release.ts';
export {forgeEngineDependency};
import {resolveForgeBasePackages} from '../../forge/base-packages.ts';
import {resolveExportDependencies} from '../../forge/map/package-dependencies.ts';
import {dependencyNamePattern, thunderstoreManifestProblem, thunderstoreManifestText, type ThunderstoreField} from '../../forge/content-identity.ts';
import {readRuntimeProjectManifest, type RuntimeAuthorReference} from '../../forge/map/map-balance-report.ts';
import {
    readWeaponFileSets,
    mergeNativeTables,
    placeGearPartTransforms,
    gearPartAttachmentKinds,
    weaponPropertyProfilePackageFiles,
    type WeaponFileSet
} from './weapon-package-files.ts';
import {equipmentProjectSchema, validateState, type EquipmentProject, type WorkshopCatalog} from '../../forge/equipment/workshop-data.ts';
import {buildRundownPack, equipmentNativeIdentity, finalizeRundownInstall, type RundownPackResult, type RundownOwnedContent} from '../../forge/rundown-pack.ts';
import type {NativeDataFile, NativeGameData, NativeOwnedBlock} from '../../forge/map/map-native-types.ts';
import {cloneForgeSnapshot, isRecord, errorMessage, jsonFileText} from '../../forge/json.ts';
import {assertNoCallerContentIdentity, packIconSize, type CompiledContentFiles} from '../../forge/content-pack.ts';
import {storedZipLimits} from '../../forge/lib/zip-codec.ts';
import {rundownPackTransportNames} from '../../forge/content-pack-transport.ts';
import {assertPackageResources} from '../../forge/package-resource-check.ts';

// The Rundown writer owns native table fragments while building the final per-package content.
// Standalone equipment uses weapon-content-pack.ts; this writer must never publish a complete vanilla table.

/** The installed package folder: r2modman installs a non-standard package-root folder straight into
 *  BepInEx/plugins/<Team-Pkg>/, so every authored file — the native DataBlock tables, the Forge
 *  plans and documents — ships inside that one folder. Nothing a package writes may
 *  land at the package root: an entry outside BepInEx/ is not deployed into a profile, so neither the
 *  game nor the player could ever reach it. */
export const packagePluginFolder = mapPluginFolder;
/** 装备池策略文件：Rundown 显式选择替换原版装备时随包发出，游戏侧从包的插件目录读它。
 *  它与其他随包配置同处插件目录，所以安装后仍然在包里，路径与包身份一起构成它的读取位置。 */
export const packageLoadoutPolicyPath = packagePluginFolder + '/forge/loadout.forge';
const packageReportPath = packagePluginFolder + '/export-report.forge';
const packageProjectManifestPath = packagePluginFolder + '/forge-project.forge';

export interface EquipmentPackageIssue {
    id: string;
    index: number;
    blockId: number;
    name: string;
    messages: string[];
}
const equipmentPackageIssue = (state: EquipmentProject, index: number, messages: string[]): EquipmentPackageIssue => ({
    id: 'equipment:' + index + ':' + state.blockId,
    index,
    blockId: state.blockId,
    name: state.name,
    messages
});
export class EquipmentPackageValidationError extends Error {
    constructor(readonly issues: readonly EquipmentPackageIssue[]) {
        super(issues.map(row => row.name + ': ' + row.messages.join('\n')).join('\n'));
        this.name = 'EquipmentPackageValidationError';
    }
}

/** Check-step input: run the same equipment generators and native merge as the writer, retaining
 * each original equipment row for navigation. No package, number allocation or archive is produced. */
export function equipmentPackageIssues(catalog: WorkshopCatalog | null, states: readonly EquipmentProject[]): EquipmentPackageIssue[] {
    // Item and gear works share one number space inside the package, so a number may appear only once.
    const numbers = new Map<number, number>();
    for (const state of states) numbers.set(state.blockId, (numbers.get(state.blockId) ?? 0) + 1);
    return states.flatMap((state, index) => {
        let messages: string[] = [];
        try {
            const project = equipmentNativeIdentity(state);
            if (numbers.get(state.blockId) !== 1)
                throw Error(authoringText('authoringMessages.weaponPackageFiles.weapon_id_is_duplicated_change_6baac7', {value1: state.blockId}));
            if (!catalog) throw Error(authoringText('authoringMessages.weaponPackageFiles.the_weapon_catalog_is_missing_fee0ea'));
            const parsed = equipmentProjectSchema.safeParse(state);
            if (!parsed.success) throw Error(authoringText('authoringMessages.englisherrors.packageInvalid'));
            const validation = validateState(catalog, parsed.data);
            if (!validation.valid) messages = validation.errors;
            else {
                const sets = readWeaponFileSets(catalog, [parsed.data]);
                const {tables} = mergeNativeTables(catalog, {}, sets);
                placeGearPartTransforms({}, packagePluginFolder, sets);
                if (!tables[project.type]?.Blocks.some(row => row.persistentID === project.id))
                    throw Error(authoringText('authoringMessages.englisherrors.packageInvalid'));
            }
        } catch (error) {
            messages = [errorMessage(error)];
        }
        return messages.length ? [equipmentPackageIssue(state, index, messages)] : [];
    });
}

export interface GamePackageSource {
    mtfoProgression?: boolean;
    /** Files a package-type generator produced, keyed relative to the package root
     *  (BepInEx/plugins/...). Never the package's own manifest or documents. */
    files: Record<string, string>;
    /** The Rundown export's native ownership: every package this writer builds is a Rundown package.
     *  Standalone equipment exports through `weapon-content-pack.ts`. */
    rundown:
        | true
        | 'mtfo'
        | {
              generationProjects?: readonly import('../../forge/map/map-types.ts').MapProject[];
              menuSlot?: number;
              menuMode?: import('../../forge/map/map-document.ts').MapPackageSettings['menuMode'];
              ownedDataBlocks: readonly NativeOwnedBlock[];
              vanilla: NativeGameData;
              /** The map's changed native tables (exportNativeRundown, after waves): read, never copied or written. */
              tables: Readonly<Record<string, NativeDataFile>>;
              defaultTextLanguage?: import('../../forge/text-resource.ts').TextLanguage;
              playerOverrides?: Record<string, number | boolean>;
              contentIds?: import('../../forge/map/map-document.ts').MapRundown['contentIds'];
          };
    /** The Workshop projects this package ships, in selection order. Empty when none. */
    weapons: readonly WeaponFileSet[];
    /** The complete vanilla weapon tables a fragment merge needs (catalog.exportBlocks). Required
     *  exactly when `weapons` is non-empty; a package shipping no weapon never reaches the merge. */
    weaponCatalog?: WorkshopCatalog;
    /** Mount kinds that shipped content other than plans is read by: an author enemy variant's appearance
     *  document is read by ForgeEngine's enemy part for its `enemy-type`, and a map's custom audio and placement/field documents by its map part for its
     *  `level`, so that kind's owner is a dependency even when no plan mounts there. */
    contentAttachmentKinds?: readonly string[];
    /** Extra install-manifest dependencies already resolved to exact `Author-Package-x.y.z` strings
     *  (a map package's content dependency, for example). */
    extraDependencies?: readonly string[];
    /** Explicit author additions; automatic content dependencies remain in the ordinary closure. */
    extraDependencyLocks?: readonly ExtraDependencyLock[];
}
export interface GamePackageRequest {
    manifest: {name: string; author: string; version: string; description: string; websiteUrl: string};
    source: GamePackageSource;
    /** The compiled plan set every consumer of this export produced (site/map-forge-plans.ts). */
    plans: CompiledContentFiles;
    /** Compiler-owned local weapon entries. Their native rows have one owner: content discovery. */
    ownedContent?: readonly RundownOwnedContent[];
    documents: PackageDocumentContext;
    /** Level/object authoring references; empty for a package that ships no level. */
    objectReferences: RuntimeAuthorReference[];
    /** Files a package type can only write after the package's own per-file digests exist: a loadout
     *  policy declares the digests of the files it pins, so it is written once those are known. The
     *  callback receives the already-hashed package sources and an immutable snapshot of this package's assembled
     *  files (neither includes callback outputs or dependency-owned files)
     *  and returns further package-root files, which are registered in `sources[]` exactly like the
     *  files above. It may be async — the digests it declares are computed with the one async
     *  SHA-256. A package that declares no such file passes nothing. */
    projectFilesFromSources?: (
        sources: readonly {path: string; sha256: string; kind: PackageSourceKind}[],
        numberFor: RundownPackResult['numberFor'] | undefined,
        assembledFiles: Pick<PackedZipFiles, 'paths' | 'text'>
    ) => Record<string, string> | Promise<Record<string, string>>;
    /** Any further package-root file a package type owns (a map package's terminal guide, for
     *  example). Written before the manifest and documents, so a package type can never overwrite
     *  those through this hole. */
    extraFiles?: Record<string, string | Uint8Array>;
    /** The level set's own persisted project, when this package ships one: its authoring hash is what
     *  `forge-project.forge.experiment` records. Without one the package's own name is the identity. */
    authoringSha256?: string | null;
    report: Record<string, unknown>;
    icon: Uint8Array;
    readme?: string | null;
    language?: string;
}
export interface GamePackageResult {
    /** Every packaged file, compressed; README.md, icon.png and the report included. */ files: PackedZipFiles;
    report: Record<string, unknown> & {
        package: {name: string; version: string; progressionKey: string; dependencies: string[]};
        zip: {sha256: string; bytes: number; files: {path: string; bytes: number; sha256: string}[]};
    };
    archive: Uint8Array<ArrayBuffer>;
    /** Each shipped equipment work with its final package number; review reads the works from here, the package carries no copy. */
    equipment: {id: number; state: EquipmentProject}[];
    /** A Rundown export's stable-id ledger, written back into the work document (`MapRundown.contentIds`). */
    contentIds?: Record<string, import('../../forge/map/map-document.ts').MapContentId>;
}

// `forge-project.forge.sources[].kind` 说一份声明出来的文件是什么。网站只写这两个 kind，
// 与 site/map-balance-report.ts 一致：DataBlock / ModConfig。包里不带 MTFO 数据表，原生块都在
// `forge/rundown.forge` 里，它是唯一的 DataBlock 来源；其余声明出来的文件都是模组侧读的配置。
type PackageSourceKind = 'DataBlock' | 'ModConfig';
/** `path` 是包内相对路径（不带 `BepInEx/` 前缀），与写进 `sources[]` 的 path 同一拼写。 */
function packageSourceKind(path: string): PackageSourceKind {
    return path.endsWith('/forge/rundown.forge') ? 'DataBlock' : 'ModConfig';
}

/** Assembles the deliverable: merges the weapon fragments into the native tables, places the weapon
 *  configs, settles the exact dependency list once, writes the package documents and the authoring
 *  project manifest, records every packed file's bytes and SHA-256, and archives exactly those bytes.
 *  Every failure happens before an archive exists, so a rejected export never leaves a partial
 *  package behind. */
export async function writeGamePackage(value: GamePackageRequest): Promise<GamePackageResult> {
    const {rundown} = value.source;
    if (typeof rundown !== 'object') throw Error('Rundown export is missing its native ownership');
    // Preserve opaque compiler provenance while snapshotting every caller-owned field before await.
    const {plans, projectFilesFromSources, ...plain} = value;
    // The map's native tables stay out of the snapshot: they share their rows with the vanilla data and nothing here writes them.
    const nativeOnly = rundown.menuMode === 'mtfo';
    const mapTables = rundown.tables;
    const request: GamePackageRequest = {
        ...cloneForgeSnapshot({...plain, source: {...plain.source, rundown: {...rundown, tables: {}}}}),
        plans: cloneForgeSnapshot(plans),
        projectFilesFromSources
    };
    const {manifest: metadata, source, documents} = request;
    assertThunderstoreManifest(metadata, []);
    for (const files of [source.files, request.plans.files, request.extraFiles ?? {}]) assertNoCallerContentIdentity(files);
    if (request.readme !== undefined && request.readme !== null && (typeof request.readme !== 'string' || !request.readme.trim()))
        throw Error(authoringText('authoringMessages.packageWriter.the_readme_cannot_be_empty_ad8898', {}));
    const iconSize = packIconSize(request.icon);
    if (!iconSize) throw Error(authoringText('authoringMessages.packageWriter.a_png_icon_is_missing_021b43', {}));
    if (iconSize.width !== 256 || iconSize.height !== 256) throw Error(authoringText('authoringMessages.packageWriter.the_icon_must_be_pixels_9179a8', {}));
    const language = request.language ?? 'zh';
    // 随包说明在生成任何句子之前必须已在内存里：目录不认识的语言退回目录默认值，不把原始键名漏进包里。
    await readyLanguage(language);
    if (!source.weapons.length && !Object.keys(source.files).length && !Object.keys(mapTables).length)
        throw Error(authoringText('authoringMessages.packageWriter.this_package_has_no_exportable_8fbfa5', {}));

    // 武器片段并进原生表：地图包用它补装备表。
    const equipmentIssues = equipmentPackageIssues(
        source.weaponCatalog ?? null,
        source.weapons.map(set => set.state)
    );
    if (equipmentIssues.length) throw new EquipmentPackageValidationError(equipmentIssues);
    const merged = mergeNativeTables(source.weaponCatalog ?? null, mapTables, source.weapons);
    const textFiles: Record<string, string> = {...source.files},
        binaryExtraFiles: Record<string, Uint8Array> = {};
    // 部件姿态落在包的插件目录：地图包携带的武器也走这一条落点，不因为武器的来源不同而少写文件。
    const contentWeaponIds = new Set((request.ownedContent ?? []).map(row => row.authoringId));
    placeGearPartTransforms(
        textFiles,
        packagePluginFolder,
        source.weapons.filter(set => !contentWeaponIds.has(set.state.blockId))
    );
    // 武器属性档案与单件武器内容包写的是同一个资源文件（同一 id/revision）；Rundown 换插件目录时只换前缀。
    Object.assign(
        textFiles,
        await weaponPropertyProfilePackageFiles(
            packagePluginFolder,
            source.weapons.map(set => set.state)
        )
    );
    // Plans ship exactly as their consumer compiled them; the writer never recompiles them. Sounds ride along as their `.ogg` bytes.
    for (const [path, contents] of Object.entries(request.plans.files)) {
        if (typeof contents === 'string') textFiles[path] = contents;
        else binaryExtraFiles[path] = contents;
    }
    for (const [path, contents] of Object.entries(request.extraFiles ?? {})) {
        // 包根只属于 Thunderstore 的四个文件（manifest、图标、README、CHANGELOG），由写包器自己写。
        if (!path.startsWith('BepInEx/') || path === packageReportPath)
            throw Error(authoringText('authoringMessages.packageWriter.a_reserved_package_file_cannot_94479a', {}) + path);
        if (typeof contents === 'string') textFiles[path] = contents;
        else binaryExtraFiles[path] = contents;
    }

    // 依赖先结算：随包说明里要写的依赖版本清单和 forge-project.forge 的 requiredPlugins 都来自它，
    // 先写文档再解析依赖会写出一份没有版本清单的说明。
    const dependencies = await resolvePackageDependencies(source, request.plans);
    const owned = rundown;
    const converted = await buildRundownPack({
        name: metadata.name,
        team: metadata.author,
        menuSlot: owned.menuSlot,
        menuMode: owned.menuMode,
        version: metadata.version,
        title: documents.rundownName ?? metadata.name,
        dependencies: dependencies.dependencies,
        extraDependencyLocks: source.extraDependencyLocks,
        files: textFiles,
        tables: merged.tables,
        mapTables,
        ownedDataBlocks: owned.ownedDataBlocks,
        generationProjects: owned.generationProjects,
        vanilla: owned.vanilla,
        weaponCatalog: source.weaponCatalog,
        defaultTextLanguage: owned.defaultTextLanguage,
        playerOverrides: owned.playerOverrides,
        contentIds: owned.contentIds,
        compiled: request.plans,
        ownedContent: request.ownedContent,
        equipment: source.weapons.map(set => set.state)
    });
    const files: Record<string, string | Uint8Array> = {...converted.files};
    // PNGs keep their exact bytes and follow the same owner-folder move as the compiled documents.
    for (const [path, bytes] of Object.entries(binaryExtraFiles)) {
        const finalPath = path.startsWith(packagePluginFolder + '/') ? converted.folder + path.slice(packagePluginFolder.length) : path;
        if (Object.hasOwn(files, finalPath)) throw Error(translate('customImage.exportConflict'), {cause: Error(finalPath)});
        files[finalPath] = bytes;
    }
    await assertPackageResources(files);
    const finalProjectManifestPath = converted.folder + '/forge-project.forge';
    const finalReportPath = converted.folder + '/export-report.forge';

    const author = metadata.author;
    assertThunderstoreManifest(metadata, dependencies.dependencies);
    files['manifest.json'] = thunderstoreManifestText({...metadata, dependencies: dependencies.dependencies});
    const nativeEquipmentIds = new Map<string, Set<number>>();
    const deliveredWeapons = merged.weapons.map((row, index) => {
        const state = source.weapons[index].state,
            project = equipmentNativeIdentity(state, converted.numberFor);
        if (!nativeEquipmentIds.has(project.type))
            nativeEquipmentIds.set(project.type, new Set(merged.tables[project.type]?.Blocks.map(block => block.persistentID)));
        if (!nativeEquipmentIds.get(project.type)!.has(state.blockId))
            throw new EquipmentPackageValidationError([equipmentPackageIssue(state, index, [authoringText('authoringMessages.englisherrors.packageInvalid')])]);
        return {row: {...row, id: project.id}, state};
    });
    const report = {
        ...structuredClone(request.report),
        weapons: deliveredWeapons.map(({row}) => row),
        package: {
            name: metadata.name,
            version: metadata.version,
            progressionKey: nativeOnly ? author + '-' + metadata.name : metadata.name,
            dependencies: dependencies.dependencies
        }
    };
    const nativeReport = report as Record<string, unknown>;
    nativeReport.targetRundownId = converted.rundownNumber;
    if (converted.generationChecks.length) {
        nativeReport.generationChecks = [...(Array.isArray(nativeReport.generationChecks) ? nativeReport.generationChecks : []), ...converted.generationChecks];
        nativeReport.warnings = [
            ...(Array.isArray(nativeReport.warnings) ? nativeReport.warnings : []),
            ...converted.generationChecks.map(check => check.issue.message)
        ];
    }
    if (Array.isArray(nativeReport.levels))
        for (const level of nativeReport.levels) {
            if (!isRecord(level)) continue;
            if (typeof level.levelLayout === 'number') level.levelLayout = converted.numberFor('LevelLayout', level.levelLayout);
            const authored = level.authored;
            if (!isRecord(authored)) continue;
            if (isRecord(authored.layouts))
                for (const layout of Object.values(authored.layouts))
                    if (isRecord(layout) && typeof layout.id === 'number') layout.id = converted.numberFor('LevelLayout', layout.id);
            if (isRecord(authored.zones))
                for (const zone of Object.values(authored.zones))
                    if (isRecord(zone) && typeof zone.layoutId === 'number') zone.layoutId = converted.numberFor('LevelLayout', zone.layoutId);
        }
    const packed = new PackedZipFiles(sha256Bytes);
    for (const path of Object.keys(files)) {
        await packed.set(path, files[path]);
        delete files[path];
    }
    if (!nativeOnly) {
        const sources = [];
        for (const path of packed.paths()) {
            if (!path.startsWith('BepInEx/') || path === finalReportPath) continue;
            const relative = path.slice('BepInEx/'.length);
            sources.push({path: relative, sha256: packed.info(path).sha256, kind: packageSourceKind(relative)});
        }
        if (request.projectFilesFromSources) {
            // 这些文件声明的正是上面那份逐文件摘要，所以它们只能在摘要算完之后落盘：先写再算会得到一份
            // 指向旧字节的策略。它们自身不进自己的摘要列表（一份文件写不下自己的 sha256），但与其他
            // 随包文件一样登记进 sources[]，消费方拿到的清单仍然完整。
            const derived = structuredClone(
                await request.projectFilesFromSources(Object.freeze(sources.map(row => Object.freeze({...row}))), converted.numberFor, packed)
            );
            assertNoCallerContentIdentity(derived);
            for (const [path, contents] of Object.entries(derived)) {
                if (!path.startsWith('BepInEx/') || path === finalReportPath || path === finalProjectManifestPath)
                    throw Error(authoringText('authoringMessages.packageWriter.a_generated_file_cannot_overwrite_099004', {}) + path);
                const finalPath = path.startsWith(packagePluginFolder + '/') ? converted.folder + path.slice(packagePluginFolder.length) : path;
                if (finalPath === finalReportPath || finalPath === finalProjectManifestPath)
                    throw Error(authoringText('authoringMessages.packageWriter.a_generated_file_cannot_overwrite_099004', {}) + finalPath);
                const taken = packed.paths().find(existing => existing.toLowerCase() === finalPath.toLowerCase());
                if (taken !== undefined && taken !== finalPath)
                    throw Error(
                        authoringText('authoringMessages.packageWriter.generated_file_differs_from_existing_1dfe76', {value1: finalPath, value2: taken})
                    );
                if (taken !== undefined && (await sha256Bytes(new TextEncoder().encode(contents))) !== packed.info(finalPath).sha256)
                    throw Error(authoringText('authoringMessages.packageWriter.a_generated_file_cannot_overwrite_7782aa', {}) + finalPath);
                const {sha256} = await packed.set(finalPath, contents);
                if (!finalPath.startsWith('BepInEx/')) continue;
                const relative = finalPath.slice('BepInEx/'.length);
                sources.push({path: relative, sha256, kind: packageSourceKind(relative)});
            }
        }
        sources.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
        const objectReferences = request.objectReferences.map(row =>
            row.kind === 'zone' ? {...row, locator: {...row.locator, layoutId: converted.numberFor('LevelLayout', row.locator.layoutId)}} : row
        );
        const projectManifest = {
            format: 'gtfo-forge-project',
            projectId: metadata.name,
            experiment: {
                packageVersion: metadata.version,
                authoringSha256: request.authoringSha256 ?? (await sha256Bytes(new TextEncoder().encode(metadata.name))),
                dependencies: dependencies.dependencies.join(',')
            },
            requiredPlugins: dependencies.requiredPlugins,
            sources,
            objectReferences
        };
        const projectManifestText = jsonFileText(projectManifest);
        readRuntimeProjectManifest(projectManifestText);
        await packed.set(finalProjectManifestPath, projectManifestText);
    }

    const built = buildPackageDocuments({
        ...documents,
        profile: nativeOnly ? 'mtfo' : documents.profile,
        weapons: report.weapons,
        dependencies: dependencies.dependencies,
        basePackages: dependencies.requiredPlugins.map(plugin => plugin.guid.replace(/^NAinfini\./, '')),
        language
    });
    // 包根只有 Thunderstore 认的文件：作品介绍（作者改写的或生成的）在前，安装说明并在同一份 README.md 后面。
    const install = nativeOnly
        ? built.install
        : finalizeRundownInstall(built.install, documents.rundownName ?? metadata.name, language, owned.menuMode === 'single');
    await packed.set(
        'README.md',
        (request.readme ?? built.readme).trimEnd() +
            '\n\n' +
            translate('workshop.pack.readmeIdentity', {author, name: metadata.name, version: metadata.version}, language) +
            '\n' +
            metadata.description +
            '\n\n' +
            install
    );
    // 与内容包同一份商店更新日志模板，作者上架前自己改写。
    await packed.set('CHANGELOG.md', `## ${metadata.version}\n\n- ${translate('contentPack.changelog.first', {}, language)}\n`);
    await packed.set('icon.png', request.icon);
    const zipFiles = packed
        .paths()
        .filter(path => path !== finalReportPath)
        .map(path => ({path, ...packed.info(path)}));
    if (!nativeOnly) await packed.set(finalReportPath, jsonFileText({...report, zip: {files: zipFiles}}));
    // 归档只从这里造一次：作者保存的字节、清单里逐条核对的字节和摘要里的 sha256 描述的是同一份。
    const names = rundownPackTransportNames(
        {pack: converted.folder.slice('BepInEx/plugins/'.length), version: metadata.version},
        packed.paths(),
        path => packed.bytes(path),
        path => packed.info(path).bytes
    );
    const archive = await packed.archive(path => names.get(path) ?? path);
    if (archive.byteLength > storedZipLimits.maxArchiveBytes) throw Error('content-pack-transport: budget');
    const zip = {sha256: await sha256Bytes(archive), bytes: archive.length, files: zipFiles};
    return {
        files: packed,
        report: {...report, zip},
        archive,
        equipment: deliveredWeapons.map(({row, state}) => ({id: row.id, state: structuredClone(state)})),
        contentIds: converted.contentIds
    };
}
/** Thunderstore 的 manifest 规则（content-identity.ts 的唯一实现），用写包器既有的文案报错。 */
function assertThunderstoreManifest(metadata: GamePackageRequest['manifest'], dependencies: readonly string[]): void {
    const problem = thunderstoreManifestProblem({
        team: metadata.author,
        name: metadata.name,
        version: metadata.version,
        description: metadata.description,
        websiteUrl: metadata.websiteUrl,
        dependencies
    });
    if (problem === null) return;
    const keys: Record<ThunderstoreField, string> = {
        team: 'workshop.pack.identityNotSaved',
        name: 'authoringMessages.packageWriter.package_names_must_use_english_8f383d',
        version: 'authoringMessages.packageWriter.use_a_three_part_version_36ce18',
        description: 'authoringMessages.packageWriter.the_package_description_must_be_fea663',
        websiteUrl: 'authoringMessages.packageWriter.the_homepage_link_must_use_9aa75d',
        dependencies: 'authoringMessages.packageWriter.invalid_or_duplicate_dependency_4fc128'
    };
    throw Error(authoringText(keys[problem], {}) + (problem === 'dependencies' ? dependencies.join(', ') : ''));
}

/** The one install-manifest closure: the site's verified baseline, every dependency the compiled
 *  plans name, the Forge Engine exactly when plans ship, and every base package the plans'
 *  providers and mount kinds belong to. A version that disagrees with one already resolved blocks
 *  the export instead of picking a winner, and an unknown provider or mount kind blocks it instead
 *  of shipping a plan that cannot load. */
export async function resolvePackageDependencies(
    source: GamePackageSource,
    plans: GamePackageRequest['plans']
): Promise<{dependencies: string[]; requiredPlugins: {guid: string; version: string}[]}> {
    const extra = source.extraDependencies ?? [];
    for (const dependency of extra)
        if (typeof dependency !== 'string' || dependencyNamePattern.exec(dependency)?.[0] !== dependency)
            throw Error(authoringText('authoringMessages.packageWriter.invalid_dependency_a08fe5', {}) + dependency);
    const nativeOnly = source.rundown === 'mtfo' || (typeof source.rundown === 'object' && source.rundown.menuMode === 'mtfo');
    const baseline = nativeExportBaseDependencies(nativeOnly && source.mtfoProgression);
    const requiredResolution = resolveExportDependencies([...baseline, ...extra], []);
    if (requiredResolution.errors.length) throw Error(requiredResolution.errors.join(' | '));
    const dependencies = [...requiredResolution.dependencies];
    const dependencyNames = new Map<string, string>();
    // 站点基础清单与调用方给定的依赖先按同一套严格形态登记，后面武器依赖与计划依赖逐条比对。
    for (const dependency of dependencies) {
        const match = dependencyNamePattern.exec(dependency);
        if (!match || match[0] !== dependency || dependencyNames.has(match[1]))
            throw Error(authoringText('authoringMessages.packageWriter.invalid_or_duplicate_dependency_4fc128', {}) + dependency);
        dependencyNames.set(match[1], dependency);
    }
    const add = (dependency: string, source_label: string) => {
        const match = dependencyNamePattern.exec(dependency);
        if (typeof dependency !== 'string' || !match || match[0] !== dependency)
            throw Error(
                authoringText('authoringMessages.packageWriter.invalid_or_duplicate_dependency_from_91a1fa', {value1: dependency, value2: source_label})
            );
        const existing = dependencyNames.get(match[1]);
        if (existing && existing !== dependency)
            throw Error(
                authoringText('authoringMessages.packageWriter.conflicting_versions_of_the_package_aa27a5', {
                    value1: source_label,
                    value2: match[1],
                    value3: existing,
                    value4: dependency
                })
            );
        if (existing) return;
        dependencyNames.set(match[1], dependency);
        dependencies.push(dependency);
    };
    for (const dependency of plans.dependencies) add(dependency, authoringText('authoringMessages.packageWriter.behavior_plan_dc5d2e', {}));

    if (nativeOnly) {
        if (
            source.weapons.length ||
            source.contentAttachmentKinds?.length ||
            plans.attachmentKinds.length ||
            plans.providerIds.length ||
            Object.keys(plans.files).length
        )
            throw Error(translate('mapExport.mtfoExtension'));
        return {dependencies, requiredPlugins: []};
    }
    // Forge packages carry plans or documents mounted on
    // `level`, `map-object`, `enemy-type`, `gear-block`, ...), so ForgeEngine is always declared: the player,
    // map, enemy and weapon parts, and the provider ids and mount kinds they own, are all in it. Other released packages are added only for
    // the provider ids the plans pin and the mount kinds they name. Never guessed from behavior/node names.
    const attachmentKinds = new Set([...plans.attachmentKinds, ...gearPartAttachmentKinds(source.weapons), ...(source.contentAttachmentKinds ?? [])]);
    const basePackages = [...resolveForgeBasePackages(plans.providerIds, attachmentKinds).values()];
    const requiredPlugins: {guid: string; version: string}[] = [];
    const runtimeId = forgeEngineDependency.replace(/-\d+\.\d+\.\d+$/, '');
    if (dependencyNames.has(runtimeId) && dependencyNames.get(runtimeId) !== forgeEngineDependency)
        throw Error(authoringText('authoringMessages.packageWriter.the_forgeengine_version_does_not_bdfafa', {}));
    if (!dependencyNames.has(runtimeId)) {
        dependencies.push(forgeEngineDependency);
        dependencyNames.set(runtimeId, forgeEngineDependency);
    }
    requiredPlugins.push({guid: forgeEnginePluginGuid, version: forgeEngineDependency.slice(runtimeId.length + 1)});
    for (const base of basePackages) {
        const dependency = `${base.packageName}-${base.version}`;
        if (dependencyNames.has(base.packageName) && dependencyNames.get(base.packageName) !== dependency)
            throw Error(authoringText('authoringMessages.packageWriter.the_version_of_does_not_f8d29d', {value1: base.packageName}));
        if (!dependencyNames.has(base.packageName)) {
            dependencies.push(dependency);
            dependencyNames.set(base.packageName, dependency);
        }
        requiredPlugins.push({guid: base.guid, version: base.version});
    }
    requiredPlugins.sort((a, b) => (a.guid < b.guid ? -1 : a.guid > b.guid ? 1 : 0));
    return {dependencies, requiredPlugins};
}
