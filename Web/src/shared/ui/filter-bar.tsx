import type {ReactNode} from 'react';
import {SlidersHorizontal, X} from 'lucide-react';
import {t} from '../i18n/i18n.ts';
import {cn} from '../lib/utils.ts';
import {Button} from './button.tsx';
import {Popover, PopoverContent, PopoverTrigger} from './popover.tsx';

// 选择弹窗的筛选：搜索框旁一个「筛选」按钮，点开才出条件；已选条件以可移除的小标签排在下面，内容区留给卡片。
// 搜索框、条件控件由调用方给（SearchInput、SelectField、ToggleGroup…），这里只管摆放。

export interface FilterTag {
    key: string;
    label: string;
    onRemove: () => void;
}

export function FilterBar({
    search,
    controls,
    tags,
    open,
    onOpenChange,
    onClear,
    className
}: {
    search: ReactNode;
    /** 点开「筛选」后的内容：每个条件一行。没有条件控件时不画按钮。 */
    controls?: ReactNode;
    tags: readonly FilterTag[];
    open?: boolean;
    onOpenChange?: (open: boolean) => void;
    onClear?: () => void;
    className?: string;
}) {
    return (
        <div data-slot="filter-bar" className={cn('grid gap-1.5', className)}>
            <div className="flex items-center gap-2">
                <div className="min-w-0 flex-1">{search}</div>
                {controls ? (
                    <Popover open={open} onOpenChange={onOpenChange}>
                        <PopoverTrigger render={<Button variant={tags.length ? 'secondary' : 'ghost'} size="sm" data-filter-button="" />}>
                            <SlidersHorizontal />
                            {t('sharedUi.filter.button')}
                            {tags.length ? <span className="tabular-nums text-accent-ink">{tags.length}</span> : null}
                        </PopoverTrigger>
                        <PopoverContent align="end" className="grid w-[min(340px,calc(100vw-2rem))] gap-2">
                            {controls}
                        </PopoverContent>
                    </Popover>
                ) : null}
            </div>
            {tags.length ? (
                <div className="flex flex-wrap items-center gap-1.5" data-filter-tags="">
                    {tags.map(tag => (
                        <button
                            key={tag.key}
                            type="button"
                            aria-label={t('sharedUi.filter.remove', {label: tag.label})}
                            onClick={tag.onRemove}
                            className="inline-flex h-6 max-w-full items-center gap-1 rounded-key border border-line-strong bg-inset pl-2 pr-1 text-ui-sm text-fg-2 outline-none transition-colors duration-(--ui-dur-fast) ease-standard hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
                        >
                            <span className="truncate">{tag.label}</span>
                            <X aria-hidden="true" className="size-3.5 shrink-0" />
                        </button>
                    ))}
                    {onClear && tags.length > 1 ? (
                        <Button variant="link" size="xs" onClick={onClear}>
                            {t('sharedUi.filter.clear')}
                        </Button>
                    ) : null}
                </div>
            ) : null}
        </div>
    );
}
