import {useEffect, useMemo, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {Link, useNavigate, useRouterState} from '@tanstack/react-router';
import {Dices, Link2, Lock, LockOpen, RefreshCw} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {Badge} from '../../shared/ui/badge.tsx';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {Toggle} from '../../shared/ui/toggle.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {PlayerTag, playerColor} from '../../shared/level-guide/guide-players.tsx';
import {consumableBases} from '../../forge/equipment/consumable-data.ts';
import {loadLibraryCards} from '../../forge/library-cards.ts';
import type {PublicLevelSummary} from '../../forge/level-guide/guide-public.ts';
import {guideIndexQuery} from '../../shared/level-guide/guide-data.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {localText} from '../../shared/i18n/local-text.ts';
import {Thumb, tierTone, toneInk} from '../level-guide/guide-parts.tsx';
import {objectiveTypeIcon} from '../level-guide/guide-looks.ts';
import {guideCombatQuery, type GuideCombatReference} from '../level-guide/guide-combat-reference.ts';
import {combatPanel, combatSlotTone} from '../level-guide/guide-combat-parts.tsx';
import {useToolHandle} from './toolbox-assistant.ts';
import {
    decodeRoll,
    encodeRoll,
    newRoll,
    newSeed,
    pickFrom,
    playerSlots,
    rerollSeed,
    rollPlayers,
    rollSlotIndex,
    rollSlots,
    type PlayerSlot
} from './randomizer-model.ts';
import {errorMessage} from '../../forge/json.ts';
import {workshopOmits} from '../../shared/desktop-host.ts';

// 随机器：从全部原版关卡、四人各自的四个装备栏和原版消耗品里各抽一件。每格能锁、能单独重抽；结果写在地址里，链接就是这一组结果。

const tr = (key: string) => t('toolbox.randomizer.' + key);
interface RollItem {
    name: string;
    sub?: string;
    thumbnail: string | null;
}
type Pools = Record<PlayerSlot, readonly RollItem[]>;
const slotInk = (slot: PlayerSlot) => toneInk[slot === 'consumable' ? 'weapon' : combatSlotTone[slot]!];

function equipmentPick(row: GuideCombatReference['guns'][number], language: string): RollItem {
    const lead = row.models[0]!;
    return {name: localText(row.name, language), sub: lead.name, thumbnail: lead.thumbnail};
}
/** 五个装备池：枪按原版栏位分主武器与特殊武器；消耗品是物品表里放在消耗品栏、在游戏里有功能的全部原版物品。
 *  名字随界面语言取：池随语言重建，所以语言切换后名字跟着换。 */
function buildPools(data: GuideCombatReference, thumbnails: ReadonlyMap<string, string>, language: string): Pools {
    const toItem = (row: GuideCombatReference['guns'][number]) => equipmentPick(row, language);
    return {
        main: data.guns.filter(row => row.slot === 'main').map(toItem),
        special: data.guns.filter(row => row.slot === 'special').map(toItem),
        tool: data.tools.map(toItem),
        melee: data.melee.map(toItem),
        consumable: consumableBases(data.catalog).map(base => ({name: base.name, thumbnail: thumbnails.get('item-' + base.item) ?? null}))
    };
}

function SlotControls({label, locked, onLock, onReroll}: {label: string; locked: boolean; onLock: (locked: boolean) => void; onReroll: () => void}) {
    return (
        <span className="flex shrink-0 items-center gap-1">
            <Toggle
                size="sm"
                pressed={locked}
                onPressedChange={onLock}
                data-roll-lock=""
                aria-label={(locked ? tr('unlock') : tr('lock')) + ' · ' + label}
                className={cn(
                    'w-control-sm px-0',
                    locked && 'border-accent-line bg-accent-soft text-accent-ink data-pressed:bg-accent-soft data-pressed:text-accent-ink'
                )}
            >
                {locked ? <Lock /> : <LockOpen />}
            </Toggle>
            <IconButton size="icon-sm" icon={<RefreshCw />} label={tr('reroll') + ' · ' + label} disabled={locked} onClick={onReroll} data-roll-reroll="" />
        </span>
    );
}

function LevelCard({level, locked, onLock, onReroll}: {level: PublicLevelSummary; locked: boolean; onLock: (locked: boolean) => void; onReroll: () => void}) {
    const main = level.objectives.find(objective => objective.layer === 'main' && objective.type !== 'Empty');
    const Icon = main ? objectiveTypeIcon(main.type) : null;
    const optional = [
        ...new Set(level.objectives.filter(objective => objective.layer !== 'main' && objective.type !== 'Empty').map(objective => objective.layer))
    ];
    return (
        <section
            data-roll-slot="level"
            data-roll-value={level.code}
            aria-label={tr('level')}
            className={cn(combatPanel, 'flex items-center gap-4 p-4 max-[600px]:p-3', locked && 'border-accent-line')}
        >
            <Link
                to="/level-guides"
                search={{level: level.code}}
                disabled={workshopOmits('level-guides')}
                data-roll-level-link=""
                className="group/level grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-5 gap-y-1 rounded-control text-fg-1 no-underline outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent max-[600px]:gap-x-3"
            >
                <strong className="row-span-2 font-mono text-[2.5rem] leading-none font-semibold tracking-[.02em] max-[600px]:text-[1.75rem]">
                    {level.code.slice(0, level.rundown.length)}
                    <span className={toneInk[tierTone(level.tier)]}>{level.code.slice(level.rundown.length)}</span>
                </strong>
                <span className="truncate text-section font-semibold group-hover/level:text-accent-ink">{level.name}</span>
                <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 text-ui-sm text-fg-2">
                    {main && Icon && (
                        <span className="flex min-w-0 items-center gap-1.5">
                            <Icon aria-hidden="true" className="size-4 shrink-0" />
                            <span className="truncate">{t('levelGuide.objective.' + main.type)}</span>
                        </span>
                    )}
                    {optional.map(layer => (
                        <Badge key={layer} variant={layer === 'secondary' ? 'info' : 'warn'} size="sm">
                            {t('levelGuide.layer.' + layer)}
                        </Badge>
                    ))}
                </span>
            </Link>
            <SlotControls label={tr('level')} locked={locked} onLock={onLock} onReroll={onReroll} />
        </section>
    );
}

function SlotRow({
    slot,
    item,
    locked,
    onLock,
    onReroll
}: {
    slot: PlayerSlot;
    item: RollItem;
    locked: boolean;
    onLock: (locked: boolean) => void;
    onReroll: () => void;
}) {
    const label = t('toolbox.slot.' + slot);
    return (
        <li
            data-roll-slot={slot}
            data-roll-value={item.name}
            className={cn(
                'grid grid-cols-[48px_minmax(0,1fr)_auto] items-center gap-3 rounded-control border p-1.5 pr-1',
                locked ? 'border-accent-line bg-accent-soft' : 'border-transparent'
            )}
        >
            <Thumb src={item.thumbnail} alt={item.name} size="small" />
            <span className="grid min-w-0">
                <span className={cn('text-ui-sm', slotInk(slot))}>{label}</span>
                <span className="truncate text-ui font-medium text-fg-1" title={item.sub ? item.name + ' · ' + item.sub : item.name}>
                    {item.name}
                </span>
            </span>
            <SlotControls label={label} locked={locked} onLock={onLock} onReroll={onReroll} />
        </li>
    );
}

function Roll({
    levels,
    pools,
    seeds,
    onSeeds
}: {
    levels: readonly PublicLevelSummary[];
    pools: Pools;
    seeds: readonly number[];
    onSeeds: (seeds: number[]) => void;
}) {
    const [locked, setLocked] = useState<ReadonlySet<number>>(new Set());
    const sizes = rollSlots.map(slot => (slot.kind === 'level' ? levels.length : pools[slot.slot].length));
    const lock = (index: number) => (value: boolean) =>
        setLocked(current => {
            const next = new Set(current);
            if (value) next.add(index);
            else next.delete(index);
            return next;
        });
    const reroll = (index: number) => () => onSeeds(seeds.map((seed, position) => (position === index ? rerollSeed(seed, sizes[index]!) : seed)));
    const rerollAll = () => onSeeds(seeds.map((seed, index) => (locked.has(index) ? seed : newSeed())));
    async function copy() {
        try {
            await navigator.clipboard.writeText(location.href);
            notify(tr('copied'), {type: 'success', id: 'toolbox-roll-link'});
        } catch (error) {
            notify(errorMessage(error), {type: 'error', id: 'toolbox-roll-link'});
        }
    }
    const level = pickFrom(levels, seeds[0]!);
    useToolHandle('randomizer', {
        roll: rerollAll,
        result: () => ({
            level: level ? {code: level.code, name: level.name} : null,
            players: rollPlayers.map(player => ({
                player,
                slots: playerSlots.map(slot => ({slot, item: pickFrom(pools[slot], seeds[rollSlotIndex(player, slot)]!)?.name ?? null}))
            }))
        })
    });
    return (
        <div className="grid gap-4" data-toolbox-tool="randomizer" data-roll={encodeRoll(seeds)}>
            <div className="flex flex-wrap items-center gap-2">
                <Button onClick={rerollAll} data-roll-all="" className="gap-2">
                    <Dices aria-hidden="true" />
                    {tr('rerollAll')}
                </Button>
                <Button variant="secondary" onClick={() => void copy()} data-roll-copy="" className="gap-2">
                    <Link2 aria-hidden="true" />
                    {tr('copyLink')}
                </Button>
                <FieldHelp text={tr('help')} />
            </div>
            {level && <LevelCard level={level} locked={locked.has(0)} onLock={lock(0)} onReroll={reroll(0)} />}
            <div className="@container">
                <ol className="m-0 grid list-none grid-cols-1 gap-3 p-0 @[560px]:grid-cols-2 @[1080px]:grid-cols-4">
                    {rollPlayers.map(player => (
                        <li
                            key={player}
                            data-roll-player={player}
                            className={cn(combatPanel, 'grid content-start gap-2 border-t-4 p-3')}
                            style={{borderTopColor: playerColor(player)}}
                        >
                            <h3 className="m-0 flex items-center gap-2 text-ui font-semibold">
                                <PlayerTag player={player} />
                            </h3>
                            <ul className="m-0 grid list-none gap-1 p-0">
                                {playerSlots.map(slot => {
                                    const index = rollSlotIndex(player, slot),
                                        item = pickFrom(pools[slot], seeds[index]!);
                                    return (
                                        item && (
                                            <SlotRow
                                                key={slot}
                                                slot={slot}
                                                item={item}
                                                locked={locked.has(index)}
                                                onLock={lock(index)}
                                                onReroll={reroll(index)}
                                            />
                                        )
                                    );
                                })}
                            </ul>
                        </li>
                    ))}
                </ol>
            </div>
        </div>
    );
}

export function RandomizerTool() {
    const index = useQuery(guideIndexQuery);
    const combat = useQuery(guideCombatQuery);
    const cards = useQuery({queryKey: ['library', 'cards'], queryFn: ({signal}) => loadLibraryCards(signal), staleTime: Infinity});
    const language = useLanguage();
    const search = useRouterState({select: state => state.location.search as Record<string, unknown>});
    const navigate = useNavigate();
    const seeds = useMemo(() => decodeRoll(search.roll), [search.roll]);
    const write = (next: readonly number[]) => void navigate({to: '/tools', search: {tool: 'randomizer', roll: encodeRoll(next)}, replace: true});
    // 没有结果的地址先抽一组再写回地址，此后地址就是这一组结果。
    useEffect(() => {
        if (!seeds) write(newRoll());
    }, [seeds]); // eslint-disable-line react-hooks/exhaustive-deps
    const levels = useMemo(() => index.data?.rundowns.flatMap(rundown => rundown.levels) ?? [], [index.data]);
    const thumbnails = useMemo(
        () => new Map((cards.data ?? []).flatMap(card => (card.thumbnail ? [[card.id, '/' + card.thumbnail] as const] : []))),
        [cards.data]
    );
    const pools = useMemo(() => (combat.data ? buildPools(combat.data, thumbnails, language) : null), [combat.data, thumbnails, language]);
    if (index.isError || combat.isError) return <InlineNotice tone="danger" title={t('levelGuide.reference.loadFailed')} />;
    if (!pools || !index.data || !seeds || cards.isPending) return <LoadingRows label={t('levelGuide.loading')} />;
    return <Roll levels={levels} pools={pools} seeds={seeds} onSeeds={write} />;
}
