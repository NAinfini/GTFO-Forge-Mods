import * as React from 'react';
import {ListFilter, X} from 'lucide-react';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {AddPicker, pickerAll, type PickerItem} from '../../shared/ui/add-picker.tsx';
import {Badge} from '../../shared/ui/badge.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {Popover, PopoverContent, PopoverTrigger} from '../../shared/ui/popover.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {isRoomDoorRecipe, roomRecipeComponentIds} from '../../forge/room/room-component-add.ts';
import {roomComponentById, type RoomComponentEntry} from '../../forge/room/room-component-catalog.ts';
import type {RoomDocument} from '../../forge/room/room-library-model.ts';
import type {BlankRoomDesign} from '../../forge/room/blank-room-design.ts';
import type {ModelAttachmentSource} from '../../forge/model-assembly.ts';
import {useModelPartNames} from '../../shared/render/model-attachment/model-part-copy.ts';
import {composedAttachmentSource, useModelSources} from '../../shared/editor/model-source-picker.tsx';
import {communityModelPage} from '../../shared/editor/community-model-panel.tsx';
import {useBlankRoomEditing} from './blank-room-panel.tsx';
import {pickerRows, roomComponentAlikeBadge, roomComponentPickerItem, roomComponentPickerReason, roomPreviewIndex} from './room-component-picker.tsx';
import {RoomModelLibraryNotice, useRoomModelLibrary} from './room-model-library.tsx';
import {addCategories, addEnvironments, keptGroups, roomComponentPlace, searchableItems} from '../../shared/editor/add-taxonomy.ts';

// 房间工坊的唯一添加入口。左栏按「这是什么」分类（model-editor/add-taxonomy.ts，模型工坊「添加零件」共用）：预制件、建筑结构、机械与管线、道具与装饰、灯光、
// 特效与贴花、门洞与功能，再加模型库的角色与敌人、装备与物品。原版组件和模型库里的同一个网格只出一张卡：能放的组件。
// 名字和大小都一样的几张合成一张，标出同款数量。筛选只管大小、挡不挡路和出自哪种环境。
// 点一张组件卡进入「放置中」（对话框关掉，零件跟着指针走，点一下放一件，Esc 结束）；按住卡片拖出去，在画布上松手放一件。
// 点一张模型卡就把它加在房间中心并选中，对话框不关，可以接着加。

const isOpeningRow = (entry: RoomComponentEntry) => isRoomDoorRecipe(entry.id);
const openingName: Record<string, string> = {
    [roomRecipeComponentIds.extraDoor]: 'roomEditorPage.componentExtraDoor',
    [roomRecipeComponentIds.interiorDoor]: 'roomEditorPage.blankAddInteriorDoor'
};
/** Older entry points name a category by what was clicked. */
const entryCategory: Record<string, string> = {openings: 'function', model: 'prefab'};
let opened = 0;

interface Filter {
    size: string[];
    collision: string[];
    environment: string[];
}
const noFilter: Filter = {size: [], collision: [], environment: []};
const filterGroups = [
    {
        id: 'size',
        label: 'roomEditorPage.componentPicker.tagGroup.size',
        options: ['small', 'medium', 'large'].map(id => ({id, label: 'roomEditorPage.componentTag.size.' + id}))
    },
    {
        id: 'collision',
        label: 'roomEditorPage.componentPicker.tagGroup.collision',
        options: ['has', 'none'].map(id => ({id, label: 'roomEditorPage.componentTag.collision.' + id}))
    },
    {
        id: 'environment',
        label: 'roomEditorPage.componentPicker.tagGroup.region',
        options: addEnvironments.map(environment => ({id: environment.id, label: environment.labelKey}))
    }
] as const;
const matchesFilter = (entry: RoomComponentEntry, filter: Filter) =>
    (!filter.size.length || filter.size.some(id => entry.tagIds.includes('size:' + id))) &&
    (!filter.collision.length || filter.collision.some(id => entry.tagIds.includes('collision:' + id))) &&
    (!filter.environment.length ||
        filter.environment.some(id => addEnvironments.find(environment => environment.id === id)!.tags.some(tag => entry.tagIds.includes(tag))));

export interface RoomAddDialogProps {
    context: EditorContext<RoomDocument>;
    /** The room's piece list. */
    design: BlankRoomDesign;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** An interior door was just added: the view should go to it. */
    onOpeningAdded?: (id: string) => void;
    /** 打开时先停在哪一类（`openings`、`model` 或类别 id）；不给就是「全部」。 */
    category?: string;
    /** A component card was chosen: place it continuously (`drag` false), or place one where a dragged card is released. */
    onPlace: (entry: RoomComponentEntry, drag: boolean) => void;
    /** 模型库里的一件刚加进房间（先于文档变更调用）：视口据此把它摆到作者看得见的地面上。 */
    onModelAdded: (id: string) => void;
}

export function RoomAddDialog({context, design, open, onOpenChange, onOpeningAdded, category, onPlace, onModelAdded}: RoomAddDialogProps) {
    const naming = useModelPartNames(open),
        model = useRoomModelLibrary(open),
        library = model.library,
        models = useModelSources(open);
    const index = React.useMemo(() => roomPreviewIndex(library), [library]);
    const [filter, setFilter] = React.useState<Filter>(noFilter);
    React.useEffect(() => {
        if (open) setFilter(noFilter);
    }, [open]);
    const filtering = filter.size.length + filter.collision.length + filter.environment.length > 0;
    const memoryKey = React.useMemo(() => 'room-add:' + ++opened, [open]); // eslint-disable-line react-hooks/exhaustive-deps
    // Component cards: one per vanilla spawner; cards with the same name and size are one card that says how many look-alikes it stands for.
    const components = React.useMemo(() => {
        const result: PickerItem[] = [],
            shownAssets = new Set<string>(),
            shownNames = new Set<string>();
        const same = new Map<string, {item: PickerItem; count: number}>();
        for (const row of pickerRows) {
            if (roomComponentPickerReason(design, row.entry)) continue;
            if (filtering && !matchesFilter(row.entry, filter)) continue;
            if (isOpeningRow(row.entry)) {
                result.push({id: 'o:' + row.entry.id, category: 'function', tier: 'function/openings', name: t(openingName[row.entry.id]!)});
                continue;
            }
            const at = roomComponentPlace(row.entry, row.members),
                item = {...roomComponentPickerItem(row, design, index, naming.name, at.kind), tier: at.tier};
            for (const member of row.members) if (member.source.kind === 'native') shownAssets.add(member.source.assetId);
            shownNames.add((row.entry.nativeName ?? '').toLowerCase());
            const key = at.tier + '\n' + item.name + '\n' + (item.detail ?? '');
            const twin = same.get(key);
            if (twin) {
                twin.count++;
                continue;
            }
            same.set(key, {item, count: 1});
            result.push(item);
        }
        for (const twin of same.values()) twin.item.badges = roomComponentAlikeBadge(twin.count);
        return {items: result, shownAssets, shownNames};
    }, [design, index, naming.name, filter, filtering]);
    // Model cards arrive already in the kinds (useModelSources); a model a component card already stands for is left out.
    const modelItems = React.useMemo(
        () =>
            models.items.flatMap((item): PickerItem[] => {
                if (item.id.startsWith('work:')) return [{...item, category: 'prefab', tier: 'prefab/mine'}];
                if (keptGroups.has(item.category)) return [item];
                const id = item.id.slice('part:'.length),
                    entry = index.byId.get(id);
                if (!entry || components.shownAssets.has(id) || (entry.category === 'prefabs' && components.shownNames.has(entry.name.toLowerCase())))
                    return [];
                return [item];
            }),
        [models.items, index, components]
    );
    // Size, collision and environment are component facts: while a filter is on, only components show.
    // Every card is also found by its category and section names and by the object words of its vanilla name in both languages.
    const items = React.useMemo(() => searchableItems([...components.items, ...(filtering ? [] : modelItems)]), [components.items, modelItems, filtering]);
    const editing = useBlankRoomEditing(context);
    const close = () => onOpenChange(false);
    const addOpening = (id: string): boolean => {
        if (id === roomRecipeComponentIds.extraDoor) {
            const run = editing.command('room.addExit', {});
            if (!run?.ok) return false;
            context.select((run.value as {exit: string}).exit);
            close();
            return true;
        }
        if (id === roomRecipeComponentIds.interiorDoor) {
            const run = editing.command('room.addInteriorDoor', {});
            if (!run?.ok) return false;
            const door = (run.value as {door: string}).door;
            context.select(door);
            onOpeningAdded?.(door);
            close();
            return true;
        }
        return false;
    };
    /** A model is hung on the room and selected; the viewport then drops it on the ground the author sees (onModelAdded); the dialog stays open for the next one. */
    const addModel = async (source: ModelAttachmentSource) => {
        const run = await editing.commandAsync('room.addModel', {picked: source});
        if (!run?.ok) return;
        const id = (run.value as {model: string}).model;
        onModelAdded(id);
        context.select(id);
    };
    const add = (item: PickerItem): boolean => {
        if (item.disabledReason) {
            notify(item.disabledReason, {id: 'room-add'});
            return false;
        }
        if (item.id.startsWith('o:')) return addOpening(item.id.slice(2));
        if (item.id.startsWith('c:')) {
            const entry = roomComponentById.get(item.id.slice(2));
            if (!entry) return false;
            onPlace(entry, false);
            close();
            return true;
        }
        const source = models.sourceOf(item);
        if (!source) return false;
        void addModel(source);
        return true;
    };
    // Pressing a component card and dragging it out of the dialog closes the dialog and carries the component to the canvas.
    React.useEffect(() => {
        if (!open) return;
        let pressed: {entry: RoomComponentEntry; x: number; y: number} | null = null;
        const down = (event: PointerEvent) => {
            const card = event.button === 0 && event.target instanceof Element ? event.target.closest<HTMLElement>('[data-picker-item^="c:"]') : null;
            const entry = card && card.getAttribute('aria-disabled') !== 'true' ? roomComponentById.get(card.dataset.pickerItem!.slice(2)) : undefined;
            pressed = entry ? {entry, x: event.clientX, y: event.clientY} : null;
        };
        const move = (event: PointerEvent) => {
            if (!pressed || !(event.buttons & 1)) return;
            if (Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) < 8) return;
            const entry = pressed.entry;
            pressed = null;
            onPlace(entry, true);
            close();
        };
        const up = () => {
            pressed = null;
        };
        window.addEventListener('pointerdown', down, true);
        window.addEventListener('pointermove', move, true);
        window.addEventListener('pointerup', up, true);
        return () => {
            window.removeEventListener('pointerdown', down, true);
            window.removeEventListener('pointermove', move, true);
            window.removeEventListener('pointerup', up, true);
        };
    }, [open, onPlace]); // eslint-disable-line react-hooks/exhaustive-deps
    // Only categories that hold something: the room kinds, then the library's character and equipment groups.
    const categories = React.useMemo(() => addCategories(items, models.categories), [items, models.categories]);
    const withCommunity = [...categories, communityModelPage(work => void addModel(composedAttachmentSource(work)))];
    const libraryStatus = model.status === 'loading' || model.status === 'error';
    // 一件原版组件都加不了（都还在等游戏验证）时直说，不让人对着空的组件类猜。
    const noComponents = !components.items.some(item => item.id.startsWith('c:')) && !filtering;
    const header = libraryStatus ? (
        <RoomModelLibraryNotice model={model} />
    ) : noComponents ? (
        <p className="m-0 text-ui-sm text-fg-2" role="status" data-room-add-none="">
            {t('roomEditorPage.addDialog.noneVerified')}
        </p>
    ) : undefined;
    return (
        <AddPicker
            open={open}
            onOpenChange={onOpenChange}
            title={t('roomEditorPage.addDialog.title')}
            categories={withCommunity}
            items={items}
            initialCategory={category ? (entryCategory[category] ?? category) : pickerAll}
            memoryKey={memoryKey}
            loading={naming.status === 'loading' || model.status === 'loading' || models.loading}
            searchPlaceholder={t('roomEditorPage.componentPicker.search')}
            onAdd={add}
            header={header}
            filters={<RoomAddFilter filter={filter} onFilterChange={setFilter} />}
        />
    );
}

/** The filter button and the active choices as removable chips. */
function RoomAddFilter({filter, onFilterChange}: {filter: Filter; onFilterChange: (filter: Filter) => void}) {
    const label = t('roomEditorPage.componentPicker.filters');
    const active = filterGroups.flatMap(group =>
        group.options.filter(option => filter[group.id].includes(option.id)).map(option => ({group: group.id, ...option}))
    );
    return (
        <div data-room-add-filters="" className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Popover>
                <PopoverTrigger data-room-component-filter-trigger="" render={<Button variant="outline" size="xs" />}>
                    <ListFilter aria-hidden="true" />
                    {label}
                    {active.length > 0 && (
                        <Badge size="sm" variant="accent">
                            {active.length}
                        </Badge>
                    )}
                </PopoverTrigger>
                <PopoverContent align="start" className="w-[min(30rem,calc(100vw-2rem))] gap-3">
                    {filterGroups.map(group => (
                        <div key={group.id} data-room-component-filter-group={group.id} className="grid min-w-0 gap-1">
                            <span className="text-label font-semibold text-fg-2">{t(group.label)}</span>
                            <ToggleGroup
                                multiple
                                size="sm"
                                value={filter[group.id]}
                                onValueChange={next => onFilterChange({...filter, [group.id]: next})}
                                aria-label={t(group.label)}
                                className="flex w-full flex-wrap border-0 bg-transparent p-0"
                            >
                                {group.options.map(option => (
                                    <ToggleGroupItem key={option.id} value={option.id}>
                                        {t(option.label)}
                                    </ToggleGroupItem>
                                ))}
                            </ToggleGroup>
                        </div>
                    ))}
                    {active.length > 0 && (
                        <Button variant="ghost" size="xs" className="w-fit" onClick={() => onFilterChange(noFilter)}>
                            {t('roomEditorPage.componentPicker.clearFilters')}
                        </Button>
                    )}
                </PopoverContent>
            </Popover>
            {active.map(option => (
                <Badge key={option.group + option.id} size="md" className="gap-0.5 pr-0.5 font-normal">
                    {t(option.label)}
                    <button
                        type="button"
                        aria-label={t('roomEditorPage.componentPicker.removeFilter', {name: t(option.label)})}
                        onClick={() => onFilterChange({...filter, [option.group]: filter[option.group].filter(id => id !== option.id)})}
                        className="grid size-4 place-items-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg-1"
                    >
                        <X className="size-3" aria-hidden="true" />
                    </button>
                </Badge>
            ))}
        </div>
    );
}
