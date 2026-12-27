import {t as authoringText} from '../../shared/i18n/i18n.ts';
import {dependencyNamePattern} from '../content-identity.ts';

// ------------------------------------------------------------------ 导出依赖统一
const DEPENDENCY_PATTERN = dependencyNamePattern;

function dependencyPackageId(value: string): string {
    const match = DEPENDENCY_PATTERN.exec(value);
    return match ? match[1] : value;
}

interface VerifiedDependencyCompatibility {
    package: string;
    request: string;
    resolved: string;
    evidence: string;
}

// 已核实的依赖版本统一记录。它是显式白名单，不是"取最大版本"或"基础清单优先"。
// 一条记录必须同时给出：同包请求版本、统一到的版本、以及本仓库内可追溯的证据。
// 只有请求版本命中这里的 resolved 才允许合并；任何未登记的版本组合都由 resolver 报 error 阻止导出。
const verifiedDependencyCompatibility: readonly VerifiedDependencyCompatibility[] = [];

const compatibilityFor = (packageId: string, request: string): VerifiedDependencyCompatibility | undefined =>
    verifiedDependencyCompatibility.find(entry => entry.package === packageId && entry.request === request);

interface ExportDependencyResolution {
    dependencies: string[];
    warnings: string[];
    errors: string[];
}

// 统一的导出依赖解析。基础清单与随包声明都只记录"请求"，然后按包名求共同版本：
// - 只有一个版本：直接采用；
// - 多个版本：只有存在唯一候选，使每个请求版本都等于该候选或能经已核实兼容记录映射到它，
//   才统一为该候选并写 warning（带证据）；否则写 error，调用方必须阻止导出。
export function resolveExportDependencies(base: readonly string[], extra: readonly string[]): ExportDependencyResolution {
    const requests = new Map<string, Map<string, Set<string>>>();
    const record = (value: string, source: string) => {
        const id = dependencyPackageId(value);
        let versions = requests.get(id);
        if (!versions) requests.set(id, (versions = new Map()));
        let sources = versions.get(value);
        if (!sources) versions.set(value, (sources = new Set()));
        sources.add(source);
    };
    for (const value of base) record(value, authoringText('authoringMessages.packageDependencies.export_dependency_list_abc378', {}));
    for (const value of extra) record(value, authoringText('authoringMessages.packageDependencies.package_declaration_312bf0', {}));
    const dependencies: string[] = [],
        warnings: string[] = [],
        errors: string[] = [];
    for (const [id, versions] of requests) {
        const requested = [...versions.keys()];
        if (requested.length === 1) {
            dependencies.push(requested[0]);
            continue;
        }
        const candidates = new Set<string>(requested);
        for (const value of requested) {
            const compat = compatibilityFor(id, value);
            if (compat) candidates.add(compat.resolved);
        }
        const viable = [...candidates].filter(candidate =>
            [...versions].every(([value]) => value === candidate || compatibilityFor(id, value)?.resolved === candidate)
        );
        if (viable.length !== 1) {
            errors.push(
                authoringText('authoringMessages.packageDependencies.dependency_d3956f', {}) +
                    id +
                    authoringText('authoringMessages.packageDependencies.has_conflicting_versions_f86468', {}) +
                    requested.map(value => value + '（' + [...versions.get(value)!].join('、') + '）').join('；') +
                    authoringText('authoringMessages.packageDependencies.no_common_version_has_been_ccbd43', {})
            );
            continue;
        }
        const target = viable[0];
        dependencies.push(target);
        const unmapped = requested.filter(value => value !== target);
        const evidence = [...new Set(unmapped.map(value => compatibilityFor(id, value)!.evidence))];
        warnings.push(
            authoringText('authoringMessages.packageDependencies.dependency_d3956f', {}) +
                id +
                authoringText('authoringMessages.packageDependencies.declares_different_versions_346427', {}) +
                requested.map(value => value + '（' + [...versions.get(value)!].join('、') + '）').join('；') +
                authoringText('authoringMessages.packageDependencies.verified_compatibility_records_resolve_this_9225d5', {}) +
                target +
                authoringText('authoringMessages.packageDependencies.evidence_fefc57', {}) +
                evidence.join('；') +
                '。'
        );
    }
    return {dependencies, warnings, errors};
}
