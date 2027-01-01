import {selectRundownExport} from '../../../forge/map/map-export-selection.ts';
import {setLevelExported} from '../../../forge/map/map-rundown.ts';
import {useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode} from 'react';
import {t, getLanguage} from '../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../shared/i18n/use-language.ts';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {DataBlockIdentityError, type DataBlockIdentityConflict} from '../../../forge/content-pack.ts';
import type {EditorProblem, ProblemField} from '../../../shared/editor/problems.tsx';
import {equipmentNativeIdentity} from '../../../forge/rundown-pack.ts';
import {EquipmentPackageValidationError, type EquipmentPackageIssue} from '../../workshop/package-writer.ts';
import {useExportClose, type ExportDefinition, type ExportStep} from '../../../shared/editor/export-stepper.tsx';
import type {MapExportStage} from './map-export-worker.ts';
import {PackageMapValidationError, type MapPackageValidationIssue} from '../map-package-errors.ts';
import {MapExportWorkerError, MapExportMessageDecodeError} from './map-export-worker-client.ts';
import {MapExportWorkerFailureDetails} from './map-export-worker-failure.tsx';
import {
    equipmentReferenceKey,
    rundownEquipmentIssue,
    formatRundownEquipmentIssue,
    type RundownEquipmentReference
} from '../../../forge/rundown-equipment-reference.ts';
import {rundownPlayerFields} from '../../../forge/map/rundown-player.ts';
import {mapControlText} from '../../../forge/map/map-fields.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {mapRundownEquipmentReferences} from '../../../forge/map/map-consumables.ts';
import {workOriginOf} from '../../../forge/published-project-identity.ts';
import {communityEquipmentCopy, loadRundownEquipmentCatalog} from '../../../shared/storage/rundown-equipment.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {rememberWorkRights} from '../../../shared/storage/work-resources.ts';
import {mapCheckRundown, type MapProblemReader} from '../review/map-native-wave-check.ts';
import {readMapSentryToolLibrary, useMapSentryToolLibrary} from '../review/map-sentry-tools.ts';
import {RundownOverview, RundownBalanceStep} from './map-package-review.tsx';
import {MapPackageOptions, createMapPackageDraft, type MapPackageUi} from './map-package-dialog.tsx';
import {MapPackageSummary, menuPlaceText} from './map-package-summary.tsx';
import {ReloadProfileField} from '../../../shared/editor/export-reload.tsx';
import {desktopHost, inWorkshop} from '../../../shared/desktop-host.ts';
import {registerMapExport} from '../assistant/map-export-commands.ts';
import {presentExportProblems, packageProblems} from './map-export-navigation.tsx';
import {rundownPackageInfo, trialPackageIdentity} from '../../../forge/map/rundown-package.ts';
import {confirmTrialReplaced, TrialPackageNotice} from './trial-package-notice.tsx';
import {documentKeyId} from '../../../shared/storage/document-store.ts';
import {InlineNotice} from '../../../shared/ui/inline-notice.tsx';
import {MapPublicationFields, createMapPublicationDraft, publishMap} from './map-publication.tsx';
import type {EnemyMapLibraryReader, EnemyMapLibraryState} from '../../enemy-editor/enemy-map-library.ts';
import {assertEnemiesNotDependencies, assertEnemyExportReview} from '../review/map-enemy-version.ts';
import {RadioGroup, RadioGroupItem} from '../../../shared/ui/radio-group.tsx';
import {Tabs, TabsContent, TabsList, TabsTrigger} from '../../../shared/ui/tabs.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {DialogClose} from '../../../shared/ui/dialog.tsx';
import {equipmentProjectSchema} from '../../../forge/equipment/workshop-data.ts';
import {MapEquipmentProblemList} from '../library/rundown-weapons.tsx';
import {RundownEquipmentPicker, applyEquipmentSelection, type EquipmentSelectionChange} from './rundown-equipment-picker.tsx';
import type {PublishedProjectSelection} from '../../../shared/api/published-projects.ts';
import {loadLevelResourceScope, resourceEntriesVersion, subscribeResourceEntries} from '../../logic/resource-data.ts';
import {usePublishedProjectBrowser} from '../../../shared/ui/published-project-picker.tsx';
import {useEditor} from '../../../shared/editor/shell.tsx';
import {mapBehaviorIssueField} from '../map-behavior-host.ts';
import {rundownProblemField, openRundownProblem} from '../review/map-problem-navigation.ts';
import {mapExportIssueTarget, mapReloadRejectionField} from '../review/map-export-issues.ts';
import {parseTerminalObjectTarget} from '../../../forge/map/map-level-objects.ts';
import {authoredEnemyReference} from '../../../forge/map/map-enemy-mounts.ts';
import {encodeSelection, type MapSelection} from '../state/map-selection.ts';
import {findUsesInRundown} from '../../where-used/where-used.ts';
import {hitText} from '../../where-used/where-used-button.tsx';
import {
    isMapEquipmentField,
    readMapEquipmentLibrary,
    useMapEquipmentLibrary,
    MapEquipmentValidationError,
    type MapEquipmentProblem,
    type MapEquipmentLibrary as EquipmentLibrary
} from '../review/map-equipment-problems.ts';
import {errorMessage} from '../../../forge/json.ts';

/** 首步挂载就是打开导出；返回首步也重新读取。 */
function EnemyExportStart({read, state, children}: {read: () => Promise<EnemyMapLibraryState>; state: EnemyMapLibraryState; children: ReactNode}) {
    useEffect(() => void read(), [read]);
    return (
        <>
            {children}
            {state.loading && <LoadingCard label={t('enemy.mapLibraryLoading')} className="min-h-0 py-2" />}
            {!!state.error && (
                <div className="grid gap-2">
                    <p role="alert" className="text-ui-sm text-danger-ink">
                        {t('enemy.mapLibraryUnavailable')}
                    </p>
                    <Button size="sm" variant="secondary" onClick={() => void read()}>
                        {t('enemy.mapRefreshLibrary')}
                    </Button>
                </div>
            )}
        </>
    );
}

const equipmentError = (reason: unknown) => errorMessage(reason);
interface EquipmentFocus {
    key: string;
    serial: number;
}

interface ConflictLocation {
    name: string;
    where: string;
    levelId?: string;
    equipmentKey?: string;
}
function conflictLocation(block: DataBlockIdentityConflict['blocks'][number], rundown: MapRundown, library: EquipmentLibrary): ConflictLocation {
    const source = block.source;
    if (source?.expeditionId) {
        const level = rundown.expeditions.find(entry => entry.id === source.expeditionId);
        return {name: block.name, where: level?.project.name ?? t('mapExport.conflictLevelUnavailable'), ...(level ? {levelId: level.id} : {})};
    }
    if (source) {
        // Match the writer's actual primary table and both unchanged source numbers.
        // Displayed equipment categories and unrelated child-block numbers cannot identify a work.
        const selected = (rundown.weapons ?? []).flatMap(reference => {
            const key = equipmentReferenceKey(reference),
                item = library.items.find(row => {
                    try {
                        return equipmentReferenceKey(row.reference) === key;
                    } catch {
                        return false;
                    }
                });
            const parsed = equipmentProjectSchema.safeParse(item?.state);
            if (!parsed.success) return [];
            const primary = equipmentNativeIdentity(parsed.data);
            return primary.type === block.type && primary.id === source.nativeId && primary.id === source.sourceId ? [{key, name: parsed.data.name}] : [];
        });
        if (selected.length === 1) return {name: selected[0]!.name, where: t('mapExport.equipmentPlayer'), equipmentKey: selected[0]!.key};
    }
    return {name: block.name, where: source ? rundown.name : t('mapExport.conflictOtherContent')};
}
function conflictGroups(error: DataBlockIdentityError): readonly DataBlockIdentityConflict[] {
    const seen = new Set<string>();
    return error.conflicts.filter(conflict => {
        const key = JSON.stringify(conflict.blocks.map(block => JSON.stringify([block.id, block.type, block.source])).sort());
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
    });
}
function packageFailureMessage(error: DataBlockIdentityError, rundown: MapRundown, library: EquipmentLibrary): string {
    return [
        t('mapExport.conflictTitle'),
        ...conflictGroups(error).map(conflict =>
            conflict.blocks
                .map(block => {
                    const row = conflictLocation(block, rundown, library);
                    return t('mapExport.conflictRow', {name: row.name, where: row.where});
                })
                .join(t('mapExport.conflictSeparator'))
        )
    ].join('\n');
}
function EquipmentIssueList({issues, rundown, onLocate}: {issues: readonly EquipmentPackageIssue[]; rundown: MapRundown; onLocate: (key: string) => void}) {
    return (
        <section className="grid gap-2" aria-label={t('mapExport.equipmentCheckTitle')}>
            {issues.map(issue => {
                const reference = mapRundownEquipmentReferences(rundown)[issue.index],
                    key = reference ? equipmentReferenceKey(reference) : undefined;
                return (
                    <div key={issue.id} className="grid gap-1 rounded-control border border-line p-3">
                        <p className="m-0 font-medium">{issue.name}</p>
                        {issue.messages.map((message, index) => (
                            <p key={index} className="m-0 text-ui-sm text-danger-ink">
                                {message}
                            </p>
                        ))}
                        {key && (
                            <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => onLocate(key)}>
                                {t('common.action.locate')}
                            </Button>
                        )}
                    </div>
                );
            })}
        </section>
    );
}
/** Navigation is resolved against current identities, never a display name or the worker's old object. */
function mapPackageIssueTarget(rundown: MapRundown, issue: MapPackageValidationIssue): {levelId: string; field: ProblemField} | undefined {
    const location = issue.location,
        level = rundown.expeditions.find(level => level.id === location?.levelId);
    if (!level || !location) return;
    const project = level.project;
    let field: ProblemField | undefined, selection: MapSelection | undefined;
    if (location.behaviorId) {
        const reference = project.behaviors?.references.find(row => row.id === location.behaviorId);
        const mount = project.mounts.find(row => row.behavior === location.behaviorId && (!location.hostId || row.host === location.hostId));
        const host = project.levelObjects.find(row => row.id === mount?.host);
        if (!reference || !mount || !host) return;
        if (reference.behavior && project.behaviors?.definitions.some(row => row.document.id === reference.behavior))
            field = mapBehaviorIssueField({id: reference.id});
        else if (host.category === 'level' || host.category === 'player') field = {object: null, page: 'triggers', field: ''};
        else if (host.category === 'door') {
            if (project.doors.some(door => door.id === host.target)) selection = {type: 'door', id: host.target};
        } else if (['sentry', 'shuttlebox', 'container', 'uplink'].includes(host.category)) {
            if (project.systemObjects?.some(object => object.id === host.target)) selection = {type: 'system-object', id: host.target};
        } else if (host.category === 'terminal') {
            const target = parseTerminalObjectTarget(project, host.target),
                zone = project.zones.find(row => row.id === target?.zoneId);
            const terminals = zone?.nativeFields?.TerminalPlacements;
            if (target && Array.isArray(terminals) && terminals[target.placementIndex])
                selection = {type: 'terminal', id: String(target.placementIndex), roomId: target.zoneId};
        } else {
            const target = mapExportIssueTarget(project, host.target);
            if (target) selection = {id: target.id, type: target.type, roomId: target.roomId};
        }
    } else if (location.enemyId) {
        if (!project.native?.blocks.some(block => block.type === 'Enemy' && block.id === location.enemyId)) return;
        const room = project.rooms.find(room => room.enemySpawns.some(row => authoredEnemyReference(row.typeId)?.id === location.enemyId));
        const fixed = room?.enemySpawns.find(row => authoredEnemyReference(row.typeId)?.id === location.enemyId);
        const budget = project.zones.flatMap(zone => zone.enemies).find(row => authoredEnemyReference(row.typeId)?.id === location.enemyId);
        selection = fixed && room ? {type: 'enemy', id: fixed.id, roomId: room.id} : budget ? {type: 'enemy-budget', id: budget.id} : undefined;
    }
    field ??= selection ? {object: encodeSelection(selection), page: location.enemyId ? 'settings' : 'triggers', field: ''} : undefined;
    return field ? {levelId: level.id, field} : undefined;
}

function EquipmentReferenceFailure({error, rundown, onEquipment}: {error: unknown; rundown: MapRundown; onEquipment: (key: string) => void}) {
    const issue = rundownEquipmentIssue(error);
    if (!issue) return null;
    const uses = findUsesInRundown({key: '', name: rundown.name, rundown}, {kind: 'weapon', documentKey: issue.reference.documentKey}).map(hit => {
        const text = hitText(hit);
        return [text.where, text.detail].filter(Boolean).join(' · ');
    });
    const row = formatRundownEquipmentIssue(issue, {rundownName: rundown.name, uses});
    const key = equipmentReferenceKey(issue.reference),
        selected = mapRundownEquipmentReferences(rundown).some(reference => equipmentReferenceKey(reference) === key);
    return (
        <section className="grid min-w-0 gap-2" data-map-equipment-reference-failure="">
            <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                {row.message}
            </p>
            {row.where && <p className="m-0 text-ui-sm text-fg-2">{row.where}</p>}
            {selected ? (
                <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => onEquipment(key)}>
                    {row.action}
                </Button>
            ) : (
                <p className="m-0 text-ui-sm">{row.action}</p>
            )}
        </section>
    );
}

function ContextualMapFailure({
    error,
    rundown,
    state,
    documentKey,
    revision,
    onEquipment
}: {
    error: PackageMapValidationError;
    rundown: MapRundown;
    state: MapState;
    documentKey: string;
    revision: number;
    onEquipment: (key: string) => void;
}) {
    const editor = useEditor<MapRundown>();
    const current = () =>
        !state.closed && !state.signal.aborted && state.doc.documentId === documentKey && state.doc.revision === revision ? state.doc.rundown : null;
    return (
        <section className="grid gap-2" data-map-source-failure="">
            {error.issues.map((issue, index) => {
                const target = mapPackageIssueTarget(rundown, issue),
                    reference = issue.location?.equipmentReference;
                const key = reference ? equipmentReferenceKey(reference) : undefined;
                const selected = key && mapRundownEquipmentReferences(rundown).some(row => equipmentReferenceKey(row) === key);
                return (
                    <div key={index} className="grid min-w-0 gap-1 rounded-control border border-line p-3">
                        {issue.where && <p className="m-0 font-medium">{issue.where}</p>}
                        {issue.messages.map((message, row) => (
                            <p role="alert" key={row} className="m-0 text-ui-sm text-danger-ink">
                                {message}
                            </p>
                        ))}
                        {issue.diagnostic && (
                            <details className="text-ui-sm text-fg-2">
                                <summary className="w-fit cursor-pointer">{t('editorShell.problemsAuthorDetails')}</summary>
                                <pre className="m-0 overflow-x-auto whitespace-pre-wrap break-all">{issue.diagnostic}</pre>
                            </details>
                        )}
                        {target && (
                            <DialogClose
                                render={<Button size="sm" variant="secondary" className="justify-self-start" />}
                                onClick={() => {
                                    const live = current(),
                                        destination = live && mapPackageIssueTarget(live, issue);
                                    if (!live || !destination) return;
                                    if (state.doc.expeditionId === destination.levelId) {
                                        state.adoptShellSelection(destination.field.object);
                                        editor.locate(destination.field);
                                    } else openRundownProblem(state, live, rundownProblemField(destination.levelId, destination.field).field);
                                }}
                            >
                                {t('mapExport.goFix')}
                            </DialogClose>
                        )}
                        {selected && (
                            <Button
                                size="sm"
                                variant="secondary"
                                className="justify-self-start"
                                onClick={() => {
                                    if (current()) onEquipment(key!);
                                }}
                            >
                                {t('mapExport.goFix')}
                            </Button>
                        )}
                    </div>
                );
            })}
        </section>
    );
}

function ExportEquipmentProblems({
    problems,
    onEquipment,
    state,
    documentKey,
    revision
}: {
    problems: readonly MapEquipmentProblem[];
    onEquipment: (key: string) => void;
    state: MapState;
    documentKey: string;
    revision: number;
}) {
    const close = useExportClose(),
        editor = useEditor<MapRundown>();
    return (
        <MapEquipmentProblemList
            problems={problems}
            onLocate={(key, problem) => {
                if (state.closed || state.signal.aborted || state.doc.documentId !== documentKey || state.doc.revision !== revision || !state.doc.rundown)
                    return;
                const field = problem.field;
                if (!field || isMapEquipmentField(field.field)) {
                    onEquipment(key);
                    return;
                }
                close();
                if (openRundownProblem(state, state.doc.rundown, field.field)) return;
                state.adoptShellSelection(field.object);
                editor.locate(field);
            }}
        />
    );
}

function MapExportFailure({
    error,
    rundown,
    library,
    onEquipment,
    onLevel,
    state,
    documentKey,
    revision
}: {
    error: unknown;
    rundown: MapRundown;
    library: EquipmentLibrary;
    onEquipment: (key: string) => void;
    onLevel: (id: string) => void;
    state: MapState;
    documentKey: string;
    revision: number;
}) {
    if (error instanceof MapEquipmentValidationError)
        return <ExportEquipmentProblems problems={error.problems} onEquipment={onEquipment} state={state} documentKey={documentKey} revision={revision} />;
    if (rundownEquipmentIssue(error)) return <EquipmentReferenceFailure error={error} rundown={rundown} onEquipment={onEquipment} />;
    if (error instanceof PackageMapValidationError && error.issues.some(issue => issue.location || issue.where))
        return <ContextualMapFailure error={error} rundown={rundown} state={state} documentKey={documentKey} revision={revision} onEquipment={onEquipment} />;
    if (error instanceof PackageMapValidationError) return <MapExportWorkerFailureDetails error={error} rundown={rundown} onLevel={onLevel} />;
    // 导出任务自己出的错只在导出向导的失败提示里写一句话；原始数据进浏览器控制台，不给玩家看。
    if (error instanceof MapExportWorkerError || error instanceof MapExportMessageDecodeError) return null;
    if (error instanceof EquipmentPackageValidationError) return <EquipmentIssueList issues={error.issues} rundown={rundown} onLocate={onEquipment} />;
    if (!(error instanceof DataBlockIdentityError))
        return (
            <section className="grid gap-1">
                <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                    {equipmentError(error)}
                </p>
            </section>
        );
    return (
        <section className="grid gap-2" aria-label={t('mapExport.conflictTitle')}>
            <p className="m-0 text-ui-sm text-danger-ink">{t('mapExport.conflictTitle')}</p>
            {conflictGroups(error).map((conflict, index) => (
                <ul key={index} className="m-0 grid list-none gap-2 rounded-control border border-line p-3">
                    {conflict.blocks.map((block, rowIndex) => {
                        const row = conflictLocation(block, rundown, library);
                        return (
                            <li key={rowIndex} className="grid gap-1">
                                <p className="m-0 text-ui-sm">{t('mapExport.conflictRow', {name: row.name, where: row.where})}</p>
                                {row.equipmentKey ? (
                                    <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => onEquipment(row.equipmentKey!)}>
                                        {t('mapExport.goFix')}
                                    </Button>
                                ) : row.levelId ? (
                                    <DialogClose
                                        render={<Button size="sm" variant="secondary" className="justify-self-start" />}
                                        onClick={() => onLevel(row.levelId!)}
                                    >
                                        {t('mapExport.openConflictLevel')}
                                    </DialogClose>
                                ) : null}
                            </li>
                        );
                    })}
                </ul>
            ))}
        </section>
    );
}

const weaponPreview = () => import('../../workshop/weapon-preview.ts').then(module => module.mountEquipmentPreview);
/** The shared community browser stays inside the export dialog. Leaving the step, closing the
 * dialog or cancelling aborts its reads, so a late response cannot add a weapon to another work. */
function CommunityEquipmentBrowser({
    signal,
    onChoose,
    onCancel
}: {
    signal: AbortSignal;
    onChoose: (selection: PublishedProjectSelection) => void;
    onCancel: () => void;
}) {
    const [controller] = useState(() => new AbortController());
    const life = useMemo(() => AbortSignal.any([signal, controller.signal]), [signal, controller]);
    useLayoutEffect(() => () => controller.abort(), [controller]);
    const browser = usePublishedProjectBrowser({kind: 'weapon', signal: life, preview: weaponPreview}, onChoose);
    return (
        <section className="grid min-w-0 gap-3 rounded-control border border-line p-3" aria-label={t('mapExport.communityWeapons')}>
            {browser.body}
            <div className="flex flex-wrap gap-2">
                <Button
                    type="button"
                    variant="outline"
                    onClick={() => {
                        controller.abort();
                        onCancel();
                    }}
                >
                    {t('common.action.cancel')}
                </Button>
                <Button type="button" variant="secondary" disabled={browser.primary.disabled} onClick={browser.primary.onClick}>
                    {browser.primary.label}
                </Button>
            </div>
        </section>
    );
}

function EquipmentPlayerStep({
    state,
    documentKey,
    revision,
    rundown,
    library,
    onChange,
    retry,
    signal,
    onCommunityChoose,
    focus,
    onFocused,
    failure,
    reportedProblems
}: {
    state: MapState;
    documentKey: string;
    revision: number;
    rundown: MapRundown;
    library: EquipmentLibrary;
    focus?: EquipmentFocus;
    onFocused?: () => void;
    failure?: ReactNode;
    reportedProblems: readonly MapEquipmentProblem[];
    onChange: (change: EquipmentSelectionChange) => void;
    retry: () => void;
    signal: AbortSignal;
    onCommunityChoose: (selection: PublishedProjectSelection) => Promise<void>;
}) {
    useLanguage();
    const [browsing, setBrowsing] = useState(false);
    const [requested, setRequested] = useState<EquipmentFocus | undefined>(focus);
    useLayoutEffect(() => {
        if (focus) setRequested(focus);
    }, [focus]);
    useLayoutEffect(() => {
        if (requested) setBrowsing(false);
    }, [requested]);
    const problems = reportedProblems;
    const player = Object.entries(rundown.player ?? {}).filter(([path]) => rundownPlayerFields().some(field => field.path === path));
    return (
        <div className="grid min-w-0 gap-3" data-map-equipment-overview="">
            {failure}
            {!!problems.length && (
                <ExportEquipmentProblems
                    problems={problems}
                    onEquipment={key => setRequested(current => ({key, serial: (current?.serial ?? 0) + 1}))}
                    state={state}
                    documentKey={documentKey}
                    revision={revision}
                />
            )}
            {library.loading && <LoadingCard label={t('mapExport.equipmentLoading')} className="min-h-0 py-2" />}
            {library.error && (
                <div className="grid gap-2">
                    <p role="alert" className="text-danger-ink">
                        {library.error}
                    </p>
                    <Button size="sm" variant="secondary" className="justify-self-start" onClick={retry}>
                        {t('mapExport.equipmentRetry')}
                    </Button>
                </div>
            )}
            {browsing ? (
                <CommunityEquipmentBrowser
                    signal={signal}
                    onCancel={() => setBrowsing(false)}
                    onChoose={async selection => {
                        await onCommunityChoose(selection);
                        setBrowsing(false);
                    }}
                />
            ) : (
                <RundownEquipmentPicker
                    rundown={rundown}
                    library={library}
                    onChange={onChange}
                    onBrowseCommunity={() => setBrowsing(true)}
                    focus={requested}
                    onFocused={() => {
                        setRequested(undefined);
                        onFocused?.();
                    }}
                />
            )}
            <h4>{t('mapExport.playerValues')}</h4>
            {player.length ? (
                <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-1 text-ui-sm">
                    {player.map(([path, value]) => {
                        const field = rundownPlayerFields().find(row => row.path === path);
                        return (
                            <div key={path} className="contents">
                                <dt>{field ? mapControlText('player.' + field.path) : t('mapExport.unknownPlayerValue')}</dt>
                                <dd className="m-0 tabular-nums">{String(value)}</dd>
                            </div>
                        );
                    })}
                </dl>
            ) : (
                <p>{t('mapExport.defaultPlayerValues')}</p>
            )}
        </div>
    );
}

function mapExportScope(documentKey: string, scope: string | null, expeditionId: string | undefined) {
    const level = scope === 'level';
    if (level && !expeditionId?.trim()) return null;
    const id = level ? expeditionId : undefined;
    return {
        expeditionId: id,
        key: 'map:' + documentKey + ':' + (level ? 'level:' + id : 'rundown'),
        identityKey: (level ? 'level:' : 'rundown:') + documentKey + (level ? ':' + id : '')
    };
}

const exportContentTabs = ['levels', 'balance', 'equipment'] as const;
type ExportContentTab = (typeof exportContentTabs)[number];

/** Both map editor definitions use the same export path, with scope only on a level page. */
/** 地图的导出定义，外加导出前就能读出的阻断项（没有可导出的关卡、主菜单位置没选）：
 *  编辑器底部栏「问题」把它们与自己的检查合在一起，和导出检查数到的是同一批。 */
export type MapExportDefinition = ExportDefinition<MapRundown> & {blockers: (rundown: MapRundown) => EditorProblem[]};
export function useMapExportDefinition(
    state: MapState,
    documentKey: string,
    enemyLibrary: EnemyMapLibraryReader,
    expeditionId: string | undefined,
    sharedCheck: MapProblemReader
): MapExportDefinition {
    const sentryTools = useMapSentryToolLibrary(state.doc.rundown!);
    useSyncExternalStore(subscribeResourceEntries, resourceEntriesVersion, resourceEntriesVersion);
    const [, documentRevision, partsRevision, nativeTemplates, native] = useMapStore(
        state,
        current => [current.doc.rundown, current.doc.revision, current.doc.partsRevision, current.doc.nativeTemplates, current.doc.native] as const
    );
    const context = useCallback(() => {
        if (!native) throw Error(t('mapExport.nativeUnavailable'));
        return native.context();
    }, [native]);
    const waveLanguage = useLanguage();
    // 库读取会刷新定义；表单草稿属于作品，不能跟着查询结果重建。
    const {packageUi, publicationDrafts} = useMemo(
        () => ({packageUi: new Map<string, MapPackageUi>(), publicationDrafts: new Map<string, ReturnType<typeof createMapPublicationDraft>>()}),
        [documentKey, expeditionId]
    );
    const [scope, setScope] = useState<string | null>(expeditionId ? 'rundown' : null);
    const currentScope = scope;
    const {library: equipment, refresh: refreshEquipment} = useMapEquipmentLibrary(state, documentKey);
    const equipmentSnapshot = useRef(equipment);
    equipmentSnapshot.current = equipment;
    const [exportFailure, setExportFailure] = useState<{
        error: unknown;
        rundown: MapRundown;
        library: EquipmentLibrary;
        documentKey: string;
        revision: number;
        scope: string | null;
    }>();
    useEffect(() => setExportFailure(undefined), [equipment]);
    const currentExportFailure =
        !state.closed &&
        state.doc.documentId === documentKey &&
        exportFailure?.documentKey === documentKey &&
        exportFailure.revision === documentRevision &&
        exportFailure.scope === scope
            ? exportFailure
            : undefined;
    const [equipmentFocus, setEquipmentFocus] = useState<EquipmentFocus>();
    const [contentTab, setContentTab] = useState<ExportContentTab>('levels');
    const locateEquipment = (key: string) => {
        if (state.closed || state.signal.aborted || state.doc.documentId !== documentKey || state.doc.revision !== documentRevision) return;
        setEquipmentFocus(previous => ({key, serial: (previous?.serial ?? 0) + 1}));
        setContentTab('equipment');
        // The shared stepper owns navigation; activate its already-visited content step on the equipment tab.
        document.querySelector<HTMLButtonElement>('[data-slot=export-steps] button[data-step=content]:not(:disabled)')?.click();
    };
    const renderExportFailure = (error: unknown, rundown: MapRundown) => (
        <MapExportFailure
            error={error}
            rundown={rundown}
            library={equipmentSnapshot.current}
            state={state}
            documentKey={documentKey}
            revision={documentRevision}
            onEquipment={locateEquipment}
            onLevel={id => {
                if (
                    !state.closed &&
                    state.doc.documentId === documentKey &&
                    state.doc.revision === documentRevision &&
                    state.doc.rundown?.expeditions.some(level => level.id === id)
                )
                    state.openExpedition(id, documentKey);
            }}
        />
    );
    const failureDetails = () => (currentExportFailure ? renderExportFailure(currentExportFailure.error, currentExportFailure.rundown) : null);
    const reportExportFailure = (error: unknown, rundown: MapRundown): never => {
        const library = equipmentSnapshot.current;
        if (error instanceof DataBlockIdentityError) error.message = packageFailureMessage(error, rundown, library);
        // 内部诊断（导出任务的原始数据、内部坐标）不放进界面，只留在浏览器控制台，维护者要查时可以取。
        console.error('map export failed', error);
        setExportFailure({error, rundown, library, documentKey, revision: documentRevision, scope});
        throw error;
    };
    const readEquipment = useCallback(() => {
        setExportFailure(undefined);
        void refreshEquipment();
    }, [refreshEquipment]);
    const changeEquipment = (reference: RundownEquipmentReference, checked: boolean) =>
        state.setRundownField(next => {
            const references = next.weapons ?? [],
                key = equipmentReferenceKey(reference);
            if (checked) {
                if (references.some(row => equipmentReferenceKey(row) === key)) return;
                next.weapons = [...references, structuredClone(reference)];
            } else next.weapons = references.filter(row => equipmentReferenceKey(row) !== key);
        });
    const changeEquipmentSelection = (change: EquipmentSelectionChange) =>
        state.setRundownField(next => applyEquipmentSelection(next, equipment.catalog, change));
    // A community weapon becomes the author's own work first; the Rundown only ever names local works.
    const chooseCommunityEquipment = async (selection: PublishedProjectSelection) => {
        if (state.closed || state.signal.aborted || state.doc.documentId !== documentKey || !state.doc.rundown) throw Error(t('mapExport.projectMissing'));
        if (selection.item.kind !== 'weapon' || selection.metadata.kind !== 'weapon') throw Error(t('publishedProjects.mismatch'));
        const catalog = equipment.catalog ?? (await loadRundownEquipmentCatalog(state.signal));
        const reference = await communityEquipmentCopy(catalog, selection.item.project, workOriginOf(selection.metadata), state.signal);
        const references = state.doc.rundown.weapons ?? [],
            key = equipmentReferenceKey(reference);
        if (references.some(row => equipmentReferenceKey(row) === key)) throw Error(t('mapExport.communityWeaponAdded'));
        if (!changeEquipment(reference, true)) throw Error(t('mapExport.saveFailed'));
        readEquipment();
    };
    // The enemy works as the author reviewed them when the export opened (the dialog's content step, or a page command's export_check);
    // the write compares them with a fresh read. The ref is what the write reads, so a review a page command awaits counts at once.
    const [reviewed, setReviewed] = useState<EnemyMapLibraryState>({loading: true});
    const reviewedNow = useRef<EnemyMapLibraryState>({loading: true});
    const readNumber = useRef(0),
        refresh = enemyLibrary.refresh;
    const read = useCallback((): Promise<EnemyMapLibraryState> => {
        setExportFailure(undefined);
        setEquipmentFocus(undefined);
        readEquipment();
        const number = ++readNumber.current;
        const settle = (next: EnemyMapLibraryState) => {
            if (number !== readNumber.current) return reviewedNow.current;
            reviewedNow.current = next;
            setReviewed(next);
            return next;
        };
        settle({loading: true});
        return refresh().then(
            library => settle({library, loading: false}),
            error => settle({loading: false, error})
        );
    }, [refresh, readEquipment]);
    const readState = reviewed.loading || reviewed.error ? reviewed : enemyLibrary;
    const resolvedScope = (scope: string | null) => {
        const resolved = mapExportScope(documentKey, scope, expeditionId);
        if (!resolved) throw Error(t('editorShell.exportLevelRequired'));
        return resolved;
    };
    const levelId = (scope: string | null) => resolvedScope(scope).expeditionId;
    // A wizard redraw reuses its read-only selection. Room materialization can
    // change in place, so its revision invalidates this document-local cache too.
    const selections = useMemo(() => new WeakMap<MapRundown, Map<string | undefined, MapRundown>>(), [documentKey, expeditionId, partsRevision]);
    const selected = useCallback(
        (rundown: MapRundown, scope: string | null): MapRundown => {
            const resolved = mapExportScope(documentKey, scope, expeditionId);
            if (!resolved) throw Error(t('editorShell.exportLevelRequired'));
            const id = resolved.expeditionId;
            let snapshots = selections.get(rundown);
            if (!snapshots) {
                snapshots = new Map();
                selections.set(rundown, snapshots);
            }
            let snapshot = snapshots.get(id);
            if (!snapshot) {
                snapshot = selectRundownExport(rundown, id);
                snapshots.set(id, snapshot);
            }
            return snapshot;
        },
        [selections, documentKey, expeditionId]
    );
    /** A Rundown with no expedition (or none ticked for export) has no export view; `selected` would throw. It is a blocker, not an error. */
    const nothingToExport = (rundown: MapRundown, scope: string | null): EditorProblem | null => {
        if (!mapExportScope(documentKey, scope, expeditionId))
            return {id: 'rundown:level-required', severity: 'blocker', message: t('editorShell.exportLevelRequired', {}, waveLanguage)};
        if (!rundown.expeditions.length)
            return {
                id: 'rundown:no-expedition',
                severity: 'blocker',
                message: t('authoringMessages.mapExportSelection.add_an_expedition_before_exporting_e46199', {}, waveLanguage)
            };
        if (!rundown.expeditions.some(level => (scope === 'level' ? level.id === expeditionId : level.exportEnabled !== false)))
            return {id: 'rundown:empty', severity: 'blocker', message: t('mapExport.noLevels', {}, waveLanguage)};
        return null;
    };
    const draftKey = (scope: string | null) => resolvedScope(scope).key;
    // 主菜单位置和安装包信息只在 Rundown 上存一份（单关导出也用它）：团队名、包名、版本在导出「方式」一步填，其余在概览页改；
    // 导出每次现读。
    const packageUiFor = (scope: string | null) => {
        const key = draftKey(scope);
        let value = packageUi.get(key);
        if (!value) {
            value = {saveAs: false};
            packageUi.set(key, value);
        }
        return value;
    };
    const packageDraft = (rundown: MapRundown, scope: string | null, reload = false) =>
        createMapPackageDraft(
            selected(rundown, scope),
            scope === 'level' ? 'map' : 'rundown',
            packageUiFor(scope),
            reload ? documentKeyId(documentKey) : undefined
        );
    const packageIdentity = (rundown: MapRundown, scope: string | null) => {
        const identity = rundownPackageInfo(selected(rundown, scope)).identity;
        return identity ? identity.team + '-' + identity.name : undefined;
    };
    const publicationDraft = (rundown: MapRundown, scope: string | null) => {
        const key = draftKey(scope);
        let draft = publicationDrafts.get(key);
        if (!draft) {
            draft = createMapPublicationDraft(rundown, levelId(scope));
            publicationDrafts.set(key, draft);
        }
        return draft;
    };
    // 导出只有三步：选择内容 → 共享的检查 → 选择方式与完成。「选择内容」一步里用页签切换关卡、平衡和装备与玩家；
    // 关卡页导出时最上面先选整个 Rundown 还是只这一关。主菜单位置等在 Rundown 概览里填（团队名、包名、版本在「方式」一步）：
    // 没填的当成阻断项放进「检查」一步，每条带「去概览改」；游戏包的安装包摘要在「选择方式」里。
    const steps = (rundown: MapRundown, scope: string | null): ExportStep[] => {
        const scoped = !!mapExportScope(documentKey, scope, expeditionId);
        const id = scoped ? levelId(scope) : undefined,
            selection = scoped && !nothingToExport(rundown, scope) ? selected(rundown, scope) : null;
        const scopeChoice =
            expeditionId || scope === 'level' ? (
                <RadioGroup
                    aria-label={t('editorShell.exportScope')}
                    value={scope}
                    onValueChange={value => setScope(String(value))}
                    className="grid w-full grid-cols-2 gap-2 max-sm:grid-cols-1"
                >
                    {(['rundown', 'level'] as const).map(value => (
                        <label key={value} className="flex min-w-0 items-start gap-3 rounded-control border border-line-strong px-3 py-2.5 hover:bg-hover">
                            <RadioGroupItem value={value} />
                            <span className="text-ui font-medium">{t(value === 'level' ? 'mapShell.exportLevel' : 'mapShell.exportRundown')}</span>
                        </label>
                    ))}
                </RadioGroup>
            ) : null;
        const overview = scoped ? (
            <RundownOverview
                rundown={rundown}
                expeditionId={id}
                loadNativeContext={context}
                onLevelSelection={scope === 'level' ? undefined : (levelId, checked) => state.setRundownField(next => setLevelExported(next, levelId, checked))}
            />
        ) : null;
        const tab = selection ? contentTab : 'levels';
        const body = !scoped ? (
            <p role="alert" className="text-ui-sm text-danger-ink">
                {t('editorShell.exportLevelRequired')}
            </p>
        ) : !selection ? (
            overview
        ) : (
            <Tabs size="sm" value={tab} onValueChange={value => setContentTab(value as ExportContentTab)} className="min-w-0 gap-3" data-export-content={tab}>
                <TabsList aria-label={t('mapExport.content')}>
                    {exportContentTabs.map(value => (
                        <TabsTrigger key={value} value={value} data-export-tab={value}>
                            {t('mapExport.contentTab.' + value)}
                        </TabsTrigger>
                    ))}
                </TabsList>
                <TabsContent value="levels">{overview}</TabsContent>
                <TabsContent value="balance">
                    <RundownBalanceStep rundown={selection} expeditionId={id} loadNativeContext={context} />
                </TabsContent>
                <TabsContent value="equipment">
                    <EquipmentPlayerStep
                        state={state}
                        documentKey={documentKey}
                        revision={documentRevision}
                        rundown={selection}
                        library={equipment}
                        onChange={changeEquipmentSelection}
                        retry={readEquipment}
                        signal={state.signal}
                        onCommunityChoose={chooseCommunityEquipment}
                        focus={equipmentFocus}
                        onFocused={() => setEquipmentFocus(undefined)}
                        failure={currentExportFailure?.error instanceof MapEquipmentValidationError ? undefined : failureDetails()}
                        reportedProblems={
                            currentExportFailure?.error instanceof MapEquipmentValidationError
                                ? currentExportFailure.error.problems
                                : sharedCheck.all(rundown).filter(row => row.id.startsWith('equipment:'))
                        }
                    />
                </TabsContent>
            </Tabs>
        );
        return [
            {
                id: 'content',
                title: t('mapExport.content'),
                incomplete: !scoped ? t('editorShell.exportLevelRequired') : undefined,
                requiredFor: ['mod', 'community'] as const,
                render: () => (
                    <EnemyExportStart read={read} state={readState}>
                        <div className="grid min-w-0 gap-4">
                            {scopeChoice}
                            {body}
                        </div>
                    </EnemyExportStart>
                )
            }
        ];
    };
    const assertExportCurrent = () => {
        state.signal.throwIfAborted();
        if (state.closed || state.doc.documentId !== documentKey) throw Error(t('mapExport.projectMissing'));
        if (
            state.doc.revision !== documentRevision ||
            state.doc.native !== native ||
            state.doc.nativeTemplates !== nativeTemplates ||
            getLanguage() !== waveLanguage
        )
            throw Error(t('mapPublication.changed'));
    };
    /** The export's check on reads it awaited itself (equipment, enemy works, sentry tools, level resources), never on what the last render
     *  happened to hold: the write and the page command's export_check both use it, so neither sees a read still in flight. A read that fails
     *  after rows were collected is added to them (MapEquipmentValidationError), not put in their place. */
    async function settledCheck(rundown: MapRundown, scope: string | null) {
        assertExportCurrent();
        const selection = selected(rundown, scope);
        const fresh = await readMapEquipmentLibrary(selection, state.signal, equipmentSnapshot.current);
        assertExportCurrent();
        equipmentSnapshot.current = fresh;
        let problems: EditorProblem[] = [];
        try {
            let library;
            try {
                library = await refresh();
            } catch {
                throw Error(t('enemy.mapLibraryUnavailable'));
            }
            assertExportCurrent();
            const toolLibrary = selection.expeditions.some(entry => entry.project.systemObjects?.some(object => object.tool))
                ? await readMapSentryToolLibrary(selection, state.signal)
                : undefined;
            assertExportCurrent();
            await Promise.all(selection.expeditions.map(level => loadLevelResourceScope(rundown, level.id, state.signal)));
            assertExportCurrent();
            const {version: _version, ...equipmentContent} = fresh;
            problems = await latest.current.sharedCheck.ensure(selection, state.signal, {
                equipment: equipmentContent,
                enemyLibrary: {library, loading: false},
                sentryTools: toolLibrary ? {library: toolLibrary, loading: false} : sentryTools,
                native: {packageIdentity: packageIdentity(rundown, scope)}
            });
            assertExportCurrent();
            return {selection, library, problems};
        } catch (error) {
            throw new MapEquipmentValidationError([...problems, {id: 'map:write-read-failed', severity: 'blocker', message: equipmentError(error)}]);
        }
    }
    async function verifyBeforeWrite(rundown: MapRundown, scope: string | null = currentScope) {
        const {selection, library, problems} = await settledCheck(rundown, scope);
        try {
            if (problems.some(problem => problem.severity === 'blocker')) throw new MapEquipmentValidationError(problems);
            assertEnemyExportReview(
                selection.expeditions.map(entry => entry.project),
                reviewedNow.current,
                {library, loading: false}
            );
            assertEnemiesNotDependencies(
                selection.expeditions.map(entry => entry.project),
                library,
                rundown.packageSettings?.extraDependencies ?? []
            );
            assertExportCurrent();
        } catch (error) {
            if (error instanceof MapEquipmentValidationError) throw error;
            // A late source read cannot erase the complete list already collected for this snapshot.
            throw new MapEquipmentValidationError([...problems, {id: 'map:write-read-failed', severity: 'blocker', message: equipmentError(error)}]);
        }
    }

    const check = useCallback(
        (rundown: MapRundown): EditorProblem[] => {
            const empty = nothingToExport(rundown, scope);
            if (empty) return [empty];
            const ids = selected(rundown, scope).expeditions.map(level => level.id);
            return [
                ...packageProblems(selected(rundown, scope), state),
                ...presentExportProblems(
                    sharedCheck
                        .all(rundown)
                        .filter(row => !rundown.expeditions.some(level => row.id.startsWith(level.id + ':')) || ids.some(id => row.id.startsWith(id + ':'))),
                    selected(rundown, scope),
                    {state, documentKey, revision: documentRevision}
                )
            ];
        },
        [sharedCheck, scope, expeditionId, selected, waveLanguage, state, documentKey, documentRevision]
    );
    const checkRevision = useMemo(() => ({}), [check]);
    // 游戏包和社区发布各有一份完整检查：安装包信息没填好的阻断项排在最前，其余是关卡与装备的问题；作者诊断详情不放进导出窗口。
    // 检查所需的内容（装备、敌人、模块、哨兵工具）读完才开始检查，只跑一次；没读完时导出里写「正在加载」，不先跑一遍不完整的检查。
    // 检查本身通过 latest 读最新的读取结果，所以这些内容陆续到达不会让检查函数换身份、被反复取消重启。
    const resourcesReady = !equipment.loading && !enemyLibrary.loading && !sentryTools.loading;
    const latest = useRef({sharedCheck});
    latest.current = {sharedCheck};
    const checkFor = useCallback(
        (destination: 'mod' | 'community') =>
            async (rundown: MapRundown, given: string | null, signal: AbortSignal): Promise<EditorProblem[]> => {
                // The dialog passes no scope (its own choice is `scope`); the page command names one.
                const scope = given ?? currentScope;
                const lifetime = AbortSignal.any([signal, state.signal]);
                const empty = nothingToExport(rundown, scope);
                if (empty) return [empty];
                try {
                    lifetime.throwIfAborted();
                    assertExportCurrent();
                    rundown = mapCheckRundown(rundown);
                    const selection = selected(rundown, scope);
                    await Promise.all(selection.expeditions.map(level => loadLevelResourceScope(rundown, level.id, lifetime)));
                    lifetime.throwIfAborted();
                    assertExportCurrent();
                    const {sharedCheck: reader} = latest.current;
                    const rows = await reader.ensure(selection, lifetime, {native: {packageIdentity: packageIdentity(rundown, scope)}});
                    lifetime.throwIfAborted();
                    assertExportCurrent();
                    return [...packageProblems(selection, state), ...presentExportProblems(rows, selection, {state, documentKey, revision: documentRevision})];
                } catch (error) {
                    if (!lifetime.aborted) console.error('Export check failed', error);
                    return [
                        {
                            id: 'wave:data-unavailable',
                            severity: 'blocker',
                            message: t(
                                'mapWaves.check.dataUnavailable',
                                {detail: lifetime.aborted ? t('logic.replayStatus.cancelled', {}, waveLanguage) : equipmentError(error)},
                                waveLanguage
                            )
                        }
                    ];
                }
            },
        [scope, expeditionId, selected, state, documentKey, documentRevision, native, nativeTemplates, waveLanguage]
    );
    /** The game package and 「装进游戏」: one check, one build; `reload` installs into the chosen profile instead of saving a file. */
    async function runPackage(
        rundown: MapRundown,
        scope: string | null,
        onProgress: ((progress: {steps: readonly string[]; step: number}) => void) | undefined,
        reload: boolean
    ) {
        const stages: readonly MapExportStage[] = ['check', 'save', 'rooms', 'equipment', 'data', 'compile', 'validate', 'refresh', 'download'];
        const steps = stages.map(stage => t('mapExport.progress.' + stage));
        const progress = (stage: MapExportStage) => onProgress?.({steps, step: stages.indexOf(stage)});
        setExportFailure(undefined);
        try {
            progress('check');
            // 试装不经过导出窗口里的「选择内容」一页，敌人作品在这里读一次。
            if (reload) {
                const profile = await desktopHost()!.chosenProfile();
                if (!profile) throw Error(t('mapPackageUi.reloadNoProfile'));
                await read();
                await confirmTrialReplaced(profile, selected(rundown, scope), trialPackageIdentity(selected(rundown, scope), documentKeyId(documentKey)));
            }
            await verifyBeforeWrite(rundown, scope);
            assertExportCurrent();
            await state.exportPackage(levelId(scope), packageDraft(rundown, scope, reload), progress);
        } catch (error) {
            reportExportFailure(error, rundown);
        }
    }
    const checkMod = useMemo(() => checkFor('mod'), [checkFor]),
        checkCommunity = useMemo(() => checkFor('community'), [checkFor]);
    // Keep destination identity stable across live resource notifications. Private check views
    // own their scopes and never replace or notify the live editor's resource registration.
    const destinations = useMemo<ExportDefinition<MapRundown>['destinations']>(
        () => ({
            // 备份总是整份 Rundown（`.rundown.forge`），连同它用到的本机房间与装备；单关不另出备份。
            backup: {
                run: async () => {
                    state.signal.throwIfAborted();
                    if (state.closed || state.doc.documentId !== documentKey) throw Error(t('mapExport.projectMissing'));
                    if (!state.doc.drafts.commitAll().ok) throw Error(t('mapExport.saveFailed'));
                    if (!state.doc.rundown) throw Error(t('mapExport.projectMissing'));
                    const revision = state.doc.revision,
                        snapshot = structuredClone(state.doc.rundown);
                    const {downloadRundownBackup} = await import('../assistant/map-assistant.ts');
                    await downloadRundownBackup(snapshot, () => {
                        state.signal.throwIfAborted();
                        if (state.closed || state.doc.documentId !== documentKey || state.doc.revision !== revision) throw Error(t('mapPublication.changed'));
                    });
                }
            },
            // 「装进游戏」只在本地工坊：与游戏包同一份检查与打包，装进所选档案，开着的游戏马上换上；不要团队名，不占版本号。
            ...(inWorkshop()
                ? {
                      reload: {
                          effect: menuPlaceText,
                          ready: async () => (await desktopHost()!.chosenProfile()) !== null,
                          check: checkMod,
                          loading: resourcesReady ? undefined : t('mapExport.exportLoading'),
                          details: (rundown: MapRundown) =>
                              nothingToExport(rundown, scope) ? null : (
                                  <>
                                      {failureDetails()}
                                      {menuPlaceText(rundown) && (
                                          <p className="m-0 text-ui text-fg-1">{t('mapPackageUi.reloadPlace', {place: menuPlaceText(rundown)!})}</p>
                                      )}
                                      <ReloadProfileField
                                          nativeOnly={rundown.packageSettings?.menuMode === 'mtfo'}
                                          version={trialPackageIdentity(selected(rundown, scope), documentKeyId(documentKey)).version}
                                          exported={!!rundownPackageInfo(selected(rundown, scope)).exportedVersion}
                                      />
                                  </>
                              ),
                          run: (rundown: MapRundown, given: string | null, onProgress?: (progress: {steps: readonly string[]; step: number}) => void) =>
                              runPackage(rundown, given ?? scope, onProgress, true)
                      }
                  }
                : {}),
            mod: {
                check: checkMod,
                loading: resourcesReady ? undefined : t('mapExport.exportLoading'),
                details: rundown =>
                    nothingToExport(rundown, scope) ? null : (
                        <>
                            {failureDetails()}
                            {inWorkshop() && <TrialPackageNotice rundown={selected(rundown, scope)} />}
                            <MapPackageSummary state={state} rundown={selected(rundown, scope)} kind={scope === 'level' ? 'map' : 'rundown'} />
                            <MapPackageOptions ui={packageUiFor(scope)} />
                        </>
                    ),
                run: (rundown, given, onProgress) => runPackage(rundown, given ?? scope, onProgress, false)
            },
            community: {
                check: checkCommunity,
                loading: resourcesReady ? undefined : t('mapExport.exportLoading'),
                details: rundown =>
                    nothingToExport(rundown, scope) ? null : (
                        <>
                            {failureDetails()}
                            <MapPublicationFields
                                draft={publicationDraft(rundown, scope)}
                                documentId={documentKey}
                                expeditionId={levelId(scope)}
                                rundown={selected(rundown, scope)}
                            />
                        </>
                    ),
                run: async rundown => {
                    setExportFailure(undefined);
                    try {
                        await verifyBeforeWrite(rundown);
                        assertExportCurrent();
                        const {rights} = await publishMap(
                            selected(rundown, scope),
                            documentKey,
                            levelId(scope),
                            publicationDraft(rundown, scope),
                            state.signal,
                            {draft: packageDraft(rundown, scope), build: () => state.buildPackage(levelId(scope), packageDraft(rundown, scope))}
                        );
                        // 公开时选的来源写回作品里的那一份，下次公开直接带出。
                        if (rights.size)
                            state.editRundown(draft => {
                                rememberWorkRights(draft, rights);
                            });
                    } catch (error) {
                        reportExportFailure(error, rundown);
                    }
                }
            }
        }),
        [checkMod, checkCommunity, resourcesReady, currentExportFailure, packageUi, publicationDrafts, refresh, reviewed, scope]
    );
    const definition: MapExportDefinition = {
        steps: rundown => steps(rundown, scope),
        check,
        checkRevision,
        destinations,
        packTest: true,
        reloadLocator: rundown => row => mapReloadRejectionField(rundown, row),
        blockers: rundown => {
            const empty = nothingToExport(rundown, scope);
            return empty ? [empty] : packageProblems(selected(rundown, scope), state);
        }
    };
    // The page commands export through this same definition (export_check, export_package); the dialog's choices are set on the scope's ui.
    useEffect(() =>
        registerMapExport(state, {
            definition,
            levelScoped: !!expeditionId,
            check: async (rundown, given) => {
                const scope = given ?? currentScope;
                const empty = nothingToExport(rundown, scope);
                if (empty) return [empty];
                // What opening the dialog does: the author's enemy works are read as reviewed, and the write compares them with a fresh read.
                const outcome = await read();
                if (outcome.error) throw Error(t('enemy.mapLibraryUnavailable'), {cause: outcome.error});
                let selection = selected(rundown, scope),
                    rows: readonly EditorProblem[];
                try {
                    ({selection, problems: rows} = await settledCheck(rundown, scope));
                } catch (error) {
                    if (!(error instanceof MapEquipmentValidationError)) throw error;
                    rows = error.problems;
                }
                return [...packageProblems(selection, state), ...presentExportProblems(rows, selection, {state, documentKey, revision: documentRevision})];
            },
            packageProblem: (rundown, scope, reload) => {
                const problem = packageDraft(rundown, scope, reload).fields.problem;
                return problem ? t(problem as never) : null;
            }
        })
    );
    return definition;
}
