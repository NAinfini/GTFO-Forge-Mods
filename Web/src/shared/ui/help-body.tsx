import * as React from 'react';
import {t} from '../i18n/i18n.ts';
import {toHex} from '../../forge/lib/color-value.ts';
import {ColorSwatch} from './color-field.tsx';

// What goes inside a field's ⓘ when one sentence is not enough. The tooltip surface (size, scrolling,
// placement) belongs to the shared tooltip; this only lays out its content:
//   - `lead`: the one sentence a reader needs first — what the field does, or what it looks like untouched;
//   - `tables`: small value tables; the column heads say what the rows are split by (时机, 状态, 部位), the caption which field(s) a table is for;
//   - `details`: everything else, folded under 「详情」 so the first look stays short.

export interface HelpTable {
    /** Which field(s) the table is for; left out when the ⓘ is about one thing. */
    caption?: string;
    /** Column names: what the rows are split by, and what the values are (「时机 / 原版值」). */
    head?: readonly [string, string];
    rows: readonly {label: string; value: React.ReactNode}[];
}

export interface HelpBodyProps {
    lead?: readonly string[];
    tables?: readonly HelpTable[];
    details?: readonly string[];
}

/** Lead lines over at most a few small tables; details fold away. Returns undefined when there is nothing to say. */
export function helpBody({lead = [], tables = [], details = []}: HelpBodyProps): React.ReactNode | undefined {
    const leadLines = unique(lead),
        detailLines = unique(details).filter(line => !leadLines.includes(line)),
        shown = tables.filter(table => table.rows.length);
    if (!leadLines.length && !shown.length && !detailLines.length) return undefined;
    // A short explanation stays the plain text it always was.
    if (!shown.length && !detailLines.length) return leadLines.join(' ');
    return (
        <div data-slot="help-body" className="grid min-w-0 gap-2 whitespace-normal">
            {leadLines.map(line => (
                <p key={line} className="m-0">
                    {line}
                </p>
            ))}
            {shown.map((table, index) => (
                <HelpValueTable key={index} table={table} />
            ))}
            {detailLines.length > 0 &&
                (shown.length || leadLines.length ? (
                    <details data-slot="help-details" className="min-w-0 text-fg-3">
                        <summary className="cursor-pointer select-none text-label text-fg-3 hover:text-fg-1">{t('common.help.details')}</summary>
                        <div className="mt-1 grid gap-1">
                            {detailLines.map(line => (
                                <p key={line} className="m-0">
                                    {line}
                                </p>
                            ))}
                        </div>
                    </details>
                ) : (
                    detailLines.map(line => (
                        <p key={line} className="m-0">
                            {line}
                        </p>
                    ))
                ))}
        </div>
    );
}

function HelpValueTable({table}: {table: HelpTable}) {
    return (
        <table data-slot="help-table" className="w-full min-w-0 border-collapse text-ui-sm">
            {table.caption && <caption className="pb-1 text-left text-label font-medium text-fg-1">{table.caption}</caption>}
            {table.head && (
                <thead>
                    <tr>
                        <th scope="col" className="pb-1 pr-3 text-left font-normal text-label text-fg-4">
                            {table.head[0]}
                        </th>
                        <th scope="col" className="pb-1 text-right font-normal text-label text-fg-4">
                            {table.head[1]}
                        </th>
                    </tr>
                </thead>
            )}
            <tbody>
                {table.rows.map((row, index) => (
                    <tr key={index} className="border-t border-line first:border-t-0">
                        <th scope="row" className="py-1 pr-3 text-left align-top font-normal text-fg-3">
                            {row.label}
                        </th>
                        <td className="py-1 text-right align-top tabular-nums text-fg-1">{row.value}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}

/** A colour reading as a chip and its hex, instead of "1 / 0.1 / 0.1 / 1". */
export function HelpColor({value}: {value: readonly number[]}) {
    return (
        <span className="inline-flex items-center gap-1.5 font-mono">
            <ColorSwatch value={value.slice(0, 3)} className="size-3.5" />
            {toHex(value.slice(0, 3))}
        </span>
    );
}

const unique = (lines: readonly string[]) => [...new Set(lines.map(line => line.trim()).filter(Boolean))];
