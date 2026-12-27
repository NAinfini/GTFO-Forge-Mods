import {vanillaReading, vanillaReadingHead, vanillaValueText, type VanillaFieldValue, type VanillaValue} from '../../forge/vanilla-values.ts';
import type {HelpBodyProps} from '../../shared/ui/help-body.tsx';
import {getLanguage, t} from '../../shared/i18n/i18n.ts';

export function equipmentReadingKind(original: VanillaFieldValue | undefined): 'sourceVanilla' | 'sourceState' | 'sourceUnknown' | 'sourceNotApplicable' {
    if (original?.status === 'not-applicable') return 'sourceNotApplicable';
    if (!original || ['needs-ingame', 'no-vanilla', 'native-initialization-failed', 'not-finished-in-game'].includes(original.status)) return 'sourceUnknown';
    if (original.value !== undefined) return 'sourceVanilla';
    if (original.runtimeReadings?.some(row => row.conflict)) return 'sourceUnknown';
    return original.contexts?.length || original.runtimeReadings?.length ? 'sourceState' : 'sourceUnknown';
}

/**
 * 一项装备设置的原版读数，放进该行的 ⓘ：有统一原版值时不多说；按状态不同时是一张「状态 → 原版值」的小表，列名写明按什么分行；
 * 原版值还没取得时说一句。规则的补充说明折进「详情」。
 */
export function equipmentReadingHelp(
    original: VanillaFieldValue | undefined,
    format: (value: VanillaValue) => string = vanillaValueText
): Pick<HelpBodyProps, 'lead' | 'tables' | 'details'> {
    const kind = equipmentReadingKind(original),
        reading = kind === 'sourceVanilla' || kind === 'sourceNotApplicable' ? undefined : vanillaReading(original, format);
    const rows = reading?.rows.map(row => ({label: row.label, value: row.text ?? format(row.value!)})) ?? [];
    return {
        lead: kind === 'sourceUnknown' && !rows.length ? [t('workshop.tool.gameValueUnavailable')] : [],
        tables: reading && rows.length ? [{head: vanillaReadingHead(reading), rows}] : [],
        details: [...(reading?.lead ?? []), ...(reading?.notes ?? [])]
    };
}

/**
 * 一行里几格（下限 / 上限、轻按 / 蓄力）各自的原版读数并成一个 ⓘ：读数一样的格子只列一张表；
 * 只有格子之间不一样时，表名才写是哪几格。
 */
export function equipmentCellsHelp(
    cells: readonly {label: string; help: Pick<HelpBodyProps, 'lead' | 'tables' | 'details'>}[]
): Pick<HelpBodyProps, 'lead' | 'tables' | 'details'> {
    const groups: {key: string; labels: string[]; tables: NonNullable<HelpBodyProps['tables']>}[] = [];
    for (const cell of cells) {
        const tables = cell.help.tables ?? [];
        if (!tables.length) continue;
        const key = JSON.stringify(tables),
            group = groups.find(item => item.key === key);
        if (group) group.labels.push(cell.label);
        else groups.push({key, labels: [cell.label], tables});
    }
    const list = (labels: readonly string[]) => new Intl.ListFormat(getLanguage(), {type: 'conjunction'}).format(labels);
    return {
        lead: cells.flatMap(cell => cell.help.lead ?? []),
        tables: groups.flatMap(({labels, tables}) =>
            tables.map(table => ({
                ...table,
                caption:
                    groups.length === 1 && labels.length === cells.length
                        ? undefined
                        : labels.length > 1
                          ? t('common.vanilla.sameFor', {labels: list(labels)})
                          : labels[0]
            }))
        ),
        details: cells.flatMap(cell => cell.help.details ?? [])
    };
}
