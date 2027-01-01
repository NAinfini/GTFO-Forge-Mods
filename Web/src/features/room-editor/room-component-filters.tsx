import {ListFilter, X} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {Badge} from '../../shared/ui/badge.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {Popover, PopoverContent, PopoverTrigger} from '../../shared/ui/popover.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {roomComponentTags, type RoomComponentEntry, type RoomComponentTagGroup} from '../../forge/room/room-component-catalog.ts';

/** Where a part comes from in the vanilla game, and whether it blocks the player: they follow the use / size groups under a divider. */
const originGroups: readonly RoomComponentTagGroup[] = ['region', 'collision'];

export interface RoomComponentFilterProps {
    rows: readonly RoomComponentEntry[];
    tags: readonly string[];
    onTagsChange: (tags: string[]) => void;
}

export const roomTagLabel = (tag: (typeof roomComponentTags)[number]) => (tag.nameKey ? t(tag.nameKey) : (tag.nativeName ?? tag.id));
const activeTags = (tags: readonly string[]) => roomComponentTags.filter(tag => tags.includes(tag.id));

/** The filter button: one control that opens the tag groups, with the number of active tags on it.
 *  `compact` is the icon-only form for a toolbar row; the text form sits beside a picker's search. */
export function RoomComponentFilterButton({rows, tags, onTagsChange, compact = false}: RoomComponentFilterProps & {compact?: boolean}) {
    const primaryGroups: readonly RoomComponentTagGroup[] = ['use', 'class', 'size'];
    const available = new Set(rows.flatMap(row => row.tagIds));
    const filterGroup = (group: RoomComponentTagGroup) => {
        const definitions = roomComponentTags.filter(tag => tag.group === group && (available.has(tag.id) || tags.includes(tag.id)));
        if (!definitions.length) return null;
        const groupTags = new Set(definitions.map(tag => tag.id)),
            value = tags.filter(tag => groupTags.has(tag));
        const label = t('roomEditorPage.componentPicker.tagGroup.' + group);
        return (
            <div key={group} data-room-component-filter-group={group} className="grid min-w-0 gap-1">
                <span className="text-label font-semibold text-fg-2">{label}</span>
                <ToggleGroup
                    multiple={group !== 'class'}
                    size="sm"
                    value={value}
                    onValueChange={next => onTagsChange([...tags.filter(tag => !groupTags.has(tag)), ...next])}
                    aria-label={label}
                    className="flex w-full flex-wrap border-0 bg-transparent p-0"
                >
                    {definitions.map(tag => (
                        <ToggleGroupItem key={tag.id} value={tag.id}>
                            {roomTagLabel(tag)}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
            </div>
        );
    };
    const hasOrigin = originGroups.some(group => roomComponentTags.some(tag => tag.group === group && (available.has(tag.id) || tags.includes(tag.id))));
    const active = activeTags(tags);
    const label = t('roomEditorPage.componentPicker.filters');
    // An icon button renders its own icon: the trigger must not pass it children, which would replace the icon.
    const trigger = compact ? (
        <PopoverTrigger
            data-room-component-filter-trigger=""
            render={
                <IconButton
                    size="icon-sm"
                    label={label}
                    className="relative shrink-0"
                    icon={
                        <>
                            <ListFilter aria-hidden="true" />
                            {active.length > 0 && (
                                <Badge size="sm" variant="accent" className="absolute -top-1 -right-1 min-w-4 px-1">
                                    {active.length}
                                </Badge>
                            )}
                        </>
                    }
                />
            }
        />
    ) : (
        <PopoverTrigger data-room-component-filter-trigger="" render={<Button variant="outline" size="xs" />}>
            <ListFilter aria-hidden="true" />
            {label}
            {active.length > 0 && (
                <Badge size="sm" variant="accent">
                    {active.length}
                </Badge>
            )}
        </PopoverTrigger>
    );
    return (
        <Popover>
            {trigger}
            <PopoverContent align="start" className="w-[min(30rem,calc(100vw-2rem))] gap-3">
                {primaryGroups.map(filterGroup)}
                {hasOrigin && (
                    <div data-room-component-origin-filters="" className="grid gap-3 border-t border-hairline pt-3">
                        {originGroups.map(filterGroup)}
                    </div>
                )}
                {active.length > 0 && (
                    <Button variant="ghost" size="xs" className="w-fit" onClick={() => onTagsChange([])}>
                        {t('roomEditorPage.componentPicker.clearFilters')}
                    </Button>
                )}
            </PopoverContent>
        </Popover>
    );
}

/** The active tags as removable chips; renders nothing while no tag is active. */
export function RoomComponentFilterChips({tags, onTagsChange, className}: Pick<RoomComponentFilterProps, 'tags' | 'onTagsChange'> & {className?: string}) {
    const active = activeTags(tags);
    if (!active.length) return null;
    return (
        <div data-room-component-filter-chips="" className={cn('flex min-w-0 flex-wrap items-center gap-1.5', className)}>
            {active.map(tag => (
                <Badge key={tag.id} size="md" className="gap-0.5 pr-0.5 font-normal">
                    {roomTagLabel(tag)}
                    <button
                        type="button"
                        aria-label={t('roomEditorPage.componentPicker.removeFilter', {name: roomTagLabel(tag)})}
                        onClick={() => onTagsChange(tags.filter(id => id !== tag.id))}
                        className="grid size-4 place-items-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg-1"
                    >
                        <X className="size-3" aria-hidden="true" />
                    </button>
                </Badge>
            ))}
        </div>
    );
}
