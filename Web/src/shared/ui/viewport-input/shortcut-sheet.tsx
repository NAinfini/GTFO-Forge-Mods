// The `?` operation sheet. Rows come from `useViewportInput().shortcuts`; every word comes from the caller.

import * as React from 'react';
import {cn} from '../../lib/utils.ts';
import {Kbd, KbdGroup} from '../kbd.tsx';
import {isGestureToken, type Chord, type GestureToken, type ShortcutGroup, type ShortcutSection} from './shortcuts.ts';

export interface ShortcutLabels {
    groups: Record<ShortcutGroup, string>;
    /** One label per row id (see SHORTCUT_ROW_IDS). */
    rows: Record<string, string>;
    /** Words for pointer, wheel and touch gestures (keys are shown as keycaps). */
    tokens: Record<GestureToken, string>;
    /** Separator between alternative chords, e.g. “或”. */
    or: string;
}

function ChordView({chord, tokens}: {chord: Chord; tokens: Record<GestureToken, string>}) {
    return (
        <KbdGroup data-slot="shortcut-chord">
            {chord.map((token, index) => (
                <React.Fragment key={token}>
                    {index > 0 && (
                        <span aria-hidden="true" className="text-fg-4">
                            +
                        </span>
                    )}
                    {isGestureToken(token) ? (
                        <span data-gesture={token} className="text-ui-sm text-fg-2">
                            {tokens[token]}
                        </span>
                    ) : (
                        <Kbd>{token}</Kbd>
                    )}
                </React.Fragment>
            ))}
        </KbdGroup>
    );
}

/** The sheet body, usable inline (settings, help pages, dialogs). */
export function ShortcutTable({sections, labels, className}: {sections: ShortcutSection[]; labels: ShortcutLabels; className?: string}) {
    return (
        <div data-slot="shortcut-table" className={cn('grid gap-5 sm:grid-cols-2', className)}>
            {sections.map(section => (
                <section key={section.group} data-shortcut-group={section.group} className="min-w-0">
                    <h3 className="mb-1.5 text-label uppercase tracking-wide text-fg-3">{labels.groups[section.group]}</h3>
                    <dl className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-4">
                        {section.rows.map(row => (
                            <div
                                key={row.id}
                                data-shortcut={row.id}
                                className="col-span-2 grid grid-cols-subgrid items-center border-b border-line py-1.5 last:border-b-0"
                            >
                                <dt className="text-ui text-fg-2">{labels.rows[row.id]}</dt>
                                <dd className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1">
                                    {row.chords.map((chord, index) => (
                                        <React.Fragment key={chord.join('+')}>
                                            {index > 0 && <span className="text-ui-sm text-fg-4">{labels.or}</span>}
                                            <ChordView chord={chord} tokens={labels.tokens} />
                                        </React.Fragment>
                                    ))}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </section>
            ))}
        </div>
    );
}
