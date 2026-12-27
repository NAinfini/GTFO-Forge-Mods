/** 左列表、右详情：地图里「一组东西，挑一个细改」的弹窗都用这一个版式。
 *  左边按组列出，组头吸顶、带数量和「+」，长列表可以搜索；右边是选中那一项的详情；调用方提供真实的取消与保存。
 *  上下方向键在整张列表里移动选中，跨组也连着走。 */
import {useEffect, useRef, useState, type KeyboardEvent, type ReactNode} from 'react';
import {Plus} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {Empty} from '../../../shared/ui/empty.tsx';
import {DialogShellBody, type DialogAction} from '../../../shared/editor/dialog-shell.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {SearchInput} from '../../../shared/ui/search-input.tsx';

export interface ListDetailRow {
    id: string;
    title: string;
    icon?: ReactNode;
    secondary?: string;
    /** 不显示，只让搜索也认的名字（原版块名）。 */
    alias?: string;
    trailing?: ReactNode;
    attrs?: Record<`data-${string}`, string>;
}
export interface ListDetailGroup {
    id: string;
    title: string;
    rows: readonly ListDetailRow[];
    /** 组头的「+」：往这一组里加一项。 */
    add?: {label: string; onClick: () => void; disabled?: boolean};
    /** 这一组还空着时的一句话。 */
    empty?: string;
}

/** 打开这种弹窗时给 openDialog 的版式类。 */
export const listDetailDialogClass = 'map-list-detail-dialog flex w-full flex-col gap-0 overflow-hidden p-0';

export function ListDetail({
    label,
    groups,
    selected,
    onSelect,
    searchable = false,
    children
}: {
    label: string;
    groups: readonly ListDetailGroup[];
    selected: string | null;
    onSelect: (id: string) => void;
    /** 列表长到要找的时候打开：按名字和第二行筛。 */
    searchable?: boolean;
    /** 右边的详情：一个 ListDetailPane。 */
    children: ReactNode;
}) {
    const [query, setQuery] = useState('');
    const list = useRef<HTMLDivElement>(null);
    // 打开时把已选的那一项滚进视野：原有选择在长列表下面时也一眼看到。只在打开时滚一次，之后跟着用户。
    const opened = useRef(selected);
    useEffect(() => {
        if (opened.current) list.current?.querySelector(`[data-list-detail-row="${CSS.escape(opened.current)}"]`)?.scrollIntoView({block: 'center'});
    }, []);
    const needle = query.trim().toLocaleLowerCase();
    const shown = groups.map(group => ({
        ...group,
        rows: needle
            ? group.rows.filter(row => (row.title + ' ' + (row.secondary ?? '') + ' ' + (row.alias ?? '')).toLocaleLowerCase().includes(needle))
            : group.rows
    }));
    const ids = shown.flatMap(group => group.rows.map(row => row.id));
    const focusable = selected !== null && ids.includes(selected) ? selected : ids[0];
    const move = (event: KeyboardEvent) => {
        const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
        if (!step || !ids.length || !(event.target as HTMLElement).closest('[data-list-detail-row]')) return;
        event.preventDefault();
        const at = ids.indexOf(selected ?? ''),
            next = ids[at < 0 ? 0 : Math.max(0, Math.min(ids.length - 1, at + step))];
        onSelect(next);
        list.current?.querySelector<HTMLElement>(`[data-list-detail-row="${CSS.escape(next)}"]`)?.focus();
    };
    // 每一组都还空着：不分左右两栏各说一遍「还没有」，整块只放一个空状态，能做的事是中间的按钮。
    if (!needle && groups.every(group => !group.rows.length))
        return (
            <div className="flex min-h-0 flex-1" data-list-detail-empty="">
                <Empty
                    variant="inline"
                    className="self-center"
                    title={groups.find(group => group.empty)?.empty ?? label}
                    actions={groups.flatMap(group =>
                        group.add
                            ? [
                                  <Button key={group.id} disabled={group.add.disabled} onClick={group.add.onClick}>
                                      <Plus aria-hidden="true" />
                                      {group.add.label}
                                  </Button>
                              ]
                            : []
                    )}
                />
            </div>
        );
    return (
        <div className="map-list-detail">
            <aside className="map-list-detail-list" aria-label={label}>
                {searchable ? (
                    <SearchInput
                        className="map-list-detail-search"
                        label={t('mapInspector.listSearch')}
                        clearLabel={t('map.clearSearch')}
                        placeholder={t('mapInspector.listSearch')}
                        value={query}
                        onValueChange={setQuery}
                    />
                ) : null}
                <div ref={list} className="map-list-detail-groups" onKeyDown={move}>
                    {shown.map(group => (
                        <section key={group.id} className="map-list-detail-group" data-list-detail-group={group.id} aria-label={group.title}>
                            <header className="map-list-detail-group-head">
                                <span className="map-list-detail-group-title">{group.title}</span>
                                <span className="map-list-detail-group-count">{group.rows.length}</span>
                                {group.add ? (
                                    <IconButton
                                        size="icon-xs"
                                        label={group.add.label}
                                        icon={<Plus />}
                                        disabled={group.add.disabled}
                                        onClick={group.add.onClick}
                                    />
                                ) : null}
                            </header>
                            {group.rows.length ? (
                                <div className="map-list-detail-rows" role="listbox" aria-label={group.title}>
                                    {group.rows.map(row => (
                                        <ListRow
                                            key={row.id}
                                            role="option"
                                            selected={row.id === selected}
                                            tabIndex={row.id === focusable ? 0 : -1}
                                            data-list-detail-row={row.id}
                                            {...row.attrs}
                                            icon={row.icon}
                                            title={row.title}
                                            secondary={row.secondary}
                                            trailing={row.trailing}
                                            onClick={() => onSelect(row.id)}
                                        />
                                    ))}
                                </div>
                            ) : group.empty && !needle ? (
                                <p className="map-list-detail-group-empty">{group.empty}</p>
                            ) : null}
                        </section>
                    ))}
                </div>
            </aside>
            {children}
        </div>
    );
}

/** 右边的详情：标题、一行状态和操作，下面是表单。 */
export function ListDetailPane({
    label,
    title,
    status,
    actions,
    children,
    ...attrs
}: {label: string; title: ReactNode; status?: ReactNode; actions?: ReactNode; children?: ReactNode} & Record<`data-${string}`, string | undefined>) {
    return (
        <section className="map-list-detail-body" aria-label={label} {...attrs}>
            <header className="map-list-detail-head">
                <div>
                    <h3>{title}</h3>
                    {status != null ? <p role="status">{status}</p> : null}
                </div>
                {actions}
            </header>
            {children}
        </section>
    );
}

/** 左边什么都没选时，右边说一句怎么开始。 */
export function ListDetailEmpty({children}: {children: ReactNode}) {
    return <section className="map-list-detail-body map-list-detail-empty">{children}</section>;
}

/** 弹窗外框就是全站那一个（标题栏、正文、底栏）：底栏右边「取消」和唯一的主按钮，`secondary` 是主按钮左边的另一件事，
 *  错误写在底栏左边。 */
export function ListDetailDialog({
    title,
    close,
    primary,
    secondary,
    error,
    children
}: {
    title: string;
    close: () => void;
    primary: DialogAction;
    secondary?: ReactNode;
    error?: string;
    children: ReactNode;
}) {
    return (
        <DialogShellBody
            title={title}
            onCancel={close}
            primary={primary}
            secondary={secondary}
            flush
            note={
                error ? (
                    <span role="alert" className="text-danger-ink">
                        {error}
                    </span>
                ) : undefined
            }
        >
            {children}
        </DialogShellBody>
    );
}
