import * as React from 'react';
import {cva, type VariantProps} from 'class-variance-authority';
import {cn} from '../lib/utils.ts';

// A short, non-interactive label attached to something else (FORGE-FRAMEWORK §3.6): a count on a tab,
// the kind of a behaviour card, "已发布" on a project row. A badge never does anything — a badge the
// reader can press is a Button or a ToggleGroup item.
// `count` is the one shape used often enough to have its own component; everything else is `variant`.

const badgeVariants = cva(
    'inline-flex w-fit shrink-0 items-center justify-center gap-1 rounded-key border font-medium whitespace-nowrap select-none [&_svg]:pointer-events-none [&_svg]:shrink-0',
    {
        variants: {
            variant: {
                neutral: 'border-line bg-raised text-fg-2',
                accent: 'border-accent-line bg-accent-soft text-accent-soft-ink',
                ok: 'border-ok/30 bg-ok-soft text-ok-ink',
                warn: 'border-warn/35 bg-warn-soft text-warn',
                danger: 'border-danger/40 bg-danger-soft text-danger-ink',
                info: 'border-info/30 bg-info-soft text-info-ink',
                'kind-trigger': 'border-kind-trigger-line bg-transparent text-kind-trigger',
                'kind-selector': 'border-kind-selector-line bg-transparent text-kind-selector',
                'kind-condition': 'border-kind-condition-line bg-transparent text-kind-condition',
                'kind-action': 'border-kind-action-line bg-transparent text-kind-action',
                'kind-flow': 'border-kind-flow-line bg-transparent text-kind-flow',
                'kind-module': 'border-kind-module-line bg-transparent text-kind-module'
            },
            size: {
                sm: "h-4 min-w-4 px-1 text-label [&_svg:not([class*='size-'])]:size-3",
                md: "h-control-xs min-w-control-xs px-1.5 text-ui-sm [&_svg:not([class*='size-'])]:size-3.5"
            }
        },
        defaultVariants: {variant: 'neutral', size: 'sm'}
    }
);

type BadgeProps = React.ComponentProps<'span'> & VariantProps<typeof badgeVariants>;

function Badge({className, variant = 'neutral', size = 'sm', ...props}: BadgeProps) {
    return <span data-slot="badge" data-variant={variant} data-size={size} className={cn(badgeVariants({variant, size}), className)} {...props} />;
}

export {Badge};
