import type {DragEvent, ReactNode} from 'react';
import {Plus} from 'lucide-react';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {ListRow, type ListRowProps} from '../../shared/ui/list-row.tsx';
import type {MapState} from './state/map-state.ts';
import type {MapZone} from '../../forge/map/map-types.ts';
import type {NativeGameData} from '../../forge/map/map-native-types.ts';
import {MAP_OBJECT_DRAG, dropMapObject} from './map-object-drag.ts';
import {MapInfo} from './map-info.tsx';

// 属性面板里区域内容分区（敌人、物资、任务物品、终端、触发区域）的正文：分区标题由属性面板给，
// 这里只有「随机 / 定点」等小组和对象行。

/** 一个区域内容分区的正文。给出 `data` 时整块接受从 2D 拖来的对象，落到这个区域。 */
export function MapZoneDropArea({
    store,
    zone,
    marker,
    data,
    children
}: {
    store: MapState;
    zone: MapZone;
    marker?: string;
    data?: NativeGameData | null;
    children: ReactNode;
}) {
    return (
        <div
            data-map-interaction-panel={marker}
            data-panel-zone={zone.id}
            className="grid min-w-0"
            onDragOver={event => {
                if (data && event.dataTransfer.types.includes(MAP_OBJECT_DRAG)) event.preventDefault();
            }}
            onDrop={event => {
                if (data) dropMapObject(event, store, zone.id, data);
            }}
        >
            {children}
        </div>
    );
}

/** 分区里的一组：标题、数量和本组的新增按钮在同一行，下面是对象行。 */
export function MapZoneToolGroup({
    title,
    help,
    count,
    addLabel,
    onAdd,
    addDisabled,
    attrs,
    children
}: {
    title: string;
    help?: ReactNode;
    count?: number;
    addLabel?: string;
    onAdd?: () => void;
    addDisabled?: boolean;
    attrs?: Record<`data-${string}`, string>;
    children: ReactNode;
}) {
    return (
        <section className="py-0.5" {...attrs}>
            <div className="flex h-row items-center gap-1 pl-3 pr-2">
                <h4 className="min-w-0 truncate text-ui-sm text-fg-3">{title}</h4>
                {help ? <MapInfo title={title}>{help}</MapInfo> : null}
                {count !== undefined ? <span className="text-ui-sm tabular-nums text-fg-4">{count}</span> : null}
                <span className="flex-1" />
                {onAdd && addLabel ? (
                    <IconButton size="icon-sm" variant="ghost" label={addLabel} icon={<Plus />} disabled={addDisabled} onClick={onAdd} />
                ) : null}
            </div>
            <div className="grid px-1">{children}</div>
        </section>
    );
}

/** 一个对象：整行选中，行尾放删除等动作。`drag` 让整行可拖到 2D；`attrs` 给测试和定位用的 data 标记。 */
export function MapZoneToolRow({
    actions,
    drag,
    attrs,
    ...row
}: ListRowProps & {actions?: ReactNode; drag?: (event: DragEvent) => void; attrs?: Record<`data-${string}`, string>}) {
    return (
        <div className="flex min-w-0 items-center gap-0.5" draggable={!!drag} onDragStart={drag} {...attrs}>
            <ListRow {...row} className="flex-1" />
            {actions}
        </div>
    );
}

/** 只有一份列表的分区（终端、触发区域）不再套一层同名小组：新增按钮是列表末尾的一行。 */
export function MapZoneAddRow({label, onClick, disabled}: {label: string; onClick: () => void; disabled?: boolean}) {
    return (
        <Button type="button" size="sm" variant="ghost" className="w-full justify-start text-fg-3" disabled={disabled} onClick={onClick}>
            <Plus />
            {label}
        </Button>
    );
}

export function MapZoneToolEmpty({children}: {children: ReactNode}) {
    return <p className="px-2 py-1 text-ui-sm text-fg-3">{children}</p>;
}
