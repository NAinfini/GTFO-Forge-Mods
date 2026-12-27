import {useEffect, useRef, type ReactNode} from 'react';
import {ArrowUp, CupSoda, Crosshair, Ellipsis, LoaderCircle, Maximize, Minus, Plus, Sandwich, X} from 'lucide-react';
import type {LoungePairState, LoungeResourceKind, LoungeScanState} from '../../forge/api-contract.ts';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {Kbd} from '../../shared/ui/kbd.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '../../shared/ui/menu.tsx';
import {Lamp} from '../../shared/ui/status-badge.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {SELF_ID} from './actors.ts';
import type {LoungeScene} from './scene.ts';
import {lt, useNow} from './use-lounge.ts';

// Everything here floats on the pixel scene, which is dark in both themes: stage tokens only (--ui-bg-stage-3d,
// --ui-stage-ink-2), never the page's panel colours (DESIGN.md: the 3D stage and its secondary ink never change with the theme).

/** One floating group of stage controls: a dark translucent toolbar, readable in both themes. */
export const stageBar =
    'pointer-events-auto flex items-center gap-0.5 rounded-toolbar border border-stage-ink-2/20 bg-stage-3d/90 p-0.5 text-stage-ink-2 shadow-e2';
const stageButton =
    'text-stage-ink-2 hover:bg-stage-ink-2/15 hover:text-stage-ink-2 aria-pressed:bg-stage-ink-2/20 aria-pressed:text-stage-ink-2 data-disabled:text-stage-ink-2/35';

export interface ZoomState {
    index: number;
    count: number;
}

/**
 * Top left of the scene: zoom out, zoom in (greyed at either end), the whole map and follow-me. No zoom readout. On a phone the
 * group is three 44px buttons and "whole map" and "follow" sit in the ⋯ menu.
 */
export function ZoomTools({
    zoom,
    follow,
    canFollow,
    preparing,
    reduced,
    phone,
    onZoom,
    onFit,
    onFollow
}: {
    zoom: ZoomState | null;
    follow: boolean;
    canFollow: boolean;
    preparing: boolean;
    reduced: boolean;
    phone: boolean;
    onZoom: (step: number) => void;
    onFit: () => void;
    onFollow: () => void;
}) {
    const spinner = preparing && (
        <span role="status" aria-label={lt('hud.preparing')} className="grid size-control-sm place-items-center">
            <LoaderCircle className={cn('size-3.5', !reduced && 'animate-spin')} />
        </span>
    );
    const out = (
        <IconButton
            label={lt('hud.zoomOut')}
            shortcut=" −"
            icon={<Minus />}
            size={phone ? 'icon' : 'icon-sm'}
            className={cn(stageButton, phone && 'size-touch')}
            disabled={!zoom || zoom.index === 0}
            onClick={() => onZoom(-1)}
        />
    );
    const into = (
        <IconButton
            label={lt('hud.zoomIn')}
            shortcut=" +"
            icon={<Plus />}
            size={phone ? 'icon' : 'icon-sm'}
            className={cn(stageButton, phone && 'size-touch')}
            disabled={!zoom || zoom.index >= zoom.count - 1}
            onClick={() => onZoom(1)}
        />
    );
    if (phone)
        return (
            <div className={stageBar}>
                {out}
                {into}
                <DropdownMenu>
                    <DropdownMenuTrigger render={<IconButton label={lt('hud.more')} icon={<Ellipsis />} className={cn(stageButton, 'size-touch')} />} />
                    <DropdownMenuContent align="start" className="min-w-44">
                        <DropdownMenuItem onClick={onFit}>
                            <Maximize />
                            {lt('hud.fit')}
                        </DropdownMenuItem>
                        <DropdownMenuItem disabled={!canFollow} onClick={onFollow}>
                            <Crosshair />
                            {follow ? lt('hud.following') : lt('hud.recentre')}
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
                {spinner}
            </div>
        );
    return (
        <div className={stageBar}>
            {out}
            {into}
            {spinner}
            <span aria-hidden className="mx-0.5 h-4 w-px bg-stage-ink-2/20" />
            <IconButton label={lt('hud.fit')} shortcut=" Home" icon={<Maximize />} size="icon-sm" className={stageButton} onClick={onFit} />
            <IconButton
                label={follow ? lt('hud.following') : lt('hud.recentre')}
                shortcut=" F"
                icon={<Crosshair />}
                size="icon-sm"
                aria-pressed={follow}
                className={stageButton}
                disabled={!canFollow}
                onClick={onFollow}
            />
        </div>
    );
}

/** Top right: the drop zone's scan, only while someone stands in the circle or it has started; a press walks there. */
export function ScanReadout({scan, onGo}: {scan: LoungeScanState | null; onGo: (() => void) | null}) {
    if (!scan || scan.resetAt !== null || (!scan.participantIds.length && scan.progress <= 0)) return null;
    const percent = Math.round(scan.progress * 100);
    return (
        <div className={stageBar}>
            <Button
                variant="ghost"
                size="sm"
                className={cn(stageButton, 'gap-2')}
                disabled={!onGo}
                onClick={() => onGo?.()}
                aria-label={lt('scan.goLabel', {percent})}
            >
                <Lamp tone="warn" />
                {lt('scan.readout')}
                <span className="font-mono">{percent}%</span>
            </Button>
        </div>
    );
}

/** The six keys, in one row under the scene; low-use keys drop out first when the row gets narrow. Hidden on touch screens. */
export function KeyHints() {
    const rows: {keys: ReactNode; text: string; drop?: string}[] = [
        {keys: 'WASD', text: lt('keys.walk')},
        {keys: 'Shift', text: lt('keys.run'), drop: '@max-[36rem]:hidden'},
        {keys: lt('keys.left'), text: lt('keys.click')},
        {keys: lt('keys.right'), text: lt('keys.menu')},
        {keys: 'E', text: lt('keys.use')},
        {keys: 'F', text: lt('keys.follow'), drop: '@max-[44rem]:hidden'}
    ];
    return (
        <div className="@container shrink-0 select-none pointer-coarse:hidden">
            <ul
                aria-label={lt('keys.label')}
                className="m-0 flex h-(--ui-statusbar-h) list-none items-center gap-4 overflow-hidden border-t border-stage-ink-2/15 bg-stage-3d px-3 text-ui-sm whitespace-nowrap text-stage-ink-2"
            >
                {rows.map(row => (
                    <li key={row.text} className={cn('flex shrink-0 items-center gap-1.5', row.drop)}>
                        <Kbd className="border-stage-ink-2/35 bg-transparent text-stage-ink-2">{row.keys}</Kbd>
                        {row.text}
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** A person's figure as the bubbles see it: their participant id and the scene's actor id. */
interface Bubble {
    key: string;
    actorId: string;
    node: ReactNode;
}
const PAD = 8;

/**
 * What hangs over people's heads: an invitation over the one who sent it ("High five? 12 · Yes / No"), the reader's own waiting
 * invitation over their own head ("Waiting for Ann 12 ✕"), and what the reader carries. Each follows its person every frame; a
 * person off screen gets the bubble pinned to the scene's edge with an arrow pointing their way.
 */
export function PersonBubbles({
    scene,
    pairs,
    selfParticipant,
    actorOf,
    nameOf,
    carried,
    serverNow,
    card,
    onAccept,
    onReject,
    onCancel
}: {
    scene: () => LoungeScene | null;
    pairs: readonly LoungePairState[];
    selfParticipant: string | null;
    /** Phones: the picked person's small card, over their head. */
    card: {actorId: string; node: ReactNode; onClose: () => void} | null;
    /** The scene actor of a participant, or null when it is not drawn. */
    actorOf: (participantId: string) => string | null;
    nameOf: (participantId: string) => string;
    carried: LoungeResourceKind | null;
    serverNow: () => number;
    onAccept: (pair: LoungePairState) => void;
    onReject: (pair: LoungePairState) => void;
    onCancel: (pair: LoungePairState) => void;
}) {
    // The countdowns tick once a second, and only while an invitation is pending.
    useNow(
        1000,
        pairs.some(pair => pair.status === 'pending')
    );
    if (!selfParticipant) return null;
    const now = serverNow(),
        left = (pair: LoungePairState) => Math.max(0, Math.ceil((pair.expiresAt - now) / 1000));
    const bubbles: Bubble[] = [];
    for (const pair of pairs) {
        if (pair.status !== 'pending' || now >= pair.expiresAt) continue;
        if (pair.targetId === selfParticipant) {
            const actorId = actorOf(pair.proposerId);
            if (!actorId) continue;
            bubbles.push({
                key: pair.id,
                actorId,
                node: (
                    <>
                        <span className="text-ui-sm font-medium text-fg-1">{lt('pair.ask.' + pair.actionId)}</span>
                        <span className="font-mono text-ui-sm text-fg-3 tabular-nums">{left(pair)}</span>
                        <Button size="xs" variant="ghost" className="pointer-coarse:min-h-touch" onClick={() => onReject(pair)}>
                            {lt('pair.reject')}
                        </Button>
                        <Button size="xs" className="pointer-coarse:min-h-touch" onClick={() => onAccept(pair)}>
                            {lt('pair.accept')}
                        </Button>
                    </>
                )
            });
        } else if (pair.proposerId === selfParticipant) {
            bubbles.push({
                key: pair.id,
                actorId: SELF_ID,
                node: (
                    <>
                        <span className="text-ui-sm text-fg-2">{lt('pair.waitingFor', {name: nameOf(pair.targetId)})}</span>
                        <span className="font-mono text-ui-sm text-fg-3 tabular-nums">{left(pair)}</span>
                        <IconButton
                            label={lt('pair.cancel')}
                            icon={<X />}
                            size="icon-xs"
                            className="pointer-coarse:size-touch"
                            onClick={() => onCancel(pair)}
                        />
                    </>
                )
            });
        }
    }
    const waiting = bubbles.some(bubble => bubble.actorId === SELF_ID);
    const Carried = carried === 'food' ? Sandwich : CupSoda;
    if (!bubbles.length && !card && !(carried && !waiting)) return null;
    return (
        <BubbleLayer scene={scene}>
            {bubbles.map(bubble => (
                <div
                    key={bubble.key}
                    data-anchor={bubble.actorId}
                    style={{visibility: 'hidden'}}
                    className="pointer-events-auto absolute top-0 left-0 flex items-center gap-2 rounded-overlay border border-line-strong bg-popover py-1 pr-1 pl-2.5 shadow-e3"
                >
                    <span data-arrow="" hidden className="absolute -top-3 left-1/2 -ml-1.5 text-accent">
                        <ArrowUp className="size-3" />
                    </span>
                    {bubble.node}
                </div>
            ))}
            {card && (
                <div
                    key={'card:' + card.actorId}
                    data-anchor={card.actorId}
                    style={{visibility: 'hidden'}}
                    role="dialog"
                    aria-label={lt('menu.info')}
                    className="pointer-events-auto absolute top-0 left-0 rounded-overlay border border-line-strong bg-popover p-3 pr-10 shadow-e3"
                >
                    <span data-arrow="" hidden className="absolute -top-3 left-1/2 -ml-1.5 text-accent">
                        <ArrowUp className="size-3" />
                    </span>
                    <IconButton label={lt('close')} icon={<X />} size="icon-sm" className="absolute top-1 right-1" onClick={card.onClose} />
                    {card.node}
                </div>
            )}
            {carried && !waiting && (
                <div
                    data-anchor={SELF_ID}
                    style={{visibility: 'hidden'}}
                    aria-label={lt('hud.carry.' + carried)}
                    className="absolute top-0 left-0 grid size-6 place-items-center rounded-overlay border border-stage-ink-2/30 bg-stage-3d/90 text-stage-ink-2"
                >
                    <Carried className="size-3.5" />
                </div>
            )}
        </BubbleLayer>
    );
}

/** The layer the bubbles sit in; it follows each person every frame, and exists only while there is something to place. */
function BubbleLayer({scene, children}: {scene: () => LoungeScene | null; children: ReactNode}) {
    const layer = useRef<HTMLDivElement | null>(null);
    useEffect(() => {
        let frame = 0;
        const place = () => {
            const root = layer.current,
                current = scene();
            if (root && current) {
                const {width, height} = current.size();
                // Read every size first, then write: no layout is forced between the elements.
                const rows = [...root.querySelectorAll<HTMLElement>('[data-anchor]')].map(element => ({
                    element,
                    anchor: current.personAnchor(element.dataset.anchor!),
                    w: element.offsetWidth,
                    h: element.offsetHeight
                }));
                for (const {element, anchor, w, h} of rows) {
                    if (!anchor) {
                        element.style.visibility = 'hidden';
                        continue;
                    }
                    const x = Math.max(PAD, Math.min(width - w - PAD, anchor.x - w / 2)),
                        y = Math.max(PAD, Math.min(height - h - PAD, anchor.y - h - 6));
                    element.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`;
                    element.style.visibility = 'visible';
                    const arrow = element.querySelector<HTMLElement>('[data-arrow]');
                    if (arrow) {
                        arrow.hidden = anchor.inside;
                        if (!anchor.inside) arrow.style.transform = `rotate(${Math.atan2(anchor.y - (y + h / 2), anchor.x - (x + w / 2)) + Math.PI / 2}rad)`;
                    }
                }
            }
            frame = requestAnimationFrame(place);
        };
        frame = requestAnimationFrame(place);
        return () => cancelAnimationFrame(frame);
    }, [scene]);
    return (
        <div ref={layer} className="pointer-events-none absolute inset-0 overflow-hidden" role="status">
            {children}
        </div>
    );
}
