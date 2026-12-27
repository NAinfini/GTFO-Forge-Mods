import {useRef, useState, type PointerEvent as ReactPointerEvent} from 'react';
import type {ForgeGraphNode, JsonValue} from '../../forge/contracts.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {connectGraphNodes, replaceGraphNodeInput, setGraphNodeInput, setGraphNodeParameter} from '../../forge/graph-document.ts';
import {forgeVariableCapabilityIds} from '../../forge/variable-lowering.ts';
import {placeCard} from './logic-wiring.ts';
import {authoringLibrary} from './logic-library.ts';
import {NumberField} from '../../shared/ui/number-field.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {cn} from '../../shared/lib/utils.ts';
import type {LogicWorkspaceState} from './logic-workspace.tsx';
import {isFiniteNumber} from '../../forge/json.ts';

const hudValue = 'forge.action.presentation.hud_value';
const anchors = ['top_left', 'top', 'top_right', 'left', 'middle', 'right', 'bottom_left', 'bottom', 'bottom_right'] as const;
type Anchor = (typeof anchors)[number];
const ratios = [
    {id: '16:9', value: 16 / 9},
    {id: '21:9', value: 21 / 9},
    {id: '4:3', value: 4 / 3}
] as const;
/** 新摆的元素还没写过的值，和 HudValueActions 里缺省时用的相同。 */
const blank = {anchor: 'top' as Anchor, x: 0, y: 160, width: 300, height: 40, text_px: 20};
type Spot = {anchor: Anchor; x: number; y: number; width: number; height: number};
interface Box {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** 原版 HUD 大致占的地方（1080p 像素，取自截图）。只用来提醒，不拦截。 */
const vanillaHud: readonly (Spot & {key: string})[] = [
    {key: 'objective', anchor: 'top_left', x: 34, y: 22, width: 880, height: 90},
    {key: 'compass', anchor: 'top', x: 0, y: 58, width: 1100, height: 40},
    {key: 'weapons', anchor: 'top_right', x: -34, y: 30, width: 420, height: 250},
    {key: 'vitals', anchor: 'bottom', x: 0, y: -76, width: 660, height: 48},
    {key: 'chat', anchor: 'bottom_left', x: 30, y: -20, width: 800, height: 44},
    {key: 'prompt', anchor: 'middle', x: 0, y: 128, width: 520, height: 80}
];

const anchorX = (anchor: Anchor) => (anchors.indexOf(anchor) % 3) / 2;
const anchorY = (anchor: Anchor) => Math.floor(anchors.indexOf(anchor) / 3) / 2;
const boxOf = (spot: Spot, ratio: number): Box => {
    const ax = anchorX(spot.anchor),
        ay = anchorY(spot.anchor);
    return {left: ax * 1080 * ratio + spot.x - ax * spot.width, top: ay * 1080 + spot.y - ay * spot.height, width: spot.width, height: spot.height};
};
const overlaps = (a: Box, b: Box) => a.left < b.left + b.width && b.left < a.left + a.width && a.top < b.top + b.height && b.top < a.top + a.height;
const numberOf = (value: JsonValue | undefined, fallback: number) => (isFiniteNumber(value) ? value : fallback);
const spotOf = (node: ForgeGraphNode): Spot => ({
    anchor: anchors.includes(node.parameters.anchor as Anchor) ? (node.parameters.anchor as Anchor) : blank.anchor,
    x: numberOf(node.parameters.x, blank.x),
    y: numberOf(node.parameters.y, blank.y),
    width: numberOf(node.parameters.width, blank.width),
    height: numberOf(node.parameters.height, blank.height)
});
const elementOf = (node: ForgeGraphNode) => (typeof node.parameters.element === 'string' && node.parameters.element ? node.parameters.element : node.id);

/** Writes the fields that changed in one undo step, on every card of the same element so showing and updating it stay in one place; a drag merges into it. */
function write(ws: LogicWorkspaceState, node: string, values: Partial<Spot> & {text_px?: number}) {
    if (ws.disabled) return;
    const self = ws.latest.current.graph.nodes.find(row => row.id === node);
    if (!self) return;
    const cards = ws.latest.current.graph.nodes.filter(
        row => row.capabilityId === hudValue && row.parameters.placement === 'screen' && elementOf(row) === elementOf(self)
    );
    ws.runCommands(
        cards.flatMap(card =>
            Object.entries(values).map(([parameter, value]) => ({
                command: 'behavior.setParameter',
                args: {node: card.id, parameter, value: JSON.stringify(value)}
            }))
        ),
        'hud-placement:' + node
    );
}

/** 「数值」只是快捷方式：把「变量变了 → 读取变量 → 这张卡」摆进同一个行为并接好，之后作者可以自己改。别人的变量由触发器带出的「是谁的」来读。 */
function followVariable(ws: LogicWorkspaceState, node: string, declaration: ForgeGraphNode) {
    try {
        const newId = () => 'Node_' + crypto.randomUUID().replaceAll('-', '');
        const bindingOf = (capability: string) => authoringLibrary(ws.document).find(row => row.capability.id === capability)!.bindingId;
        const at = ws.positions.get(node)?.position ?? {x: 0, y: 0},
            trigger = newId(),
            read = newId();
        let next = placeCard(ws.document, forgeVariableCapabilityIds.variableChanged, bindingOf(forgeVariableCapabilityIds.variableChanged), trigger, {
            x: at.x - 640,
            y: at.y
        });
        next = placeCard(next, forgeVariableCapabilityIds.read, bindingOf(forgeVariableCapabilityIds.read), read, {x: at.x - 320, y: at.y});
        next = setGraphNodeParameter(next, trigger, 'name', declaration.parameters.name).document;
        next = setGraphNodeParameter(next, read, 'value_type', declaration.parameters.value_type).document;
        const wire = (from: string, fromPort: string, to: string, toPort: string) => {
            const edge = {from: {node: from, port: fromPort}, to: {node: to, port: toPort}},
                held = next.graph.edges.find(row => row.to.node === to && row.to.port === toPort);
            next = held ? replaceGraphNodeInput(next, held, edge) : connectGraphNodes(next, edge);
        };
        wire(trigger, 'next', read, 'in');
        wire(declaration.id, 'variable', read, 'variable');
        if (declaration.parameters.scope !== 'level') wire(trigger, 'owner', read, 'subject');
        wire(read, 'next', node, 'in');
        wire(read, 'value', node, 'value');
        if (next.graph.nodes.find(row => row.id === node)?.inputs?.visible === undefined) next = setGraphNodeInput(next, node, 'visible', true);
        ws.onChange(next);
    } catch (error) {
        ws.onError(error);
    }
}

/** 「自定义位置」：在屏幕小图上拖动和拖角，或填靠哪边和数字，两边都写同一份卡片参数。数字是真值，比例按钮只换预览。 */
export function HudPlacementField({ws, node}: {ws: LogicWorkspaceState; node: ForgeGraphNode}) {
    const [ratioId, setRatioId] = useState<(typeof ratios)[number]['id']>('16:9');
    const ratio = ratios.find(row => row.id === ratioId)!.value;
    const screen = useRef<HTMLDivElement>(null),
        spot = spotOf(node),
        box = boxOf(spot, ratio);
    // A drag outlives the render it started in: every step writes through the newest workspace.
    const live = useRef(ws);
    live.current = ws;
    // 同一个名字的卡片是同一个元素（显示、更新、隐藏），只画一次。
    const seen = new Set([elementOf(node)]);
    const others = ws.document.graph.nodes.filter(row => {
        if (row.capabilityId !== hudValue || row.parameters.placement !== 'screen' || seen.has(elementOf(row))) return false;
        seen.add(elementOf(row));
        return true;
    });
    const hits = [
        ...vanillaHud.filter(row => overlaps(box, boxOf(row, ratio))).map(row => t('logic.hudPlacement.vanilla.' + row.key)),
        ...others.filter(row => overlaps(box, boxOf(spotOf(row), ratio))).map(elementOf)
    ];
    const drag = (event: ReactPointerEvent<HTMLElement>, resize: boolean) => {
        if (ws.disabled) return;
        event.preventDefault();
        event.stopPropagation();
        const target = event.currentTarget,
            scale = 1080 / (screen.current?.clientHeight || 1),
            startX = event.clientX,
            startY = event.clientY,
            start = spot;
        target.setPointerCapture(event.pointerId);
        const move = (next: PointerEvent) => {
            const dx = Math.round((next.clientX - startX) * scale),
                dy = Math.round((next.clientY - startY) * scale);
            // 拖角只动右下角：宽高带动锚点那一侧的偏移，让左上角留在原处。拖到的宽高不小于 1 像素：再小这个框就翻过来、
            // 抓不到右下角了（这是拖动手势自己的界限；宽高的数字框不受它限制，填多少存多少）。
            const width = Math.max(1, start.width + dx),
                height = Math.max(1, start.height + dy);
            write(
                live.current,
                node.id,
                resize
                    ? {
                          width,
                          height,
                          x: start.x + Math.round(anchorX(start.anchor) * (width - start.width)),
                          y: start.y + Math.round(anchorY(start.anchor) * (height - start.height))
                      }
                    : {x: start.x + dx, y: start.y + dy}
            );
        };
        const end = () => {
            target.removeEventListener('pointermove', move);
            target.removeEventListener('pointerup', end);
            target.removeEventListener('pointercancel', end);
        };
        target.addEventListener('pointermove', move);
        target.addEventListener('pointerup', end);
        target.addEventListener('pointercancel', end);
    };
    // 换一边靠时元素留在屏幕原处，只换偏移的起算点。
    const reanchor = (anchor: Anchor) => {
        const width = 1080 * ratio,
            ax = anchorX(anchor),
            ay = anchorY(anchor);
        write(ws, node.id, {
            anchor,
            x: Math.round(box.left + ax * box.width - ax * width),
            y: Math.round(box.top + ay * box.height - ay * 1080)
        } as Partial<Spot>);
    };
    const percent = (row: Box) => ({
        left: (row.left / (1080 * ratio)) * 100 + '%',
        top: row.top / 10.8 + '%',
        width: (row.width / (1080 * ratio)) * 100 + '%',
        height: row.height / 10.8 + '%'
    });
    const number = (id: 'x' | 'y' | 'width' | 'height' | 'text_px', label: string, value: number, min?: number) => (
        <div className="grid min-w-0 gap-0.5 text-ui-sm text-fg-2">
            <NumberField
                disabled={ws.disabled}
                label={label}
                min={min}
                value={value}
                onValueChange={next => {
                    if (next !== null) write(ws, node.id, {[id]: next});
                }}
            />
        </div>
    );
    const variables = ws.document.graph.nodes.filter(
        row => row.capabilityId === forgeVariableCapabilityIds.declare && (row.parameters.value_type === 'number' || row.parameters.value_type === 'integer')
    );
    return (
        <div className="grid min-w-0 gap-2" data-hud-placement={node.id}>
            {variables.length > 0 && (
                <PropertyRow label={t('logic.hudPlacement.follow')} help={t('logic.hudPlacement.followHelp')}>
                    <SelectField
                        inline
                        label={t('logic.hudPlacement.follow')}
                        disabled={ws.disabled}
                        value=""
                        onValueChange={next => {
                            const row = variables.find(item => item.id === next);
                            if (row) followVariable(ws, node.id, row);
                        }}
                        items={[
                            {value: '', label: t('logic.hudPlacement.followPick')},
                            ...variables.map(row => ({value: row.id, label: String(row.parameters.name)}))
                        ]}
                    />
                </PropertyRow>
            )}
            <ToggleGroup
                variant="segmented"
                size="sm"
                className="w-full"
                aria-label={t('logic.hudPlacement.ratio')}
                value={[ratioId]}
                onValueChange={value => {
                    const next = ratios.find(row => row.id === value[0]);
                    if (next) setRatioId(next.id);
                }}
            >
                {ratios.map(row => (
                    <ToggleGroupItem key={row.id} value={row.id}>
                        {row.id}
                    </ToggleGroupItem>
                ))}
            </ToggleGroup>
            <div
                ref={screen}
                className="relative w-full touch-none overflow-hidden border border-line bg-page select-none"
                style={{aspectRatio: ratio}}
                data-hud-placement-screen=""
            >
                {vanillaHud.map(row => (
                    <div
                        key={row.key}
                        data-hud-placement-vanilla={row.key}
                        style={percent(boxOf(row, ratio))}
                        className="pointer-events-none absolute flex items-center justify-center overflow-hidden border border-dashed border-line text-[10px] leading-tight text-fg-3"
                    >
                        {t('logic.hudPlacement.vanilla.' + row.key)}
                    </div>
                ))}
                {others.map(row => (
                    <div
                        key={row.id}
                        title={elementOf(row)}
                        style={percent(boxOf(spotOf(row), ratio))}
                        className="pointer-events-none absolute truncate border border-hairline bg-raised text-[10px] leading-tight text-fg-2"
                    >
                        {elementOf(row)}
                    </div>
                ))}
                <div
                    role="presentation"
                    style={percent(box)}
                    className={cn('absolute cursor-move border-2 bg-accent-soft', hits.length ? 'border-warn' : 'border-accent')}
                    data-hud-placement-box=""
                    onPointerDown={event => drag(event, false)}
                >
                    <span
                        role="presentation"
                        className="absolute -right-1 -bottom-1 size-2.5 cursor-nwse-resize bg-accent"
                        data-hud-placement-corner=""
                        onPointerDown={event => drag(event, true)}
                    />
                </div>
            </div>
            {hits.length > 0 && (
                <p className="m-0 text-ui-sm leading-snug text-warn" data-hud-placement-overlap="">
                    {t('logic.hudPlacement.overlap', {names: hits.join(t('glance.listSeparator'))})}
                </p>
            )}
            <PropertyRow label={t('logic.hudPlacement.anchor')} help={t('logic.hudPlacement.anchorHelp')}>
                <div className="grid grid-cols-3 gap-0.5" role="group" aria-label={t('logic.hudPlacement.anchor')}>
                    {anchors.map(anchor => (
                        <button
                            key={anchor}
                            type="button"
                            disabled={ws.disabled}
                            aria-pressed={spot.anchor === anchor}
                            aria-label={t('logic.hudPlacement.anchorName.' + anchor)}
                            title={t('logic.hudPlacement.anchorName.' + anchor)}
                            data-hud-placement-anchor={anchor}
                            className={cn('h-4 w-6 border border-line', spot.anchor === anchor ? 'bg-accent' : 'bg-page hover:bg-hover')}
                            onClick={() => reanchor(anchor)}
                        />
                    ))}
                </div>
            </PropertyRow>
            <div className="grid grid-cols-2 gap-1.5">
                {number('x', t('logic.hudPlacement.x'), spot.x)}
                {number('y', t('logic.hudPlacement.y'), spot.y)}
                {number('width', t('logic.hudPlacement.width'), spot.width, 0)}
                {number('height', t('logic.hudPlacement.height'), spot.height, 0)}
                {number('text_px', t('logic.hudPlacement.textPx'), numberOf(node.parameters.text_px, blank.text_px), 1)}
            </div>
        </div>
    );
}
