import {ListFilter, X} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {Badge} from '../../shared/ui/badge.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {Popover, PopoverContent, PopoverTrigger} from '../../shared/ui/popover.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../shared/ui/toggle-group.tsx';
import {libraryFilterGroups, type LibraryFilterId} from '../../forge/model-library-filter.ts';

const options: {id: LibraryFilterId; labelKey: string}[] = libraryFilterGroups.flatMap<{id: LibraryFilterId; labelKey: string}>(group => [...group.options]);

/** 搜索框旁的筛选按钮：点开列出各组选项，按钮上带已选个数。 */
export function LibraryFilterButton({
    selected,
    counts,
    onChange,
    onOpen
}: {
    selected: readonly LibraryFilterId[];
    counts: ReadonlyMap<LibraryFilterId, number>;
    onChange: (next: LibraryFilterId[]) => void;
    onOpen: () => void;
}) {
    return (
        <Popover onOpenChange={open => open && onOpen()}>
            <PopoverTrigger
                data-library-filter-trigger=""
                render={
                    <IconButton
                        size="icon-sm"
                        label={t('review.filter.button')}
                        className="relative shrink-0"
                        icon={
                            <>
                                <ListFilter aria-hidden="true" />
                                {selected.length > 0 && (
                                    <Badge size="sm" variant="accent" className="absolute -top-1 -right-1 min-w-4 px-1">
                                        {selected.length}
                                    </Badge>
                                )}
                            </>
                        }
                    />
                }
            />
            <PopoverContent align="start" className="w-[min(22rem,calc(100vw-2rem))] gap-3">
                {libraryFilterGroups.map(group => {
                    const ids = new Set<string>(group.options.map(option => option.id));
                    return (
                        <div key={group.id} data-library-filter-group={group.id} className="grid min-w-0 gap-1">
                            <span className="text-label font-semibold text-fg-2">{t(group.labelKey)}</span>
                            <ToggleGroup
                                multiple
                                size="sm"
                                aria-label={t(group.labelKey)}
                                className="flex w-full flex-wrap border-0 bg-transparent p-0"
                                value={selected.filter(id => ids.has(id))}
                                onValueChange={next => onChange([...selected.filter(id => !ids.has(id)), ...(next as LibraryFilterId[])])}
                            >
                                {group.options.map(option => (
                                    <ToggleGroupItem key={option.id} value={option.id} disabled={!counts.get(option.id) && !selected.includes(option.id)}>
                                        {t(option.labelKey)}
                                    </ToggleGroupItem>
                                ))}
                            </ToggleGroup>
                        </div>
                    );
                })}
                {selected.length > 0 && (
                    <Button variant="ghost" size="xs" className="w-fit" onClick={() => onChange([])}>
                        {t('review.filter.clear')}
                    </Button>
                )}
            </PopoverContent>
        </Popover>
    );
}

/** 已选条件，点 × 单独移除；没选时不画。 */
export function LibraryFilterChips({selected, onChange}: {selected: readonly LibraryFilterId[]; onChange: (next: LibraryFilterId[]) => void}) {
    const active = options.filter(option => selected.includes(option.id));
    if (!active.length) return null;
    return (
        <div data-library-filter-chips="" className="flex min-w-0 flex-wrap items-center gap-1.5">
            {active.map(option => (
                <Badge key={option.id} size="md" className="gap-0.5 pr-0.5 font-normal">
                    {t(option.labelKey)}
                    <button
                        type="button"
                        aria-label={t('review.filter.remove', {name: t(option.labelKey)})}
                        onClick={() => onChange(selected.filter(id => id !== option.id))}
                        className="grid size-4 place-items-center rounded-sm text-fg-3 hover:bg-hover hover:text-fg-1"
                    >
                        <X className="size-3" aria-hidden="true" />
                    </button>
                </Badge>
            ))}
        </div>
    );
}
