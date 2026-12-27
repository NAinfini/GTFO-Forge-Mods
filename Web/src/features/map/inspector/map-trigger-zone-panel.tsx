/** 触发区的作者轮廓与设置。工程存房间局部位姿；显示、检测、文字与路线各自独立。
 *  写入走同一份格式 / 引用检查；绘制范围的提示不阻断合法原值。 */
import {useRef, useState} from 'react';
import {Plus, Trash2} from 'lucide-react';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {singleTextResource, textLanguageOf} from '../../../forge/text-resource.ts';
import {
    mapTriggerZoneShapes,
    mapTriggerZoneWhos,
    redCircleStyleDefaults,
    triggerZoneAppearanceStyles,
    triggerZoneLook,
    triggerZoneRouteModes,
    triggerZoneNotes,
    triggerZoneProblemText,
    triggerZoneProblems
} from '../../../forge/map/map-trigger-zone.ts';
import type {
    MapTriggerZone,
    MapTriggerZoneShape,
    MapTriggerZoneWho,
    TriggerZoneAppearance,
    TriggerZoneRoute,
    TriggerZoneProblem
} from '../../../forge/map/map-trigger-zone.ts';
import type {PlacementRoomFacts} from '../../../forge/map/map-room-locators.ts';
import {mapObjectGroupName} from '../../../forge/map/map-object-groups.ts';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {TextResourceField} from './text-resource-field.tsx';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {Slider} from '../../../shared/ui/slider.tsx';
import {PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../../shared/ui/property-row.tsx';
import {CellNumber, CheckField, ChoiceField, NumberInput, TextField, VectorField} from './map-fields.tsx';

const axes = ['x', 'y', 'z'] as const;
const tx = (key: string, params?: Record<string, string | number>) => t('mapTriggerZone.' + key, params);

/** 复用 Inspector 的基本与形状位置两页，不给单个字段再套折叠层。 */
export type TriggerZonePage = 'basic' | 'shape';

export interface TriggerZonePanelProps {
    page: TriggerZonePage;
    zone: MapTriggerZone;
    /** 这一关的房间：面板要按 `roomId` 找到那个房间，才能像导出闸门一样判断它是否定位得到原版实例。 */
    rooms: readonly (PlacementRoomFacts & {name: string})[];
    onChange: (zone: MapTriggerZone) => boolean | void;
}

/** 一次字段改动的结论：`zone` 是改动后的候选，`problems` 非空就表示它不能被提交。 */
function triggerZoneEdit(
    current: MapTriggerZone,
    rooms: ReadonlyMap<string, PlacementRoomFacts>,
    apply: (next: MapTriggerZone) => void
): {zone: MapTriggerZone; problems: TriggerZoneProblem[]} {
    const next = structuredClone(current);
    apply(next);
    return {zone: next, problems: triggerZoneProblems(next, rooms)};
}

/** 换形状不改作者的尺寸，包括当前形状没有使用的轴。 */
function applyTriggerZoneShape(next: MapTriggerZone, shape: string): void {
    next.shape = shape as MapTriggerZoneShape;
}

/** 外观强度：滑条拖动时每一步都写进工程，画面实时变；旁边的数值框可以填精确值。 */
function StrengthField({
    label,
    help,
    value,
    min,
    max,
    step,
    onCommit
}: {
    label: string;
    help: string;
    value: number;
    min: number;
    max: number;
    step: number;
    onCommit: (value: number) => boolean | void;
}) {
    return (
        <>
            <PropertyRow label={label} width="wide">
                <Slider
                    className="min-w-0 flex-1"
                    thumbLabels={[label]}
                    min={min}
                    max={max}
                    step={step}
                    value={Math.min(max, Math.max(min, value))}
                    onValueChange={next => {
                        const clean = Number(Number(next).toFixed(3));
                        if (clean !== value) onCommit(clean);
                    }}
                />
            </PropertyRow>
            <NumberInput label={tx('exact', {name: label})} help={help} value={value} min={min} max={max} step={step} onCommit={onCommit} />
        </>
    );
}

export function TriggerZonePanel({page, zone, rooms, onChange}: TriggerZonePanelProps) {
    // 面板自己记住最后一次被接受的区：同一个面板连续改两个字段时，第二次不能从旧值上改。工程给来新的区
    // （撤销、别的编辑器改过）就从 prop 重新开始。
    const [state, setState] = useState({source: zone, current: zone});
    if (state.source !== zone) setState({source: zone, current: zone});
    const current = state.current;
    const currentRef = useRef(current);
    currentRef.current = current;
    const [problems, setProblems] = useState<readonly TriggerZoneProblem[]>([]);
    const [routeOpen, setRouteOpen] = useState(false);
    const roomFacts = new Map(rooms.map(room => [room.id, room]));
    const edit = (apply: (next: MapTriggerZone) => void): boolean => {
        const verdict = triggerZoneEdit(currentRef.current, roomFacts, apply);
        setProblems(verdict.problems);
        if (verdict.problems.length) return false;
        // 调用方拒了这次改动（工程校验不通过）时它没有写进工程：面板的基准仍是工程里的那一份，
        // 草稿也还是草稿，下一次改动不会把没被接受的值一起带上。
        const accepted = onChange(verdict.zone) !== false;
        if (accepted) {
            currentRef.current = verdict.zone;
            setState({source: zone, current: verdict.zone});
        }
        return accepted;
    };
    const editRoute = (apply: (route: TriggerZoneRoute) => void) =>
        edit(next => {
            if (!next.route) return;
            apply(next.route);
            next.position = [...next.route.points[0]];
        });
    const style = current.appearance?.style ?? 'none';
    const sizeAxes = axes
        .map((axis, index) => ({axis, index}))
        .filter(({index}) => (current.shape === 'sphere' ? index === 0 : current.shape === 'box' || index < 2));
    const sizeLabel = (axis: string, index: number) =>
        current.shape === 'box' ? tx('size.' + axis) : index === 0 ? tx('diameter') : tx(current.shape === 'capsule' ? 'totalHeight' : 'height');
    const notes = triggerZoneNotes(current);
    return (
        <div role="group" aria-label={tx('panelTitle')} data-trigger-zone-panel={zone.id} data-trigger-zone-page={page} className="grid min-w-0 gap-0.5">
            {page === 'basic' ? (
                <>
                    <TextField
                        label={tx('name')}
                        stacked
                        maxLength={null}
                        value={current.name}
                        onCommit={name =>
                            edit(next => {
                                next.name = name;
                            })
                        }
                    />
                    <ChoiceField
                        label={tx('room')}
                        value={current.roomId}
                        choices={rooms.map(room => ({value: room.id, label: room.name}))}
                        onCommit={roomId =>
                            edit(next => {
                                next.roomId = roomId;
                            })
                        }
                    />
                    <ChoiceField
                        label={tx('who')}
                        value={current.who}
                        choices={mapTriggerZoneWhos.map(value => ({value, label: tx('who.' + value)}))}
                        onCommit={who =>
                            edit(next => {
                                next.who = who as MapTriggerZoneWho;
                            })
                        }
                    />
                    <CheckField
                        label={tx('blocksPlayers')}
                        checked={current.blocksPlayers}
                        onCommit={value =>
                            edit(next => {
                                next.blocksPlayers = value;
                            })
                        }
                    />
                    <CheckField
                        label={tx('bodyHit')}
                        checked={current.bodyHit === true}
                        onCommit={value =>
                            edit(next => {
                                if (value) next.bodyHit = true;
                                else delete next.bodyHit;
                            })
                        }
                    />
                    <CheckField
                        label={tx('enabled')}
                        checked={current.enabled ?? true}
                        onCommit={value =>
                            edit(next => {
                                next.enabled = value;
                            })
                        }
                    />
                    <CheckField
                        label={tx('visible')}
                        checked={current.visible ?? true}
                        onCommit={value =>
                            edit(next => {
                                next.visible = value;
                            })
                        }
                    />
                    <TextField
                        label={tx('group')}
                        maxLength={null}
                        value={current.group ?? ''}
                        onCommit={group =>
                            edit(next => {
                                next.group = mapObjectGroupName(group);
                            })
                        }
                    />
                    <div className="grid min-w-0 gap-0.5 border-t border-hairline pt-2 mt-2">
                        <ChoiceField
                            label={tx('rangeStyle')}
                            value={style}
                            choices={['none', ...triggerZoneAppearanceStyles].map(value => ({value, label: tx('style.' + value)}))}
                            onCommit={value =>
                                edit(next => {
                                    if (value === 'none') next.appearance = undefined;
                                    else
                                        next.appearance = {
                                            ...(next.appearance ?? {
                                                color: value === 'sensor' ? redCircleStyleDefaults.color : '#4FB3D9',
                                                opacity: redCircleStyleDefaults.opacity,
                                                glow: value === 'sensor' ? redCircleStyleDefaults.glow : 0
                                            }),
                                            style: value as TriggerZoneAppearance['style']
                                        };
                                })
                            }
                        />
                        {current.appearance && (
                            <>
                                <div className="flex min-w-0 items-center gap-2">
                                    <div className="shrink-0" style={{width: '2rem'}}>
                                        <Input
                                            type="color"
                                            aria-label={tx('pickColor')}
                                            className="h-8 p-0.5"
                                            value={current.appearance.color}
                                            onChange={event => {
                                                const color = event.target.value;
                                                edit(next => {
                                                    next.appearance!.color = color;
                                                });
                                            }}
                                        />
                                    </div>
                                    <div className="min-w-0 flex-1">
                                        <TextField
                                            label={tx('color')}
                                            value={current.appearance.color}
                                            maxLength={null}
                                            onCommit={color =>
                                                edit(next => {
                                                    next.appearance!.color = color;
                                                })
                                            }
                                        />
                                    </div>
                                </div>
                                <StrengthField
                                    label={tx('opacity')}
                                    help={tx(style === 'sensor' ? 'opacityHelpSensor' : 'opacityHelp')}
                                    value={current.appearance.opacity}
                                    min={0}
                                    max={1}
                                    step={0.01}
                                    onCommit={value =>
                                        edit(next => {
                                            next.appearance!.opacity = value;
                                        })
                                    }
                                />
                                <StrengthField
                                    label={tx('glow')}
                                    help={tx('glowHelp')}
                                    value={current.appearance.glow}
                                    min={0}
                                    max={triggerZoneLook.glowCeiling}
                                    step={0.05}
                                    onCommit={value =>
                                        edit(next => {
                                            next.appearance!.glow = value;
                                        })
                                    }
                                />
                            </>
                        )}
                    </div>
                    <div className="grid min-w-0 gap-0.5 border-t border-hairline pt-2 mt-2">
                        <CheckField
                            label={tx('label')}
                            checked={!!current.label}
                            onCommit={value =>
                                edit(next => {
                                    next.label = value ? {text: singleTextResource('', textLanguageOf(getLanguage())), offset: 0.5} : undefined;
                                })
                            }
                        />
                        {current.label && (
                            <>
                                <TextResourceField
                                    label={tx('labelText')}
                                    value={current.label.text}
                                    onChange={text =>
                                        edit(next => {
                                            next.label!.text = text;
                                        })
                                    }
                                />
                                <NumberInput
                                    label={tx('labelOffset')}
                                    value={current.label.offset}
                                    onCommit={value =>
                                        edit(next => {
                                            next.label!.offset = value;
                                        })
                                    }
                                />
                            </>
                        )}
                    </div>
                    <div className="grid min-w-0 gap-0.5 border-t border-hairline pt-2 mt-2">
                        <CheckField
                            label={tx('route')}
                            checked={!!current.route}
                            onCommit={value =>
                                edit(next => {
                                    next.route = value
                                        ? {points: [[...next.position], [...next.position]], speed: 1, mode: 'once', autoStart: false}
                                        : undefined;
                                })
                            }
                        />
                        {current.route && (
                            <>
                                <PropertyRow label={tx('routePoints')}>
                                    <Button variant="outline" size="sm" onClick={() => setRouteOpen(true)} data-trigger-zone-route-edit="">
                                        {tx('routePointCount', {count: current.route.points.length})}
                                    </Button>
                                </PropertyRow>
                                <NumberInput
                                    label={tx('routeSpeed')}
                                    value={current.route.speed}
                                    onCommit={value =>
                                        editRoute(route => {
                                            route.speed = value;
                                        })
                                    }
                                />
                                <ChoiceField
                                    label={tx('routeMode')}
                                    value={current.route.mode}
                                    choices={triggerZoneRouteModes.map(value => ({value, label: tx('routeMode.' + value)}))}
                                    onCommit={value =>
                                        editRoute(route => {
                                            route.mode = value as TriggerZoneRoute['mode'];
                                        })
                                    }
                                />
                                <CheckField
                                    label={tx('routeAutoStart')}
                                    checked={current.route.autoStart}
                                    onCommit={value =>
                                        editRoute(route => {
                                            route.autoStart = value;
                                        })
                                    }
                                />
                            </>
                        )}
                    </div>
                </>
            ) : (
                <>
                    <ChoiceField
                        label={tx('shape')}
                        value={current.shape}
                        choices={mapTriggerZoneShapes.map(value => ({value, label: tx('shape.' + value)}))}
                        onCommit={shape => edit(next => applyTriggerZoneShape(next, shape))}
                    />
                    {sizeAxes.map(({axis, index}) => (
                        <NumberInput
                            key={axis}
                            label={sizeLabel(axis, index)}
                            value={current.size[index]}
                            onCommit={value =>
                                edit(next => {
                                    next.size[index] = value;
                                })
                            }
                        />
                    ))}
                    <VectorField
                        label={t('mapShell.vector.position')}
                        help={t('mapTriggerZone.frameHint')}
                        value={current.position}
                        onCommit={value =>
                            edit(next => {
                                next.position = value as [number, number, number];
                                if (next.route) next.route.points[0] = [...next.position];
                            })
                        }
                    />
                    <VectorField
                        label={t('mapShell.vector.rotation')}
                        degrees
                        value={current.rotation}
                        onCommit={value =>
                            edit(next => {
                                value.forEach((entry, index) => {
                                    next.rotation[index] = entry;
                                });
                            })
                        }
                    />
                </>
            )}
            {problems.length ? (
                <div data-trigger-zone-problems="">
                    {problems.map((problem, index) => (
                        <PanelWarning key={problem.path + ':' + problem.code + ':' + index} tone="danger">
                            {triggerZoneProblemText(problem)}
                        </PanelWarning>
                    ))}
                </div>
            ) : null}
            {page === 'basic' &&
                notes.map(note => (
                    <PanelWarning key={note.code} tone="info" data-trigger-zone-note="">
                        {triggerZoneProblemText(note)}
                    </PanelWarning>
                ))}
            <DialogShell
                open={routeOpen && !!current.route}
                onOpenChange={setRouteOpen}
                size="lg"
                title={current.name + ' · ' + tx('routePoints')}
                actions={
                    <IconButton
                        label={tx('routeAdd')}
                        icon={<Plus />}
                        data-trigger-zone-route-add=""
                        onClick={() =>
                            editRoute(route => {
                                route.points.push([...route.points[route.points.length - 1]]);
                            })
                        }
                    />
                }
            >
                {current.route && (
                    <div className="min-w-0 overflow-x-auto">
                        <table className="w-full border-collapse text-ui-sm" data-trigger-zone-route-table="">
                            <thead>
                                <tr className="text-fg-3">
                                    <th className="w-7 p-1" scope="col">
                                        #
                                    </th>
                                    {axes.map(axis => (
                                        <th key={axis} className="p-1 font-medium" scope="col">
                                            {axis.toUpperCase()} · m
                                        </th>
                                    ))}
                                    <th className="w-8 p-1" scope="col">
                                        <span className="sr-only">{tx('routeDelete')}</span>
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {current.route.points.map((point, index) => (
                                    <tr key={index} className="border-t border-hairline" data-trigger-zone-route-point={index}>
                                        <th scope="row" className="p-1 font-normal text-fg-3 tabular-nums">
                                            {index + 1}
                                        </th>
                                        {axes.map((axis, at) => (
                                            <td key={axis} className="min-w-0 p-1">
                                                <CellNumber
                                                    label={tx('routeCoordinate', {n: index + 1, axis: axis.toUpperCase()})}
                                                    value={point[at]}
                                                    onCommit={value =>
                                                        editRoute(route => {
                                                            route.points[index][at] = value;
                                                        })
                                                    }
                                                />
                                            </td>
                                        ))}
                                        <td className="p-1">
                                            <IconButton
                                                label={tx('routeDeletePoint', {n: index + 1})}
                                                icon={<Trash2 />}
                                                variant="destructive-ghost"
                                                size="icon-sm"
                                                disabled={current.route!.points.length <= 2}
                                                onClick={() =>
                                                    editRoute(route => {
                                                        route.points.splice(index, 1);
                                                    })
                                                }
                                            />
                                        </td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                )}
            </DialogShell>
        </div>
    );
}
