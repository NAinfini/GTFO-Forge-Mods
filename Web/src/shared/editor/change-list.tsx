// 「改动」：和原版不一样的每一项，各工坊共用一种写法（装备工坊、敌人工坊……）。
// 按组分节，节名旁一键还原这一组；每行是「名字 · 原版（划掉）→ 现在 · 还原」，点名字跳到那个字段。
// 宽的地方（底部栏）名字和数值并排成两列，窄的地方（弹窗、侧栏）数值换到名字下面。
import type {ReactNode} from 'react';
import {RotateCcw} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {IconButton} from '../ui/button.tsx';
import {PanelSection} from '../ui/panel-section.tsx';

export interface ChangeListRow {
    id: string;
    label: string;
    /** 原版（或上次）的值；不给就只显示现在的值，不画箭头。 */
    original?: string;
    value: string;
    /** 颜色类的改动：原版与现在各一个色块。 */
    originalSwatch?: string;
    swatch?: string;
    /** 名字前的小图标（例如攻击种类）。 */
    icon?: ReactNode;
    /** 点名字跳到那个字段；不给时名字只是文字。 */
    onLocate?: () => void;
    locateLabel?: string;
    /** 不给就没有还原按钮。 */
    onRestore?: () => void;
    restoreLabel?: string;
}

export interface ChangeListGroup {
    id: string;
    /** 只有一组时可以不给标题。 */
    title?: ReactNode;
    icon?: ReactNode;
    /** 组名图标的类别色（text-* 类）。 */
    tone?: string;
    rows: readonly ChangeListRow[];
    /** 还原这一组；不给就不显示组按钮。 */
    onRestore?: () => void;
    restoreLabel?: string;
}

export function ChangeList({
    groups,
    disabled = false,
    empty,
    className,
    ...props
}: {groups: readonly ChangeListGroup[]; disabled?: boolean; empty?: string; className?: string} & Record<`data-${string}`, string | number | undefined>) {
    const shown = groups.filter(group => group.rows.length > 0);
    if (!shown.length)
        return (
            <p className="m-0 py-2 text-ui-sm text-fg-3" role="status">
                {empty ?? t('common.changes.none')}
            </p>
        );
    return (
        <div {...props} className={cn('@container grid min-w-0 gap-3', className)} data-change-list="">
            {shown.map(group => {
                const rows = (
                    <ul className="m-0 grid list-none gap-1 p-0" data-change-rows={group.rows.length}>
                        {group.rows.map(row => (
                            <ChangeRow key={row.id} row={row} disabled={disabled} />
                        ))}
                    </ul>
                );
                if (group.title == null)
                    return (
                        <div key={group.id} data-change-group={group.id}>
                            {rows}
                        </div>
                    );
                return (
                    <PanelSection
                        key={group.id}
                        data-change-group={group.id}
                        count={group.rows.length}
                        title={
                            <span className={cn('flex items-center gap-1.5 [&_svg]:size-3.5', group.tone)}>
                                {group.icon}
                                <span className="text-fg-1">{group.title}</span>
                            </span>
                        }
                        actions={
                            group.onRestore && (
                                <IconButton
                                    variant="destructive-ghost"
                                    size="icon-xs"
                                    label={group.restoreLabel ?? t('common.action.restore')}
                                    icon={<RotateCcw />}
                                    disabled={disabled}
                                    data-action="reset-group"
                                    onClick={group.onRestore}
                                />
                            )
                        }
                    >
                        {rows}
                    </PanelSection>
                );
            })}
        </div>
    );
}

function ChangeRow({row, disabled}: {row: ChangeListRow; disabled: boolean}) {
    const name = (
        <span className="flex min-w-0 items-start gap-1.5 text-ui text-fg-1">
            {row.icon && (
                <span aria-hidden="true" className="mt-0.5 flex shrink-0 [&_svg]:size-3.5">
                    {row.icon}
                </span>
            )}
            <span className="min-w-0 break-words">{row.label}</span>
        </span>
    );
    const values = (
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-ui-sm tabular-nums" data-change-values="">
            {row.original !== undefined && (
                <>
                    <span className="flex min-w-0 items-center gap-1 text-fg-4">
                        {row.originalSwatch && (
                            <span aria-hidden="true" className="size-3 shrink-0 rounded-key border border-line" style={{background: row.originalSwatch}} />
                        )}
                        <span className="min-w-0 break-words line-through" data-change-original="">
                            {row.original}
                        </span>
                    </span>
                    <span aria-hidden="true" className="text-fg-4">
                        →
                    </span>
                </>
            )}
            <span className="flex min-w-0 items-center gap-1 font-medium text-accent-ink">
                {row.swatch && <span aria-hidden="true" className="size-3 shrink-0 rounded-key border border-line" style={{background: row.swatch}} />}
                <span className="min-w-0 break-words" data-change-value="">
                    {row.value}
                </span>
            </span>
        </span>
    );
    const body = (
        <span className="grid min-w-0 flex-1 gap-0.5 @[520px]:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] @[520px]:items-center @[520px]:gap-3">
            {name}
            {values}
        </span>
    );
    const bodyClass = 'flex min-h-row min-w-0 flex-1 rounded-control border-0 bg-transparent px-1.5 py-1 text-left';
    return (
        <li data-change={row.id} className="flex min-w-0 items-start gap-1 rounded-control border-l-2 border-accent-line hover:bg-hover">
            {row.onLocate ? (
                <button
                    type="button"
                    onClick={row.onLocate}
                    title={row.locateLabel}
                    className={cn(
                        bodyClass,
                        'outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-solid focus-visible:outline-accent'
                    )}
                >
                    {body}
                </button>
            ) : (
                <span className={bodyClass}>{body}</span>
            )}
            {row.onRestore && (
                <IconButton
                    variant="destructive-ghost"
                    size="icon-xs"
                    className="mt-1 mr-1"
                    icon={<RotateCcw />}
                    data-action="restore-change"
                    label={row.restoreLabel ?? t('common.action.restore')}
                    disabled={disabled}
                    onClick={row.onRestore}
                />
            )}
        </li>
    );
}
