import * as React from 'react';
import {CircleAlert, CircleCheck, Info, TriangleAlert, type LucideIcon} from 'lucide-react';
import {cn} from '../lib/utils.ts';

type InlineNoticeTone = 'info' | 'ok' | 'warn' | 'danger';

// Failure that belongs to the place it happened — "WebGL unavailable", "thumbnails failed to load",
// "sign-in service is unavailable" — is explained where the reader is looking instead of in a popup
// (FORGE-FRAMEWORK §3.6). Danger is an alert; the rest are polite status messages. The tone-coloured corner mark at the
// top left is the same signal as the status page's empty bay and the toast's corners; a failure that takes over a whole
// area is a StatusPage.
const toneStyles = {
    info: {role: 'status', icon: Info, surface: 'border-info/30 bg-info/12 before:border-info', ink: 'text-info-ink'},
    ok: {role: 'status', icon: CircleCheck, surface: 'border-ok/30 bg-ok/12 before:border-ok', ink: 'text-ok-ink'},
    warn: {role: 'status', icon: TriangleAlert, surface: 'border-warn/35 bg-warn-soft before:border-warn', ink: 'text-warn'},
    danger: {role: 'alert', icon: CircleAlert, surface: 'border-danger/40 bg-danger/12 before:border-danger', ink: 'text-danger-ink'}
} as const satisfies Record<InlineNoticeTone, {role: 'status' | 'alert'; icon: LucideIcon; surface: string; ink: string}>;

type InlineNoticeProps = {
    tone: InlineNoticeTone;
    title: React.ReactNode;
    description?: React.ReactNode;
    /** One optional way out, e.g. a "再试一次" button. */
    action?: React.ReactNode;
    className?: string;
};

function InlineNotice({tone, title, description, action, className}: InlineNoticeProps) {
    const {role, icon: Icon, surface, ink} = toneStyles[tone];
    return (
        <div
            data-slot="inline-notice"
            data-tone={tone}
            role={role}
            className={cn(
                'relative flex items-start gap-2.5 rounded-control border px-3 py-2 before:absolute before:-top-px before:-left-px before:size-2 before:border-t-2 before:border-l-2',
                surface,
                className
            )}
        >
            <Icon className={cn('mt-0.5 size-4 shrink-0', ink)} />
            <div data-slot="inline-notice-content" className="min-w-0 flex-1">
                <p data-slot="inline-notice-title" className="text-ui font-medium text-fg-1">
                    {title}
                </p>
                {description && (
                    <div data-slot="inline-notice-description" className="mt-0.5 text-ui-sm text-fg-2">
                        {description}
                    </div>
                )}
            </div>
            {action && (
                <div data-slot="inline-notice-action" className="shrink-0 self-center">
                    {action}
                </div>
            )}
        </div>
    );
}

export {InlineNotice};
