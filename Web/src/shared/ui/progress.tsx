import * as React from 'react';
import {Progress as ProgressPrimitive} from '@base-ui/react/progress';
import {cn} from '../lib/utils.ts';

// How far along something is (FORGE-FRAMEWORK §3.6): exporting a rundown, uploading a model, reading a
// large project back from the device. `value={null}` is the indeterminate bar, for work whose end is
// not known yet; every other value fills the track. The bar reports itself, so no caller has to add a
// live region beside it.

type ProgressProps = Omit<ProgressPrimitive.Root.Props, 'children'> & {
    /** Visible name of the work, e.g. "导出中". Without one, pass `aria-label`. */
    label?: React.ReactNode;
    /** Shows the percentage at the right end of the label row. */
    showValue?: boolean;
};

function Progress({className, label, showValue = false, value, ...props}: ProgressProps) {
    return (
        <ProgressPrimitive.Root data-slot="progress" value={value} className={cn('grid min-w-0 gap-1.5', className)} {...props}>
            {(label != null || showValue) && (
                <div data-slot="progress-header" className="flex min-w-0 items-center justify-between gap-2 text-ui-sm">
                    {label != null && (
                        <ProgressPrimitive.Label data-slot="progress-label" className="min-w-0 truncate text-fg-2">
                            {label}
                        </ProgressPrimitive.Label>
                    )}
                    {showValue && <ProgressPrimitive.Value data-slot="progress-value" className="shrink-0 tabular-nums text-fg-3" />}
                </div>
            )}
            <ProgressPrimitive.Track data-slot="progress-track" className="relative h-1.5 w-full overflow-hidden rounded-full bg-hover">
                {/* An indeterminate bar has no width to animate, so it slides a short piece across the track instead. */}
                <ProgressPrimitive.Indicator
                    data-slot="progress-indicator"
                    className="h-full rounded-full bg-accent transition-[width] duration-(--ui-dur-panel) ease-standard data-indeterminate:w-2/5 data-indeterminate:motion-safe:animate-progress-slide"
                />
            </ProgressPrimitive.Track>
        </ProgressPrimitive.Root>
    );
}

export {Progress};
