// 整份 Rundown 的安装包信息：唯一的存储在 `MapRundown.packageSettings`（Rundown 概况页编辑），导出与社区发布只读。
// 所有读取都走 `rundownPackageInfo`：显示名称就是 Rundown 名字、介绍就是 Rundown 简介，不另存一份；
// 安装包名没改过时跟着 Rundown 名字自动生成。写入只走 `editRundownPackage`，名字或简介改了走 `followRundownText`。
import type {MapRundown, MapPackageSettings} from './map-document.ts';
import {
    contentPackNamePattern,
    dependencyNamePattern,
    exportVersionAllowed,
    nextExportVersion,
    thunderstoreTeamPattern,
    thunderstoreWebsiteValid,
    type StoredPackIdentity
} from '../content-identity.ts';
import {defaultPackageName, shortCode} from './map-package-name.ts';
import {groupExpeditionsByTier} from './map-rundown.ts';
import {trialTeam} from './trial-package.ts';
import type {TextLanguage} from '../text-resource.ts';

const description = (rundown: Pick<MapRundown, 'name' | 'description'>) => (rundown.description?.trim() || rundown.name).slice(0, 250);

/** 导出、发布和概况页读到的安装包信息：每一项都已解析好，不用再回头看文档。 */
interface RundownPackageInfo {
    /** 主菜单模式：`slot` 替换所选那一格；`single` 主菜单只出现这一份并直接进入。 */
    menuMode: NonNullable<MapPackageSettings['menuMode']>;
    /** 主菜单位置 1–8；没选时 undefined。`slot` 模式下没选导出会拦下；`single` 模式下不用，但保留所选。 */
    menuSlot: number | undefined;
    /** 主菜单这一项还缺什么：`slot` 模式下没选位置。 */
    menuMissing: boolean;
    /** 作者（团队名）；没填时为空串（导出会拦下）。 */
    author: string;
    /** 安装包名：作者改过的，或按 Rundown 名字自动生成的。 */
    name: string;
    /** 安装包名是不是自动生成的那一个。 */
    nameIsAuto: boolean;
    /** 显示名称 = Rundown 名字。 */
    displayName: string;
    /** 安装包介绍 = Rundown 简介（没有简介时用名字），最多 250 字。 */
    description: string;
    websiteUrl: string;
    /** 作者改写的说明文档；null 表示导出时按简介和关卡列表自动写。 */
    readme: string | null;
    /** 封面 PNG data URL；null 表示导出时画默认封面。 */
    icon: string | null;
    /** 作者另加的模组依赖（`作者-包名-1.0.0`）。 */
    extraDependencies: readonly string[];
    /** 这次导出要写的版本：作者填的，或上次导出版本的补丁位加一。 */
    version: string;
    /** 这个作品上次成功导出的版本；没导出过为 undefined。 */
    exportedVersion: string | undefined;
    /** 作者、安装包名、版本都合格时的完整身份；否则 null。 */
    identity: StoredPackIdentity | null;
}

export function rundownPackageInfo(rundown: MapRundown): RundownPackageInfo {
    const settings = rundown.packageSettings ?? {},
        stored = settings.identity,
        auto = defaultPackageName(rundown);
    const author = stored?.team ?? '',
        name = stored?.name ?? auto,
        extraDependencies = [...(settings.extraDependencies ?? [])];
    const exportedVersion = stored?.exportedVersion,
        version = stored?.version ?? nextExportVersion(exportedVersion);
    const identity: StoredPackIdentity | null =
        thunderstoreTeamPattern.test(author) && contentPackNamePattern.test(name) && exportVersionAllowed(version, exportedVersion)
            ? {
                  team: author,
                  name,
                  entry: 'rundown',
                  version,
                  displayName: rundown.name,
                  description: description(rundown),
                  extraDependencies,
                  ...(exportedVersion ? {exportedVersion} : {})
              }
            : null;
    const menuMode = settings.menuMode ?? 'slot';
    return {
        menuMode,
        menuSlot: settings.menuSlot,
        menuMissing: menuMode === 'slot' && settings.menuSlot === undefined,
        author,
        name,
        nameIsAuto: name === auto,
        displayName: rundown.name,
        description: description(rundown),
        websiteUrl: settings.websiteUrl ?? '',
        readme: settings.readme ?? null,
        icon: settings.icon ?? null,
        extraDependencies,
        version,
        exportedVersion,
        identity
    };
}

export const isTrialPackage = (identity: Pick<StoredPackIdentity, 'team'>) => identity.team === trialTeam;
const trialContentId = /^(ForgeLocal-Work_[0-9a-f]{8})\//;
/** 这件作品用本机名试装过的那个包（`ForgeLocal-Work_…`），没有就是 undefined。 */
export const trialPackageOf = (rundown: MapRundown): string | undefined =>
    Object.keys(rundown.contentIds ?? {}).flatMap(id => trialContentId.exec(id)?.[1] ?? [])[0];
/** 本地工坊「装进游戏」（试装）用的身份，不要作者填团队名：没填时是 `ForgeLocal-Work_<作品短码>`，填了用正式的那一个。
 *  一件作品的试装包一直是同一个包：用本机名试装过的，号表里留着它的行，以后填了团队名、改了作品名，试装仍用原来的本机名，
 *  游戏档案里不会出现两份抢同一个主菜单位置。版本沿用上次导出的，不算一次导出，也不写回作品。 */
export function trialPackageIdentity(rundown: MapRundown, documentId: string): StoredPackIdentity {
    const info = rundownPackageInfo(rundown),
        before = trialPackageOf(rundown);
    const formal = !before && thunderstoreTeamPattern.test(info.author) && contentPackNamePattern.test(info.name);
    return {
        team: formal ? info.author : trialTeam,
        name: formal ? info.name : (before?.slice(trialTeam.length + 1) ?? 'Work_' + shortCode(documentId)),
        entry: 'rundown',
        version: info.exportedVersion ?? (exportVersionAllowed(info.version, undefined) ? info.version : nextExportVersion(undefined)),
        displayName: info.displayName,
        description: info.description,
        extraDependencies: info.extraDependencies,
        ...(info.exportedVersion ? {exportedVersion: info.exportedVersion} : {})
    };
}

/** 概况页与导出表单能改的几项。`author` 为空串表示清掉团队名（连同改过的包名与版本）。 */
export interface RundownPackageChange {
    menuSlot?: number;
    menuMode?: MapPackageSettings['menuMode'];
    author?: string;
    name?: string;
    version?: string;
    websiteUrl?: string;
    readme?: string | null;
    icon?: string | null;
    extraDependencies?: readonly string[];
}
export type RundownPackageField = keyof RundownPackageChange;

/** 一项不合格时的原因键（`map.rundownPackage.invalid.*`）；合格返回 null。版本要和这个作品上次导出的版本比，所以要传 rundown。 */
export function rundownPackageError(field: RundownPackageField, value: unknown, rundown?: MapRundown): string | null {
    switch (field) {
        case 'author':
            return value === '' || (typeof value === 'string' && thunderstoreTeamPattern.test(value)) ? null : 'author';
        case 'name':
            return typeof value === 'string' && contentPackNamePattern.test(value) ? null : 'name';
        case 'version':
            return typeof value === 'string' && exportVersionAllowed(value, rundown?.packageSettings?.identity?.exportedVersion) ? null : 'version';
        case 'websiteUrl':
            return thunderstoreWebsiteValid(value) ? null : 'websiteUrl';
        case 'extraDependencies':
            return Array.isArray(value) && value.every(pin => typeof pin === 'string' && dependencyNamePattern.exec(pin)?.[0] === pin)
                ? null
                : 'extraDependencies';
        case 'menuSlot':
            return Number.isInteger(value) && Number(value) >= 1 && Number(value) <= 8 ? null : 'menuSlot';
        case 'menuMode':
            return value === 'slot' || value === 'single' || value === 'mtfo' ? null : 'menuMode';
        default:
            return null;
    }
}

/** 在 `setRundownField` 里改安装包信息。名字、身份里的显示名称和介绍总是跟着 Rundown 当前的名字与简介写。 */
export function editRundownPackage(rundown: MapRundown, change: RundownPackageChange): void {
    for (const [field, value] of Object.entries(change) as [RundownPackageField, unknown][]) {
        if (value === undefined || value === null) continue;
        const error = rundownPackageError(field, value, rundown);
        if (error) throw Error('Invalid package ' + error);
    }
    const settings: MapPackageSettings = (rundown.packageSettings ??= {});
    if (change.menuSlot !== undefined) settings.menuSlot = change.menuSlot;
    if (change.menuMode === 'single' || change.menuMode === 'mtfo') settings.menuMode = change.menuMode;
    else if (change.menuMode === 'slot') delete settings.menuMode;
    if (change.websiteUrl !== undefined) {
        if (change.websiteUrl) settings.websiteUrl = change.websiteUrl;
        else delete settings.websiteUrl;
    }
    if (change.readme !== undefined) {
        if (change.readme?.trim()) settings.readme = change.readme;
        else delete settings.readme;
    }
    if (change.icon !== undefined) {
        if (change.icon) settings.icon = change.icon;
        else delete settings.icon;
    }
    if (change.extraDependencies !== undefined) {
        if (change.extraDependencies.length) settings.extraDependencies = [...change.extraDependencies];
        else delete settings.extraDependencies;
    }
    const current = rundownPackageInfo(rundown);
    const author = change.author ?? current.author;
    if (!author) {
        delete settings.identity;
        return;
    }
    settings.identity = {
        team: author,
        name: change.name ?? current.name,
        entry: 'rundown',
        version: change.version ?? current.version,
        displayName: rundown.name,
        description: description(rundown),
        ...(current.exportedVersion ? {exportedVersion: current.exportedVersion} : {})
    };
}

/** 复制出来的 Rundown 是一个新包：只留团队名，包名与版本重新来，站点发的块号也不带走；否则两份装在一起，模组管理器会当成同一个包互相覆盖。 */
export function detachRundownPackage(rundown: MapRundown): void {
    delete rundown.contentIds;
    const team = rundown.packageSettings?.identity?.team;
    delete rundown.packageSettings?.identity;
    if (team) editRundownPackage(rundown, {author: team});
}

/** 导出成功后记下这次的版本：下一次导出默认补丁位加一，且不能再用这个或更低的版本（Thunderstore 不收重复版本）。 */
export function recordRundownPackageExport(rundown: MapRundown, version: string): void {
    const identity = rundown.packageSettings?.identity;
    if (!identity) return;
    identity.exportedVersion = version;
    identity.version = nextExportVersion(version);
}

/** Rundown 名字或简介改了以后（同一次编辑里调用）：身份里的显示名称和介绍跟上；包名还是自动生成的那一个时，按新名字重新生成。 */
export function followRundownText(rundown: MapRundown, previousName: string): void {
    const identity = rundown.packageSettings?.identity;
    if (!identity) return;
    identity.displayName = rundown.name;
    identity.description = description(rundown);
    if (identity.name === defaultPackageName({name: previousName})) identity.name = defaultPackageName(rundown);
}

/** 说明文档的起稿：作者点「改写」时放进编辑框的文字，标题、简介和按层级排好的关卡表。 */
export function rundownReadmeDraft(rundown: MapRundown, levelsHeading: string): string {
    const levels = groupExpeditionsByTier(rundown).flatMap(({entries}) => entries.map(({entry, slot}) => `- ${slot} ${entry.project.name}`));
    return (
        [`# ${rundown.name}`, rundown.description?.trim() ?? '', levels.length ? `## ${levelsHeading}\n\n${levels.join('\n')}` : '']
            .filter(Boolean)
            .join('\n\n') + '\n'
    );
}

/** Rundown 的说明、默认文字语言和故事文字：总览页与 `rundown.setInfo` 共用。说明改了，跟着名字走的包说明一起更新。 */
export function setRundownDescription(rundown: MapRundown, value: string): void {
    rundown.description = value;
    followRundownText(rundown, rundown.name);
}
export function setRundownTextLanguage(rundown: MapRundown, language: TextLanguage | ''): void {
    if (language === '') delete rundown.defaultTextLanguage;
    else rundown.defaultTextLanguage = language;
}
export const rundownStoryFields = ['surfaceDescription', 'textLog', 'externalTitle'] as const;
export function setRundownStory(rundown: MapRundown, field: (typeof rundownStoryFields)[number], value: string): void {
    const row = {...rundown.story};
    if (value.trim()) row[field] = value;
    else delete row[field];
    if (Object.keys(row).length) rundown.story = row;
    else delete rundown.story;
}
