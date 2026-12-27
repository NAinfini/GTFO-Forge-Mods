import {useId, useState, type ReactNode} from 'react';
import {Info} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {Tooltip, TooltipTrigger, TooltipContent} from '../../shared/ui/tooltip.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';

/** ⓘ with rich content (a sentence with a link or a value). A plain sentence uses the kit's FieldHelp through `help`. */
export function MapInfo({title, children}: {title: string; children: ReactNode}) {
    const [open, setOpen] = useState(false),
        id = useId();
    return (
        <Tooltip open={open} onOpenChange={setOpen}>
            <TooltipTrigger
                closeOnClick={false}
                onClick={() => setOpen(value => !value)}
                render={
                    <button
                        type="button"
                        className="map-info"
                        data-tooltip-local=""
                        aria-label={t('mapShell.about', {title})}
                        aria-describedby={open ? id : undefined}
                    />
                }
            >
                <Info aria-hidden="true" />
            </TooltipTrigger>
            <TooltipContent id={id} role="tooltip" title={title} side="right" className="max-w-80 whitespace-normal">
                {children}
            </TooltipContent>
        </Tooltip>
    );
}

/** A sub-heading inside a group: the kit's section title style, with an optional ⓘ. */
export function MapFieldHeading({title, help}: {title: string; help?: ReactNode}) {
    return (
        <div className="flex min-h-[26px] min-w-0 items-center gap-1.5 text-ui-sm font-semibold text-fg-2">
            <h3 className="m-0 min-w-0 truncate text-inherit">{title}</h3>
            {help ? <MapInfo title={title}>{help}</MapInfo> : null}
        </div>
    );
}

/** One group of a map panel: the kit's PanelSection (title, count, ⓘ, icon-only actions; no divider, no
 *  accordion). The icon names the group's category. */
export function MapPanelSection({
    title,
    icon,
    help,
    count,
    actions,
    variant,
    children,
    ...attrs
}: {
    title: string;
    icon?: ReactNode;
    help?: string;
    count?: number;
    actions?: ReactNode;
    variant?: 'plain' | 'card';
    id?: string;
    children?: ReactNode;
} & Record<`data-${string}`, string | undefined>) {
    return (
        <PanelSection
            title={
                icon != null ? (
                    <span className="inline-flex min-w-0 items-center gap-1.5">
                        <span aria-hidden="true" className="inline-flex shrink-0 text-fg-3 [&_svg:not([class*='size-'])]:size-3.5">
                            {icon}
                        </span>
                        <span className="min-w-0 truncate">{title}</span>
                    </span>
                ) : (
                    title
                )
            }
            count={count}
            help={help || undefined}
            actions={actions}
            variant={variant}
            {...attrs}
        >
            {children}
        </PanelSection>
    );
}
