import {useEffect, useRef, useState} from 'react';
import {ArrowRight, Info} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Badge} from '../../../shared/ui/badge.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {settled} from '../../../forge/storage/transaction-settle.ts';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {ProblemList, type EditorProblem} from '../../../shared/editor/problems.tsx';
import type {EditorContext} from '../../../shared/editor/definition.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {useMapStore, type MapSelection, type MapState} from '../state/map-state.ts';
import {selectionRelations, type MapRelationRow} from '../canvas/map-plan-relations.ts';
import {MapFieldHeading} from '../map-info.tsx';
import {NativeSidebar} from '../inspector/map-native-editor.tsx';
import {RouteGraph} from './map-analysis-view.tsx';
import {prototypeById} from '../../../forge/enemy/enemy-editor-model.ts';
import {updateAuthoredEnemy} from '../../../forge/map/map-enemy-candidates.ts';
import {loadEnemyMapVariant} from '../../enemy-editor/enemy-map-variant.ts';
import type {EnemyMapLibraryReader} from '../../enemy-editor/enemy-map-library.ts';
import {mapEnemyVersionFindings} from './map-enemy-version.ts';
import {mapReadState, type MapReadProblem, type NativeWaveProblemReader} from './map-native-wave-check.ts';
import {hasPositiveRandomDistribution} from './map-problem-presentation.ts';
import {roomGeometryNoteKeys} from '../../../forge/map/map-room-geometry-notes.ts';
import {errorMessage} from '../../../forge/json.ts';

/** 检查的四类内容与右栏「关联」页的关系线列表。 */

const tr = (key: string, params?: Record<string, unknown>) => t('map.' + key, params as never);

/** 审阅里的定位：选中被接受才把画布带到眼前。 */
async function locate(state: MapState, selection: MapSelection): Promise<void> {
    const {documentId, expeditionId} = state.doc;
    if (!(await state.setSelection(selection, {revealInspector: false}))) return;
    if (state.closed || state.doc.documentId !== documentId || state.doc.expeditionId !== expeditionId) return;
    state.revealViewport();
    state.view.frameView();
}

/** 路线：区域树上的区域与边界门。点区域定位到画布，点门翻出它的属性。 */
export function RouteReview({state, onLocate}: {state: MapState; onLocate?: () => void | Promise<boolean>}) {
    useMapStore(state, s => [s.doc.project, s.sel.zoneId] as const);
    const project = state.doc.project!;
    return (
        <section id="map-publish" aria-label={tr('route')} className="grid min-w-0 content-start gap-3">
            <RouteGraph
                project={project}
                zoneId={state.sel.zoneId ?? ''}
                selectZone={id => {
                    onLocate?.();
                    void locate(state, {id, type: 'zone'});
                }}
                selectDoor={id => {
                    onLocate?.();
                    void state.setSelection({id, type: 'door'});
                }}
            />
            <NativeSidebar store={state} section="checks" onLocate={onLocate} />
        </section>
    );
}

/** 关卡和整份 Rundown 共用检查中的版本操作；一个敌人的整组替换只提交一次。 */
function MapWaveReadStatus({problems, retry}: {problems: readonly EditorProblem[]; retry: () => void}) {
    const pending = problems.some(problem => mapReadState(problem) === 'loading'),
        failed = problems.some(problem => mapReadState(problem) === 'failed');
    return (
        <>
            {pending && <LoadingCard label={t('mapWaves.check.loading')} className="min-h-0 py-2" />}
            {failed && (
                <Button size="sm" variant="secondary" className="justify-self-start" onClick={retry}>
                    {t('mapWaves.check.retry')}
                </Button>
            )}
        </>
    );
}

export function MapEnemyReview({
    state,
    context,
    enemyLibrary,
    expeditionId,
    nativeWaveProblems
}: {
    state: MapState;
    context: EditorContext<MapRundown>;
    enemyLibrary: EnemyMapLibraryReader;
    expeditionId?: string;
    nativeWaveProblems: NativeWaveProblemReader;
}) {
    const [busy, setBusy] = useState<string | null>(null),
        [error, setError] = useState('');
    const request = useRef<AbortController | null>(null);
    useEffect(() => () => request.current?.abort(), []);
    const findings =
        !enemyLibrary.loading && !enemyLibrary.error && enemyLibrary.library
            ? context.document.expeditions
                  .filter(entry => !expeditionId || entry.id === expeditionId)
                  .flatMap(entry => mapEnemyVersionFindings(entry.project, enemyLibrary.library!).map(finding => ({entry, finding})))
            : [];
    const rows = findings.flatMap(({entry, finding}) => {
        // The check task prefixes every level row's id with the level id, on the level page as on the Rundown page.
        const problem = context.problems.find(
            problem => (problem as MapReadProblem).code === 'enemy-version:' + finding.blockId && problem.id.startsWith(entry.id + ':')
        );
        return problem ? [{entry, finding, problem}] : [];
    });
    const pending = context.problems.some(problem => mapReadState(problem) === 'loading');
    const other = context.problems.filter(problem => mapReadState(problem) !== 'loading' && !rows.some(row => row.problem.id === problem.id));
    async function update(entryId: string, blockId: string, workId: string) {
        if (busy) return;
        const controller = new AbortController();
        request.current?.abort();
        request.current = controller;
        const documentId = state.doc.documentId;
        const previous = context.document.expeditions.find(entry => entry.id === entryId)?.project.native?.blocks.find(block => block.id === blockId);
        setBusy(entryId + ':' + blockId);
        setError('');
        try {
            const fresh = await enemyLibrary.refresh(),
                matches = fresh.works.filter(work => work.draft.id === workId);
            if (matches.length !== 1 || fresh.problems.some(problem => problem.id === workId)) throw Error(t('enemy.mapWorkUnavailable'));
            const draft = matches[0].draft,
                prototype = prototypeById(fresh.sources.profile, draft.prototypeId);
            if (!prototype) throw Error(t('enemy.mapWorkUnavailable'));
            const variant = await loadEnemyMapVariant(draft, prototype, controller.signal);
            if (controller.signal.aborted) return;
            if (state.closed || state.doc.documentId !== documentId) throw Error(t('enemy.mapPlacementChanged'));
            const apply = (project: MapProject) => {
                if (!previous || JSON.stringify(project.native?.blocks.find(block => block.id === blockId)) !== JSON.stringify(previous))
                    throw Error(t('enemy.mapPlacementChanged'));
                Object.assign(project, updateAuthoredEnemy(project, variant));
            };
            if (state.doc.expeditionId === entryId) state.change(apply);
            else
                state.setRundownField(rundown => {
                    const entry = rundown.expeditions.find(entry => entry.id === entryId);
                    if (!entry) throw Error(t('enemy.mapPlacementChanged'));
                    apply(entry.project);
                });
        } catch (reason) {
            if (!controller.signal.aborted) setError(errorMessage(reason));
        } finally {
            if (!controller.signal.aborted) setBusy(null);
        }
    }
    return (
        <div className="grid w-full min-w-0 gap-3" data-map-enemy-review>
            <MapWaveReadStatus problems={context.problems} retry={nativeWaveProblems.retry} />
            {/* 「仅为预览」这类须知缩成小标记，全文在悬停提示里。 */}
            <div className="flex flex-wrap gap-1">
                <PreviewMark
                    label={t('mapRules.geometryPreviewShort')}
                    detail={
                        state.doc.project
                            ? roomGeometryNoteKeys(state.doc.project)
                                  .map(key => t(key))
                                  .join(' ')
                            : t('mapRules.geometryPreview')
                    }
                />
                {state.doc.project && hasPositiveRandomDistribution(state.doc.project) && (
                    <PreviewMark label={t('mapRules.enemyBudgetShort')} detail={t('mapRules.enemyBudget')} />
                )}
            </div>
            {(other.length > 0 || (!rows.length && !pending)) && (
                <ProblemList
                    problems={other}
                    onLocate={problem => {
                        if (problem.field) context.locate(problem.field);
                    }}
                />
            )}
            {rows.map(({entry, finding, problem}) => (
                <div key={problem.id} className="grid min-w-0 gap-1" data-enemy-version={finding.status}>
                    <ProblemList
                        problems={[problem]}
                        onLocate={() => {
                            if (problem.field) context.locate(problem.field);
                        }}
                    />
                    {(finding.status === 'stale' || finding.status === 'unversioned') && (
                        <Button
                            size="sm"
                            variant="secondary"
                            className="justify-self-start"
                            disabled={!!busy}
                            onClick={() => void update(entry.id, finding.blockId, finding.workId)}
                        >
                            {t('enemy.mapUpdateLatest')}
                        </Button>
                    )}
                </div>
            ))}
            {!!error && (
                <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                    {error}
                </p>
            )}
            {!!enemyLibrary.error && (
                <Button
                    size="sm"
                    variant="secondary"
                    disabled={enemyLibrary.loading}
                    onClick={() => void settled(enemyLibrary.refresh()) /* 失败同时写入 enemyLibrary.error，界面已呈现 */}
                >
                    {t('enemy.mapRefreshLibrary')}
                </Button>
            )}
        </div>
    );
}

function PreviewMark({label, detail}: {label: string; detail: string}) {
    return (
        <SimpleTooltip label={detail}>
            <Badge tabIndex={0} aria-label={label + '：' + detail}>
                <Info aria-hidden="true" />
                {label}
            </Badge>
        </SimpleTooltip>
    );
}

/** 右栏「关联」页末尾：画布上的关系线（谁引用谁、谁需要谁）。点一行选中那一头；画布上点中的那条在这里标出。 */
export function MapCanvasRelations({state}: {state: MapState}) {
    useMapStore(state, s => [s.doc.project, s.sel.selection, s.sel.relationKey] as const);
    const project = state.doc.project,
        selection = state.sel.selection,
        relationKey = state.sel.relationKey;
    const list = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        if (relationKey) list.current?.querySelector('[data-relation-key="' + CSS.escape(relationKey) + '"]')?.scrollIntoView({block: 'nearest'});
    }, [relationKey]);
    if (!project || !selection) return null;
    const {outgoing, incoming, requirements} = selectionRelations(project, selection);
    if (!outgoing.length && !incoming.length && !requirements.length) return null;
    const row = (entry: MapRelationRow) => (
        <ListRow
            key={entry.key}
            data-relation-key={entry.key}
            title={entry.title}
            secondary={entry.detail || undefined}
            selected={entry.key === relationKey}
            trailing={<ArrowRight />}
            onClick={() => void state.focusSelection(entry.selection)}
        />
    );
    const group = (title: string, rows: MapRelationRow[]) =>
        rows.length ? (
            <section key={title}>
                <MapFieldHeading title={title} />
                {rows.map(row)}
            </section>
        ) : null;
    return (
        <div ref={list} data-relations="canvas" className="mt-3 grid min-w-0 content-start border-t border-line pt-2">
            {group(t('mapReview.dockRelationsOut'), outgoing)}
            {group(t('mapReview.dockRelationsIn'), incoming)}
            {group(t('mapReview.dockRelationsRequirements'), requirements)}
        </div>
    );
}
