import {useDeferredValue, useMemo, useState} from 'react';
import {Check, ChevronRight, Flag, LayoutGrid, ListChecks, Skull, Sun, Zap, type LucideIcon} from 'lucide-react';
import {t} from '../../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../../shared/i18n/use-language.ts';
import {cn} from '../../../../shared/lib/utils.ts';
import {useEditor} from '../../../../shared/editor/use-editor.ts';
import {problemCounts} from '../../../../shared/editor/problems.tsx';
import {Button} from '../../../../shared/ui/button.tsx';
import {Collapsible, CollapsibleContent, CollapsibleTrigger} from '../../../../shared/ui/collapsible.tsx';
import {IconTile} from '../../../../shared/visual/pieces.tsx';
import type {Tone} from '../../../../shared/visual/tone.ts';
import type {MapRundown} from '../../../../forge/map/map-document.ts';
import {planObjectives} from '../../../../forge/map/map-objective-zones.ts';
import type {MapProject} from '../../../../forge/map/map-types.ts';
import {useMapStore, type MapState} from '../../state/map-state.ts';
import type {MapPanelId} from '../../../../forge/page-routes.ts';
import {behaviorCardCount} from '../../canvas/map-behavior-cards.ts';
import {startChecklist, type ChecklistItem} from '../../outline/map-start-checklist.tsx';
import {enemyRange, levelEnemyTotals, type LevelEnemies} from '../../review/map-balance.ts';
import {useMapSpawnData} from '../../state/map-panel-data.ts';
import {objectiveLayerName} from '../map-objective-layers.tsx';
import {MapGenerationPanel} from '../../map-generation-options.tsx';
import {levelDialogs} from '../../map-summary-dialog.ts';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);

function ChecklistAction({item, next}: {item: ChecklistItem; next?: boolean}) {
    return (
        <Button
            variant={next ? 'outline' : 'ghost'}
            onClick={item.open}
            data-checklist-go={item.id}
            className="h-auto w-full min-w-0 justify-start gap-2 px-2 py-1.5 text-left whitespace-normal"
        >
            {item.icon}
            <span className="min-w-0 flex-1 text-ui [overflow-wrap:anywhere]">
                {next && <span className="mr-2 text-ui-sm text-accent-ink">{ts('guide.title')}</span>}
                {item.action}
            </span>
            <ChevronRight />
        </Button>
    );
}

export function MapLevelOverview({store}: {store: MapState}) {
    const [current, templates] = useMapStore(store, s => [s.doc.project, s.doc.nativeTemplates] as const);
    const [expanded, setExpanded] = useState(false);
    const editor = useEditor<MapRundown>();
    const nativeOnly = editor.document.packageSettings?.menuMode === 'mtfo';
    const project = useDeferredValue(current);
    const blockers = problemCounts(editor.problems.filter(problem => !problem.readState)).blocker;
    const failure = editor.problems.find(problem => problem.readState === 'failed');
    const pending = editor.problems.find(problem => problem.readState === 'loading');
    const checkIssue = failure?.message ?? (blockers ? ts('overview.blockers', {count: blockers}) : (pending?.message ?? null));
    const language = useLanguage();
    const {data} = useMapSpawnData(store);
    const enemies = useMemo(() => (project && data ? levelEnemyTotals(project, data) : null), [project, data]);
    const items = useMemo(
        () => (project ? startChecklist(store, project, nativeOnly, checkIssue) : []),
        [store, project, nativeOnly, checkIssue, templates, language]
    );
    const hasError = !!failure || blockers > 0;
    const cards = useMemo(() => (project ? overviewCards(project, enemies, checkIssue, hasError) : []), [project, enemies, checkIssue, hasError, language]);
    if (!project) return null;
    const done = items.filter(item => item.done).length;
    const next = items.find(item => !item.done);
    const go = (panel: MapPanelId) => {
        if (panel === 'check') store.openCheck();
        else void store.openLibrary(panel);
    };
    return (
        <div className="grid min-w-0 content-start gap-2" data-level-overview="">
            <Collapsible open={expanded} onOpenChange={setExpanded} data-start-checklist="" className="grid min-w-0 gap-1">
                <CollapsibleTrigger>
                    <span className="flex items-center justify-between gap-2 font-semibold text-fg-1">
                        {ts('overview.checklist')}
                        <span
                            data-checklist-progress=""
                            className={cn('flex items-center gap-1 text-ui-sm tabular-nums', next ? 'text-accent-ink' : 'text-ok-ink')}
                        >
                            {!next && <Check className="size-4" aria-hidden="true" />}
                            {done} / {items.length}
                        </span>
                    </span>
                </CollapsibleTrigger>
                {!expanded && next && <ChecklistAction item={next} next />}
                <CollapsibleContent>
                    <ol className="m-0 grid list-none gap-0.5 p-0">
                        {items.map(item => (
                            <li key={item.id} data-checklist-item={item.id} data-done={item.done || undefined}>
                                {item.done ? (
                                    <span className="flex items-center gap-2 px-2 py-1 text-ui text-fg-2">
                                        <Check className="size-4 text-ok-ink" aria-hidden="true" />
                                        {item.title}
                                    </span>
                                ) : (
                                    <ChecklistAction item={item} />
                                )}
                            </li>
                        ))}
                    </ol>
                </CollapsibleContent>
            </Collapsible>
            <div className="grid min-w-0 divide-y divide-line">
                {cards.map(card => (
                    <button
                        key={card.panel}
                        type="button"
                        onClick={() => go(card.panel)}
                        data-overview-card={card.panel}
                        className="group flex min-w-0 cursor-pointer items-center gap-2 rounded-control px-1.5 py-2 text-left outline-none [font:inherit] hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
                    >
                        <IconTile icon={card.icon} tone={card.tone} size="sm" />
                        <span className="shrink-0 text-ui font-medium text-fg-1">{ts('railLabel.' + card.panel)}</span>
                        <span className="min-w-0 flex-1 text-right text-ui-sm text-fg-2 [overflow-wrap:anywhere]">{card.value}</span>
                        <ChevronRight aria-hidden="true" className="size-3.5 shrink-0 text-fg-3 group-hover:text-fg-1" />
                    </button>
                ))}
            </div>
            {/* 地图生成：整关的生成选项，每一组点开是它的弹窗。 */}
            <div {...levelDialogs.row('generation')} className="min-w-0 border-t border-line pt-2">
                <div {...levelDialogs.dialog('generation')}>
                    <MapGenerationPanel store={store} />
                </div>
            </div>
        </div>
    );
}

function overviewCards(
    project: MapProject,
    enemies: LevelEnemies,
    checkIssue: string | null,
    hasError: boolean
): {panel: MapPanelId; icon: LucideIcon; tone: Tone; value: string}[] {
    const layers = [...new Set(planObjectives(project).map(row => row.context.layer))].sort();
    const environment = project.environment;
    const light = ts(environment.globalLight ? 'overview.lightCustom' : 'overview.lightVanilla');
    const fog = ts(environment.fog.preset !== undefined ? 'overview.fogPreset' : environment.fog.enabled ? 'overview.fogCustom' : 'overview.fogOff');
    return [
        {panel: 'rooms', icon: LayoutGrid, tone: 'room', value: ts('overview.rooms', {zones: project.zones.length, rooms: project.rooms.length})},
        {
            panel: 'objectives',
            icon: Flag,
            tone: 'objective-main',
            value: layers.length ? layers.map(layer => objectiveLayerName(layer)).join(' · ') : ts('overview.objectivesNone')
        },
        {
            panel: 'enemies',
            icon: Skull,
            tone: 'enemy',
            value: ts('overview.enemies', {count: enemies ? enemyRange(enemies.total) : '—', waves: project.waves?.length ?? 0})
        },
        {panel: 'triggers', icon: Zap, tone: 'behavior', value: ts('overview.triggers', {count: behaviorCardCount(project)})},
        {panel: 'environment', icon: Sun, tone: 'warn', value: light + ' · ' + fog},
        {
            panel: 'check',
            icon: ListChecks,
            tone: hasError ? 'danger' : 'neutral',
            value: checkIssue ?? ts('overview.checkOk')
        }
    ];
}
