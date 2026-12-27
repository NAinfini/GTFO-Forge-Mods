import type {ReactNode} from 'react';
import {CircleAlert, TriangleAlert} from 'lucide-react';
import {lt} from './use-lounge.ts';

/** Persistent failures stay in a plain problem list, with their recovery action. */
export function LoungeIssues({messages, warning = false, action}: {messages: readonly string[]; warning?: boolean; action?: ReactNode}) {
    const Icon = warning ? TriangleAlert : CircleAlert;
    return (
        <div role={warning ? 'status' : 'alert'} className="grid min-w-0 gap-2">
            <ul aria-label={lt('issues.title')} className="m-0 grid min-w-0 list-none gap-1 p-0">
                {[...new Set(messages)].map(message => (
                    <li key={message} className="flex min-w-0 items-start gap-2 text-ui-sm [overflow-wrap:anywhere]">
                        <Icon aria-hidden="true" className={'mt-0.5 size-4 shrink-0 ' + (warning ? 'text-warn' : 'text-danger-ink')} />
                        <span className="min-w-0 text-fg-1">{message}</span>
                    </li>
                ))}
            </ul>
            {action && <div className="justify-self-start">{action}</div>}
        </div>
    );
}
