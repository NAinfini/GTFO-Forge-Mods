// 导出「方式」一步里的安装包信息。团队名、包名、版本只在这里填（按作品存在 Rundown 上）；主菜单位置、封面、主页、说明文档、
// 另加的模组在 Rundown 概览里填，这里读同一份（`rundownPackageInfo`）只做摘要。
import {useEffect, useRef, type ReactNode} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../shared/i18n/use-language.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {drawPackageIcon} from '../../../shared/render/map-logo.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {editRundownPackage, rundownPackageInfo, type RundownPackageChange} from '../../../forge/map/rundown-package.ts';
import {PackageInput} from '../library/rundown-overview.tsx';
import {useRundownPackageDependencies} from '../library/rundown-package-reader.ts';
import type {MapState} from '../state/map-state.ts';

function Row({label, children}: {label: string; children: ReactNode}) {
    return (
        <div className="grid min-w-0 grid-cols-[6.5rem_minmax(0,1fr)] gap-x-3 max-sm:grid-cols-1">
            <dt className="text-ui text-fg-3">{label}</dt>
            <dd className="m-0 min-w-0 text-ui text-fg-1 wrap-anywhere">{children}</dd>
        </div>
    );
}
const missing = (text: string) => <span className="text-warn">{text}</span>;

/** `version` false: a direct reload installs only on this computer under the last exported version, so the version row is left out. */
export function MapPackageSummary({state, rundown, kind, version = true}: {state: MapState; rundown: MapRundown; kind: 'rundown' | 'map'; version?: boolean}) {
    useLanguage();
    const info = rundownPackageInfo(rundown);
    const canvas = useRef<HTMLCanvasElement>(null);
    const dependencies = useRundownPackageDependencies(state, rundown);
    useEffect(() => {
        if (canvas.current && !info.icon) drawPackageIcon(canvas.current, rundown.name, kind);
    }, [rundown.name, info.icon, kind]);
    const ready = dependencies?.rundown === rundown;
    const change = (update: RundownPackageChange) => {
        state.setRundownField(next => editRundownPackage(next, update));
    };
    return (
        <section data-map-package-summary="" className="grid min-w-0 gap-3 rounded-overlay border border-line bg-stage/60 p-4">
            <h4 className="m-0 min-w-0 text-ui font-semibold text-fg-1">{t('mapExport.package.title')}</h4>
            <div className="grid min-w-0 grid-cols-[6rem_minmax(0,1fr)] gap-4 max-sm:grid-cols-1">
                <div className="size-24 overflow-hidden rounded-control border border-line bg-stage" data-package-cover={info.icon ? 'custom' : 'default'}>
                    {info.icon ? (
                        <img src={info.icon} alt={t('mapPackageUi.packageIconPreview')} className="size-full object-cover" />
                    ) : (
                        <canvas ref={canvas} width={256} height={256} className="size-full" aria-label={t('mapPackageUi.packageIconPreview')} />
                    )}
                </div>
                <dl className="m-0 grid min-w-0 content-start gap-1.5">
                    <Row label={t('mapExport.package.menuSlot')}>
                        {info.menuMode === 'mtfo'
                            ? t('mapExport.mtfoMenu')
                            : info.menuMode === 'single'
                              ? t('mapExport.package.menuSingle')
                              : info.menuSlot === undefined
                                ? missing(t('mapExport.package.menuSlotNone'))
                                : t('mapExport.menuSlot' + info.menuSlot)}
                    </Row>
                    {/* 团队名、包名、版本按作品存在 Rundown 上，导出时在这里填；下次导出沿用，版本默认补丁位加一。 */}
                    <Row label={t('mapExport.package.author')}>
                        <PackageInput
                            id="export-package-team"
                            field="author"
                            label={t('mapExport.package.author')}
                            value={info.author}
                            placeholder={t('map.rundownPackage.authorPlaceholder')}
                            mono
                            onCommit={author => change({author})}
                        />
                    </Row>
                    <Row label={t('mapExport.package.name')}>
                        <PackageInput
                            id="export-package-name"
                            field="name"
                            label={t('mapExport.package.name')}
                            value={info.name}
                            disabled={!info.author}
                            mono
                            end={info.nameIsAuto ? t('map.rundownPackage.nameAuto') : undefined}
                            onCommit={name => change({name})}
                        />
                    </Row>
                    {version && (
                        <Row label={t('mapExport.package.version')}>
                            <PackageInput
                                id="export-package-version"
                                field="version"
                                label={t('mapExport.package.version')}
                                value={info.version}
                                disabled={!info.author}
                                mono
                                rundown={rundown}
                                end={info.exportedVersion ? t('mapExport.package.lastExported', {version: info.exportedVersion}) : undefined}
                                onCommit={version => change({version})}
                            />
                        </Row>
                    )}
                    {info.websiteUrl && <Row label={t('mapExport.package.website')}>{info.websiteUrl}</Row>}
                    {info.readme !== null && (
                        <Row label={t('mapExport.package.readme')}>
                            <span data-package-readme="custom">{t('mapExport.package.readmeCustom', {count: info.readme.length})}</span>
                        </Row>
                    )}
                    <Row label={t('mapExport.package.dependencies')}>
                        <ul className="m-0 grid list-none gap-0.5 p-0 text-ui-sm" data-package-dependencies="">
                            {!ready && (
                                <li role="status" className="text-fg-3">
                                    {t('mapExport.package.dependenciesReading')}
                                </li>
                            )}
                            {ready && dependencies.error && (
                                <li role="alert" className="text-danger-ink">
                                    {t('workshop.pack.dependenciesFailed', {reason: dependencies.error})}
                                </li>
                            )}
                            {ready && !dependencies.error && !dependencies.values.length && !info.extraDependencies.length && (
                                <li className="text-fg-3">{t('mapExport.package.dependenciesNone')}</li>
                            )}
                            {ready &&
                                dependencies.values.map(value => (
                                    <li key={value} className="flex min-w-0 items-center gap-2">
                                        <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-ok" />
                                        <span className="min-w-0 truncate font-mono">{value}</span>
                                        <span className="shrink-0 text-fg-4">{t('mapExport.package.dependencyAuto')}</span>
                                    </li>
                                ))}
                            {info.extraDependencies.map(value => (
                                <li key={value} className={cn('flex min-w-0 items-center gap-2')}>
                                    <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-fg-4" />
                                    <span className="min-w-0 truncate font-mono">{value}</span>
                                    <span className="shrink-0 text-fg-4">{t('mapExport.package.dependencyExtra')}</span>
                                </li>
                            ))}
                        </ul>
                    </Row>
                </dl>
            </div>
        </section>
    );
}
