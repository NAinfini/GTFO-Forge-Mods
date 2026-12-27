import {useEffect, useState} from 'react';
import {ArrowRight, CopyPlus, Crosshair, Info, LayoutGrid, List, MoveRight, Pencil, Plus, Trash2, UsersRound} from 'lucide-react';
import {Map as MapIcon} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {ReadOnly} from '../../../shared/ui/read-only.tsx';
import type {MenuDefinition} from '../../../shared/ui/menu.tsx';
import {Tabs, TabsList, TabsTrigger} from '../../../shared/ui/tabs.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {useEditor} from '../../../shared/editor/shell.tsx';
import {useAssistantStarter} from '../../../shared/editor/assistant/assistant-host.ts';
import {levelOfWork, levelWorkId} from '../assistant/map-assistant-catalog.ts';
import type {EditorContext} from '../../../shared/editor/definition.ts';
import {rundownPages, type RundownPage} from '../../../forge/page-routes.ts';
import {expeditionTiers, groupExpeditionsByTier, rundownTiers} from '../../../forge/map/map-rundown.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {ExpeditionBoard} from './expedition-board.tsx';
import {RundownPlayerPage, changedPlayerCount} from './rundown-player.tsx';
import {EquipmentPage} from './rundown-weapons.tsx';
import {RundownOverview} from './rundown-overview.tsx';
import {levelStatus} from './level-status.ts';
import {useMapSpawnData} from '../state/map-panel-data.ts';
import {IconTile} from '../../../shared/visual/pieces.tsx';
import type {MapProblemReader, NativeWaveProblemReader} from '../review/map-native-wave-check.ts';
import {openRundownProblem} from '../review/map-problem-navigation.ts';
import {isMapEquipmentField} from '../review/map-equipment-problems.ts';
import {RecycleBinButton} from '../../../shared/ui/recycle-bin.tsx';
import {RadioGroup, RadioGroupItem} from '../../../shared/ui/radio-group.tsx';
import {levelRecycleSource, recycleLevel} from './map-level-recycle.ts';
import {MapEnemyReview} from '../review/map-review.tsx';
import type {EnemyMapLibraryReader} from '../../enemy-editor/enemy-map-library.ts';
import type {Tone} from '../../../shared/visual/tone.ts';

/** Rundown 页：四个页签——概况（头图和五张卡）、关卡（A–E 泳道的关卡卡片或对齐的列表）、装备、玩家基础数值（全部参数式）。
 *  页签写进地址。这一页没有底部状态栏：统计只在概况的头图里出现一次。 */

const tr = (key: string, params?: Record<string, unknown>) => t('map.' + key, params as never);
const tabs: readonly {id: RundownPage; label: string; icon: typeof MapIcon; tone: Tone}[] = [
    {id: 'general', label: 'rundownTab.general', icon: Info, tone: 'map'},
    {id: 'levels', label: 'expeditions', icon: MapIcon, tone: 'map'},
    {id: 'equipment', label: 'weapons', icon: Crosshair, tone: 'weapon'},
    {id: 'player', label: 'player.tab', icon: UsersRound, tone: 'info'}
];
const viewKey = 'forge-map-level-view';
const newLevel = '$level';
const readView = (): 'cards' | 'list' => {
    try {
        return globalThis.localStorage?.getItem(viewKey) === 'list' ? 'list' : 'cards';
    } catch {
        return 'cards';
    }
};

function LevelsPage({
    state,
    rundown,
    problems,
    onTransfer
}: {
    state: MapState;
    rundown: MapRundown;
    problems: NativeWaveProblemReader;
    onTransfer: (id: string, mode: 'move' | 'copy') => void;
}) {
    const [boardFocus] = useMapStore(state, s => [s.view.boardFocus] as const);
    useEffect(() => {
        if (boardFocus) state.view.consumeBoardFocus();
    }, [boardFocus, state]);
    const [view, setView] = useState(readView);
    const {data} = useMapSpawnData(state);
    const tiers = rundownTiers(rundown),
        nextTier = expeditionTiers.find(tier => !tiers.includes(tier));
    const remove = async (id: string) => {
        try {
            await recycleLevel(state, id);
        } catch {
            notify(tr('levelModal.deleteFailed'), {type: 'error'});
        }
    };
    const groups = groupExpeditionsByTier(rundown);
    const toEnd = (id: string, tier: string) =>
        state.moveExpedition(id, tier, (groups.find(row => row.tier === tier)?.entries.filter(({entry}) => entry.id !== id).length ?? 0) + 1, 'menu');
    // 卡片的 ⋯ 和右键是同一份菜单（方案 §7.1）：打开、改名 ‖ 移到层级、复制关卡 ‖ 删除（进回收区）。
    const menu = (id: string, startRename: () => void): MenuDefinition => {
        const current = rundown.expeditions.find(entry => entry.id === id)?.project.native?.tier;
        return {
            entries: [
                {id: 'open', label: tr('levelBoard.menu.open'), icon: <ArrowRight />, shortcut: 'Enter', run: () => state.openExpedition(id)},
                {id: 'rename', label: tr('levelBoard.menu.rename'), icon: <Pencil />, shortcut: 'F2', run: startRename},
                {type: 'separator'},
                {
                    id: 'move-tier',
                    label: tr('levelBoard.menu.moveTier'),
                    icon: <MoveRight />,
                    children: [
                        ...expeditionTiers.map(tier => ({
                            id: 'tier:' + tier,
                            label: tr('tierLabel', {tier}),
                            checked: tier === current,
                            run: () => {
                                if (tier !== current) toEnd(id, tier);
                            }
                        })),
                        {type: 'separator'},
                        {id: 'move-rundown', label: tr('levelBoard.menu.moveRundown'), run: () => onTransfer(id, 'move')}
                    ]
                },
                {
                    id: 'copy',
                    label: tr('levelBoard.menu.copy'),
                    icon: <CopyPlus />,
                    children: [
                        {id: 'copy-here', label: tr('levelBoard.menu.copyHere'), run: () => state.duplicateExpedition(id)},
                        {id: 'copy-rundown', label: tr('levelBoard.menu.copyRundown'), run: () => onTransfer(id, 'copy')}
                    ]
                },
                {type: 'separator'},
                {
                    id: 'delete',
                    label: tr('levelBoard.menu.delete'),
                    icon: <Trash2 />,
                    danger: true,
                    data: {'data-delete-expedition': ''},
                    run: () => void remove(id)
                }
            ]
        };
    };
    const legend = (['main', 'secondary', 'overload'] as const).map(layer => (
        <span key={layer} className="flex items-center gap-1.5">
            <span aria-hidden="true" className="size-2 rounded-full" style={{background: `var(--ui-z-${layer})`}} />
            {tr('levelBoard.layer.' + layer)}
        </span>
    ));
    return (
        <div className="mx-auto grid w-full max-w-[1400px] gap-4" data-rundown-levels="">
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
                <h2 className="m-0 flex items-baseline gap-3 text-title text-fg-1">
                    {tr('expeditionsTab')}
                    <span className="text-ui font-normal text-fg-3">{tr('levelBoard.summary', {levels: rundown.expeditions.length, tiers: tiers.length})}</span>
                </h2>
                <span className="flex items-center gap-3 text-ui-sm text-fg-3 max-md:hidden">{legend}</span>
                <div className="ml-auto flex flex-wrap items-center gap-2">
                    <ToggleGroup
                        variant="segmented"
                        aria-label={tr('levelBoard.view')}
                        value={[view]}
                        onValueChange={value => {
                            const next = value[0] === 'list' ? 'list' : 'cards';
                            setView(next);
                            try {
                                globalThis.localStorage?.setItem(viewKey, next);
                            } catch {
                                /* 只是本机偏好 */
                            }
                        }}
                    >
                        <ToggleGroupItem value="cards" data-level-view="cards">
                            <LayoutGrid />
                            {tr('levelBoard.cards')}
                        </ToggleGroupItem>
                        <ToggleGroupItem value="list" data-level-view="list">
                            <List />
                            {tr('levelBoard.list')}
                        </ToggleGroupItem>
                    </ToggleGroup>
                    <RecycleBinButton id="map-levels" source={levelRecycleSource(state)} />
                    <Button id="add-expedition" type="button" onClick={() => state.addExpeditionToTier(tiers.at(-1) ?? 'A')}>
                        <Plus />
                        {tr('addExpedition')}
                    </Button>
                </div>
            </div>
            <div className="min-w-0" data-expedition-list="">
                <ExpeditionBoard
                    rundown={rundown}
                    templates={state.doc.nativeTemplates}
                    data={data}
                    view={view}
                    status={id => {
                        const entry = rundown.expeditions.find(row => row.id === id)!;
                        return levelStatus(entry, problems(rundown, id));
                    }}
                    text={(key, params) => tr(key, params)}
                    move={state.moveExpedition}
                    removeTier={state.removeTier}
                    open={id => state.openExpedition(id)}
                    rename={state.renameExpedition}
                    menu={menu}
                    addToTier={state.addExpeditionToTier}
                    focus={boardFocus}
                />
            </div>
            {nextTier && (
                <div className="flex flex-wrap items-center gap-3 pl-[120px] max-sm:pl-0">
                    <Button id="add-tier" type="button" variant="secondary" size="sm" onClick={state.addTier}>
                        <Plus />
                        {tr('levelBoard.addTier', {tier: nextTier})}
                    </Button>
                </div>
            )}
        </div>
    );
}

/** 页签写进地址（`page`）；页签上带这一页有几项，玩家基础数值写「改了 N 项」。 */
export function RundownViewport({state, page, nativeWaveProblems}: {state: MapState; page: RundownPage; nativeWaveProblems: MapProblemReader}) {
    const context = useEditor<MapRundown>(),
        rundown = context.document;
    const [transfer, setTransfer] = useState<{id: string; mode: 'move' | 'copy'} | null>(null);
    useMapStore(state, s => [s.doc.savedProjects] as const);
    const changed = changedPlayerCount(rundown);
    const counts: Partial<Record<RundownPage, string>> = {
        levels: String(rundown.expeditions.length),
        equipment: String((rundown.weapons?.length ?? 0) + (rundown.loadout.officialGear?.length ?? 4)),
        ...(changed ? {player: tr('player.changedTab', {count: changed})} : {})
    };
    const firstLevel = () => state.addExpeditionToTier(rundownTiers(rundown)[0] ?? 'A');
    // The page commands' start page while a Rundown is open: its levels are the works (by the level editor's work id), a new level is the starting point.
    const ownLevel = (id: string) => {
        const key = state.doc.documentId,
            levelId = key ? levelOfWork(key, id) : null;
        return levelId && state.doc.rundown?.expeditions.some(entry => entry.id === levelId) ? levelId : null;
    };
    useAssistantStarter({
        workshop: 'map',
        nested: {
            works: () => {
                const key = state.doc.documentId;
                return key ? (state.doc.rundown?.expeditions ?? []).map(entry => ({id: levelWorkId(key, entry.id), name: entry.project.name})) : [];
            },
            starts: () => [{id: newLevel, name: t('map.blank')}]
        },
        create: (id, name) => {
            if (id !== newLevel) return false;
            void (async () => {
                await state.prepareEditor();
                const entry = state.doc.defaultEntryId;
                if (!entry) throw Error('No starting room is available');
                await state.createLevel(rundownTiers(state.doc.rundown!)[0] ?? 'A', entry, name?.trim() || undefined);
            })().catch(state.report);
            return true;
        },
        open: id => {
            const levelId = ownLevel(id);
            if (!levelId) return false;
            state.openExpedition(levelId);
            return true;
        },
        rename: (id, name) => {
            const levelId = ownLevel(id);
            return !!levelId && !!name.trim() && state.renameExpedition(levelId, name.trim());
        }
    });
    return (
        <div className="map-rundown-workspace" data-rundown-page={page}>
            <Tabs
                value={page}
                onValueChange={value => {
                    if ((rundownPages as readonly string[]).includes(String(value))) state.openRundownPage(value as RundownPage);
                }}
                className="map-rundown-tabs min-w-0"
            >
                <TabsList aria-label={tr('rundownSettings')}>
                    {tabs.map(({id, label, icon: Icon, tone}) => (
                        <TabsTrigger key={id} value={id} id={'rundown-tab-' + id} data-rundown-tab={id}>
                            <IconTile icon={Icon} tone={tone} size="sm" />
                            <span>{tr(label)}</span>
                            {counts[id] !== undefined && <span className="map-section-count tabular-nums">{counts[id]}</span>}
                        </TabsTrigger>
                    ))}
                </TabsList>
            </Tabs>
            {/* 手机上只看不改：和外壳的只读检查器一样，表单页整体停用，页签照常能切；关卡页不停用，手机上照样能点开关卡看。 */}
            <main className="map-rundown-content">
                {page === 'levels' ? (
                    <LevelsPage state={state} rundown={rundown} problems={nativeWaveProblems} onTransfer={(id, mode) => setTransfer({id, mode})} />
                ) : (
                    <ReadOnly
                        reason={context.tier === 'phone' ? t('editorShell.phoneReadOnly') : null}
                        data-rundown-read-only={context.tier === 'phone' ? '' : undefined}
                        className="contents"
                    >
                        {page === 'general' && <RundownOverview state={state} rundown={rundown} problems={nativeWaveProblems} onAddFirstLevel={firstLevel} />}
                        {page === 'equipment' && <EquipmentPage state={state} rundown={rundown} />}
                        {page === 'player' && <RundownPlayerPage state={state} rundown={rundown} />}
                    </ReadOnly>
                )}
            </main>
            {transfer && <TransferDialog state={state} id={transfer.id} mode={transfer.mode} onClose={() => setTransfer(null)} />}
        </div>
    );
}

/** 顶栏「检查」：整份 Rundown 的问题（含敌人版本更新）。点一条：装备去装备页，关卡里的去那一关。 */
export function RundownCheck({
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
    const rundown = context.document;
    const checkContext: EditorContext<MapRundown> = {
        ...context,
        locate: field => {
            if (isMapEquipmentField(field.field)) {
                context.locate(field);
                return;
            }
            openRundownProblem(state, rundown, field.field);
        }
    };
    return <MapEnemyReview state={state} context={checkContext} enemyLibrary={enemyLibrary} nativeWaveProblems={nativeWaveProblems} />;
}

/** 把一关移到或复制到另一份 Rundown：选一个目标，「取消」不做任何事。 */
function TransferDialog({state, id, mode, onClose}: {state: MapState; id: string; mode: 'move' | 'copy'; onClose: () => void}) {
    useMapStore(state, s => [s.doc.savedProjects] as const);
    const entry = state.doc.rundown?.expeditions.find(row => row.id === id);
    const [selected, setSelected] = useState(''),
        [busy, setBusy] = useState(false);
    const targets = state.doc.savedProjects.filter(record => record.key !== state.doc.documentId);
    const submit = async () => {
        if (busy || !selected) return;
        setBusy(true);
        try {
            if (await state.transferExpedition(id, selected, mode)) onClose();
        } finally {
            setBusy(false);
        }
    };
    return (
        <DialogShell
            open
            onOpenChange={open => {
                if (!open && !busy) onClose();
            }}
            size="md"
            title={tr(mode === 'move' ? 'moveExpedition' : 'copyExpedition', {name: entry?.project.name ?? ''})}
            primary={{label: tr(mode === 'move' ? 'moveHere' : 'copyHere'), onClick: () => void submit(), disabled: busy || !selected}}
        >
            <RadioGroup
                value={selected}
                onValueChange={value => setSelected(String(value))}
                aria-label={tr(mode === 'move' ? 'moveExpedition' : 'copyExpedition', {name: entry?.project.name ?? ''})}
                className="w-full gap-1"
            >
                {targets.map(record => (
                    <label key={record.key} className="map-transfer-choice flex min-h-touch items-center gap-2 rounded-control px-2 hover:bg-hover">
                        <RadioGroupItem value={record.key} disabled={busy} />
                        <IconTile icon={MapIcon} tone="map" />
                        <span className="grid min-w-0 gap-1">
                            <span className="truncate">{record.name}</span>
                            {record.levels !== undefined && <small className="text-fg-3">{tr('levelCount', {count: record.levels})}</small>}
                        </span>
                    </label>
                ))}
                {!targets.length && <p className="text-ui-sm text-fg-3">{tr('noTransferTargets')}</p>}
            </RadioGroup>
        </DialogShell>
    );
}
