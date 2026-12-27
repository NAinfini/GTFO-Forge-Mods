/** 「灯光与环境」里的雾阶段：开局一段，加上关卡里每一个会改雾的地方（终端指令、门、警报、目标、附加行为、时间），
 *  按关卡里的先后排成一列。点一个阶段：2D 压暗雾面以下的房间、3D 画一张雾面，下面是这个阶段的雾。
 *  开局的雾就在这里改（雾高用竖直高度尺拖）；其他阶段的雾在改雾的那张效果卡上改，这里给出去改的入口。 */
import {useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode} from 'react';
import {ChevronRight, Cloudy, LocateFixed} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {useLanguage} from '../../../shared/i18n/use-language.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {GameSupportMark} from '../../../shared/ui/game-support-mark.tsx';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {cn} from '../../../shared/lib/utils.ts';
import {mapFogPreview, type FogPreviewStage} from '../../../forge/map/map-fog-preview.ts';
import type {FogSettings, MapEnvironment} from '../../../forge/map/map-environment.ts';
import type {NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {objectiveKey} from '../../../forge/map/map-objective-zones.ts';
import {mapExportIssueTarget} from '../review/map-export-issues.ts';
import type {MapSelection} from '../state/map-selection.ts';
import {authoringFields, useMapStore, type MapState} from '../state/map-state.ts';
import {panelNativeView} from '../state/map-panel-data.ts';
import {InitialFogFields} from '../level/map-environment-panel.tsx';
import {PanelCard} from '../level/panels/map-panel-card.tsx';
import {roomTitle} from '../../../forge/map/map-room-title.ts';

import './map-fog-stages.css';

const tf = (key: string, params?: Record<string, unknown>) => t('mapViewport.fog.' + key, params as never);
const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.environment.fogStages.' + key, params as never);
const metres = (value: number) => (value > 0 ? '+' : '') + Number(value.toFixed(1)) + ' m';

/** 阶段的名字：开局；否则「在哪 · 什么时候」，例如「REACTOR_STARTUP · 输入指令」「门 · 门打开」。 */
function stageName(stage: FogPreviewStage): string {
    if (stage.kind === 'initial') return tf('initial');
    const where = stage.command ?? stage.hostName ?? (stage.group === 'initial' ? tf('initial') : tf('group.' + stage.group));
    const when =
        stage.kind === 'stop'
            ? tf('stop')
            : stage.kind === 'cycle'
              ? tf('cycle')
              : stage.on === 'generator'
                ? tf('generator', {n: stage.ordinal})
                : tf('on.' + stage.on);
    return (
        where +
        ' · ' +
        when +
        (stage.round !== undefined ? ' · ' + tf('round', {n: stage.round + 1}) : '') +
        (stage.phase ? ' · ' + tf('phase.' + stage.phase) : '')
    );
}
function hostSelection(project: MapProject, stage: FogPreviewStage): MapSelection | null {
    const host = project.levelObjects.find(row => row.id === stage.hostId);
    if (host?.category === 'terminal' && stage.zoneId && stage.terminalIndex !== undefined)
        return {type: 'terminal', id: String(stage.terminalIndex), roomId: stage.zoneId};
    if (host?.category === 'door') return project.doors.some(row => row.id === host.target) ? {type: 'door', id: host.target} : null;
    return host ? mapExportIssueTarget(project, host.target) : null;
}

/** 去改这个阶段的雾：附加行为在宿主的「触发」页；原版事件在它的事件；目标的雾在目标里。 */
async function locateStage(store: MapState, project: MapProject, stage: FogPreviewStage): Promise<boolean> {
    const host = project.levelObjects.find(row => row.id === stage.hostId);
    if (stage.behaviorReference) {
        const selection = hostSelection(project, stage);
        if (selection) {
            if (!(await store.setSelection(selection))) return false;
            store.openInspectorTab('when');
            return true;
        }
        if (host?.category === 'level' || host?.category === 'player') return store.showLevelTriggers();
        return false;
    }
    if (stage.source.ownerType === 'WardenObjective' && (stage.on === 'generator' || stage.on.startsWith('Fog'))) {
        if (stage.ownerLayer !== 0 && stage.ownerLayer !== 1 && stage.ownerLayer !== 2) return false;
        if (!(await store.setSelection({type: 'objective', id: objectiveKey({layer: stage.ownerLayer, chainId: stage.ownerChainId})}))) return false;
        store.openInspectorTab(stage.on === 'generator' ? 'settings' : 'when');
        return true;
    }
    if (typeof stage.source.ownerId === 'number')
        return store.setSelection({
            type: 'native-event',
            id: JSON.stringify([stage.source.ownerType, stage.source.ownerId, stage.source.path]),
            zoneId: stage.zoneId
        });
    if (stage.zoneId) {
        if (!(await store.setSelection({type: 'zone', id: stage.zoneId}))) return false;
        store.openInspectorTab('when');
        return true;
    }
    return false;
}

const canLocate = (project: MapProject, stage: FogPreviewStage) =>
    stage.kind !== 'initial' &&
    (!stage.behaviorReference ||
        !!hostSelection(project, stage) ||
        ['level', 'player'].includes(project.levelObjects.find(row => row.id === stage.hostId)?.category ?? ''));

export function FogStagesCard({
    store,
    project,
    data,
    update
}: {
    store: MapState;
    project: MapProject;
    data: NativeGameData;
    update: (edit: (environment: MapEnvironment) => void) => boolean;
}) {
    useMapStore(store, s => [...authoringFields(s), s.view.fogStage] as const);
    useLanguage();
    const preview = useMemo(() => {
        try {
            return mapFogPreview(project, data, store.dimensionId, panelNativeView(project, data));
        } catch {
            return null;
        }
    }, [project, data, store.dimensionId, store.doc.revision]);
    const stages = preview?.stages ?? [];
    const chosen = stages.find(row => row.id === store.view.fogStage?.id) ?? null;
    // 开局阶段的雾就是作品里的开局雾（选了原版方案时是方案的值）。
    const initialFog = project.environment.fog;
    const fogOf = (stage: FogPreviewStage): FogSettings | null => (stage.kind === 'initial' ? initialFog : stage.target);
    const viewOf = (stage: FogPreviewStage) => {
        const fog = fogOf(stage),
            on = !!fog && fog.enabled && stage.kind !== 'stop';
        return {id: stage.id, height: on ? fog.height : null, color: fog?.color ?? '#57c7d9'};
    };
    // 所选阶段的雾改了（拖高度尺、换方案）画布跟着变；阶段不在了（换维度、删了改雾的地方）就取消。
    useEffect(() => {
        if (chosen) store.view.setFogStage(viewOf(chosen));
        else if (preview && store.view.fogStage) store.view.setFogStage(null);
    });
    useEffect(() => () => store.view.setFogStage(null), [store]);
    const choose = (stage: FogPreviewStage) => store.view.setFogStage(chosen?.id === stage.id ? null : viewOf(stage));
    const floors = useMemo(() => {
        const rows = new Map<number, string[]>();
        for (const room of project.rooms) {
            const altitude = room.tile?.altitude ?? 0;
            rows.set(altitude, [...(rows.get(altitude) ?? []), roomTitle(project, room, store.doc.nativeTemplates)]);
        }
        return [...rows].map(([height, names]) => ({height, names})).sort((a, b) => a.height - b.height);
    }, [project, store.doc.nativeTemplates]);
    const setInitial = (next: FogSettings) =>
        update(environment => {
            environment.fog = next;
        });
    const custom = (patch: Partial<FogSettings>) => {
        const {preset: _preset, ...rest} = initialFog;
        return setInitial({...rest, ...patch});
    };
    return (
        <PanelCard icon={Cloudy} tone="info" title={ts('title')} meta={<GameSupportMark level="unverified" />} data-fog-stages="">
            {!preview ? (
                <p className="m-0 px-1 text-ui-sm text-fg-3" role="status">
                    {tf('loading')}
                </p>
            ) : (
                <ol className="map-fog-stage-list" aria-label={ts('title')}>
                    {stages.map(stage => {
                        const fog = fogOf(stage),
                            selected = chosen?.id === stage.id,
                            off = !fog || !fog.enabled || stage.kind === 'stop';
                        return (
                            <li key={stage.id}>
                                <button type="button" className="map-fog-stage" data-fog-stage={stage.id} aria-pressed={selected} onClick={() => choose(stage)}>
                                    <span className="min-w-0 flex-1 truncate">{stageName(stage)}</span>
                                    <span className="tabular-nums text-fg-2">{off ? ts('off') : metres(fog.height)}</span>
                                    <span
                                        className="map-fog-density"
                                        aria-label={off ? undefined : ts('densityValue', {value: Number(fog!.density.toFixed(4))})}
                                    >
                                        <span style={{width: off ? 0 : Math.min(100, Math.max(4, fog!.density * 1000)) + '%'}} />
                                    </span>
                                    <ChevronRight className="map-fog-stage-chevron" aria-hidden="true" />
                                </button>
                            </li>
                        );
                    })}
                </ol>
            )}
            {chosen ? (
                <FogStageDetail
                    stage={chosen}
                    project={project}
                    store={store}
                    floors={floors}
                    fog={fogOf(chosen)}
                    initial={chosen.kind === 'initial' ? <InitialFogFields environment={project.environment} data={data} update={update} /> : null}
                    setHeight={chosen.kind === 'initial' ? height => custom({height}) : undefined}
                />
            ) : null}
        </PanelCard>
    );
}

function FogStageDetail({
    stage,
    project,
    store,
    floors,
    fog,
    initial,
    setHeight
}: {
    stage: FogPreviewStage;
    project: MapProject;
    store: MapState;
    floors: readonly {height: number; names: string[]}[];
    fog: FogSettings | null;
    initial: ReactNode;
    setHeight?: (height: number) => boolean;
}) {
    const off = !fog || !fog.enabled || stage.kind === 'stop';
    return (
        <div className="grid min-w-0 gap-2 border-t border-line pt-2" data-fog-stage-detail={stage.id}>
            <div className="grid min-w-0 grid-cols-[88px_minmax(0,1fr)] gap-3">
                <FogHeightRuler height={off ? null : fog!.height} floors={floors} onChange={off ? undefined : setHeight} />
                <dl className="map-fog-facts">
                    <Fact label={ts('height')} value={off ? ts('off') : metres(fog!.height)} />
                    {fog && !off ? <Fact label={ts('density')} value={String(Number(fog.density.toFixed(4)))} /> : null}
                    {stage.kind !== 'initial' ? (
                        <>
                            <Fact label={ts('delay')} value={stage.delay === null ? tf('unknown') : Number(stage.delay.toFixed(1)) + ' s'} />
                            <Fact label={ts('duration')} value={stage.duration === null ? tf('unknown') : Number(stage.duration.toFixed(1)) + ' s'} />
                        </>
                    ) : null}
                </dl>
            </div>
            {initial ??
                (canLocate(project, stage) ? (
                    <Button
                        size="sm"
                        variant="secondary"
                        className="justify-self-start"
                        data-fog-stage-locate=""
                        onClick={() => void locateStage(store, project, stage)}
                    >
                        <LocateFixed />
                        {ts('editAtSource')}
                    </Button>
                ) : null)}
        </div>
    );
}
/** 一项读数：小字标签在上、数值在下，窄侧栏里也不截断。 */
const Fact = ({label, value}: {label: string; value: string}) => (
    <div>
        <dt>{label}</dt>
        <dd>{value}</dd>
    </div>
);

/** 竖直高度尺：尺上标出本关每一层房间地面的高度，雾面是一条横线。能改时拖横线或用上下键（0.5 m 一格）。 */
function FogHeightRuler({
    height,
    floors,
    onChange
}: {
    height: number | null;
    floors: readonly {height: number; names: string[]}[];
    onChange?: (height: number) => boolean;
}) {
    const svg = useRef<SVGSVGElement>(null),
        [drag, setDrag] = useState<number | null>(null);
    const shown = drag ?? height;
    const values = [0, ...floors.map(row => row.height), ...(height === null ? [] : [height])];
    const low = Math.floor((Math.min(...values) - 6) / 4) * 4,
        high = Math.ceil((Math.max(...values) + 6) / 4) * 4,
        span = Math.max(16, high - low);
    const H = 200,
        top = 8,
        bottom = H - 8,
        y = (value: number) => bottom - ((value - low) / span) * (bottom - top);
    const valueAt = (clientY: number) => {
        const box = svg.current!.getBoundingClientRect(),
            ratio = (bottom - ((clientY - box.top) * H) / box.height) / (bottom - top);
        return Math.round((low + ratio * span) * 2) / 2;
    };
    const commit = (value: number) => {
        setDrag(null);
        if (value !== height) onChange?.(value);
    };
    const ticks = [];
    for (let value = Math.ceil(low / 4) * 4; value <= low + span; value += 4) ticks.push(value);
    const down = (event: ReactPointerEvent<SVGSVGElement>) => {
        if (!onChange) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        setDrag(valueAt(event.clientY));
    };
    return (
        <svg
            ref={svg}
            className={cn('map-fog-ruler', onChange && 'map-fog-ruler-editable')}
            viewBox={`0 0 88 ${H}`}
            width="88"
            height={H}
            role={onChange ? 'slider' : 'img'}
            aria-label={ts('ruler')}
            aria-valuemin={onChange ? low : undefined}
            aria-valuemax={onChange ? low + span : undefined}
            aria-valuenow={onChange && shown !== null ? shown : undefined}
            aria-valuetext={shown === null ? ts('off') : metres(shown)}
            tabIndex={onChange ? 0 : undefined}
            onPointerDown={down}
            onPointerMove={event => {
                if (drag !== null) setDrag(valueAt(event.clientY));
            }}
            onPointerUp={event => {
                if (drag !== null) commit(valueAt(event.clientY));
            }}
            onPointerCancel={() => setDrag(null)}
            onKeyDown={event => {
                if (!onChange || height === null) return;
                const step = event.key === 'ArrowUp' ? 0.5 : event.key === 'ArrowDown' ? -0.5 : event.key === 'PageUp' ? 4 : event.key === 'PageDown' ? -4 : 0;
                if (step) {
                    event.preventDefault();
                    onChange(height + step);
                }
            }}
        >
            {shown !== null ? <rect className="map-fog-ruler-fog" x="22" y={y(shown)} width="66" height={Math.max(0, bottom - y(shown))} /> : null}
            <line className="map-fog-ruler-axis" x1="22" y1={top} x2="22" y2={bottom} />
            {ticks.map(value => (
                <g key={value}>
                    <line className="map-fog-ruler-tick" x1="18" y1={y(value)} x2="22" y2={y(value)} />
                    <text className="map-fog-ruler-label" x="15" y={y(value) + 3} textAnchor="end">
                        {value}
                    </text>
                </g>
            ))}
            {floors.map(row => (
                <SimpleTooltip key={row.height} label={metres(row.height) + ' · ' + row.names.join('、')}>
                    <g className="map-fog-ruler-floor">
                        <line x1="26" y1={y(row.height)} x2="64" y2={y(row.height)} />
                        <circle cx="26" cy={y(row.height)} r="2.5" />
                    </g>
                </SimpleTooltip>
            ))}
            {shown !== null ? (
                <g className="map-fog-ruler-line">
                    <line x1="22" y1={y(shown)} x2="88" y2={y(shown)} />
                    {onChange ? (
                        <g className="map-fog-ruler-handle">
                            {/* 把手：一块带上下箭头的抓手，一眼看出能上下拖。 */}
                            <rect x="66" y={y(shown) - 9} width="22" height="18" rx="4" />
                            <path d={`M77 ${y(shown) - 6} l-3 3.5 h6 Z M77 ${y(shown) + 6} l-3 -3.5 h6 Z`} />
                        </g>
                    ) : null}
                </g>
            ) : null}
        </svg>
    );
}
