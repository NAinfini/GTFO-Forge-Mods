import {t} from '../../shared/i18n/i18n.ts';

/** 导出确认里「检查」之前的一步：一张改动表。 */
export function ChangeSummary({rows, empty}: {rows: readonly {id: string; label: string; value: string; original: string}[]; empty?: string}) {
    if (!rows.length) return <p className="m-0 text-ui-sm text-fg-3">{empty ?? t('common.changes.none')}</p>;
    return (
        <table className="w-full border-collapse text-ui-sm" data-export-changes={rows.length}>
            <thead>
                <tr className="border-b border-line text-left text-fg-3">
                    <th scope="col" className="py-1 pr-2 font-normal">
                        {t('workshop.export.changeField')}
                    </th>
                    <th scope="col" className="py-1 pr-2 font-normal">
                        {t('workshop.export.changeNow')}
                    </th>
                    <th scope="col" className="py-1 font-normal">
                        {t('workshop.export.changeVanilla')}
                    </th>
                </tr>
            </thead>
            <tbody>
                {rows.map(row => (
                    <tr key={row.id} className="border-b border-line-soft last:border-b-0">
                        <th scope="row" className="py-1 pr-2 text-left font-normal text-fg-2">
                            {row.label}
                        </th>
                        <td className="py-1 pr-2 text-fg-1 [overflow-wrap:anywhere]">{row.value}</td>
                        <td className="py-1 text-fg-3 [overflow-wrap:anywhere]">{row.original}</td>
                    </tr>
                ))}
            </tbody>
        </table>
    );
}
