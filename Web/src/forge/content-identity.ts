import {isRecord, jsonFileText} from './json.ts';
// Shared package identity grammar. No authoring, package output, storage or platform dependencies.
// The strict install-manifest dependency shape: Author-Package and a complete three-part version.
// Both the map package and the weapon-only package read and write this shape, and both compare whole
// strings, so the pattern lives in one module instead of being restated per export entry point.
export const dependencyNamePattern = /^([A-Za-z0-9_]+-[A-Za-z0-9_]+)-(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
/** Thunderstore 的团队名与包名：英文字母、数字、下划线。 */
export const contentPackNamePattern = /^[A-Za-z0-9_]{1,128}$/;
/** 条目 id：小写字母、数字、`_`、`-`，首尾是字母或数字，最多 64 个字符。它同时是条目文件名，只用小写
 *  所以在不区分大小写的文件系统上也不会两条撞成一个文件。 */
export const contentEntryIdPattern = /^[a-z0-9](?:[a-z0-9_-]{0,62}[a-z0-9])?$/;
export const contentPackVersionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const packIdPattern = /^[A-Za-z0-9_]{1,128}-[A-Za-z0-9_]{1,128}$/;

// Thunderstore 上传规则（thunderstore-io/Thunderstore 的包格式文档与 PackageVersion 模型）只在这里写一份：
// manifest.json 只有 name、version_number、website_url、description、dependencies 五个键，没有 author（团队由上架账号决定）；
// 包名 [A-Za-z0-9_]、≤128；团队名同字符集且不以 `_` 开头或结尾；version_number 是不带前导零的三段数字、≤16 个字符；
// description ≤250；website_url 为空串或 http/https、≤1024；依赖是 `Team-Name-x.y.z` 精确版本、不依赖自己、
// 同一个包不出现两个版本、≤1000 项。表单、内容包写包器、Rundown 写包器与服务器准入都调用下面的函数。
export const thunderstoreTeamPattern = /^[A-Za-z0-9](?:[A-Za-z0-9_]{0,126}[A-Za-z0-9])?$/;
export const thunderstoreLimits = {description: 250, dependencies: 1000, version: 16, websiteUrl: 1024} as const;
/** 读取方共用：manifest 恰好是这五个键（没有 author），团队名另从包内身份文档的 `package` 读。 */
export const thunderstoreManifestKeys = ['name', 'version_number', 'website_url', 'description', 'dependencies'];
/** 包内 manifest.json 的唯一写法：商店认可的五个键，固定顺序。调用方先用 thunderstoreManifestProblem 校验。 */
export function thunderstoreManifestText(value: Omit<ThunderstoreManifestInput, 'team'>): string {
    const manifest = {
        name: value.name,
        version_number: value.version,
        website_url: value.websiteUrl,
        description: value.description,
        dependencies: [...value.dependencies]
    };
    return jsonFileText(manifest);
}
export type ThunderstoreField = 'team' | 'name' | 'version' | 'description' | 'websiteUrl' | 'dependencies';
export interface ThunderstoreManifestInput {
    team: string;
    name: string;
    version: string;
    description: string;
    websiteUrl: string;
    dependencies: readonly string[];
}
/** 第一个不合 Thunderstore 规则的字段；全部合格时为 null。 */
export function thunderstoreManifestProblem(value: ThunderstoreManifestInput): ThunderstoreField | null {
    const exact = (pattern: RegExp, text: unknown) => typeof text === 'string' && pattern.exec(text)?.[0] === text;
    if (!exact(thunderstoreTeamPattern, value.team)) return 'team';
    if (!exact(contentPackNamePattern, value.name)) return 'name';
    if (!exact(contentPackVersionPattern, value.version) || value.version.length > thunderstoreLimits.version) return 'version';
    if (typeof value.description !== 'string' || value.description.length > thunderstoreLimits.description) return 'description';
    if (!thunderstoreWebsiteValid(value.websiteUrl)) return 'websiteUrl';
    if (!Array.isArray(value.dependencies) || value.dependencies.length > thunderstoreLimits.dependencies) return 'dependencies';
    const own = (value.team + '-' + value.name).toLowerCase(),
        seen = new Set<string>();
    for (const pin of value.dependencies) {
        const match = typeof pin === 'string' ? dependencyNamePattern.exec(pin) : null;
        if (!match || match[0] !== pin) return 'dependencies';
        const packageId = match[1].toLowerCase();
        if (packageId === own || seen.has(packageId)) return 'dependencies';
        seen.add(packageId);
    }
    return null;
}
export function thunderstoreWebsiteValid(value: unknown): boolean {
    if (value === '') return true;
    if (typeof value !== 'string' || value.length > thunderstoreLimits.websiteUrl) return false;
    try {
        const url = new URL(value);
        return ['http:', 'https:'].includes(url.protocol) && !url.username && !url.password;
    } catch {
        return false;
    }
}
const versionParts = (version: string) => version.split('.').map(Number);
/** a 比 b 新时为正数，相等为 0。两边都必须是合格的三段版本。 */
export function compareVersions(a: string, b: string): number {
    const left = versionParts(a),
        right = versionParts(b);
    for (let index = 0; index < 3; index++) if (left[index] !== right[index]) return left[index] - right[index];
    return 0;
}
/** 同一作品下一次导出的默认版本：上次导出过就把补丁位加一，没导出过是 1.0.0。 */
export function nextExportVersion(exported: string | undefined): string {
    if (!exported) return '1.0.0';
    const [major, minor, patch] = versionParts(exported);
    return `${major}.${minor}.${patch + 1}`;
}
/** Thunderstore 不收重复版本：再次导出必须比上次导出的版本新。 */
export function exportVersionAllowed(version: string, exported: string | undefined): boolean {
    return (
        contentPackVersionPattern.exec(version)?.[0] === version &&
        version.length <= thunderstoreLimits.version &&
        (!exported || compareVersions(version, exported) > 0)
    );
}

/** 每个导出包在身份文件顶层（Rundown 的 forge/rundown.forge、内容包的 forge/content/pack.forge）写需要的最低基础包版本。 */
export const packageFormatFields = ['minBasePackageVersion'] as const;
/** 读取方共用：字段可选（社区里已发布的来源包不写），写了就必须是三段版本号。 */
export function assertPackageFormatFields(value: Record<string, unknown>, label: string): void {
    if (
        value.minBasePackageVersion !== undefined &&
        (typeof value.minBasePackageVersion !== 'string' || contentPackVersionPattern.exec(value.minBasePackageVersion)?.[0] !== value.minBasePackageVersion)
    )
        throw Error('Invalid ' + label + ' format version');
}

export interface ContentPackageMetadata {
    displayName?: string;
    description?: string;
    extraDependencies?: readonly string[];
}
/** 按作品保存的包身份。`exportedVersion` 是这个作品上次成功导出的版本，下一次导出必须比它新。 */
export interface StoredPackIdentity {
    team: string;
    name: string;
    entry: string;
    version: string;
    displayName: string;
    description?: string;
    extraDependencies?: readonly string[];
    exportedVersion?: string;
}
export function readStoredPackIdentity(value: unknown): StoredPackIdentity {
    if (
        !isRecord(value) ||
        !['team', 'name', 'entry', 'version', 'displayName'].every(key => typeof value[key] === 'string') ||
        thunderstoreTeamPattern.exec(String(value.team))?.[0] !== value.team ||
        contentPackNamePattern.exec(String(value.name))?.[0] !== value.name ||
        contentEntryIdPattern.exec(String(value.entry))?.[0] !== value.entry ||
        contentPackVersionPattern.exec(String(value.version))?.[0] !== value.version ||
        (value.exportedVersion !== undefined && contentPackVersionPattern.exec(String(value.exportedVersion))?.[0] !== value.exportedVersion)
    )
        throw Error('Invalid saved package identity');
    if (
        (value.description !== undefined && (typeof value.description !== 'string' || value.description.length > 250)) ||
        (value.extraDependencies !== undefined &&
            (!Array.isArray(value.extraDependencies) ||
                value.extraDependencies.some(
                    pin =>
                        typeof pin !== 'string' ||
                        dependencyNamePattern.exec(pin)?.[0] !== pin ||
                        dependencyNamePattern
                            .exec(pin)![1]
                            .split('-')
                            .some(part => part.length > 128)
                )))
    )
        throw Error('Invalid saved package metadata');
    return {
        team: String(value.team),
        name: String(value.name),
        entry: String(value.entry),
        version: String(value.version),
        displayName: String(value.displayName),
        ...(value.description === undefined ? {} : {description: value.description as string}),
        ...(value.extraDependencies === undefined ? {} : {extraDependencies: [...(value.extraDependencies as string[])]}),
        ...(value.exportedVersion === undefined ? {} : {exportedVersion: value.exportedVersion as string})
    };
}
/** Publication metadata is complete; persisted local records can still carry user recovery data. */
export function readPublicationPackIdentity(value: unknown): StoredPackIdentity {
    const identity = readStoredPackIdentity(value);
    if (
        !identity.displayName.trim() ||
        identity.displayName.length > 120 ||
        typeof identity.description !== 'string' ||
        !Array.isArray(identity.extraDependencies)
    )
        throw Error('Invalid publication package identity');
    const own = (identity.team + '-' + identity.name).toLowerCase(),
        seen = new Map<string, string>();
    for (const pin of identity.extraDependencies) {
        const packageId = dependencyNamePattern.exec(pin)![1].toLowerCase();
        if (packageId === own || (seen.has(packageId) && seen.get(packageId) !== pin)) throw Error('Invalid publication dependency');
        seen.set(packageId, pin);
    }
    return identity;
}

export function parseStableContentId(id: string): {pack: string; entry: string} | null {
    const slash = id.indexOf('/');
    if (slash < 0) return null;
    const pack = id.slice(0, slash),
        entry = id.slice(slash + 1);
    return packIdPattern.test(pack) && contentEntryIdPattern.test(entry) ? {pack, entry} : null;
}

export const contentPackDomains = ['behavior', 'enemy', 'weapon'] as const;
export type ContentPackDomain = (typeof contentPackDomains)[number];

/** 名字到条目 id 的默认拼写：非 ASCII 的名字没有可用字符时退回域名。 */
export function defaultContentEntryId(name: string, domain: ContentPackDomain | 'rundown'): string {
    const slug = name
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 64)
        .replace(/-+$/, '');
    return contentEntryIdPattern.test(slug) ? slug : domain;
}
