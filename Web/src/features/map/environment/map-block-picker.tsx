/** 原版数据块的选择组件：雾、灯光、扫描、波次、敌人组共用。侧栏里一行示意加名字，点开是按组分好的画廊，
 *  名字与示意由各类自己按数值生成，原版名作为小字保留并可搜索；选中后「以它为起点调整」把它复制成本关自有的一份，
 *  改过之后显示「改了 N 项」与一键恢复。 */
import {useMemo, useState, type ReactNode} from 'react';
import {Check, ChevronDown, RotateCcw, SlidersHorizontal} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {IconButton} from '../../../shared/ui/button.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {Popover, PopoverContent, PopoverTrigger} from '../../../shared/ui/popover.tsx';
import {SearchInput} from '../../../shared/ui/search-input.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import './map-block-picker.css';

export interface BlockCard {
    id: number;
    title: string;
    /** 小字显示并参与搜索的名字。 */ name: string;
    /** 原版块名：不显示，只让搜索也认原名。 */ alias?: string;
    group: string;
    tile: ReactNode;
}
export interface BlockGroup {
    id: string;
    label: string;
    dot?: ReactNode;
}

const tb = (key: string, params?: Record<string, unknown>) => t('mapEnvironment.blockPicker.' + key, params as never);

/** 一块示意加名字：触发条与「保持不变」「自定义」这类首项用。 */
export function BlockTile({tile}: {tile?: ReactNode}) {
    return <>{tile ?? <span className="map-block-tile-empty" aria-hidden="true" />}</>;
}

export function BlockPicker({
    label,
    help,
    cards,
    groups,
    value,
    none,
    customized,
    searchLabel,
    placeholder,
    extraFilters,
    accept,
    onPick,
    onTune,
    onRevert
}: {
    label: string;
    help?: string;
    cards: readonly BlockCard[];
    groups: readonly BlockGroup[];
    value: number;
    /** 画廊第一张：不选原版块（「保持不变」「自定义」）。 */ none?: {label: string; tile?: ReactNode};
    /** 已经以某个原版块为起点改过：标题与示意取作者现在的值，显示「改了 N 项」与一键回到原版。 */ customized?: {
        changes: number;
        title: string;
        tile: ReactNode;
    };
    searchLabel: string;
    /** 没选原版块、也没有首项时，触发条上显示的字。 */ placeholder?: string;
    /** 类自己的筛选（浓度、有毒……）。 */ extraFilters?: ReactNode;
    accept?: (card: BlockCard) => boolean;
    onPick: (id: number) => void;
    onTune?: () => void;
    onRevert?: () => void;
}) {
    const [open, setOpen] = useState(false),
        [query, setQuery] = useState(''),
        [picked, setPicked] = useState<string[]>([]);
    const chosen = cards.find(card => card.id === value);
    const shown = useMemo(() => {
        const text = query.trim().toLowerCase();
        return cards.filter(
            card =>
                (!text ||
                    card.title.toLowerCase().includes(text) ||
                    card.name.toLowerCase().includes(text) ||
                    !!card.alias?.toLowerCase().includes(text) ||
                    String(card.id) === text) &&
                (!picked.length || picked.includes(card.group)) &&
                (accept?.(card) ?? true)
        );
    }, [cards, query, picked, accept]);
    const present = useMemo(() => groups.filter(group => cards.some(card => card.group === group.id)), [groups, cards]);
    const pick = (id: number) => {
        onPick(id);
        setOpen(false);
    };
    const title = customized?.title ?? chosen?.title ?? none?.label ?? placeholder ?? '',
        tile = customized?.tile ?? chosen?.tile ?? none?.tile;
    return (
        <div className="map-block-picker grid min-w-0 gap-1" data-block-picker="">
            <div className="flex min-w-0 items-center gap-1 text-ui text-fg-2">
                <span>{label}</span>
                {help ? <FieldHelp text={help} /> : null}
            </div>
            <div className="flex min-w-0 items-stretch gap-1">
                <Popover
                    open={open}
                    onOpenChange={next => {
                        setOpen(next);
                        if (next)
                            requestAnimationFrame(() => document.querySelector('.map-block-gallery [aria-selected="true"]')?.scrollIntoView({block: 'center'}));
                    }}
                >
                    <PopoverTrigger className="map-block-trigger" data-block-picker-trigger="">
                        <BlockTile tile={tile} />
                        <span className="grid min-w-0 flex-1 text-left">
                            <span className="truncate text-ui text-fg-1">{title}</span>
                            {customized && customized.changes ? (
                                <span className="truncate text-ui-sm text-accent">{tb('changed', {count: customized.changes})}</span>
                            ) : chosen ? (
                                <span className="truncate font-mono text-ui-sm text-fg-4">{chosen.name}</span>
                            ) : null}
                        </span>
                        <ChevronDown className="size-4 shrink-0 text-fg-3" aria-hidden="true" />
                    </PopoverTrigger>
                    <PopoverContent side="left" align="start" sideOffset={12} className="map-block-gallery gap-0 p-0" aria-label={label}>
                        <div className="map-block-gallery-filters">
                            <SearchInput
                                value={query}
                                onValueChange={setQuery}
                                label={searchLabel}
                                clearLabel={tb('clearSearch')}
                                placeholder={searchLabel}
                                count={shown.length}
                            />
                            {extraFilters}
                            {present.length > 1 ? (
                                <ToggleGroup
                                    size="sm"
                                    multiple
                                    value={picked}
                                    onValueChange={next => setPicked(next as string[])}
                                    aria-label={tb('groupFilter')}
                                    className="flex-wrap"
                                >
                                    {present.map(group => (
                                        <ToggleGroupItem key={group.id} value={group.id} aria-label={group.label} className="gap-1">
                                            {group.dot}
                                            {group.label}
                                        </ToggleGroupItem>
                                    ))}
                                </ToggleGroup>
                            ) : null}
                        </div>
                        <div className="map-block-gallery-list" role="listbox" aria-label={label}>
                            {none ? (
                                <button
                                    type="button"
                                    role="option"
                                    aria-selected={value === 0}
                                    className="map-block-card"
                                    data-block-option="0"
                                    onClick={() => pick(0)}
                                >
                                    <BlockTile tile={none.tile} />
                                    <span className="map-block-card-title">{none.label}</span>
                                    {value === 0 ? <Check className="map-block-card-check" /> : null}
                                </button>
                            ) : null}
                            {present.map(group => {
                                const rows = shown.filter(card => card.group === group.id);
                                if (!rows.length) return null;
                                return (
                                    <section key={group.id} className="map-block-gallery-group" aria-label={group.label}>
                                        <h4>
                                            {group.dot}
                                            {group.label}
                                            <span className="text-fg-4">{rows.length}</span>
                                        </h4>
                                        <div className="map-block-gallery-grid">
                                            {rows.map(card => (
                                                <button
                                                    key={card.id}
                                                    type="button"
                                                    role="option"
                                                    aria-selected={card.id === value}
                                                    className="map-block-card"
                                                    data-block-option={card.id}
                                                    title={card.name}
                                                    onClick={() => pick(card.id)}
                                                >
                                                    <BlockTile tile={card.tile} />
                                                    <span className="map-block-card-title">{card.title}</span>
                                                    <span className="map-block-card-name">{card.name}</span>
                                                    {card.id === value ? <Check className="map-block-card-check" /> : null}
                                                </button>
                                            ))}
                                        </div>
                                    </section>
                                );
                            })}
                            {!shown.length ? <p className="m-0 p-3 text-ui-sm text-fg-3">{tb('empty')}</p> : null}
                        </div>
                    </PopoverContent>
                </Popover>
                {customized && onRevert ? (
                    <IconButton label={tb('revert')} icon={<RotateCcw />} onClick={onRevert} data-block-revert="" />
                ) : chosen && onTune ? (
                    <IconButton label={tb('tune')} icon={<SlidersHorizontal />} onClick={onTune} data-block-tune="" />
                ) : null}
            </div>
        </div>
    );
}
