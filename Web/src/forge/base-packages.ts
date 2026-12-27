import {t as authoringText} from '../shared/i18n/i18n.ts';
// Base package identity, resolved from the published release set (site/forge/forge-release.ts)
// through the binding provider id a compiled plan itself names
// (ForgeEnginePlan.bindings[].providerId) -- the one authoritative "who ships this" field the
// compiler already produces. Never derive package ownership by guessing from behavior or node
// names: a capability's `owner` field names its canonical domain contract (e.g. forge.contract.combat),
// not the Thunderstore package that implements the binding used.
//
// A provider a plan uses is either registered by a player package of the release set, or the
// export is blocked: the website may not declare an install dependency it cannot name exactly.
import {compareVersions} from './content-identity.ts';
import {
    forgeHostProviderId,
    forgeRelease,
    forgeReleasePackage,
    forgeReleasePackageByAttachmentKind,
    forgeReleasePackageByProvider,
    type ForgeReleasePackage
} from './forge-release.ts';

interface ForgeBasePackage {
    /** Full Thunderstore package name as the release set declares it, e.g. 'NAinfini-ForgeOrdnance'. */
    packageName: string;
    /** BepInPlugin GUID of the released plugin. */
    guid: string;
    /** Exact released version; the site never resolves a version range. */
    version: string;
    /** Other base packages (by full package name) this one depends on directly. Thunderstore only
     *  resolves transitive dependencies from a package's own published manifest, so a Rundown
     *  package has to declare every base package its plans need itself rather than rely on
     *  transitive resolution through them. */
    requires: readonly string[];
}

/** The player package a provider id belongs to, or the host package for a host-owned provider id. */
function releasedPackageForProvider(providerId: string): ForgeReleasePackage {
    const pkg = forgeReleasePackageByProvider(providerId);
    if (!pkg) throw Error(authoringText('authoringMessages.basePackages.the_behavior_requires_an_unknown_2e1fa2', {value1: providerId}));
    if (pkg.audience !== 'player')
        throw Error(authoringText('authoringMessages.basePackages.the_behavior_uses_which_is_7baa41', {value1: pkg.packageName, value2: providerId}));
    return pkg;
}

/** The player package that owns a plan mount kind. A plan may only mount a kind some player package
 *  registers a matcher for: with no owner the runtime refuses the whole plan at load
 *  (`attachment-kind`), so the export blocks here instead of shipping a plan that cannot load.
 *  A mount kind belongs to the package even when none of the plan's bindings do — `level` and
 *  `map-object` are ForgeEngine's map part, an enemy type its enemy part — which is why a plan's mount
 *  list, not only its provider list, decides the dependency closure. */
function releasedPackageForAttachmentKind(kind: string): ForgeReleasePackage {
    const pkg = forgeReleasePackageByAttachmentKind(kind);
    if (!pkg) throw Error(authoringText('authoringMessages.basePackages.the_behavior_is_attached_to_4f7c39', {value1: kind}));
    if (pkg.audience !== 'player')
        throw Error(authoringText('authoringMessages.basePackages.the_behavior_is_attached_to_928df5', {value1: kind, value2: pkg.packageName}));
    return pkg;
}

/** The direct dependencies of one released package that the release set also publishes, by package
 *  name. A third-party base dependency (BepInEx, MTFO) is the caller's
 *  own baseline and the host package is the caller's own Runtime dependency, so neither is
 *  repeated here; a Forge package missing from the release set stops the export. */
function releasedRequirements(pkg: ForgeReleasePackage): string[] {
    const names = new Set<string>();
    for (const dependency of pkg.dependencies) {
        const name = dependency.replace(/-\d+\.\d+\.\d+$/, '');
        if (!name.startsWith(forgeRelease.author + '-')) continue;
        const required = forgeReleasePackage(name);
        if (!required)
            throw Error(authoringText('authoringMessages.basePackages.depends_on_a_forge_package_d1b25e', {value1: pkg.packageName, value2: dependency}));
        if (required.providerIds.includes(forgeHostProviderId)) continue;
        names.add(required.packageName);
    }
    return [...names];
}

const basePackage = (pkg: ForgeReleasePackage): ForgeBasePackage => ({
    packageName: pkg.packageName,
    guid: pkg.pluginGuid,
    version: pkg.version,
    requires: releasedRequirements(pkg)
});

/**
 * Every base package (transitive `requires` included) that a set of binding provider ids and plan
 * mount kinds actually needs, keyed by full Thunderstore package name. `attachmentKinds` is the
 * kinds the compiled plans name in `attachments[]`: the package that owns a kind is a dependency
 * even when the plan's bindings all belong to other packages. Throws naming the offending provider
 * id or kind when the website does not know it: export must never silently skip a base package a
 * plan actually uses, and must never declare a dependency that cannot load.
 */
export function resolveForgeBasePackages(providerIds: Iterable<string>, attachmentKinds: Iterable<string>): Map<string, ForgeBasePackage> {
    const resolved = new Map<string, ForgeBasePackage>();
    const add = (pkg: ForgeReleasePackage): void => {
        // The host identity is not a package a plan depends on; the caller writes the Runtime
        // dependency exactly when the package ships a plan for it to load.
        if (pkg.providerIds.includes(forgeHostProviderId) || resolved.has(pkg.packageName)) return;
        const base = basePackage(pkg);
        resolved.set(base.packageName, base);
        for (const required of base.requires) add(forgeReleasePackage(required)!);
    };
    for (const providerId of providerIds) add(releasedPackageForProvider(providerId));
    for (const kind of attachmentKinds) add(releasedPackageForAttachmentKind(kind));
    return resolved;
}

/** 导出包身份文件里的 `minBasePackageVersion`：这个包需要的最低基础包版本。
 *  数据来源是发行集（catalog/forge-release/）：它只记每个基础包的当前版本，没有逐项能力的引入版本，
 *  所以取本包实际依赖的 Forge 包（ForgeEngine 与 resolveForgeBasePackages 推出的基础包，即包依赖里
 *  属于发行集的那些精确版本）里最高的一个；一个 Forge 包都不需要时是 1.0.0。 */
export function minBasePackageVersion(dependencies: readonly string[]): string {
    let highest = '1.0.0';
    for (const pin of dependencies) {
        const match = /^([A-Za-z0-9_]+-[A-Za-z0-9_]+)-(\d+\.\d+\.\d+)$/.exec(pin);
        if (!match || forgeReleasePackage(match[1])?.version !== match[2]) continue;
        if (compareVersions(match[2], highest) > 0) highest = match[2];
    }
    return highest;
}
