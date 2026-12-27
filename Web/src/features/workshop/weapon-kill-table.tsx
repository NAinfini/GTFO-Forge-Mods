/** 击杀发数表：当前结果旁显示原版发数，改过的格子保留琥珀标记。 */
import {getLanguage, localized, t} from '../../shared/i18n/i18n.ts';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '../../shared/ui/table.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {formatValue} from '../glance/glance-values.ts';
import type {KillCell, KillTable} from './weapon-glance.ts';

function reasonText(cell: KillCell) {
    if (!cell.reason) return '';
    return cell.reason === 'noWeakspot' ? t('glance.kills.noWeakspot') : t('workshop.calculator.' + cell.reason);
}

function Cell({cell, vanilla, testId}: {cell: KillCell; vanilla: KillCell; testId: string}) {
    const changed = cell.shots !== vanilla.shots;
    if (cell.shots === null) {
        const reason = reasonText(cell);
        return (
            <TableCell data-kill={testId} className="whitespace-nowrap text-right text-fg-3">
                <span className="inline-flex items-center gap-1">—{reason ? <FieldHelp label={reason} text={reason} /> : null}</span>
            </TableCell>
        );
    }
    return (
        <TableCell data-kill={testId} data-modified={changed ? 'true' : undefined} className="whitespace-nowrap text-right tabular-nums">
            <span className="inline-flex items-center gap-1.5">
                {changed && <span aria-hidden="true" className="size-1.5 rounded-full bg-accent" />}
                <span className="text-fg-1">{formatValue(cell.shots, 1)}</span>
                {changed && vanilla.shots !== null && (
                    <span className="text-ui-sm text-fg-3" aria-label={t('glance.vanillaValue', {value: formatValue(vanilla.shots, 1)})}>
                        {formatValue(vanilla.shots, 1)}
                    </span>
                )}
            </span>
        </TableCell>
    );
}

export function WeaponKillTable({table}: {table: KillTable}) {
    const {columns, rows} = table;
    const language = getLanguage();
    if (!rows.length) return <p className="rounded-control border border-line bg-panel p-3 text-ui-sm text-fg-3">{t('glance.kills.unsupported')}</p>;
    return (
        <Table
            id="weapon-kill-table"
            className="min-w-[34rem] bg-panel"
            containerProps={{className: 'rounded-control border border-line bg-panel overscroll-x-contain'}}
        >
            <TableHeader>
                <TableRow>
                    <TableHead className="sticky left-0 z-20 min-w-48 bg-panel font-medium">{t('glance.kills.enemy')}</TableHead>
                    <TableHead className="w-24 whitespace-nowrap text-right font-medium">{t('glance.kills.hp')}</TableHead>
                    {columns.map(column => (
                        <TableHead key={column} className="min-w-32 whitespace-nowrap text-right font-medium">
                            {column === 'stealthCharged' ? (
                                <span className="inline-flex items-center gap-1">
                                    {t('workshop.kills.stealthCharged')}
                                    <FieldHelp text={t('workshop.kills.stealthChargedHelp')} />
                                </span>
                            ) : (
                                t('glance.kills.' + column)
                            )}
                        </TableHead>
                    ))}
                </TableRow>
            </TableHeader>
            <TableBody>
                {rows.map(row => (
                    <TableRow key={row.enemyId} data-enemy={row.enemyId}>
                        <TableCell className="sticky left-0 z-10 whitespace-nowrap bg-panel font-medium text-fg-2">{localized(row.name, language)}</TableCell>
                        <TableCell className="whitespace-nowrap text-right tabular-nums text-fg-3">{formatValue(row.hp, 0)}</TableCell>
                        {columns.map(column => {
                            const pair = row.cells[column];
                            return pair ? <Cell key={column} cell={pair.current} vanilla={pair.vanilla} testId={column} /> : <TableCell key={column} />;
                        })}
                    </TableRow>
                ))}
            </TableBody>
        </Table>
    );
}
