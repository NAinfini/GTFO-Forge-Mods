import {useEffect, useMemo, useState, type ReactNode} from 'react';
import {useQuery} from '@tanstack/react-query';
import {useRouterState} from '@tanstack/react-router';
import {ChevronDown} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {Badge} from '../../shared/ui/badge.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {LoadingRows} from '../../shared/ui/loading-state.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {localText} from '../../shared/i18n/local-text.ts';
import {defaultLanguage} from '../../shared/i18n/languages.ts';
import {GuideHeader, StatValue, paragraph, Thumb, toneInk} from './guide-parts.tsx';
import {combatPageLooks} from './guide-looks.ts';
import {PlayerTag} from '../../shared/level-guide/guide-players.tsx';
import {guideCombatNotes, type GuideCombatEquipment, type GuideCombatEnemy, type GuideCombatField} from './guide-combat-data.ts';
import {
    guideCombatMeleeLoadoutNote,
    guideCombatPlansQuery,
    validateGuideCombatLoadouts,
    type GuideCombatLevelProfile,
    type GuideCombatLoadout,
    type GuideCombatPlans
} from './guide-combat-loadouts.ts';
import type {PublicLevelGuide} from '../../forge/level-guide/guide-public.ts';
import {buildGuideCombatLevelLoadouts} from './guide-combat-level-plans.ts';
import {guideCombatQuery as combatQuery, type GuideCombatReference as CombatData} from './guide-combat-reference.ts';
import {
    CombatEnemyDetails as EnemyDetails,
    CombatFields as Fields,
    CombatNotes as Notes,
    combatFieldValue as fieldValue,
    combatNumber as number,
    combatPanel as panel,
    combatSlotTone as slotTone
} from './guide-combat-parts.tsx';
import {guideEnemyVariantGroups} from './guide-enemy-stats.ts';
import {combatPages, type CombatPageReference, type CombatTab} from './guide-combat-tabs.ts';

const equipmentOf = (data: CombatData) => [...data.guns, ...data.melee, ...data.tools];

// 战斗数值按分页阅读：武器、近战、工具、敌人各一页，四人配装单独成页。
// 每一行左边是模型库里同一件东西的缩略图（统一尺寸），右边是名字和最常用的三项数值，展开看全部。

/** 行首最常用的三项：枪看单发伤害与弹量，近战看两种攻击，敌人看生命与倍率。 */
const keyFields: Record<'guns' | 'melee' | 'tools' | 'enemies', readonly string[]> = {
    guns: ['shotDamage', 'magazine', 'totalAmmo'],
    melee: ['LightAttackDamage', 'ChargedAttackDamage', 'chargeTime'],
    tools: ['damage', 'shotDamage', 'maxAmmo', 'cooldown', 'detectionRange', 'fullCharge', 'chargeTime'],
    enemies: ['health', 'weakspot', 'armor']
};
function KeyStats({fields, ids}: {fields: readonly GuideCombatField[]; ids: readonly string[]}) {
    const shown = ids
        .flatMap(id => {
            const field = fields.find(entry => entry.id === id && entry.value !== null);
            return field ? [field] : [];
        })
        .slice(0, 3);
    if (!shown.length) return null;
    return (
        <dl className="m-0 grid max-w-[640px] grid-cols-3 gap-x-5 gap-y-2 max-[600px]:grid-cols-2">
            {shown.map(field => (
                <StatValue key={field.id} label={localText(field.label)} value={fieldValue(field)} />
            ))}
        </dl>
    );
}
/** 一行可展开的条目：图、名字、副标题与关键数值；展开后是全部内容。 */
function Row({
    id,
    image,
    title,
    meta,
    stats,
    children
}: {
    id: string;
    image: ReactNode;
    title: ReactNode;
    meta?: ReactNode;
    stats?: ReactNode;
    children: ReactNode;
}) {
    return (
        <details id={id} className={cn(panel, 'group scroll-mt-6 open:border-line-strong')}>
            <summary className="grid cursor-pointer list-none grid-cols-[96px_minmax(0,1fr)_20px] items-center gap-4 p-3 outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent max-[600px]:grid-cols-[64px_minmax(0,1fr)_20px] max-[600px]:gap-3 [&::-webkit-details-marker]:hidden">
                {image}
                <span className="grid min-w-0 gap-1.5">
                    <span className="flex min-w-0 flex-wrap items-baseline gap-x-2.5 gap-y-1">{title}</span>
                    {meta}
                    {stats}
                </span>
                <ChevronDown aria-hidden="true" className="size-4 text-fg-3 transition-transform duration-(--ui-dur-fast) group-open:rotate-180" />
            </summary>
            <div className="grid gap-4 border-t border-line p-4">{children}</div>
        </details>
    );
}

function EquipmentRow({equipment, tab}: {equipment: GuideCombatEquipment; tab: 'guns' | 'melee' | 'tools'}) {
    const lead = equipment.models[0]!,
        skins = equipment.models.length > 1;
    return (
        <Row
            id={'equipment-' + equipment.id}
            image={<Thumb src={lead.thumbnail} alt={lead.name} />}
            title={
                <>
                    <strong className="text-section font-semibold text-fg-1">{localText(equipment.name)}</strong>
                    <Badge variant={slotTone[equipment.slot] ?? 'neutral'} size="sm">
                        {t('levelGuide.reference.slot.' + equipment.slot)}
                    </Badge>
                </>
            }
            meta={
                <span className="truncate text-ui-sm text-fg-2">
                    {skins
                        ? t('levelGuide.reference.skinCount', {count: equipment.models.length}) + ' · ' + equipment.models.map(model => model.name).join(' / ')
                        : lead.name}
                </span>
            }
            stats={<KeyStats fields={equipment.fields} ids={keyFields[tab]} />}
        >
            {skins && (
                <section aria-label={t('levelGuide.reference.skins')}>
                    <h3 className="m-0 mb-3 text-ui font-semibold text-fg-1">{t('levelGuide.reference.skins')}</h3>
                    <ul className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(140px,180px))] gap-3 p-0">
                        {equipment.models.map(model => (
                            <li key={model.templateId} className="grid gap-1.5">
                                <Thumb src={model.thumbnail} alt={model.name} size="card" />
                                <span className="text-ui-sm text-fg-1">{model.name}</span>
                            </li>
                        ))}
                    </ul>
                    <p className="mb-0 mt-3 text-ui-sm text-fg-3">{t('levelGuide.reference.skinsShareStats')}</p>
                </section>
            )}
            <Fields fields={equipment.fields} />
            <Notes notes={equipment.notes} />
        </Row>
    );
}

function EnemyRow({enemy}: {enemy: GuideCombatEnemy}) {
    const variants = guideEnemyVariantGroups(enemy);
    const healths = [...new Set(variants.map(variant => variant.health).filter((health): health is number => health !== null))].sort((a, b) => a - b);
    const healthField = enemy.fields.find(field => field.id === 'health'),
        health = healthField?.value;
    const healthLabel = healths.length > 1 ? number(healths[0]!) + '–' + number(healths.at(-1)!) : typeof health === 'number' ? number(health) : '';
    return (
        <Row
            id={'enemy-reference-' + enemy.id}
            image={<Thumb src={enemy.thumbnail} alt={localText(enemy.name)} />}
            title={<strong className="text-section font-semibold text-fg-1">{localText(enemy.name)}</strong>}
            stats={
                <dl className="m-0 grid max-w-[640px] grid-cols-3 gap-x-5 gap-y-2 max-[600px]:grid-cols-2">
                    {healthLabel && <StatValue label={healthField ? localText(healthField.label) : 'HP'} value={healthLabel + ' HP'} />}
                    {keyFields.enemies
                        .filter(id => id !== 'health')
                        .flatMap(id => {
                            const field = enemy.fields.find(entry => entry.id === id && entry.value !== null);
                            return field ? [field] : [];
                        })
                        .map(field => (
                            <StatValue key={field.id} label={localText(field.label)} value={fieldValue(field)} />
                        ))}
                </dl>
            }
        >
            <EnemyDetails enemy={enemy} />
        </Row>
    );
}

/** 四人配装。flat：关卡弹窗里的一两份配装直接展开平铺；配装页的完整清单每份可收起。 */
function TeamLoadouts({
    data,
    plans,
    loadouts,
    flat = false
}: {
    data: CombatData;
    plans?: readonly GuideCombatLevelProfile[];
    loadouts: readonly GuideCombatLoadout[];
    flat?: boolean;
}) {
    const equipment = equipmentOf(data);
    const item = (id: number) => equipment.find(row => row.id === id);
    const Shell = flat ? 'section' : 'details',
        Head = flat ? 'div' : 'summary';
    return (
        <>
            <p className={paragraph}>{localText(guideCombatMeleeLoadoutNote)}</p>
            <div className="grid gap-3">
                {loadouts.map((loadout, planIndex) => (
                    <Shell key={loadout.id} id={'loadout-' + loadout.id} className={cn(panel, 'group scroll-mt-6')}>
                        <Head
                            className={cn(
                                'flex items-start justify-between gap-4 p-4 max-[600px]:p-3',
                                !flat &&
                                    'cursor-pointer list-none outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden'
                            )}
                        >
                            <span className="grid min-w-0 flex-1 gap-3">
                                <span className="grid gap-1.5">
                                    <span className="flex flex-wrap items-center gap-2">
                                        <strong className="text-section font-semibold text-fg-1">{localText(loadout.title)}</strong>
                                        {plans && (
                                            <Badge variant={planIndex === 0 ? 'info' : 'neutral'} size="sm">
                                                {t(planIndex === 0 ? 'guideCombatData.first_loadout' : 'guideCombatData.conditional_alternative')}
                                            </Badge>
                                        )}
                                    </span>
                                    <span className="leading-[1.65] text-fg-2">{localText(plans?.[planIndex]?.scope ?? loadout.reason)}</span>
                                </span>
                                {/* 收起时也看得到四个人各自的职责和带的工具：P1–P4 用和攻略图一样的队员色。 */}
                                {/* 平铺时下面就是四人的完整卡片，不再重复这一行摘要。 */}
                                {!flat && (
                                    <span className="grid grid-cols-2 gap-2">
                                        {loadout.players.map((player, index) => {
                                            const tool = item(player.toolId);
                                            return (
                                                <span
                                                    key={index}
                                                    className="grid min-w-0 grid-cols-[36px_minmax(0,1fr)] items-center gap-2 rounded-control border border-line bg-raised p-1.5"
                                                >
                                                    <Thumb src={tool?.models[0]!.thumbnail ?? null} alt={tool ? localText(tool.name) : ''} size="mini" />
                                                    <span className="grid min-w-0 justify-items-start gap-0.5">
                                                        <PlayerTag player={index + 1} />
                                                        <span className="text-ui-sm text-fg-1">{localText(player.role)}</span>
                                                        {tool && <span className="text-ui-sm text-fg-2">{localText(tool.name)}</span>}
                                                    </span>
                                                </span>
                                            );
                                        })}
                                    </span>
                                )}
                            </span>
                            {!flat && (
                                <ChevronDown
                                    aria-hidden="true"
                                    className="mt-1 size-4 shrink-0 text-fg-3 transition-transform duration-(--ui-dur-fast) group-open:rotate-180"
                                />
                            )}
                        </Head>
                        <div className="@container grid gap-4 border-t border-line p-4">
                            {!plans && <p className="m-0 text-ui-sm leading-[1.65] text-fg-2">{localText(loadout.examples)}</p>}
                            {/* Four players: one row of four, two rows of two, or one column — never three and one. */}
                            <ol className="m-0 grid list-none grid-cols-1 gap-3 p-0 @[560px]:grid-cols-2 @[1120px]:grid-cols-4">
                                {loadout.players.map((player, index) => (
                                    <li key={index} className="grid content-start gap-3 rounded-control border border-line p-3">
                                        <h3 className="m-0 flex flex-wrap items-center gap-2 text-ui font-semibold">
                                            <PlayerTag player={index + 1} />
                                            <Badge variant="neutral" size="md">
                                                {t('levelGuide.reference.player', {number: index + 1})}
                                            </Badge>
                                            {localText(player.role)}
                                        </h3>
                                        <ul className="m-0 grid list-none gap-2 p-0">
                                            {(
                                                [
                                                    ['main', player.mainId],
                                                    ['special', player.specialId],
                                                    ['tool', player.toolId],
                                                    ['melee', player.meleeId]
                                                ] as const
                                            ).map(([slot, id]) => {
                                                const row = item(id);
                                                return (
                                                    <li key={slot} className="grid grid-cols-[48px_minmax(0,1fr)] items-center gap-3">
                                                        <Thumb src={row?.models[0]!.thumbnail ?? null} alt={row ? localText(row.name) : ''} size="small" />
                                                        <span className="grid min-w-0">
                                                            <span className={cn('text-ui-sm', toneInk[slotTone[slot]!])}>
                                                                {t('levelGuide.reference.slot.' + slot)}
                                                            </span>
                                                            {row && <span className="truncate text-ui text-fg-1">{localText(row.name)}</span>}
                                                        </span>
                                                    </li>
                                                );
                                            })}
                                        </ul>
                                        <p className="m-0 text-ui-sm leading-[1.65] text-fg-2">{localText(player.reason)}</p>
                                    </li>
                                ))}
                            </ol>
                            <div>
                                <h3 className="m-0 mb-2 text-ui font-semibold">{t('levelGuide.reference.substitutions')}</h3>
                                <ul className="m-0 grid list-disc gap-2 pl-5 text-ui leading-[1.65] text-fg-2">
                                    {loadout.substitutions.map((text, index) => (
                                        <li key={index}>{localText(text)}</li>
                                    ))}
                                </ul>
                            </div>
                        </div>
                    </Shell>
                ))}
            </div>
        </>
    );
}

/** 关卡配装弹窗的内容：读者打开弹窗时才加载这一块、去取数值目录。弹窗里每份配装直接平铺，不再套折叠。 */
export function GuideLevelLoadouts({level, guide, plans}: {level: string; guide: PublicLevelGuide; plans: GuideCombatPlans}) {
    const query = useQuery(combatQuery);
    const validation = useMemo(() => {
        if (!query.data) return null;
        try {
            return {loadouts: buildGuideCombatLevelLoadouts(level, guide, plans, equipmentOf(query.data))};
        } catch (error) {
            return {error};
        }
    }, [level, guide, plans, query.data]);
    useEffect(() => {
        if (validation && 'error' in validation) console.error(validation.error);
    }, [validation]);
    return query.isError || (validation && 'error' in validation) ? (
        <InlineNotice tone="danger" title={t('levelGuide.reference.loadFailed')} />
    ) : query.data && validation?.loadouts ? (
        <TeamLoadouts data={query.data} plans={plans.levels[level]} loadouts={validation.loadouts} flat />
    ) : (
        <LoadingRows label={t('levelGuide.loading')} />
    );
}

function Catalog({data, tab}: {data: CombatData; tab: 'guns' | 'melee' | 'tools' | 'enemies'}) {
    const [search, setSearch] = useState('');
    const needle = search.trim().toLocaleLowerCase();
    const matches = (...values: string[]) => !needle || values.join(' ').toLocaleLowerCase().includes(needle);
    const rows =
        tab === 'enemies'
            ? data.enemies
                  .filter(row => matches(localText(row.name), localText(row.name, defaultLanguage), ...row.variants.map(variant => variant.name)))
                  .map(row => <EnemyRow key={row.id} enemy={row} />)
            : data[tab]
                  .filter(row => matches(localText(row.name), localText(row.name, defaultLanguage), ...row.models.map(model => model.name)))
                  .map(row => <EquipmentRow key={row.id} equipment={row} tab={tab} />);
    return (
        <>
            <p className={paragraph}>{localText(guideCombatNotes[tab])}</p>
            <div className="mb-4 flex flex-wrap items-center gap-3">
                <SearchInput
                    className="max-w-md"
                    value={search}
                    onValueChange={setSearch}
                    label={t('levelGuide.reference.searchCombat')}
                    clearLabel={t('levelGuide.railSearchClear')}
                    placeholder={t('levelGuide.reference.searchCombat')}
                    count={<span className="font-mono text-ui-sm text-fg-3 tabular-nums">{rows.length}</span>}
                />
            </div>
            <div className="grid gap-2">{rows}</div>
            {!rows.length && <p className={paragraph}>{t('levelGuide.reference.noResults')}</p>}
        </>
    );
}

function GuideCombatReference({tab}: {tab: CombatTab}) {
    const query = useQuery(combatQuery);
    const plans = useQuery({...guideCombatPlansQuery, enabled: tab === 'loadouts'});
    // 配装页的每个槽位都要对得上当前原版装备目录；对不上就整页报加载失败，错误报到控制台。
    const loadouts = useMemo(() => {
        if (!query.data || !plans.data) return null;
        try {
            validateGuideCombatLoadouts(equipmentOf(query.data), plans.data.loadouts);
            return {loadouts: plans.data.loadouts};
        } catch (error) {
            return {error};
        }
    }, [query.data, plans.data]);
    useEffect(() => {
        if (loadouts && 'error' in loadouts) console.error(loadouts.error);
    }, [loadouts]);
    const hash = useRouterState({select: state => state.location.hash});
    const ready = !!query.data && (tab !== 'loadouts' || !!loadouts);
    useEffect(() => {
        if (hash && ready) {
            const target = document.getElementById(hash);
            if (target instanceof HTMLDetailsElement) target.open = true;
            target?.scrollIntoView({block: 'start'});
            target?.focus({preventScroll: true});
        }
    }, [hash, ready, tab]);
    return query.isError || (tab === 'loadouts' && (plans.isError || (loadouts && 'error' in loadouts))) ? (
        <InlineNotice tone="danger" title={t('levelGuide.reference.loadFailed')} />
    ) : !query.data ? (
        <LoadingRows label={t('levelGuide.loading')} />
    ) : tab === 'loadouts' ? (
        loadouts?.loadouts ? (
            <div id="guide-team-loadouts">
                <TeamLoadouts data={query.data} loadouts={loadouts.loadouts} />
            </div>
        ) : (
            <LoadingRows label={t('levelGuide.loading')} />
        )
    ) : (
        <Catalog key={tab} data={query.data} tab={tab} />
    );
}

export function GuideCombatPage({reference}: {reference: CombatPageReference}) {
    const page = combatPages.find(page => page.reference === reference)!;
    return (
        <article
            data-guide-reference={reference}
            className="mx-auto w-full min-w-0 max-w-[76em] py-9 text-doc wrap-anywhere text-fg-1 max-[1050px]:pt-5 max-[1050px]:pb-8"
        >
            <GuideHeader look={combatPageLooks[page.category]} title={t('levelGuide.reference.combatCategory.' + page.category)} />
            <GuideCombatReference tab={page.category} />
        </article>
    );
}
