import {sha256Bytes} from '../../../forge/lib/hash.ts';
import {useEffect, useMemo, useRef, useState, useSyncExternalStore, type ChangeEvent, type ReactNode} from 'react';
import {getLanguage, onLanguageChange, t, localized} from '../../../shared/i18n/i18n.ts';
import {RefreshCw, X} from 'lucide-react';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {onWorkshopSaved} from '../../../shared/lib/workshop-change.ts';
import {rundownAuthoringSignature} from '../../../forge/map/map-design-signature.ts';
import {selectRundownExport} from '../../../forge/map/map-export-selection.ts';
import {persistRundownRooms} from '../../../forge/map/map-room-references.ts';
import {startBalanceAnalysis} from './map-balance-task.ts';
import {loadRundownEquipmentCatalog, loadRundownEquipment} from '../../../shared/storage/rundown-equipment.ts';
import {
    readBalanceRuntimeReport,
    readRuntimeProjectManifest,
    runtimeIssueSummary,
    runtimeItemObservations,
    runtimeReportAssociation,
    type BalanceRuntimeReport,
    type RuntimeProjectManifest
} from '../../../forge/map/map-balance-report.ts';
import {
    NAVIGATION_STATUS_LABELS,
    REFERENCE_REASON_LABELS,
    navigationCheckViews,
    navigationNotices,
    navigationSummary,
    runtimeAuthorTargets,
    runtimeNativeTarget,
    roomNavigationCoverage,
    type NavigationCheckView,
    type NavigationNotice,
    type NavigationSummary,
    type ReportAssociation,
    type RoomNavigationCoverage,
    type RuntimeAuthorTarget
} from '../map-runtime-navigation.ts';
import type {BalanceAnalysis} from './map-balance.ts';
import {BalanceHelper, BalanceTable} from './map-balance-helper.tsx';
import {MapZoneBalance} from './map-zone-balance.tsx';
import {balanceAssumptions, type MapBalanceAssumptions} from '../../../forge/map/map-balance-settings.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import type {NativeGameCatalog, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {MapInfo} from '../map-info.tsx';
import {errorMessage, isFiniteNumber} from '../../../forge/json.ts';

/** 余额工作区：地图分析（worker 线程）与运行报告（导入包清单 + 诊断报告）两页。
 *  旧实现自己拼 DOM、自己开关、自己做陈旧判断；这里把这些交给 React 的渲染与 effect 清理，
 *  派生数据抽成纯函数（`runtimePanelModel` 等），异步导入的落地条件抽成 `importLanded`。 */

type BalanceResult = BalanceAnalysis;
type BalanceTab = 'map' | 'runtime';
type Locate = {selectObject?: (id: string) => void; selectZone: (id: string) => void};
type ImportState = {name: string; status: 'idle' | 'reading' | 'ready' | 'error'; message?: string};

export interface BalancePanelProps {
    project: MapProject;
    rundown: MapRundown;
    /** 旧 `nativeEditor.context()`：原生数据、原生目录与模板，地图分析要用。 */
    loadNativeContext: () => Promise<{data: NativeGameData; catalog: NativeGameCatalog; templates: unknown}>;
    selectZone: (id: string) => void;
    selectObject?: (id: string) => void;
    /** 勾了几个区域后「一起改」：在检查器里多选它们。 */
    editZones: (ids: readonly string[]) => void;
    /** 改工程：平衡辅助的作者假设存在 `project.balance` 里。 */
    changeProject: (update: (project: MapProject) => void) => boolean;
    /** 打开时先看哪一页。 */
    initialTab?: BalanceTab;
    onStatus?: (status: 'idle' | 'running' | 'ready' | 'error') => void;
}

/** 导入上限：和旧实现一致，超限就拒绝，不静默截断。文案沿用旧实现的英文原句（见交付报告）。 */
const manifestLimit = 4 * 1024 * 1024,
    reportLimit = 16 * 1024 * 1024;
const manifestTooLarge = 'Runtime project manifest exceeds 4 MiB',
    reportTooLarge = 'Runtime report exceeds 16 MiB';

const scanStatusLabels = {
    not_requested: 'mapBalanceUi.scanNotRequested',
    pending: 'mapBalanceUi.scanPending',
    complete: 'mapBalanceUi.scanComplete',
    partial: 'mapBalanceUi.scanPartial',
    cancelled: 'mapBalanceUi.scanCancelled',
    rejected: 'mapBalanceUi.scanRejected'
} as const;
const sourceVerificationLabels = {
    not_provided: 'mapBalanceUi.sourceNotProvided',
    pending: 'mapBalanceUi.sourcePending',
    matched: 'mapBalanceUi.matched',
    mismatch: 'mapBalanceUi.mismatch',
    unavailable: 'mapBalanceUi.sourceUnavailable',
    cancelled: 'mapBalanceUi.sourceCancelled'
} as const;
const number = (value: unknown) => (isFiniteNumber(value) ? String(Math.round(value * 1000) / 1000) : '—');

/** 包清单：先看字节上限，再解析，最后必须和当前设计的作者签名一致，否则这份清单说的不是这份设计。 */
async function readRuntimeManifest(
    file: {size: number; text: () => Promise<string>},
    authoringHash: string
): Promise<{manifest: RuntimeProjectManifest; hash: string}> {
    if (file.size > manifestLimit) throw Error(manifestTooLarge);
    const raw = await file.text(),
        manifest = readRuntimeProjectManifest(raw);
    if (manifest.experiment.authoringSha256 !== authoringHash) throw Error(t('mapBalanceUi.packageManifestDoesNotMatchTheCurrentDesignUseFo'));
    return {manifest, hash: await sha256Bytes(new TextEncoder().encode(raw))};
}
/** 诊断报告：同样先看上限，再交给唯一的报告解析器。 */
async function readRuntimeReportFile(file: {size: number; text: () => Promise<string>}): Promise<BalanceRuntimeReport> {
    if (file.size > reportLimit) throw Error(reportTooLarge);
    return readBalanceRuntimeReport(await file.text());
}
/** 一次文件导入什么时候算数：它还是最新的一次同类导入、组件还在、而且读的就是当前这份设计。
 *  `liveKey` 为 null 表示已经关闭或没有工程。 */
function importLanded(imported: number, latest: number, importedKey: string, liveKey: string | null): boolean {
    return imported === latest && liveKey !== null && importedKey === liveKey;
}
/** 只有区域目标在没有对象选择时也能落到区域上。 */
function canLocateTarget(target: RuntimeAuthorTarget, {selectObject, selectZone}: Locate): boolean {
    return !!selectObject || (target.kind === 'zone' && !!selectZone);
}
function locateTarget(target: RuntimeAuthorTarget, {selectObject, selectZone}: Locate): boolean {
    if (selectObject) {
        selectObject(target.authorId);
        return true;
    }
    if (target.kind === 'zone') {
        selectZone(target.authorId);
        return true;
    }
    return false;
}
/** 点击定位前的复核：这一屏渲染之后设计要是被就地改过，或这个目标已经不在当前对象表里，就不定位。 */
function targetStillCurrent(target: RuntimeAuthorTarget, model: BalanceRuntimeModel, renderedDesignKey: string, currentDesignKey: string): boolean {
    if (currentDesignKey !== renderedDesignKey) return false;
    return model.targets.some(current => current.expeditionId === target.expeditionId && current.kind === target.kind && current.authorId === target.authorId);
}

export interface BalanceRuntimeModel {
    association: ReportAssociation;
    targets: RuntimeAuthorTarget[];
    items: ReturnType<typeof runtimeItemObservations>;
    navViews: NavigationCheckView[];
    navSummary: NavigationSummary;
    notices: NavigationNotice[];
    coverage: RoomNavigationCoverage[];
}
/** 运行报告页的全部派生数据。报告、清单与当前设计三者对得上、而且没有正在读或读失败时，
 *  报告里的对象才成为可定位的目标。 */
function runtimePanelModel({
    report,
    manifest,
    designKey,
    authoringHash,
    expeditionId,
    project,
    current
}: {
    report: BalanceRuntimeReport;
    manifest: {key: string; value: RuntimeProjectManifest; hash: string} | null;
    designKey: string;
    authoringHash: string;
    expeditionId: string | undefined;
    project: MapProject;
    current: boolean;
}): BalanceRuntimeModel {
    const association = manifest
        ? runtimeReportAssociation(report, {
              projectId: manifest.value.projectId,
              packageVersion: manifest.value.experiment.packageVersion,
              authoringSha256: authoringHash || undefined
          })
        : 'unverified';
    let targets: RuntimeAuthorTarget[] = [];
    if (manifest && authoringHash && expeditionId && manifest.key === designKey && current)
        targets = runtimeAuthorTargets(report, manifest.value, {authoringSha256: authoringHash, projectManifestHash: manifest.hash, expeditionId}, project);
    return {
        association,
        targets,
        items: runtimeItemObservations(report),
        navViews: navigationCheckViews(report),
        navSummary: navigationSummary(report),
        notices: navigationNotices(report, association),
        coverage: roomNavigationCoverage(report, targets, project.rooms)
    };
}

function BalanceBlock({title, children}: {title: ReactNode; children: ReactNode}) {
    return (
        <section className="map-balance-block">
            <h3>{title}</h3>
            {children}
        </section>
    );
}

function ImportStatus({state, readyKey, errorKey}: {state: ImportState; readyKey: string; errorKey: string}) {
    if (!state.name) return null;
    const status = state.status === 'reading' ? t('mapReview.fileImporting') : state.status === 'ready' ? t(readyKey) : t(errorKey);
    return (
        <p className={state.status === 'error' ? 'map-balance-error' : 'map-help'} role={state.status === 'error' ? 'alert' : 'status'}>
            {state.name} · {status}
            {state.status === 'error' && state.message ? ` ${state.message}` : ''}
        </p>
    );
}

/** 运行报告正文：清单关联、观测、导航检查与对象引用。`stillCurrent` 在点击定位时复核目标还算不算数。 */
function RuntimeReportView({
    project,
    report,
    model,
    manifestHash,
    expeditionId,
    selectZone,
    selectObject,
    baseline,
    stillCurrent = () => true
}: {
    project: MapProject;
    report: BalanceRuntimeReport;
    /** 不装本包时跑出的基线报告：同一问题在里面也有的标出来，不删。 */
    baseline: BalanceRuntimeReport | null;
    model: BalanceRuntimeModel;
    manifestHash: string;
    expeditionId: string | undefined;
    selectZone: (id: string) => void;
    selectObject?: (id: string) => void;
    stillCurrent?: (target: RuntimeAuthorTarget) => boolean;
}) {
    const language = useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const locate: Locate = {selectObject, selectZone};
    const associationLabel =
        model.association === 'matched'
            ? t('mapBalanceUi.matched')
            : model.association === 'mismatch'
              ? t('mapBalanceUi.mismatch')
              : t('mapBalanceUi.unverified');
    const locateCell = (target: RuntimeAuthorTarget | null) => {
        if (!target || !canLocateTarget(target, locate)) return '—';
        return (
            <Button
                variant="ghost"
                size="sm"
                onClick={() => {
                    if (stillCurrent(target)) locateTarget(target, locate);
                }}
            >
                {t('mapBalanceUi.locateSubject', {subject: target.authorId})}
            </Button>
        );
    };
    const references = report.objectReferences,
        issues = runtimeIssueSummary(report, baseline);
    return (
        <>
            <BalanceTable
                headers={[
                    t('mapBalanceUi.runId'),
                    t('mapBalanceUi.projectDesignSignature'),
                    t('mapBalanceUi.hostSamples'),
                    t('mapBalanceUi.sampledDamage'),
                    t('mapBalanceUi.clientSamples'),
                    t('mapBalanceUi.droppedEvents')
                ]}
                rows={[
                    [report.runId, associationLabel, report.hostSamples, number(report.sampledDamage), report.clientSamples, report.overflow.droppedEvents ?? 0]
                ]}
            />
            {!!report.unknownFields.length && (
                <p className="map-help" title={report.unknownFields.join('\n')}>
                    {t('mapBalanceUi.unknownReportFields', {count: report.unknownFields.length})}
                </p>
            )}
            <BalanceTable
                headers={[
                    t('mapBalanceUi.instance'),
                    t('mapBalanceUi.item'),
                    t('mapBalanceUi.zone'),
                    t('mapBalanceUi.type'),
                    t('mapBalanceUi.nativeAmmoUnits')
                ]}
                rows={model.items.rows.map(item => [item.instanceId, item.subject, item.zone, item.resourcePackType, number(item.nativeAmmo)])}
            />
            {!model.items.rows.length && <p className="map-help">{t('mapBalanceUi.noIdentifiableHostItemsWereRecorded')}</p>}
            <BalanceTable
                headers={[t('mapBalanceUi.issueOrigin'), t('mapBalanceUi.issueCount'), t('mapBalanceUi.issueInBaseline')]}
                rows={[
                    ...(['forge', 'game', 'mod'] as const).map(origin => [
                        t('mapBalanceUi.origin.' + origin),
                        issues.counts[origin].issues,
                        issues.baseline ? issues.counts[origin].inBaseline : '—'
                    ]),
                    [t('mapBalanceUi.issuesDropped'), issues.dropped, '—']
                ]}
            />
            {!!issues.rows.length && (
                <BalanceTable
                    headers={[
                        t('mapBalanceUi.issueOrigin'),
                        t('mapBalanceUi.type'),
                        t('mapBalanceUi.severity'),
                        t('mapBalanceUi.source'),
                        t('mapBalanceUi.issue'),
                        t('mapBalanceUi.count'),
                        t('mapBalanceUi.issueInBaseline'),
                        t('mapBalanceUi.subject')
                    ]}
                    rows={issues.rows.map(({issue, inBaseline}) => [
                        t('mapBalanceUi.origin.' + issue.origin),
                        issue.type,
                        t('mapBalanceUi.severityLevel.' + issue.severity),
                        issue.source,
                        issue.message,
                        issue.count,
                        issues.baseline ? t(inBaseline ? 'mapBalanceUi.inBaselineYes' : 'mapBalanceUi.inBaselineNo') : '—',
                        locateCell(runtimeNativeTarget(model.targets, issue.nativeObject))
                    ])}
                />
            )}
            <details className="map-balance-missing">
                <summary>{t('mapBalanceUi.reportMetadataAndLimits')}</summary>
                <BalanceTable
                    headers={[t('mapBalanceUi.field'), t('mapBalanceUi.value')]}
                    rows={Object.entries(report.metadata).map(([key, value]) => [key, value])}
                />
            </details>
            <BalanceBlock title={t('mapBalanceUi.navigationAndRoomConnections')}>
                {model.notices.map((notice, index) => (
                    <p key={index} className={notice.level === 'error' ? 'map-balance-error' : 'map-help'}>
                        {localized(notice, language)}
                    </p>
                ))}
                <p className="map-help">{t('mapBalanceUi.navigationSummary', {navigation: model.navSummary.navigation, total: model.navSummary.total})}</p>
                <h3>{t('mapNavigation.roomCoverageTitle')}</h3>
                {!!model.coverage.length && (
                    <BalanceTable
                        coverage
                        headers={[
                            t('mapNavigation.roomCoverageRoom'),
                            t('mapNavigation.roomCoverageSamples'),
                            t('mapNavigation.roomCoverageMissing'),
                            t('mapNavigation.roomCoverageErrors'),
                            t('mapNavigation.roomCoverageStatus')
                        ]}
                        rows={model.coverage.map(row => [
                            project.rooms.find(room => room.id === row.roomId)?.name ?? row.roomId,
                            row.status === 'unverified' ? '—' : row.sampledAreas + ' / ' + row.totalAreas,
                            row.status === 'unverified' ? '—' : row.missingChecks,
                            row.status === 'unverified' ? '—' : row.confirmedErrors + ' / ' + row.suspicious,
                            t('mapNavigation.roomCoverage.' + row.status)
                        ])}
                    />
                )}
                {!model.navViews.length ? (
                    <p className="map-help">{t('mapBalanceUi.theReportContainsNoCheckRecordsEverythingIsTreat')}</p>
                ) : (
                    <BalanceTable
                        headers={[
                            t('mapBalanceUi.kind'),
                            t('mapBalanceUi.subject'),
                            t('mapBalanceUi.status'),
                            t('mapBalanceUi.assessment'),
                            t('mapBalanceUi.evidence'),
                            t('mapBalanceUi.suggestedNextStep'),
                            t('mapBalanceUi.locateZone')
                        ]}
                        rows={model.navViews.map(view => [
                            view.kind,
                            view.subject,
                            view.status || t('mapBalanceUi.empty'),
                            localized(NAVIGATION_STATUS_LABELS[view.classification], language),
                            view.detail,
                            view.suggestions.map(step => localized(step, language)).join(' '),
                            locateCell(runtimeNativeTarget(model.targets, view.nativeObject))
                        ])}
                    />
                )}
                <details>
                    <summary>{t('mapReview.runtimeEvidenceDetails')}</summary>
                    <BalanceTable
                        headers={[t('mapBalanceUi.field'), t('mapBalanceUi.value')]}
                        rows={[
                            [t('mapBalanceUi.worldGeneration'), references.worldEpoch],
                            [t('mapBalanceUi.scanProgress'), t(scanStatusLabels[references.scanStatus])],
                            [t('mapBalanceUi.sourceCheck'), t(sourceVerificationLabels[references.sourceVerification])],
                            [
                                t('mapBalanceUi.manifestCheck'),
                                manifestHash && report.metadata.projectManifestHash?.toLowerCase() === manifestHash
                                    ? t('mapBalanceUi.matched')
                                    : t('mapBalanceUi.unverified')
                            ]
                        ]}
                    />
                </details>
                <BalanceTable
                    headers={[t('mapBalanceUi.subject'), t('mapBalanceUi.kind'), t('mapBalanceUi.status'), t('mapBalanceUi.evidence'), t('mapBalanceUi.count')]}
                    rows={references.groups
                        .filter(group => group.expeditionId === expeditionId)
                        .map(group => [
                            group.authorId,
                            group.kind,
                            group.status,
                            localized(REFERENCE_REASON_LABELS[group.reasonCode], language),
                            group.observedCandidateCount
                        ])}
                />
                {model.targets
                    .filter(target => canLocateTarget(target, locate))
                    .map(target => (
                        <Button
                            key={target.kind + ':' + target.authorId}
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                if (stillCurrent(target)) locateTarget(target, locate);
                            }}
                        >
                            {t('mapBalanceUi.locateSubject', {subject: target.authorId})}
                        </Button>
                    ))}
                {!model.targets.length && <p className="map-help">{t('mapBalanceUi.theReportProvidesNoVerifiableAuthorObjectIdOrigi')}</p>}
            </BalanceBlock>
        </>
    );
}

/** 设计的身份：不含平衡辅助的作者假设（它们只是分析条件，作者签名同样不含）。 */
function designIdentity(expeditionId: string | undefined, rundown: MapRundown): string {
    return JSON.stringify([expeditionId, persistRundownRooms(rundown)], function (this: unknown, key, value) {
        return key === 'balance' && !!this && typeof this === 'object' && Array.isArray((this as {zones?: unknown}).zones) ? undefined : value;
    });
}

export function BalancePanel({
    project,
    rundown,
    loadNativeContext,
    selectZone,
    selectObject,
    editZones,
    changeProject,
    initialTab = 'map',
    onStatus
}: BalancePanelProps) {
    // 语言变了就重画：文案都从 t() 现取。
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const [tab, setTab] = useState<BalanceTab>(initialTab);
    const [busy, setBusy] = useState(false),
        [error, setError] = useState(''),
        [result, setResult] = useState<BalanceResult | null>(null),
        [resultKey, setResultKey] = useState('');
    const [nativeData, setNativeData] = useState<NativeGameData | null>(null);
    const [authoring, setAuthoring] = useState<{key: string; hash: string} | null>(null);
    const [manifest, setManifest] = useState<{key: string; value: RuntimeProjectManifest; hash: string} | null>(null);
    const [report, setReport] = useState<{key: string; value: BalanceRuntimeReport} | null>(null);
    const [manifestFile, setManifestFile] = useState<ImportState>({name: '', status: 'idle'});
    const [reportFile, setReportFile] = useState<ImportState>({name: '', status: 'idle'});
    const [baseline, setBaseline] = useState<BalanceRuntimeReport | null>(null);
    const [baselineFile, setBaselineFile] = useState<ImportState>({name: '', status: 'idle'});
    const assumptions = balanceAssumptions(
        project?.balance,
        Object.fromEntries((result?.enemies ?? []).flatMap(enemy => (enemy.preset ? [[enemy.key, enemy.preset]] : [])))
    );
    const expeditionId = rundown?.expeditions.find(entry => entry.project === project)?.id;
    // 设计身份只随设计本身变；语言、页签、分析结果等重画不该重跑整份落盘投影与序列化。
    const designKey = useMemo(() => designIdentity(expeditionId, rundown), [rundown, expeditionId]);
    // 部位份额或距离变了要重算击杀代价；运行报告身份仍只看实际设计。
    const analysisKey = designKey + '|' + assumptions.distance + '|' + JSON.stringify(project.balance?.hitShares ?? null);
    const resultCurrent = !!result && resultKey === analysisKey;
    useEffect(() => {
        onStatus?.(busy ? 'running' : error ? 'error' : resultCurrent ? 'ready' : 'idle');
    }, [busy, error, resultCurrent, onStatus]);
    const designRef = useRef(designKey);
    designRef.current = designKey;
    const tabRef = useRef(tab);
    tabRef.current = tab;
    const distanceRef = useRef(assumptions.distance);
    distanceRef.current = assumptions.distance;
    // 一次分析作业的世代：起新的、取消、关闭都会加一，正在等的结果拿到旧世代就不再落地。
    const generation = useRef(0),
        task = useRef<ReturnType<typeof startBalanceAnalysis> | null>(null),
        imports = useRef({manifest: 0, report: 0, baseline: 0}),
        mounted = useRef(true);
    const manifestInput = useRef<HTMLInputElement>(null),
        reportInput = useRef<HTMLInputElement>(null),
        baselineInput = useRef<HTMLInputElement>(null);
    // 这一页上一次为哪一份设计算过：换页时不必重算，设计换了就要重算。
    const prepared = useRef<Record<BalanceTab, string | null>>({map: null, runtime: null});
    const restart = () => {
        generation.current++;
        task.current?.cancel();
        task.current = null;
        return generation.current;
    };
    const isCurrent = (token: number) => generation.current === token;
    const liveKey = () => (mounted.current ? designRef.current : null);
    const authoringHash = authoring && authoring.key === designKey ? authoring.hash : '';

    /** 读当前设计的作者签名；运行报告页的一切都以它为门槛。 */
    async function prepareReport(alive: () => boolean) {
        const key = designKey;
        setBusy(true);
        setError('');
        setAuthoring(null);
        try {
            const hash = await rundownAuthoringSignature(selectRundownExport(persistRundownRooms(rundown)));
            if (!alive()) return;
            setAuthoring({key, hash});
        } catch (failure) {
            if (!alive()) return;
            const message = errorMessage(failure);
            setError(message);
            notify(message, {id: 'map-balance-prepare-error'});
        } finally {
            if (alive()) setBusy(false);
        }
    }
    /** 地图分析：原生上下文、装备目录与装备各自读完才起 worker，任一步作废就不落地。 */
    async function analyze(alive: () => boolean) {
        if (!expeditionId) return;
        // Analysis reads authored counts and native fields, not the resolver's
        // expanded preview geometry. The ordinary persisted shape retains every
        // room revision and instance override without duplicating its definition.
        const snapshot = persistRundownRooms(rundown);
        setBusy(true);
        setError('');
        setAuthoring(null);
        try {
            const context = await loadNativeContext();
            if (!alive()) return;
            setNativeData(context.data);
            const catalog = await loadRundownEquipmentCatalog();
            if (!alive()) return;
            const equipment = await loadRundownEquipment(catalog, snapshot);
            if (!alive()) return;
            const next = startBalanceAnalysis({
                rundown: snapshot,
                expeditionId,
                data: context.data,
                catalog,
                assumptions: {distance: distanceRef.current, equipment},
                language: getLanguage()
            });
            task.current = next;
            const value = await next.promise;
            if (!alive()) return;
            setResult(value);
            setResultKey(analysisKey);
            notify(t('mapBalanceUi.analysisComplete'), {type: 'success', id: 'map-balance-analysis-success'});
        } catch (failure) {
            if (alive() && (failure as Error)?.name !== 'AbortError') {
                const message = errorMessage(failure);
                setError(message);
                notify(message, {id: 'map-balance-analysis-error'});
            }
        } finally {
            if (alive()) {
                task.current = null;
                setBusy(false);
            }
        }
    }
    const startAnalysis = () => {
        prepared.current.map = analysisKey;
        const token = restart();
        void analyze(() => isCurrent(token));
    };
    const startPrepare = () => {
        prepared.current.runtime = designKey;
        const token = restart();
        void prepareReport(() => isCurrent(token));
    };
    // 这一页还没有这一份设计的结果就补算（换页、换设计、上一次被取消都算）；清理函数停掉还在跑的那次。
    useEffect(() => {
        if (!project) return;
        if (tab === 'map') {
            if (prepared.current.map !== analysisKey || !result) startAnalysis();
        } else if (prepared.current.runtime !== designKey || !authoringHash) startPrepare();
        return () => {
            restart();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [analysisKey, designKey, tab]);
    useEffect(() => {
        imports.current = {...imports.current, manifest: imports.current.manifest + 1, report: imports.current.report + 1};
        setManifest(null);
        setReport(null);
        setManifestFile({name: '', status: 'idle'});
        setReportFile({name: '', status: 'idle'});
    }, [designKey]);
    // 工作坊存了新装备：装备目录换了，地图分析要按同一份设计重跑。
    const analyzeRef = useRef(analyze);
    analyzeRef.current = analyze;
    useEffect(() => {
        const live = () => mounted.current;
        return onWorkshopSaved(() => {
            if (tabRef.current !== 'map') return;
            const token = restart();
            void analyzeRef.current(() => live() && isCurrent(token));
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, []);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
            restart();
        };
    }, []);

    async function importManifest(file: File) {
        const imported = ++imports.current.manifest,
            key = designKey,
            hash = authoringHash;
        setManifest(null);
        setManifestFile({name: file.name, status: 'reading'});
        try {
            const value = await readRuntimeManifest(file, hash);
            if (!importLanded(imported, imports.current.manifest, key, liveKey())) return;
            setManifest({key, value: value.manifest, hash: value.hash});
            setManifestFile({name: file.name, status: 'ready'});
        } catch (failure) {
            if (!importLanded(imported, imports.current.manifest, key, liveKey())) return;
            const message = errorMessage(failure);
            setManifest(null);
            setManifestFile({name: file.name, status: 'error', message});
            notify(message, {id: 'map-balance-manifest-error'});
        }
    }
    async function importReport(file: File) {
        const imported = ++imports.current.report,
            key = designKey;
        setReport(null);
        setReportFile({name: file.name, status: 'reading'});
        try {
            const value = await readRuntimeReportFile(file);
            if (!importLanded(imported, imports.current.report, key, liveKey())) return;
            setReport({key, value});
            setReportFile({name: file.name, status: 'ready'});
        } catch (failure) {
            if (!importLanded(imported, imports.current.report, key, liveKey())) return;
            const message = errorMessage(failure);
            setReport(null);
            setReportFile({name: file.name, status: 'error', message});
            notify(message, {id: 'map-balance-report-error'});
        }
    }
    /** 基线报告只用来对照问题，与当前设计无关，换设计也留着。 */
    async function importBaseline(file: File) {
        const imported = ++imports.current.baseline;
        setBaseline(null);
        setBaselineFile({name: file.name, status: 'reading'});
        try {
            const value = await readRuntimeReportFile(file);
            if (imported !== imports.current.baseline || !mounted.current) return;
            setBaseline(value);
            setBaselineFile({name: file.name, status: 'ready'});
        } catch (failure) {
            if (imported !== imports.current.baseline || !mounted.current) return;
            const message = errorMessage(failure);
            setBaselineFile({name: file.name, status: 'error', message});
            notify(message, {id: 'map-balance-baseline-error'});
        }
    }
    /** 读完就清空选择框：同一个文件再选一次也要能重新导入。 */
    const pickFile = (read: (file: File) => Promise<unknown>) => (event: ChangeEvent<HTMLInputElement>) => {
        const input = event.currentTarget,
            file = input.files?.[0];
        input.value = '';
        if (file) void read(file);
    };

    const currentManifest = manifest?.key === designKey ? manifest : null,
        currentReport = report?.key === designKey ? report : null;
    const model = currentReport
        ? runtimePanelModel({report: currentReport.value, manifest: currentManifest, designKey, authoringHash, expeditionId, project, current: !busy && !error})
        : null;
    return (
        <section
            className="map-balance-workspace"
            role="region"
            aria-labelledby="balance-workspace-heading"
            onKeyDown={event => {
                if (!(event.ctrlKey || event.metaKey) && ['KeyW', 'KeyA', 'KeyS', 'KeyD', 'Space'].includes(event.code)) event.stopPropagation();
            }}
        >
            {/* 一行：来源切换在左，结果状态、重新分析与说明在右。页签「平衡」就是标题。 */}
            <header className="mb-3 flex min-w-0 items-center gap-2">
                <h2 className="sr-only" id="balance-workspace-heading">
                    {t('mapBalanceUi.expeditionBalance')}
                </h2>
                <ToggleGroup
                    variant="segmented"
                    size="sm"
                    aria-label={t('mapBalanceUi.expeditionBalance')}
                    className="w-fit"
                    value={[tab]}
                    onValueChange={values => {
                        const next = values[0];
                        if (next === 'map' || next === 'runtime') setTab(next);
                    }}
                >
                    {(['map', 'runtime'] as const).map(name => (
                        <ToggleGroupItem key={name} value={name}>
                            {t(name === 'map' ? 'mapShell.review.estimate' : 'mapShell.review.report')}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
                <span className="min-w-0 flex-1" />
                {tab === 'map' && (
                    <>
                        <span
                            role="status"
                            data-balance-result={resultCurrent ? 'ready' : undefined}
                            className={resultCurrent ? 'text-ui-sm text-fg-3' : 'text-ui-sm text-warn'}
                        >
                            {busy
                                ? t('mapBalanceUi.readingTheMapAndAnalysing')
                                : resultCurrent
                                  ? t('mapShell.review.complete')
                                  : t('mapBalanceUi.noAnalysisResultYet')}
                        </span>
                        {busy ? (
                            <IconButton
                                size="icon-sm"
                                variant="ghost"
                                data-balance-stop=""
                                label={t('mapBalanceUi.cancelAnalysis')}
                                icon={<X />}
                                onClick={() => {
                                    restart();
                                    setBusy(false);
                                }}
                            />
                        ) : (
                            <IconButton
                                size="icon-sm"
                                variant="ghost"
                                data-balance-run=""
                                label={t('mapBalanceUi.analyseAgain')}
                                icon={<RefreshCw />}
                                onClick={startAnalysis}
                            />
                        )}
                        <FieldHelp text={t('mapBalanceUi.helper.intro')} />
                    </>
                )}
            </header>
            <div className="map-balance-body">
                {tab === 'map' ? (
                    <>
                        <MapZoneBalance project={project} analysis={result} data={nativeData} selectZone={selectZone} editZones={editZones} />
                        {error && (
                            <p role="alert" className="text-ui-sm text-danger-ink">
                                {error}
                            </p>
                        )}
                        {busy && <LoadingCard label={t('mapBalanceUi.readingTheMapAndAnalysing')} className="min-h-0 py-2" />}
                        {result && (
                            <BalanceHelper
                                analysis={result}
                                assumptions={assumptions}
                                selectZone={selectZone}
                                calculating={busy || !resultCurrent}
                                calculationError={!!error || (!busy && !resultCurrent)}
                                onChange={(next: MapBalanceAssumptions) =>
                                    changeProject(target => {
                                        target.balance = next;
                                    })
                                }
                            />
                        )}
                    </>
                ) : (
                    <>
                        <BalanceBlock
                            title={
                                <>
                                    {t('mapShell.review.observedResults')}{' '}
                                    <MapInfo title={t('mapReview.runtimeObservationsInfoTitle')}>{t('mapReview.runtimeObservationsInfo')}</MapInfo>
                                </>
                            }
                        >
                            <div className="map-balance-field">
                                <span id="runtime-manifest-label">{t('mapReview.runtimeManifestLabel')}</span>
                                <div className="map-row">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        disabled={busy || !authoringHash}
                                        aria-controls="runtime-manifest-file"
                                        onClick={() => manifestInput.current?.click()}
                                    >
                                        {t('mapReview.chooseRuntimeManifest')}
                                    </Button>
                                    <input
                                        id="runtime-manifest-file"
                                        ref={manifestInput}
                                        hidden
                                        type="file"
                                        accept=".forge"
                                        disabled={busy || !authoringHash}
                                        aria-labelledby="runtime-manifest-label"
                                        onChange={pickFile(importManifest)}
                                    />
                                </div>
                                <ImportStatus state={manifestFile} readyKey="mapReview.runtimeManifestReady" errorKey="mapReview.runtimeManifestError" />
                            </div>
                            <p className="map-help">
                                {busy
                                    ? t('mapBalanceUi.checkingTheCurrentDesignSignature')
                                    : t('mapBalanceUi.thePackageManifestSuppliesTheProjectIdentityThis')}
                            </p>
                            <div className="map-balance-field">
                                <span id="runtime-report-label">{t('mapReview.runtimeReportLabel')}</span>
                                <div className="map-row">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        disabled={busy || !authoringHash}
                                        aria-controls="runtime-report-file"
                                        onClick={() => reportInput.current?.click()}
                                    >
                                        {t('mapReview.chooseRuntimeReport')}
                                    </Button>
                                    <input
                                        id="runtime-report-file"
                                        ref={reportInput}
                                        hidden
                                        type="file"
                                        accept=".forge"
                                        disabled={busy || !authoringHash}
                                        aria-labelledby="runtime-report-label"
                                        onChange={pickFile(importReport)}
                                    />
                                </div>
                                <ImportStatus state={reportFile} readyKey="mapReview.runtimeReportReady" errorKey="mapReview.runtimeReportError" />
                            </div>
                            <div className="map-balance-field">
                                <span id="runtime-baseline-label">
                                    {t('mapReview.runtimeBaselineLabel')}{' '}
                                    <MapInfo title={t('mapReview.runtimeBaselineLabel')}>{t('mapReview.runtimeBaselineInfo')}</MapInfo>
                                </span>
                                <div className="map-row">
                                    <Button
                                        type="button"
                                        variant="secondary"
                                        aria-controls="runtime-baseline-file"
                                        onClick={() => baselineInput.current?.click()}
                                    >
                                        {t('mapReview.chooseRuntimeBaseline')}
                                    </Button>
                                    <input
                                        id="runtime-baseline-file"
                                        ref={baselineInput}
                                        hidden
                                        type="file"
                                        accept=".forge"
                                        aria-labelledby="runtime-baseline-label"
                                        onChange={pickFile(importBaseline)}
                                    />
                                </div>
                                <ImportStatus state={baselineFile} readyKey="mapReview.runtimeBaselineReady" errorKey="mapReview.runtimeReportError" />
                            </div>
                        </BalanceBlock>
                        {currentReport && model && (
                            <RuntimeReportView
                                project={project}
                                report={currentReport.value}
                                model={model}
                                manifestHash={currentManifest?.hash ?? ''}
                                expeditionId={expeditionId}
                                selectZone={selectZone}
                                selectObject={selectObject}
                                baseline={baseline}
                                stillCurrent={target => targetStillCurrent(target, model, designKey, designIdentity(expeditionId, rundown))}
                            />
                        )}
                    </>
                )}
            </div>
        </section>
    );
}
