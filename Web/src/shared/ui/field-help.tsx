import React from 'react';
import {Info} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {Tooltip, TooltipContent, TooltipTrigger} from './tooltip.tsx';

/** The "what is this field?" mark beside a label. Hover, focus or a tap opens the explanation;
 *  leaving the help area dismisses it. The visible mark stays icon-sized so it fits a label or a
 *  list row; the pointer target reaches control height around it. */
export function FieldHelp({text, label = t('common.help.about')}: {text: React.ReactNode; label?: string}) {
    // A reused row must not carry an open explanation into another field or panel.
    return <FieldHelpContent key={typeof text === 'string' ? text : undefined} text={text} label={label} />;
}

function FieldHelpContent({text, label}: {text: React.ReactNode; label: string}) {
    const [open, setOpen] = React.useState(false);
    const trigger = React.useRef<HTMLButtonElement>(null);
    const [boundary, setBoundary] = React.useState<HTMLElement>();
    const closeTimer = React.useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
    const stay = () => {
        clearTimeout(closeTimer.current);
    };
    const leave = (event: React.PointerEvent) => {
        // Touch lift is not a departure. Mouse/pen may cross the gap to scroll or select text.
        if (event.pointerType === 'touch') return;
        stay();
        closeTimer.current = setTimeout(() => setOpen(false), 150);
    };
    React.useEffect(() => stay, []);
    const change = (next: boolean) => {
        stay();
        if (next) {
            // Portals otherwise collide only with the viewport and can cover the navigation
            // beside a panel. Keep help within its scrolling content area, while allowing long
            // explanations to scroll inside the popup. Base UI tracks this boundary's geometry.
            let parent = trigger.current?.parentElement;
            while (parent) {
                const style = parent.ownerDocument.defaultView?.getComputedStyle(parent);
                if (style && /^(auto|scroll)$/.test(style.overflowY)) break;
                parent = parent.parentElement;
            }
            // A dialog's own scrolling body can be only a few lines tall; inside a dialog the help
            // may use the whole dialog, which covers everything beside it anyway.
            const dialog = trigger.current?.closest<HTMLElement>('[role="dialog"]');
            setBoundary(dialog ?? parent ?? undefined);
        }
        setOpen(next);
    };
    return (
        <Tooltip open={open} onOpenChange={change}>
            <TooltipTrigger
                ref={trigger}
                type="button"
                className="field-help relative inline-flex size-5 shrink-0 cursor-help items-center justify-center rounded-key text-fg-3 outline-none transition-colors duration-(--ui-dur-fast) ease-standard after:absolute after:-inset-1.5 after:content-[''] hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-1 focus-visible:outline-accent pointer-coarse:after:-inset-3"
                aria-label={label}
                delay={200}
                closeOnClick={false}
                onClick={() => change(true)}
                onPointerEnter={stay}
                onPointerLeave={leave}
                onFocus={stay}
            >
                <Info aria-hidden="true" className="size-3.5" />
            </TooltipTrigger>
            <TooltipContent layout="rich" collisionBoundary={boundary} onPointerEnter={stay} onPointerLeave={leave}>
                {text}
            </TooltipContent>
        </Tooltip>
    );
}
