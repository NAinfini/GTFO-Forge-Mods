/**
 * 对象的「行为」面板（合同 §3.3 挂载）：武器、敌人和地图对象用同一套行和同一个「+」。
 *
 * 每一行是一份挂在这个对象上的行为：名字、一句「什么时候 → 做什么」，挂不上时照实写原因（同一条判定
 * `behaviorHostMisfit` 的话）。行上的动作只有打开编辑与卸下两种，没有的就不画。「+」只有一个，里面最多三项：新建（第一张「发生时」卡锁在这个对象上）、从官方模板新建、挂上已有的行为。
 * 读写都由各编辑器交进来，走它们自己的撤销路径；这里只画。
 */
import {ExternalLink, Plus, Unlink, Workflow} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {WorkshopInspectorEmpty} from '../../shared/editor/workshop-inspector.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {Empty} from '../../shared/ui/empty.tsx';
import {IconButton} from '../../shared/ui/button.tsx';
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger} from '../../shared/ui/menu.tsx';

export interface BehaviorPanelRow {
    key: string;
    name: string;
    /** 「什么时候 → 做什么」。 */
    summary: string;
    /** 一行补充：终端指令、全体玩家上以谁的身份运行、属于机关。 */
    detail?: string;
    /** 挂在这里不会运行的原因（`behaviorHostMisfitText`）。 */
    problem?: string;
    open?: () => void;
    remove?: () => void;
}
export interface BehaviorAddActions {
    create?: () => void;
    template?: () => void;
    pick?: () => void;
}

/** 标题栏上唯一的「+」：能做几件事就列几项，只有一项时直接做。 */
export function BehaviorAddButton({
    host,
    actions,
    disabled,
    size = 'icon-sm'
}: {
    host: string;
    actions: BehaviorAddActions;
    disabled?: boolean;
    size?: 'icon-xs' | 'icon-sm';
}) {
    const items = [
        actions.create && {id: 'new', label: t('glance.behavior.addNew'), help: t('glance.behavior.addNewHelp', {name: host}), run: actions.create},
        actions.template && {id: 'template', label: t('glance.behavior.addTemplate'), help: t('glance.behavior.addTemplateHelp'), run: actions.template},
        actions.pick && {id: 'pick', label: t('glance.behavior.addExisting'), help: t('glance.behavior.addExistingHelp'), run: actions.pick}
    ].filter((item): item is {id: string; label: string; help: string; run: () => void} => !!item);
    if (!items.length) return null;
    const label = t('glance.behavior.addTo', {name: host});
    if (items.length === 1)
        return <IconButton size={size} label={items[0].label} icon={<Plus />} disabled={disabled} data-behavior-add={items[0].id} onClick={items[0].run} />;
    return (
        <DropdownMenu>
            <DropdownMenuTrigger render={<IconButton size={size} label={label} icon={<Plus />} disabled={disabled} data-behavior-add="" />} />
            <DropdownMenuContent align="end" className="w-72">
                {items.map(item => (
                    <DropdownMenuItem key={item.id} data-behavior-add-item={item.id} onClick={item.run}>
                        <span className="grid gap-0.5">
                            <span>{item.label}</span>
                            <span className="text-ui-sm text-fg-3">{item.help}</span>
                        </span>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuContent>
        </DropdownMenu>
    );
}

/** 挂在对象上的行为，一份一行。 */
export function BehaviorRowList({rows, empty, disabled}: {rows: readonly BehaviorPanelRow[]; empty?: string; disabled?: boolean}) {
    if (!rows.length) return <div data-behavior-empty="">{empty ? <Empty variant="inline" title={empty} /> : <WorkshopInspectorEmpty page="triggers" />}</div>;
    return (
        <ul className="m-0 grid list-none gap-1 p-0" data-behavior-rows={rows.length}>
            {rows.map(row => (
                <li
                    key={row.key}
                    data-behavior-row={row.key}
                    data-problem={row.problem ? '' : undefined}
                    className={cn('grid gap-1 rounded-key border border-line bg-raised/40 px-2 py-1.5', row.problem && 'border-warn/60')}
                >
                    <div className="flex min-w-0 items-center gap-1.5">
                        <span aria-hidden="true" className={cn('size-1.5 shrink-0 rounded-full', row.problem ? 'bg-warn' : 'bg-kind-trigger')} />
                        <span className="min-w-0 flex-1 truncate text-ui font-medium text-fg-1" title={row.name}>
                            {row.name}
                        </span>
                        {row.open && (
                            <IconButton
                                size="icon-xs"
                                label={t('glance.behavior.open', {name: row.name})}
                                icon={<ExternalLink />}
                                disabled={disabled}
                                data-behavior-open={row.key}
                                onClick={row.open}
                            />
                        )}
                        {row.remove && (
                            <IconButton
                                variant="destructive-ghost"
                                size="icon-xs"
                                label={t('glance.behavior.remove', {name: row.name})}
                                icon={<Unlink />}
                                disabled={disabled}
                                data-behavior-remove={row.key}
                                onClick={row.remove}
                                tooltip={{icon: Unlink, title: t('glance.behavior.remove', {name: row.name}), rows: [{label: t('glance.behavior.removeHelp')}]}}
                            />
                        )}
                    </div>
                    <p className="m-0 flex min-w-0 items-center gap-1 text-ui-sm text-fg-3">
                        <Workflow aria-hidden="true" className="size-3 shrink-0" />
                        <span className="min-w-0 truncate" title={row.summary}>
                            {row.summary}
                        </span>
                    </p>
                    {row.detail && (
                        <p className="m-0 truncate text-ui-sm text-fg-3" data-behavior-detail="">
                            {row.detail}
                        </p>
                    )}
                    {row.problem && (
                        <button
                            type="button"
                            disabled={disabled || !row.open}
                            onClick={row.open}
                            className="m-0 cursor-pointer rounded-key p-0 text-left text-ui-sm text-warn underline decoration-dotted underline-offset-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-warn disabled:cursor-default"
                            data-behavior-problem=""
                        >
                            {row.problem}
                        </button>
                    )}
                </li>
            ))}
        </ul>
    );
}
