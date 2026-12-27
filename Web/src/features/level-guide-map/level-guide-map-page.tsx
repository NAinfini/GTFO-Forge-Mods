import {lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Link, useLocation, useNavigate, useRouter} from '@tanstack/react-router';
import {
    ArrowLeft,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    ListOrdered,
    Package,
    PanelLeftClose,
    PanelRightClose,
    RefreshCw,
    SlidersHorizontal,
    X
} from 'lucide-react';
import {t, getLanguage, onLanguageChange} from '../../shared/i18n/i18n.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {guide3DDataResources} from '../../forge/lib/data-resource-paths.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {StageLoading} from '../../shared/ui/loading-state.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {Popover, PopoverTrigger, PopoverContent} from '../../shared/ui/popover.tsx';
import {Dialog, DialogContent, DialogHeader, DialogTitle} from '../../shared/ui/dialog.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {StatusPage} from '../../shared/ui/status-page.tsx';
import {PanelHeader} from '../../shared/ui/panel-header.tsx';
import {ResizableHandle, ResizablePanel, ResizablePanelGroup} from '../../shared/ui/resizable.tsx';
import {useGuideFogLine} from './guide-fog-summary.ts';
import {guideIndexQuery, guideLevelQuery, pick} from '../../shared/level-guide/guide-data.ts';
import {useGuideAssistant} from './guide-assistant.ts';
import {
    checkpointIndex,
    excludedZones,
    hashPicks,
    progressHash,
    readProgress,
    writeProgress,
    checkpointAnswer,
    type GuideProgress
} from '../../shared/level-guide/guide-checkpoints.ts';
import {mapObjectIcons} from './guide-icons.ts';
import {layoutItemKey} from '../../forge/level-guide/guide-layout.ts';
import {selectedGuideBranches} from '../../forge/level-guide/guide-branches.ts';
import {MapDetails, detailTitle, distinctWarps, warpTiming} from './map-details.tsx';
import {animationQuery, buildMapModel, dimensionName, layoutQuery, objectZone} from './map-model.ts';
import {emphasisFor, emphasisForStep, pairsOf, planSteps, walkthroughSteps, type MapStep} from './map-steps.ts';
import {type MapHover, type MapLocation, type MapMarkerLayer, type MapModel, type MapViewProps} from './map-types.ts';
import {MapRoutePanel} from './map-route-panel.tsx';
import {routeDefense, routeKey, routeZoneTactics, stepAdvice, stepNumberOf} from './map-tactics.ts';
import {defensePlacements, type DefenseIssue} from './map-defense.ts';
import {fetchGuideTerrain, loadRoomTemplates, terrainPlan} from './map-terrain.ts';
import {itemPairs} from './map-pairs.ts';
import {loadFailureReason} from './map-assets.ts';
import {compileGuidePlan} from './plan/guide-plan.ts';
import {GuidePlanView} from './plan/guide-plan-view.tsx';
import {guideReferencesQuery} from '../../shared/level-guide/guide-reference-data.ts';
import {TerrainDetails, terrainFocus, terrainFocusTitle} from './map-terrain-details.tsx';
import {SceneObjects} from './map-scene-panel.tsx';
import {GuideOverview} from './guide-overview.tsx';
import './map.css';
import './map-page.css';

// 3D 带 three.js，单独分包；只有 3D 视图读的数据跟它一起取。
const GuideMap3D = lazy(async () => (await Promise.all([import('./map-3d.tsx'), preloadDataResources(guide3DDataResources)]))[0]);
const tr = (key: string, values?: Record<string, string | number>) => t('levelGuide.levelGuideMap.' + key, values);
const subscribeMobile = (callback: () => void) => {
    const query = matchMedia('(max-width: 767px)');
    query.addEventListener('change', callback);
    return () => query.removeEventListener('change', callback);
};
/** 悬停卡片出现前的停留时间：区域很大，鼠标划过时不弹卡；门和物品小，停一下就弹。 */
const cardDelay = (address: string) => (address.startsWith('zone/') ? 450 : 150);
/** Invalid annotations do not suppress valid terrain or other markers. */
function DefenseIssues({issues}: {issues: readonly DefenseIssue[]}) {
    const doors = issues.filter(issue => issue.reason === 'door').length,
        positions = issues.length - doors;
    return (
        <>
            {doors > 0 && <InlineNotice tone="danger" title={tr('defenseMissingDoor', {count: doors})} />}
            {positions > 0 && <InlineNotice tone="danger" title={tr('defenseMissingPosition', {count: positions})} />}
        </>
    );
}

/** 地图上悬停的东西涉及哪些步骤：区域看步骤经过哪里，门看哪一步开它，钥匙与电池看哪一步拿起或用掉。 */
function relatedSteps(model: MapModel, steps: MapStep[], address: string): Set<string> {
    const pairs = new Set(pairsOf(model, address));
    const chip = model.chips.find(entry => entry.address === address);
    return new Set(
        steps
            .filter(step =>
                model.byAddress.has(address)
                    ? step.zones.includes(address)
                    : model.doors.has(address)
                      ? step.targets.some(target => target.address === address) || step.pairs.some(entry => entry.pair.door === address)
                      : pairs.size
                        ? step.pairs.some(entry => pairs.has(entry.pair.kind + '-' + entry.pair.number))
                        : chip
                          ? step.zones.includes(chip.zone) && step.targets.some(target => target.kind === 'objective' || target.address === chip.zone)
                          : step.targets.some(target => target.address === address)
            )
            .map(step => step.key)
    );
}

function useProgress(level: string) {
    const [progress, setProgress] = useState<GuideProgress>(() => {
        const stored = readProgress(level),
            shared = hashPicks(location.hash);
        return shared ? {...stored, ...shared} : stored;
    });
    const loaded = useRef(level);
    useEffect(() => {
        if (loaded.current === level) return;
        loaded.current = level;
        setProgress(readProgress(level));
    }, [level]);
    const change = useCallback(
        (next: GuideProgress) => {
            setProgress(next);
            writeProgress(level, next);
            // 检查点答案写进地址的 # 部分（只有检查点 id 与区域地址），队友打开同一链接看到同样的答案。
            try {
                history.replaceState(history.state, '', location.pathname + location.search + progressHash(next));
            } catch {
                /* 地址改不了时答案仍在本机 */
            }
        },
        [level]
    );
    return [progress, change] as const;
}

/** 第一次来时哪边收起：物件栏总是收起；步骤栏要 420 px，站点导航之后装不下时（平板宽度）也收起，把宽度留给画布。 */
const startsCollapsed = (side: 'left' | 'right') => side === 'left' || matchMedia('(max-width: 1023px)').matches;
function usePanelCollapsed(side: 'left' | 'right'): [boolean, (next: boolean) => void] {
    const storageKey = 'forge.guide-map.panels.' + side;
    const [collapsed, setCollapsed] = useState(() => {
        try {
            const saved = localStorage.getItem(storageKey);
            return saved === null ? startsCollapsed(side) : saved === '1';
        } catch {
            return startsCollapsed(side);
        }
    });
    return [
        collapsed,
        next => {
            setCollapsed(next);
            try {
                localStorage.setItem(storageKey, next ? '1' : '0');
            } catch {
                /* This visit keeps working when storage is unavailable. */
            }
        }
    ];
}

export default function LevelGuideMapPage() {
    const language = useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const location = useLocation(),
        navigate = useNavigate(),
        router = useRouter();
    // 返回：回到进攻略图之前的那一页（选关或本关攻略）；直接打开链接时没有上一页，回到选关。
    const goBack = useCallback(() => {
        if (router.history.canGoBack()) router.history.back();
        else void navigate({to: '/level-guides'});
    }, [router, navigate]);
    const params = new URLSearchParams(location.searchStr),
        requestedLevel = params.get('level') ?? '',
        validLevel = /^R\d+[A-E](\d+|X)$/i.test(requestedLevel),
        level = validLevel ? requestedLevel.toUpperCase() : 'R1A1';
    useGuideAssistant(level);
    const mobile = useSyncExternalStore(
        subscribeMobile,
        () => matchMedia('(max-width: 767px)').matches,
        () => false
    );
    const plan = params.get('plan') ?? '',
        focus = params.get('focus') ?? undefined,
        stepPinned = params.get('step') ?? undefined;
    const index = useQuery(guideIndexQuery),
        summary = index.data?.rundowns.flatMap(rundown => rundown.levels).find(entry => entry.code === level);
    const name = summary?.name?.trim();
    const layout = useQuery(layoutQuery(level)),
        guide = useQuery({...guideLevelQuery(level), enabled: summary?.hasGuide === true});
    // 实机地形：方块图与 3D 都按它画。
    const terrain = useQuery({queryKey: ['level-guide-terrain', level], queryFn: ({signal}) => fetchGuideTerrain(level, signal)});
    const readyTerrain = terrain.data?.status === 'ready' ? terrain.data : undefined;
    // 两种视图：方块图（默认，播放整关推进）、3D。链接里写明的视图优先。
    const view: '2d' | '3d' = params.get('view') === '3d' ? '3d' : '2d';
    // 地形块的真实占地来自模型库的原版房间模板；只有已导入实机地形的关卡要读。
    const templates = useQuery({queryKey: ['level-guide', 'room-templates'], queryFn: loadRoomTemplates, staleTime: Infinity, enabled: !!readyTerrain});
    const terrainProjection = useMemo(
        () => (readyTerrain && templates.data && layout.data ? terrainPlan(readyTerrain, templates.data) : undefined),
        [readyTerrain, templates.data, layout.data]
    );
    // 日志资料：区域里标出收集成就要的日志，队员停在这些区域时一起拾取。
    const references = useQuery(guideReferencesQuery);
    // 模型与步骤等全部输入到齐后才生成：资料陆续到达时不重建正在播放的那一步，同一段动画不会从头再播一遍。
    const geometryPending = terrain.isPending || references.isPending || (!!readyTerrain && !terrainProjection);
    // 区域标签里有维度名，换语言时重建。
    const model = useMemo(
        () => (layout.data && !geometryPending ? buildMapModel(layout.data, references.data, terrainProjection, templates.data) : null),
        [layout.data, references.data, language, geometryPending, terrainProjection, templates.data]
    );
    const [leftCollapsed, setLeftCollapsed] = usePanelCollapsed('left'),
        [rightCollapsed, setRightCollapsed] = usePanelCollapsed('right');
    const [drawer, setDrawer] = useState<'left' | 'right' | null>(null),
        [locationTarget, setLocationTarget] = useState<MapLocation>();
    const [hiddenMarkers, setHiddenMarkers] = useState<ReadonlySet<MapMarkerLayer>>(() => new Set());
    const locate = (location: MapLocation) => {
        setChosenDimension(location.dimension);
        setLocationTarget(location);
        setDrawer(null);
    };
    const [hover, setHover] = useState<MapHover>(null),
        [card, setCard] = useState<MapHover>(null);
    const [chosenDimension, setChosenDimension] = useState<number>(),
        [stepHover, setStepHover] = useState<string>();
    const [pairHover, setPairHover] = useState<string>(),
        [zoneHover, setZoneHover] = useState<string>();
    const [progress, setProgress] = useProgress(level);
    const uplinkScope = level + '|' + (readyTerrain?.generationId ?? '') + '|' + (readyTerrain?.uplinkBindings?.sourceSha256 ?? '');
    const [uplinkChoices, setUplinkChoices] = useState<{scope: string; byConnection: Record<string, string>}>({scope: uplinkScope, byConnection: {}});
    useEffect(() => {
        setUplinkChoices(previous => (previous.scope === uplinkScope ? previous : {scope: uplinkScope, byConnection: {}}));
    }, [uplinkScope]);
    const chooseUplink = useCallback(
        (connection: string, source: string) => {
            setUplinkChoices(previous => ({
                scope: uplinkScope,
                byConnection: {...(previous.scope === uplinkScope ? previous.byConnection : {}), [connection]: source}
            }));
        },
        [uplinkScope]
    );
    const cardTimer = useRef<ReturnType<typeof setTimeout> | null>(null),
        sheetHeading = useRef<HTMLHeadingElement>(null);

    const onHover = useCallback((next: MapHover) => {
        if (cardTimer.current) clearTimeout(cardTimer.current);
        setHover(next);
        if (!next) {
            setCard(null);
            return;
        }
        cardTimer.current = setTimeout(() => setCard(next), cardDelay(next.address));
    }, []);
    useEffect(
        () => () => {
            if (cardTimer.current) clearTimeout(cardTimer.current);
        },
        []
    );
    const update = useCallback(
        (values: Record<string, string | undefined>) => {
            const next = new URLSearchParams(location.searchStr);
            next.set('level', level);
            for (const [key, value] of Object.entries(values))
                if (value) next.set(key, value);
                else next.delete(key);
            void navigate({
                to: '/level-guide-map',
                search: Object.fromEntries(next),
                hash: window.location.hash.replace(/^#/, '') || undefined,
                replace: true,
                resetScroll: false
            });
        },
        [location.searchStr, level, navigate]
    );
    // 再点一次已选中的对象就取消选中。
    const select = useCallback(
        (address: string) => {
            onHover(null);
            update({focus: address === focus ? undefined : address});
        },
        [update, onHover, focus]
    );
    const clear = useCallback(() => {
        onHover(null);
        setStepHover(undefined);
        update({focus: undefined, step: undefined});
    }, [update, onHover]);

    // 过法：这一关有两种以上画了路线的通关方法时，每种方法一个选项，默认第一种；只有一种（或没有）时就是通关流程本身，不给选择。
    // 防守方案与可选目标不是路线，作为建议挂进它所在的步骤（stepAdvice）。
    const route = guide.data?.sections.route;
    const branchParam = params.get('branch') ?? '';
    const branches = useMemo(() => selectedGuideBranches(route?.status === 'ready' ? route.branchGroups : [], branchParam.split(',')), [route, branchParam]);
    const allPlans = guide.data?.sections.map.status === 'ready' ? guide.data.sections.map.plans : [];
    const choices = (guide.data?.sections.strategies.status === 'ready' ? guide.data.sections.strategies.options : []).filter(
        option => option.kind === 'completion-method' && allPlans.some(entry => entry.strategy === option.id)
    );
    const options = route?.status === 'ready' && route.branchGroups.length ? [] : choices.length > 1 ? choices : [];
    const selectedOption = options.find(option => option.id === plan) ?? options[0];
    const selectedPlan = selectedOption ? allPlans.find(entry => entry.strategy === selectedOption.id) : undefined;
    const checkpoints = useMemo(
        () =>
            checkpointIndex(
                route?.status === 'ready' ? route.steps.filter(step => !step.branch || step.branch.options.some(option => branches.includes(option))) : []
            ),
        [route, branches]
    );
    // 日志资料里这一关有日志的区域：队员停在这些区域时一起拾取（动画里的日志图标）。
    const logZones = useMemo(() => new Set(model?.logs.keys()), [model]);
    // 原生波次投影：警报的敌群与刷怪规则；还没有这份资料时动画按布局里的波次敌群演。
    const animation = useQuery(animationQuery(level));
    const stepInputsPending = animation.isPending || index.isPending || (summary?.hasGuide === true && guide.isPending);
    const journeyProgress = useMemo(() => ({picks: progress.picks, ruledOut: progress.ruledOut}), [progress.picks, progress.ruledOut]);
    const stepsResult = useMemo((): {steps: MapStep[]; failed?: true} => {
        if (!model || stepInputsPending) return {steps: []};
        const uplinks =
            readyTerrain?.uplinkBindings && uplinkChoices.scope === uplinkScope
                ? {generationId: readyTerrain.generationId, sourceSha256: readyTerrain.uplinkBindings.sourceSha256, byConnection: uplinkChoices.byConnection}
                : undefined;
        const filter = {uplinks, logZones, animation: animation.data, branches};
        // A route that cannot be laid out empties the steps and the animation only; the map itself stays usable.
        try {
            return {
                steps: selectedPlan
                    ? planSteps(model, selectedPlan, guide.data, journeyProgress, filter)
                    : walkthroughSteps(model, guide.data, journeyProgress, filter)
            };
        } catch (error) {
            console.error('Guide steps failed', error);
            return {steps: [], failed: true};
        }
    }, [model, stepInputsPending, selectedPlan, guide.data, journeyProgress, logZones, animation.data, branches, readyTerrain, uplinkChoices, uplinkScope]);
    const allSteps = stepsResult.steps;
    const steps = useMemo(() => allSteps.filter(step => !step.optional), [allSteps]);
    const optionalSteps = useMemo(() => allSteps.filter(step => step.optional), [allSteps]);
    // 方块图：由同一份推演步骤编出场景与播放脚本。编不出来时照实报错，不拿别的视图顶替。
    const blockPlan = useMemo(() => {
        if (view !== '2d' || !model || !readyTerrain || stepInputsPending) return null;
        try {
            return {plan: compileGuidePlan({model, terrain: readyTerrain, steps, pairs: itemPairs(model.layout, model.cellAssignments)})};
        } catch (error) {
            console.error('Guide block map compile failed', error);
            return {error: true as const};
        }
    }, [view, model, readyTerrain, steps, stepInputsPending, language]);
    const overviewTargets = useMemo(() => {
        const objectiveTargets = new Set<string>();
        if (route?.status === 'ready')
            for (const entry of route.steps) {
                if (entry.optional || (entry.branch && !entry.branch.options.some(option => branches.includes(option)))) continue;
                if (entry.sequence) objectiveTargets.add('objective/' + entry.sequence.objective);
                for (const target of entry.zones) if (target.kind === 'objective') objectiveTargets.add(target.address);
            }
        for (const need of model?.layout.objectiveNeeds ?? [])
            if (
                steps.some(
                    step =>
                        step.scope === need.target.split('/')[1] ||
                        step.motion.acts.some(
                            act =>
                                act.nativeRound?.source === need.target ||
                                (act.objective === need.type && model?.byAddress.get(act.zone)?.zone.layer === need.target.split('/')[1])
                        )
                )
            )
                objectiveTargets.add(need.target);
        const branched = route?.status === 'ready' && route.branchGroups.some(group => group.options.some(option => branches.includes(option.id)));
        return branched ? objectiveTargets : undefined;
    }, [route, branches, model, steps]);
    const optionalZones = useMemo(
        () => new Set(optionalSteps.flatMap(step => step.zones).filter(zone => !steps.some(step => step.zones.includes(zone)))),
        [steps, optionalSteps]
    );
    // 播放中按暂停：这一步的动画停在原处；再按播放接着走。换到别的步骤就不再停着。
    const activeStep = stepHover ?? stepPinned,
        step = allSteps.find(entry => entry.key === activeStep);
    // 所选路线的逐区打法与布防：只看这一条路线。布防按当前步骤；没有选中步骤时显示整条路线计划范围的布防，不把它贴到每一步上。
    const routeId = routeKey(selectedPlan);
    const zoneTactics = useMemo(
        () => routeZoneTactics(guide.data, selectedPlan, animation.data, layout.data),
        [guide.data, selectedPlan, animation.data, layout.data]
    );
    const advice = useMemo(() => (model ? stepAdvice(guide.data, model, allSteps) : undefined), [guide.data, model, allSteps]);
    const defense = useMemo(() => {
        if (!layout.data) return [];
        if (!activeStep) return routeDefense(layout.data, routeId, null);
        const number = stepNumberOf(activeStep);
        return number === null ? [] : routeDefense(layout.data, routeId, number);
    }, [layout.data, routeId, activeStep]);
    // Invalid exported bindings are annotation failures, not a reason to reject the map.
    const defenseIssues = useMemo(() => (model ? defensePlacements(readyTerrain, model.layout.zones, defense).issues : []), [model, readyTerrain, defense]);

    useEffect(() => {
        onHover(null);
        setChosenDimension(undefined);
        setStepHover(undefined);
    }, [level, onHover]);
    useEffect(() => {
        setStepHover(undefined);
    }, [branchParam]);
    useEffect(() => {
        const escape = (event: KeyboardEvent) => {
            if (event.key === 'Escape' && !event.defaultPrevented && !document.querySelector('[data-slot="popover-content"],[data-sheet]')) {
                if (mobile && drawer === 'right') setDrawer(null);
                else clear();
            }
        };
        window.addEventListener('keydown', escape);
        return () => window.removeEventListener('keydown', escape);
    }, [clear, mobile, drawer]);

    // 上一步／下一步：只换选中的步骤。
    const pin = useCallback(
        (next: MapStep | undefined) => {
            onHover(null);
            update({step: next?.key});
        },
        [onHover, update]
    );
    // 点选的对象或选中的步骤在另一个维度时，切过去显示。悬停只是预览，不换维度。
    const bookmarkAnchor = view === '3d' && stepPinned ? guide.data?.bookmarks.find(entry => entry.stepKey === stepPinned)?.anchor : null;
    const target = bookmarkAnchor?.id ?? allSteps.find(entry => entry.key === stepPinned)?.targets.at(-1)?.address ?? focus;
    useEffect(() => {
        if (!model || !target) return;
        const native = terrain.data?.status === 'ready' ? terrainFocus(terrain.data, target) : null;
        const nativeZone = native?.kind === 'zone' ? native.value.id : native?.kind === 'door' ? native.value.zoneIds.find(Boolean) : native?.value.zoneId;
        const address =
            model.chips.find(entry => entry.address === target)?.zone ??
            model.mechanisms.find(entry => entry.address === target)?.zone ??
            model.bulkheadMarkers.find(entry => entry.address === target)?.zone ??
            model.doors.get(target)?.zone ??
            nativeZone ??
            (model.byAddress.has(target)
                ? target
                : target.startsWith('terminal/')
                  ? objectZone(model, {kind: 'terminal', address: target, zone: 0, index: 0})
                  : undefined);
        const exported = view === '3d' && terrain.data?.status === 'ready' ? terrain.data.zones.find(value => value.id === (address ?? target)) : undefined;
        if (exported) {
            setChosenDimension(exported.dimension);
            return;
        }
        const zone = address ? model.byAddress.get(address)?.zone : undefined;
        if (zone) setChosenDimension(zone.dimension);
    }, [target, model, terrain.data, view]);

    // 3D 选中一步：没有作者镜头书签的步骤，镜头移到这一步动作发生的区。
    useEffect(() => {
        if (view !== '3d' || !stepPinned || terrain.data?.status !== 'ready' || guide.data?.bookmarks.some(entry => entry.stepKey === stepPinned)) return;
        const acts = allSteps.find(entry => entry.key === stepPinned)?.motion.acts ?? [];
        const act = [...acts].reverse().find(entry => !['walk', 'arrive', 'stay', 'gap', 'threat', 'supply'].includes(entry.kind)) ?? acts.at(-1);
        const zone = act && terrain.data.zones.find(entry => entry.id === act.zone);
        if (!zone) return;
        setChosenDimension(zone.dimension);
        setLocationTarget({id: zone.id, dimension: zone.dimension, position: [0, 0, 0]});
    }, [view, stepPinned, terrain.data, guide.data, allSteps]);

    const exportedZones = view === '3d' && terrain.data?.status === 'ready' ? terrain.data.zones : undefined;
    const dimensionOptions = useMemo(
        () =>
            exportedZones ? [...new Set(exportedZones.map(zone => zone.dimension))].sort((a, b) => a - b) : (model?.groups.map(group => group.dimension) ?? []),
        [exportedZones, model]
    );
    const startDimension = layout.data?.zones.find(zone => zone.address === layout.data?.start)?.dimension ?? 0;
    const dimension =
        chosenDimension !== undefined && dimensionOptions.includes(chosenDimension)
            ? chosenDimension
            : dimensionOptions.includes(startDimension)
              ? startDimension
              : (dimensionOptions[0] ?? 0);
    const fogLine = useGuideFogLine(readyTerrain, dimension);
    const layers = useMemo(
        () =>
            ['main', 'secondary', 'third'].filter((layer, index) =>
                exportedZones
                    ? exportedZones.some(zone => zone.layer === index && zone.dimension === dimension)
                    : layout.data?.zones.some(zone => zone.layer === layer && zone.dimension === dimension)
            ),
        [layout.data, exportedZones, dimension]
    );

    // 检查点：选定或排除后，其他候选区与那件物品在那里的图标淡化。
    const excluded = useMemo(() => {
        const zones = new Set<string>(),
            chips = new Set<string>();
        if (!model) return {zones, chips};
        for (const [id, list] of excludedZones(checkpoints, progress)) {
            const checkpoint = checkpoints.get(id)!,
                subject = checkpoint.subject;
            const by = subject.kind === 'item-by' ? checkpoints.get(subject.by) : undefined;
            const key =
                subject.kind === 'item' ? subject.item : subject.kind === 'item-by' && by ? subject.items[checkpointAnswer(by, progress) ?? ''] : undefined;
            for (const zone of list) {
                zones.add(zone);
                for (const chip of model.chips)
                    if (chip.zone === zone && chip.itemIndex !== undefined && (!key || layoutItemKey(model.layout.items[chip.itemIndex]!) === key))
                        chips.add(chip.address);
            }
        }
        return {zones, chips};
    }, [model, checkpoints, progress]);

    // 强调的优先级：悬停地图对象 > 悬停配对、检查点候选区 > 悬停或选中的步骤 > 选中的对象。
    const emphasis = useMemo(() => {
        if (!model) return null;
        if (hover) return emphasisFor(model, hover.address);
        if (pairHover) {
            const chip = model.chips.find(entry => pairsOf(model, entry.address).includes(pairHover) && entry.kind !== 'generator');
            if (chip) return emphasisFor(model, chip.address);
        }
        if (zoneHover) return emphasisFor(model, zoneHover);
        if (step) return emphasisForStep(model, step);
        return focus ? emphasisFor(model, focus) : null;
    }, [model, hover, pairHover, zoneHover, step, focus]);
    const related = useMemo(() => (model && hover ? relatedSteps(model, steps, hover.address) : undefined), [model, hover, steps]);

    const planSelect = !selectedOption ? null : (
        <ToggleGroup
            variant="segmented"
            aria-label={tr('plan')}
            className="gm-plan-switch"
            orientation={options.length > 2 ? 'vertical' : 'horizontal'}
            value={[selectedOption.id]}
            onValueChange={values => {
                const next = values[0];
                if (next && next !== selectedOption.id) {
                    update({plan: String(next), focus: undefined, step: undefined});
                }
            }}
        >
            {options.map(option => (
                <ToggleGroupItem key={option.id} value={option.id} className="gm-plan-option">
                    {pick(option.title)}
                </ToggleGroupItem>
            ))}
        </ToggleGroup>
    );
    const filterControls = (
        <>
            {dimensionOptions.length > 1 && (
                <div className="gm-dimension-select">
                    <span>{tr('dimension', {number: ''}).trim()}</span>
                    <SelectField
                        searchable
                        label={tr('dimension', {number: ''}).trim()}
                        value={String(dimension)}
                        onValueChange={value => {
                            setChosenDimension(Number(value));
                            if (view === '3d') {
                                setStepHover(undefined);
                                update({focus: undefined, step: undefined});
                            } else update({focus: undefined});
                        }}
                        items={dimensionOptions.map(value => ({value: String(value), label: dimensionName(value)}))}
                    />
                </div>
            )}
        </>
    );
    // 不挂在任何区域上的跃迁（开始或完成主线目标时）：图上没有出发点，列在画布左下角。
    const levelWarps = distinctWarps(model?.layout.warps.filter(warp => warp.from === null) ?? []);
    const nativeDetail = (address: string) =>
        terrain.data?.status === 'ready' && !model?.doors.has(address) && !model?.byAddress.has(address) && !model?.chips.some(chip => chip.address === address)
            ? terrainFocus(terrain.data, address)
            : null;
    const nativeFocus = focus ? nativeDetail(focus) : null;
    const details =
        focus && model ? (
            nativeFocus ? (
                <TerrainDetails focus={nativeFocus} model={model} onSelect={select} />
            ) : (
                <MapDetails
                    address={focus}
                    model={model}
                    guide={guide.data}
                    onSelect={select}
                    route={routeId}
                    zoneTactics={zoneTactics}
                    steps={allSteps}
                    activeStep={activeStep}
                />
            )
        ) : null;
    const title = nativeFocus && model ? terrainFocusTitle(nativeFocus, model) : focus && model ? detailTitle(model, focus) : tr('details');
    const branchControl =
        route?.status === 'ready' && route.branchGroups.length > 0 ? (
            <div className="gm-branch-choices">
                {route.branchGroups.map((group, index) => (
                    <fieldset key={group.id}>
                        <legend>{pick(group.title)}</legend>
                        <ToggleGroup
                            variant="segmented"
                            aria-label={pick(group.title)}
                            value={[branches[index]!]}
                            onValueChange={values => {
                                const selected = values[0];
                                if (!selected) return;
                                const next = [...branches];
                                next[index] = String(selected);
                                onHover(null);
                                setStepHover(undefined);
                                update({branch: next.join(','), plan: undefined, step: undefined, focus: undefined});
                            }}
                        >
                            {group.options.map(option => (
                                <ToggleGroupItem key={option.id} value={option.id}>
                                    {pick(option.label)}
                                </ToggleGroupItem>
                            ))}
                        </ToggleGroup>
                    </fieldset>
                ))}
            </div>
        ) : undefined;
    const stepsPanel = model && (
        <MapRoutePanel
            model={model}
            header={planSelect}
            branchControl={branchControl}
            steps={steps}
            optionalSteps={optionalSteps}
            active={activeStep}
            pinned={stepPinned}
            related={related}
            progress={progress}
            onProgress={setProgress}
            onUplink={chooseUplink}
            checkpoints={checkpoints}
            mobile={mobile}
            advice={advice}
            visible={mobile ? drawer === 'right' : !rightCollapsed}
            onHover={setStepHover}
            onPin={step => {
                pin(step);
            }}
            onHoverPair={setPairHover}
            onHoverZone={setZoneHover}
        />
    );
    const viewProps: MapViewProps | null = model && {
        model,
        guide: guide.data,
        layers,
        dimension,
        steps: allSteps,
        activeStep,
        pinnedStep: stepPinned,
        focus,
        hover: hover?.address,
        emphasis,
        onHover,
        onSelect: select,
        onClear: clear,
        excludedZones: excluded.zones,
        excludedChips: excluded.chips,
        zoneTactics,
        defense,
        hiddenMarkers,
        location: locationTarget,
        optionalZones
    };
    const objectsPanel = viewProps && (
        <SceneObjects
            props={viewProps}
            terrain={readyTerrain}
            hidden={hiddenMarkers}
            onToggle={layer =>
                setHiddenMarkers(current => {
                    const next = new Set(current);
                    if (!next.delete(layer)) next.add(layer);
                    return next;
                })
            }
            onLocate={locate}
            onSelect={select}
        />
    );
    const rightContent = details ? (
        <section className="gm-detail-panel">
            <header>
                <Button variant="ghost" size="sm" onClick={() => update({focus: undefined})}>
                    <ChevronLeft aria-hidden="true" />
                    {tr('backToSteps')}
                </Button>
                <IconButton label={tr('close')} icon={<X />} onClick={() => update({focus: undefined})} />
            </header>
            <div className="gm-drawer-body">{details}</div>
        </section>
    ) : (
        stepsPanel
    );

    return (
        <main className="gm-page" aria-label={tr('title')}>
            <header className="gm-page-heading">
                <div className="gm-toolbar">
                    <IconButton label={tr('back')} icon={<ArrowLeft />} size="icon-sm" variant="ghost" onClick={goBack} />
                    <nav className="gm-crumbs" aria-label={tr('breadcrumb')}>
                        <Link to="/level-guides">{tr('crumbLevels')}</Link>
                        <ChevronRight aria-hidden="true" />
                        <Link
                            to="/level-guides"
                            search={route?.status === 'ready' && route.branchGroups.length ? {level, branch: branches.join(',')} : {level}}
                        >
                            {tr('crumbGuide')}
                        </Link>
                    </nav>
                    <h1 className="gm-level-title">
                        <strong>{level}</strong>
                        {name && !/^[?？\s]+$/.test(name) && <span>{name}</span>}
                    </h1>
                    {/* 两个面板开关写明管哪一块：左边场景物件、右边通关流程。 */}
                    <Button
                        size="sm"
                        variant={!mobile && !leftCollapsed ? 'secondary' : 'ghost'}
                        className="gm-panel-toggle"
                        title={tr(mobile || leftCollapsed ? 'expandObjects' : 'collapseObjects')}
                        aria-expanded={mobile ? drawer === 'left' : !leftCollapsed}
                        onClick={() => (mobile ? setDrawer('left') : setLeftCollapsed(!leftCollapsed))}
                    >
                        <Package aria-hidden="true" />
                        <span>{tr('sceneObjects')}</span>
                    </Button>
                    <div className="gm-desktop-filters">{filterControls}</div>
                    {dimensionOptions.length > 1 && (
                        <div className="gm-mobile-filters">
                            <Popover>
                                <PopoverTrigger render={<Button variant="ghost" size="sm" />}>
                                    <SlidersHorizontal aria-hidden="true" />
                                    <span>{tr('filters')}</span>
                                </PopoverTrigger>
                                <PopoverContent align="end" className="gm-filter-popup">
                                    {filterControls}
                                </PopoverContent>
                            </Popover>
                        </div>
                    )}
                    <ToggleGroup
                        variant="segmented"
                        aria-label={tr('view')}
                        value={[view]}
                        onValueChange={values => {
                            if (values[0]) {
                                onHover(null);
                                update({view: String(values[0])});
                            }
                        }}
                    >
                        <ToggleGroupItem value="2d">{tr('viewBlocks')}</ToggleGroupItem>
                        <ToggleGroupItem value="3d">3D</ToggleGroupItem>
                    </ToggleGroup>
                    {mobile ? (
                        <Button
                            variant="ghost"
                            size="sm"
                            className="gm-steps-entry"
                            aria-expanded={drawer === 'right'}
                            aria-controls="guide-mobile-steps"
                            onClick={() => setDrawer(drawer === 'right' ? null : 'right')}
                        >
                            <ListOrdered aria-hidden="true" />
                            {t('levelGuide.guidePage.steps')}
                        </Button>
                    ) : (
                        <Button
                            size="sm"
                            variant={rightCollapsed ? 'ghost' : 'secondary'}
                            className="gm-panel-toggle"
                            title={tr(rightCollapsed ? 'expandSteps' : 'collapseSteps')}
                            aria-expanded={!rightCollapsed}
                            onClick={() => setRightCollapsed(!rightCollapsed)}
                        >
                            <ListOrdered aria-hidden="true" />
                            <span>{tr('walkthrough')}</span>
                        </Button>
                    )}
                </div>
                {model && <GuideOverview model={model} steps={steps} objectiveTargets={overviewTargets} fog={fogLine} />}
            </header>
            <div className="gm-workspace">
                <ResizablePanelGroup orientation="horizontal" className="flex-1">
                    {!mobile && !leftCollapsed && model && (
                        <ResizablePanel
                            key="objects"
                            id="guide-objects"
                            defaultSize={272}
                            minSize={220}
                            maxSize={380}
                            groupResizeBehavior="preserve-pixel-size"
                        >
                            <aside className="gm-side-panel gm-objects-panel" aria-label={tr('sceneObjects')}>
                                <PanelHeader
                                    sticky
                                    title={tr('sceneObjects')}
                                    actions={<IconButton label={tr('collapseObjects')} icon={<PanelLeftClose />} onClick={() => setLeftCollapsed(true)} />}
                                />
                                {objectsPanel}
                            </aside>
                        </ResizablePanel>
                    )}
                    {!mobile && !leftCollapsed && model && <ResizableHandle key="objects-divider" aria-label={t('editorShell.resizeLeft')} />}
                    <ResizablePanel key="viewport" id="guide-viewport" minSize={mobile ? 0 : 240}>
                        <div className="gm-viewport" data-guide-view={view}>
                            {requestedLevel && !validLevel ? (
                                <GuideFailure title={t('levelGuide.levelUnknown')} />
                            ) : layout.isError || templates.isError ? (
                                <GuideFailure
                                    title={t('levelGuide.loadFailed')}
                                    retry={tr('retry')}
                                    onRetry={() => void (layout.isError ? layout.refetch() : templates.refetch())}
                                />
                            ) : layout.isPending || geometryPending ? (
                                <StageLoading label={t('levelGuide.loading')} />
                            ) : !viewProps ? null : (
                                <>
                                    {(guide.isError || index.isError || defenseIssues.length > 0 || stepsResult.failed) && (
                                        <div className="gm-data-notice" data-view={view}>
                                            {stepsResult.failed && <InlineNotice tone="danger" title={tr('stepsFailed')} />}
                                            {(guide.isError || index.isError) && (
                                                <InlineNotice
                                                    tone="danger"
                                                    title={tr('annotationsFailed')}
                                                    action={
                                                        <Button
                                                            variant="secondary"
                                                            size="sm"
                                                            onClick={() => void (index.isError ? index.refetch() : guide.refetch())}
                                                        >
                                                            {tr('retry')}
                                                        </Button>
                                                    }
                                                />
                                            )}
                                            <DefenseIssues issues={defenseIssues} />
                                        </div>
                                    )}
                                    {view === '2d' && levelWarps.length > 0 && (
                                        <ul className="gm-warp-notes" aria-label={tr('levelWarps')}>
                                            {levelWarps.map((warp, index) => {
                                                const timing = warpTiming(warp);
                                                return (
                                                    <li key={index}>
                                                        <mapObjectIcons.warp aria-hidden="true" />
                                                        <span>{tr('card.warpOn.' + warp.on)}</span>
                                                        <button
                                                            type="button"
                                                            onClick={() => {
                                                                setChosenDimension(warp.dimension);
                                                                update({focus: warp.zone ?? undefined});
                                                            }}
                                                        >
                                                            {tr(warp.kind === 'flash' ? 'card.warpFlash' : 'card.warpGo')} {dimensionName(warp.dimension)}
                                                        </button>
                                                        {timing && <span className="gm-warp-timing">{timing}</span>}
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                    )}
                                    {layers.length === 0 ? (
                                        <p className="gm-empty">{tr('noLayers')}</p>
                                    ) : // 没发布的地形重试也没用；网络或读取失败给重试。
                                    terrain.isError ? (
                                        loadFailureReason(terrain.error) === 'unpublished' ? (
                                            <EmptyCard text={tr('terrainMissingHelp')} />
                                        ) : (
                                            <GuideFailure
                                                title={tr('terrainFailed.' + loadFailureReason(terrain.error))}
                                                retry={tr('retry')}
                                                onRetry={() => void terrain.refetch()}
                                            />
                                        )
                                    ) : // 方块图与 3D 都按实机地形画，不拿示意图代替。
                                    terrain.data?.status !== 'ready' ? (
                                        <EmptyCard text={tr('terrainMissingHelp')} />
                                    ) : view === '2d' ? (
                                        !blockPlan ? (
                                            <StageLoading label={t('levelGuide.loading')} />
                                        ) : 'error' in blockPlan ? (
                                            <GuideFailure title={tr('blockMapFailed')} />
                                        ) : (
                                            <GuidePlanView
                                                key={language + '|' + level + '|' + plan + '|' + branchParam}
                                                plan={blockPlan.plan}
                                                level={level}
                                                step={stepPinned}
                                                hoverStep={stepHover}
                                                focus={focus}
                                                dimension={dimension}
                                                onStep={key => update({step: key})}
                                                onSelect={select}
                                            />
                                        )
                                    ) : (
                                        <Suspense fallback={<StageLoading label={t('levelGuide.loading')} />}>
                                            <section className="gp" aria-label="3D">
                                                <div className="gp-stage">
                                                    <GuideMap3D key={language} {...viewProps} terrain={terrain.data} />
                                                </div>
                                            </section>
                                        </Suspense>
                                    )}
                                </>
                            )}
                        </div>
                    </ResizablePanel>
                    {!mobile && !rightCollapsed && model && <ResizableHandle key="steps-divider" aria-label={t('editorShell.resizeInspector')} />}
                    {!mobile && !rightCollapsed && model && (
                        <ResizablePanel key="steps" id="guide-steps" defaultSize={420} minSize={360} maxSize={520} groupResizeBehavior="preserve-pixel-size">
                            <aside className="gm-side-panel" aria-label={tr('walkthrough')}>
                                <PanelHeader
                                    sticky
                                    title={tr('walkthrough')}
                                    actions={<IconButton label={tr('collapseSteps')} icon={<PanelRightClose />} onClick={() => setRightCollapsed(true)} />}
                                />
                                {rightContent}
                            </aside>
                        </ResizablePanel>
                    )}
                </ResizablePanelGroup>
            </div>
            {mobile && model && (
                <section className="gm-mobile-route" data-expanded={drawer === 'right' || undefined} aria-label={tr('walkthrough')}>
                    <header>
                        <Button
                            variant="ghost"
                            aria-expanded={drawer === 'right'}
                            aria-controls="guide-mobile-steps"
                            onClick={() => setDrawer(drawer === 'right' ? null : 'right')}
                        >
                            <ListOrdered aria-hidden="true" />
                            {t('levelGuide.guidePage.steps')}
                            {drawer === 'right' ? <ChevronDown aria-hidden="true" /> : <ChevronUp aria-hidden="true" />}
                        </Button>
                    </header>
                    <div id="guide-mobile-steps" className="gm-mobile-route-body" hidden={drawer !== 'right'}>
                        {stepsPanel}
                    </div>
                </section>
            )}
            {mobile && (
                <Dialog
                    open={drawer === 'left'}
                    onOpenChange={open => {
                        if (!open) setDrawer(null);
                    }}
                >
                    <DialogContent size="md" className="gm-objects-sheet" closeLabel={tr('close')}>
                        <DialogHeader>
                            <DialogTitle>{tr('sceneObjects')}</DialogTitle>
                        </DialogHeader>
                        <div data-slot="dialog-body">{objectsPanel}</div>
                    </DialogContent>
                </Dialog>
            )}
            {mobile && (
                <Dialog
                    open={!!details}
                    onOpenChange={open => {
                        if (!open) update({focus: undefined});
                    }}
                >
                    <DialogContent size="md" className="gm-details-sheet" closeLabel={tr('close')} initialFocus={sheetHeading}>
                        <DialogHeader>
                            <DialogTitle ref={sheetHeading} tabIndex={-1}>
                                {title}
                            </DialogTitle>
                        </DialogHeader>
                        <div data-slot="dialog-body" className="p-4">
                            {details}
                        </div>
                    </DialogContent>
                </Dialog>
            )}
            {!mobile && card && model && card.address !== focus && (
                <HoverCard x={card.x} y={card.y}>
                    {nativeDetail(card.address) ? (
                        <TerrainDetails focus={nativeDetail(card.address)!} model={model} compact />
                    ) : (
                        <MapDetails
                            address={card.address}
                            model={model}
                            guide={guide.data}
                            compact
                            route={routeId}
                            zoneTactics={zoneTactics}
                            steps={allSteps}
                            activeStep={activeStep}
                        />
                    )}
                    <p className="gm-hover-hint">{tr('clickDetails')}</p>
                </HoverCard>
            )}
        </main>
    );
}

/** 视口读不出来：同一张状态回执盖在视口上，给「重试」。 */
function GuideFailure({title, retry, onRetry}: {title: string; retry?: string; onRetry?: () => void}) {
    return (
        <div className="absolute inset-0 z-[1] bg-page">
            <StatusPage
                size="area"
                kind="failed"
                title={title}
                actions={
                    retry && (
                        <Button onClick={onRetry}>
                            <RefreshCw />
                            {retry}
                        </Button>
                    )
                }
            />
        </div>
    );
}

/** 视图里的空状态：一句话，放在面板底色的卡片上，深色画布和浅色主题下都看得清。 */
function EmptyCard({text}: {text: string}) {
    return (
        <div className="gm-empty">
            <div className="gm-empty-card" role="status">
                <p>{text}</p>
            </div>
        </div>
    );
}

/** 悬停卡片不滚动（滚轮属于画布缩放）：量出自己的大小，右下放不下就翻到光标另一侧，再夹在视口里。 */
function HoverCard({x, y, children}: {x: number; y: number; children: React.ReactNode}) {
    const ref = useRef<HTMLDivElement>(null);
    const [place, setPlace] = useState<{left: number; top: number} | null>(null);
    useLayoutEffect(() => {
        const box = ref.current!.getBoundingClientRect(),
            gap = 18,
            margin = 12;
        const left = x + gap + box.width <= window.innerWidth - margin ? x + gap : x - gap - box.width;
        const top = y + gap + box.height <= window.innerHeight - margin ? y + gap : y - gap - box.height;
        setPlace({
            left: Math.max(margin, Math.min(left, window.innerWidth - margin - box.width)),
            top: Math.max(margin, Math.min(top, window.innerHeight - margin - box.height))
        });
    }, [x, y, children]);
    return (
        <div ref={ref} className="gm-hover" role="tooltip" data-guide-hover="" style={place ?? {left: x + 18, top: y + 18, visibility: 'hidden'}}>
            {children}
        </div>
    );
}
