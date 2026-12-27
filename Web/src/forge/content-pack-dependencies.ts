import {resolveForgeBasePackages} from './base-packages.ts';
import {forgeBaseDependency, forgeEngineDependency} from './forge-release.ts';
import {dependencyNamePattern, parseStableContentId} from './content-identity.ts';
import type {CompiledContentFiles} from './content-pack.ts';
import type {CommunityContentPackageRecord} from './api-contract.ts';
import {t} from '../shared/i18n/i18n.ts';

const ordinal = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

/** 一件已发布社区作品的导出包，取自作品详情的 `contentPackage`（社区 id、包名与版本）。 */
export type CommunityPackage = Pick<CommunityContentPackageRecord, 'publicationId' | 'package' | 'version'>;
/** 合同 I-PACK「内嵌与依赖」：条目引用到别的包时，那个包若是已发布的社区作品，导出就写成精确依赖，不复制；
 *  没发布的不在这里，内容包校验按缺依赖（content-dependency-missing）拒绝。 */
export function communityDependencyPins(own: string, references: readonly string[], published: readonly CommunityPackage[]): string[] {
    const used = new Set(references.map(id => parseStableContentId(id)?.pack).filter(pack => pack !== undefined && pack !== own));
    return published.filter(row => used.has(row.package)).map(row => row.package + '-' + row.version);
}

/** 精确依赖闭包：BepInEx、ForgeEngine（发现内容包），计划实际用到的 provider 与挂载种类所属的基础包，
 *  注册条目的基础包，计划自己声明的依赖，以及引用到的社区作品包。同一个包两个版本时阻止导出，不挑一个。 */
export function contentPackDependencies(compiled: CompiledContentFiles, ownerKinds: readonly string[], community: readonly string[] = []): string[] {
    const base = resolveForgeBasePackages(compiled.providerIds, [...compiled.attachmentKinds, ...ownerKinds]);
    const all = [
        forgeBaseDependency('BepInExPack_GTFO'),
        forgeEngineDependency,
        ...[...base.values()].map(row => row.packageName + '-' + row.version),
        ...compiled.dependencies,
        ...community
    ];
    const byName = new Map<string, string>();
    for (const dependency of all) {
        const match = dependencyNamePattern.exec(dependency),
            name = match?.[1]?.toLowerCase();
        if (typeof dependency !== 'string' || !name || match![0] !== dependency) throw Error(t('contentPack.error.dependency', {dependency}));
        const existing = byName.get(name);
        if (existing && existing !== dependency) throw Error(t('contentPack.error.dependencyConflict', {first: existing, second: dependency}));
        byName.set(name, dependency);
    }
    return [...byName.values()].sort(ordinal);
}
