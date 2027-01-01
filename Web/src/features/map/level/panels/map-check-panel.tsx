import {useEffect, useMemo, useState, useSyncExternalStore, type ReactNode} from 'react';
import {Wrench} from 'lucide-react';
import {t} from '../../../../shared/i18n/i18n.ts';
import {Button} from '../../../../shared/ui/button.tsx';
import {ChangeList} from '../../../../shared/editor/change-list.tsx';
import {persistMapProject} from '../../../../forge/map/map-room-references.ts';
import {documentKeyId} from '../../../../shared/storage/document-store.ts';
import {zoneTitle} from '../../../../forge/map/map-zone-alias.ts';
import {elevatorExtraction} from '../../../../forge/map/map-extraction.ts';
import {nativeNumber} from '../../../../forge/map/map-native-values.ts';
import {blockFor} from '../../../../forge/map/map-native-lookup.ts';
import {listObjectiveContexts} from '../../../../forge/map/map-native-objective-context.ts';
import {editObjective} from '../map-startup-panel.tsx';
import {useNativePanel} from '../../state/map-panel-data.ts';
import {PanelCard} from './map-panel-card.tsx';
import {exportChanges, exportSnapshotsRevision, readExportBaseline, subscribeExportSnapshots, type Doc} from '../../review/map-export-diff.ts';
import {Tabs, TabsList, TabsTrigger} from '../../../../shared/ui/tabs.tsx';
import type {EditorContext} from '../../../../shared/editor/definition.ts';
import type {MapRundown} from '../../../../forge/map/map-document.ts';
import type {EnemyMapLibraryReader} from '../../../enemy-editor/enemy-map-library.ts';
import {useMapStore, type MapState} from '../../state/map-state.ts';
import type {MapProblemsTab} from '../../state/map-view.ts';
import {decodeSelection, encodeSelection} from '../../state/map-selection.ts';
import {closeSummaryDialogs} from '../../map-summary-dialog.ts';
import {MapEnemyReview, RouteReview} from '../../review/map-review.tsx';
import {BalancePanel} from '../../review/map-balance-panel.tsx';
import {locateProgression, progressionObjectForProblemField} from '../../review/map-progression-locate.ts';
import type {NativeWaveProblemReader} from '../../review/map-native-wave-check.ts';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);

/** 「问题」页（顶栏「检查」的第一页与底部栏是同一份）：阻断与建议，每条可定位、能直接改的带「去改」。点问题选中对象、翻到那一页并聚焦字段。 */
export function MapProblemsPage({
    state,
    context,
    enemyLibrary,
    nativeWaveProblems
}: {
    state: MapState;
    context: EditorContext<MapRundown>;
    enemyLibrary: EnemyMapLibraryReader;
    nativeWaveProblems: NativeWaveProblemReader;
}) {
    useMapStore(state, s => [s.doc.project, s.doc.rundown] as const);
    if (!state.doc.project || !state.doc.rundown) return null;
    const done = (): Promise<boolean> => {
        closeSummaryDialogs();
        return Promise.resolve(state.doc.drafts.commitAll().ok);
    };
    // 检查器各页在外壳渲染时读地图的选中：先经已有的桥同步选中，目标检查器打开时就已选好对象。
    const localContext: EditorContext<MapRundown> = {
        ...context,
        locate: field => {
            const project = state.doc.project!;
            const selection = field.object ? decodeSelection(field.object) : null;
            const object = progressionObjectForProblemField(project, field);
            if (object) {
                void locateProgression(state, object, done).then(ok => {
                    if (!ok) return;
                    context.locate({...field, object: state.shellSelection() ?? ''});
                    state.revealViewport();
                });
            } else
                void done().then(async ok => {
                    if (!ok) return;
                    if (selection) await state.focusSelection(selection);
                    else state.adoptShellSelection(null);
                    context.locate(field);
                });
        }
    };
    return (
        <MapEnemyReview
            state={state}
            context={localContext}
            enemyLibrary={enemyLibrary}
            expeditionId={state.doc.expeditionId ?? undefined}
            nativeWaveProblems={nativeWaveProblems}
        />
    );
}

/** 顶栏「检查」打开的右侧大面板：「问题 / 路线 / 平衡 / 改动」四页，页签贴在面板顶上，每次打开先看问题。 */
export function MapCheckPanel({state, context, problems}: {state: MapState; context: EditorContext<MapRundown>; problems: ReactNode}) {
    useMapStore(state, s => [s.view.problemsTab, s.doc.project, s.doc.rundown] as const);
    const project = state.doc.project,
        rundown = state.doc.rundown;
    // 别处点名的一页（开局卡的「平衡」）只认一次：翻过去后还原，下次打开仍先看问题。
    const asked = state.view.problemsTab;
    const [tab, setTab] = useState<MapProblemsTab | 'problems'>('problems');
    useEffect(() => {
        if (asked === 'route') return;
        setTab(asked);
        state.view.setProblemsTab('route');
    }, [asked, state]);
    if (!project || !rundown) return null;
    // 在平衡表里勾了几个区域：在检查器里多选它们，一起改共有的设置。
    const editZones = (ids: readonly string[]) => {
        context.select(ids.map(id => encodeSelection({id, type: 'zone'})));
        context.reveal('inspector');
    };
    return (
        <Tabs value={tab} onValueChange={value => setTab(value as MapProblemsTab | 'problems')} className="grid min-w-0 content-start gap-0" data-panel="check">
            <TabsList className="sticky top-0 z-10 w-full justify-start border-b border-line bg-panel px-2">
                <TabsTrigger value="problems" data-check-tab="problems">
                    {ts('problems.list')}
                </TabsTrigger>
                <TabsTrigger value="route" data-check-tab="route">
                    {ts('problems.route')}
                </TabsTrigger>
                <TabsTrigger value="balance" data-check-tab="balance">
                    {ts('problems.balance')}
                </TabsTrigger>
                <TabsTrigger value="changes" data-check-tab="changes">
                    {ts('problems.changes')}
                </TabsTrigger>
            </TabsList>
            <div className="min-w-0 p-3">
                {tab === 'problems' ? (
                    <div className="grid min-w-0 gap-3">
                        <MapCheckQuickFixes state={state} />
                        {problems}
                    </div>
                ) : tab === 'route' ? (
                    <RouteReview state={state} />
                ) : tab === 'changes' ? (
                    <ChangesPage state={state} />
                ) : (
                    <BalancePanel
                        project={project}
                        rundown={rundown}
                        loadNativeContext={() => state.doc.native!.context()}
                        changeProject={update => state.change(update)}
                        selectZone={id => void state.focusSelection({id, type: 'zone'})}
                        selectObject={id => state.selectAuthorObject(id)}
                        editZones={editZones}
                    />
                )}
            </div>
        </Tabs>
    );
}

/** 检查页顶部的 1 键常见修复：缺少撤离设置、Type 0 HSU 目标缺少激活扫描。 */
function MapCheckQuickFixes({state}: {state: MapState}) {
    const project = state.doc.project;
    const {view, data, mutate} = useNativePanel(state);
    if (!project) return null;
    const missingExtraction = project.extraction === null;
    const hsuIds =
        view && data
            ? listObjectiveContexts(view, data)
                  .map(ctx => nativeNumber(ctx.reference?.DataBlockId))
                  .filter((id): id is number => id !== undefined)
                  .filter(id => {
                      const block = blockFor(view, data, 'WardenObjective', id);
                      return block && nativeNumber(block.Type) === 0 && (nativeNumber(block.ChainedPuzzleToActive) ?? 0) === 0;
                  })
            : [];
    if (!missingExtraction && !hsuIds.length) return null;
    return (
        <PanelCard icon={Wrench} tone="warn" title={ts('check.quickFixesTitle')} data-check-quick-fixes="">
            <div className="flex flex-wrap gap-2">
                {missingExtraction ? (
                    <Button
                        size="sm"
                        variant="secondary"
                        data-quick-fix="extraction"
                        onClick={() => state.change(next => void (next.extraction = elevatorExtraction()))}
                    >
                        {ts('check.fixExtraction')}
                    </Button>
                ) : null}
                {hsuIds.length ? (
                    <Button
                        size="sm"
                        variant="secondary"
                        data-quick-fix="hsu-scan"
                        onClick={() =>
                            mutate(draft => {
                                for (const id of hsuIds)
                                    editObjective(draft, data!, id, row => {
                                        row.ChainedPuzzleToActive = 10;
                                    });
                            })
                        }
                    >
                        {ts('check.fixHsuScan')}
                    </Button>
                ) : null}
            </div>
        </PanelCard>
    );
}

/** 「改动」：这一关相对上次导出改了什么（快照在本机，导出时记下）。没导出过就只写一句。 */
function ChangesPage({state}: {state: MapState}) {
    useMapStore(state, s => [s.doc.rundown, s.doc.expeditionId] as const);
    const rundown = state.doc.rundown,
        expeditionId = state.doc.expeditionId,
        documentId = state.doc.documentId && documentKeyId(state.doc.documentId),
        store = state.doc.exportSnapshots;
    const snapshots = useSyncExternalStore(subscribeExportSnapshots, exportSnapshotsRevision);
    const [baseline, setBaseline] = useState<{key: string; doc: Doc | null} | null>(null);
    const key = documentId && expeditionId && store ? documentId + '\u0000' + expeditionId : null;
    useEffect(() => {
        if (!key || !store) return;
        let live = true;
        void readExportBaseline(store, documentId!, expeditionId!).then(doc => {
            if (live) setBaseline({key, doc});
        });
        return () => {
            live = false;
        };
    }, [key, store, snapshots]);
    const before = baseline?.key === key ? baseline.doc : null;
    const rows = useMemo(() => {
        const entry = rundown?.expeditions.find(row => row.id === expeditionId);
        if (!before || !entry || !rundown) return null;
        try {
            return exportChanges(before, persistMapProject(entry.project, rundown.roomLibrary), zoneTitle);
        } catch {
            return null;
        }
    }, [before, rundown, expeditionId]);
    if (!rows)
        return (
            <p className="m-0 text-ui-sm text-fg-3" role="status" data-changes-empty="never">
                {ts('changes.neverExported')}
            </p>
        );
    const groups = (['rooms', 'zones', 'waves', 'settings'] as const).map(group => ({
        id: group,
        title: group === 'settings' ? undefined : ts('changes.group.' + group),
        rows: rows
            .filter(row => row.group === group)
            .map(row => ({id: row.id, label: row.name || ts('changes.group.settings'), value: ts('changes.' + row.kind)}))
    }));
    return <ChangeList groups={groups} data-map-changes={rows.length} />;
}
