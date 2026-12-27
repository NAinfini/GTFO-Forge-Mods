import * as React from 'react';
import {PreviewCard} from '@base-ui/react/preview-card';
import {cn} from '../lib/utils.ts';

// A larger look at what the pointer is resting on (FORGE-FRAMEWORK §3.6): the model thumbnail in the
// resource browser, the full text of a truncated name, the stats behind a weapon row. It opens on
// hover and on keyboard focus and it is not a tooltip: the card may hold an image, several lines or a
// link, and the reader can move the pointer into it.

type HoverCardProps = PreviewCard.Root.Props;

function HoverCard({...props}: HoverCardProps) {
    return <PreviewCard.Root {...props} />;
}

/**
 * Whatever the card previews. Pass `render` to make an existing element the trigger. The two delays
 * live here rather than on the root because Base UI times the hover per trigger.
 */
function HoverCardTrigger({delay = 500, closeDelay = 200, ...props}: PreviewCard.Trigger.Props) {
    return <PreviewCard.Trigger data-slot="hover-card-trigger" delay={delay} closeDelay={closeDelay} {...props} />;
}

type HoverCardContentProps = PreviewCard.Popup.Props & Pick<PreviewCard.Positioner.Props, 'align' | 'alignOffset' | 'anchor' | 'side' | 'sideOffset'>;

function HoverCardContent({className, align = 'center', alignOffset = 0, anchor, side = 'top', sideOffset = 8, ...props}: HoverCardContentProps) {
    return (
        <PreviewCard.Portal>
            <PreviewCard.Positioner
                align={align}
                alignOffset={alignOffset}
                anchor={anchor}
                side={side}
                sideOffset={sideOffset}
                className="isolate z-(--ui-z-popup) outline-none"
            >
                <PreviewCard.Popup
                    data-slot="hover-card-content"
                    className={cn(
                        'w-64 origin-(--transform-origin) overflow-hidden rounded-toolbar border border-line bg-popover p-2 text-ui text-fg-1 shadow-e2 outline-none duration-(--ui-dur-popover) ease-standard data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95',
                        className
                    )}
                    {...props}
                />
            </PreviewCard.Positioner>
        </PreviewCard.Portal>
    );
}

type HoverCardPreviewProps = {
    /** The enlarged image; its own alt text belongs to the caller. */
    media?: React.ReactNode;
    mediaClassName?: string;
    title: React.ReactNode;
    /** Second line: the original name, the id, the size. */
    secondary?: React.ReactNode;
    children?: React.ReactNode;
    className?: string;
};

/** The usual shape: a picture, a name and a line of detail. */
function HoverCardPreview({media, mediaClassName, title, secondary, children, className}: HoverCardPreviewProps) {
    return (
        <div data-slot="hover-card-preview" className={cn('grid min-w-0 gap-1.5', className)}>
            {media != null && (
                <div
                    data-slot="hover-card-media"
                    className={cn(
                        'flex items-center justify-center overflow-hidden rounded-control bg-stage [&_img]:max-h-48 [&_img]:w-full [&_img]:object-contain',
                        mediaClassName
                    )}
                >
                    {media}
                </div>
            )}
            <div data-slot="hover-card-title" className="min-w-0 truncate font-medium text-fg-1">
                {title}
            </div>
            {secondary != null && (
                <div data-slot="hover-card-secondary" className="min-w-0 truncate text-ui-sm text-fg-3">
                    {secondary}
                </div>
            )}
            {children}
        </div>
    );
}

type ImageHoverCardProps = {
    children: React.ReactElement<{id?: string}>;
    src: string;
    title: React.ReactNode;
    secondary?: React.ReactNode;
    ratio?: 'wide' | 'room' | 'square';
    fit?: 'contain' | 'cover';
    /** Where the card opens; a list row passes itself as the anchor so the card sits beside the list instead of over it. */
    side?: HoverCardContentProps['side'];
    anchor?: HoverCardContentProps['anchor'];
};

/** The shared passive image magnifier. Its trigger is the caller's thumbnail, never a whole text row. */
function ImageHoverCard({children, src, title, secondary, ratio = 'wide', fit = 'contain', side, anchor}: ImageHoverCardProps) {
    const shape = {wide: 'aspect-[16/10]', room: 'aspect-[4/3]', square: 'aspect-square'}[ratio];
    const fallbackId = React.useId(),
        triggerId = children.props.id ?? fallbackId;
    const [open, setOpen] = React.useState(false);
    const touchTimer = React.useRef(0),
        touchOpen = React.useRef(false),
        suppressFocusUntil = React.useRef(0);
    const clearTouch = () => {
        if (touchTimer.current) {
            window.clearTimeout(touchTimer.current);
            touchTimer.current = 0;
        }
    };
    React.useEffect(() => clearTouch, []);
    const endTouch = (event: React.PointerEvent<HTMLElement>) => {
        if (event.pointerType !== 'touch') return;
        clearTouch();
        if (touchOpen.current) {
            touchOpen.current = false;
            setOpen(false);
        }
    };
    return (
        <HoverCard
            open={open}
            triggerId={triggerId}
            onOpenChange={next => {
                if (next && !touchOpen.current && performance.now() < suppressFocusUntil.current) return;
                setOpen(next);
            }}
        >
            <HoverCardTrigger
                id={triggerId}
                delay={120}
                closeDelay={0}
                render={children}
                onPointerDown={event => {
                    if (event.pointerType !== 'touch') return;
                    clearTouch();
                    suppressFocusUntil.current = performance.now() + 600;
                    touchTimer.current = window.setTimeout(() => {
                        touchTimer.current = 0;
                        touchOpen.current = true;
                        setOpen(true);
                    }, 400);
                }}
                onPointerMove={endTouch}
                onPointerUp={endTouch}
                onPointerCancel={endTouch}
            />
            <HoverCardContent className="pointer-events-none w-80" side={side} anchor={anchor}>
                <HoverCardPreview
                    title={title}
                    secondary={secondary}
                    mediaClassName={cn(shape, '[&_img]:size-full [&_img]:max-h-none', fit === 'cover' ? '[&_img]:object-cover' : '[&_img]:object-contain')}
                    media={<img src={src} alt="" width={320} height={ratio === 'square' ? 320 : ratio === 'room' ? 240 : 200} decoding="async" />}
                />
            </HoverCardContent>
        </HoverCard>
    );
}

export {HoverCard, HoverCardTrigger, HoverCardContent, HoverCardPreview, ImageHoverCard};
