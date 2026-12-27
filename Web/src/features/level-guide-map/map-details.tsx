import {memo, useMemo, type ReactNode} from 'react';
import {FileText, type LucideIcon} from 'lucide-react';
import {getLanguage, t as translate} from '../../shared/i18n/i18n.ts';
import {layoutDoorName} from './map-terrain-details.tsx';
import {mapObjectIcons, resourceIcons, resourceKinds} from './guide-icons.ts';
import {formatMapObjectAddress, parseMapObjectAddress} from '../../forge/map-object-address.ts';
import {layoutItemKey, type LayoutDoor, type LayoutWarp, type LayoutZone} from '../../forge/level-guide/guide-layout.ts';
import type {PublicLevelGuide, PublicText} from '../../forge/level-guide/guide-public.ts';
import {pick} from '../../shared/level-guide/guide-data.ts';
import {dimensionName, guideBulkheadPlan, guideItemDescription, guideZoneItemGroups, isStaticZone, keyJobLabel, keyJobUse, zoneTitle} from './map-model.ts';
import type {MapStep} from './map-steps.ts';
import {cellNumberColor, pairLabel, type CellAssignment} from './map-dependencies.ts';
import {chipIcon, chipName} from './map-facts.ts';
import type {MapChip, MapMechanism, MapModel} from './map-types.ts';
import {adviceIcon, bulkheadIcons, defenseIcons, guideChipColor, guideMarkerColors, mechanismIcons, respawnIcon, tacticIcons} from './map-symbols.ts';
import {alarmTag, enemyName, formatNumber, nameList as list} from './map-format.ts';
import {EventEffects, eventTiming} from './map-effects.tsx';
import {defensePlace, doorDefense, type ZoneTacticView} from './map-tactics.ts';

type Props = {
    address: string;
    model: MapModel;
    guide?: PublicLevelGuide;
    compact?: boolean;
    onSelect?: (address: string) => void;
    /** 所选路线（walk 或过法 id）与它的逐区打法；动画投影给出需要游戏内触发的刷怪与定点刷敌。 */
    route?: string;
    zoneTactics?: ReadonlyMap<string, ZoneTacticView>;
    /** 页面当前推演的步骤与当前步：钥匙用途与地图、步骤卡读同一份，隐藏任务层或改检查点答案后也一致。 */
    steps: MapStep[];
    activeStep?: string;
};
type Ctx = Omit<Props, 'address'>;
const t = (key: string, params: Record<string, unknown> = {}) =>
    translate(key, Object.fromEntries(Object.entries(params).map(([name, value]) => [name, typeof value === 'number' ? formatNumber(value) : value])));
const copy = (key: string, params?: Record<string, unknown>) => t('levelGuide.levelGuideMap.detail.' + key, params);
const card = (key: string, params?: Record<string, unknown>) => t('levelGuide.levelGuideMap.card.' + key, params);

function Section({title, children}: {title: string; children?: ReactNode}) {
    return (
        <section className="gm-card-section">
            <h3>{title}</h3>
            {children}
        </section>
    );
}
function Row({
    icon: Glyph,
    tone,
    color,
    children
}: {
    icon: LucideIcon;
    tone?: 'danger' | 'accent' | 'muted' | 'ok' | 'warn';
    color?: string;
    children: ReactNode;
}) {
    return (
        <div className="gm-card-row" data-tone={tone} style={color ? ({'--c': color} as never) : undefined}>
            <Glyph aria-hidden="true" />
            <div>{children}</div>
        </div>
    );
}
function Link({address, label, onSelect}: {address: string; label: string; onSelect?: Props['onSelect']}) {
    return onSelect ? (
        <button type="button" className="gm-card-link" onClick={() => onSelect(address)}>
            {label}
        </button>
    ) : (
        <span>{label}</span>
    );
}
const zoneName = (model: MapModel, address: string) => {
    const zone = model.byAddress.get(address)?.zone;
    return zone ? zoneTitle(zone) : '';
};
const doorName = layoutDoorName;
const terminalName = (model: MapModel, address: string) => {
    const parsed = parseMapObjectAddress(address);
    if (parsed?.category !== 'terminal') return '';
    const zone = model.byAddress.get(formatMapObjectAddress({category: 'zone', dimension: parsed.dimension, layer: parsed.layer, zone: parsed.zone}))?.zone;
    return zone ? t('levelGuide.object.terminal', {zone: zone.zone, number: parsed.placementIndex + 1}) : '';
};
const itemName = (model: MapModel, chip: MapChip) => {
    const item = chip.itemIndex === undefined ? undefined : model.layout.items[chip.itemIndex];
    if (item?.kind === 'power-cell') return t('levelGuide.guideContent.' + (item.target.startsWith('objective/') ? 'objectiveCell' : 'supplyCell'));
    if (item?.objectiveKind === 'hsu' && model.layout.objectiveNeeds?.some(need => need.target === item.target && need.hsu))
        return t('levelGuide.guideContent.hsuProcessor');
    return chipName(chip, item);
};
const targetName = (model: MapModel, address: string) => {
    const mechanism = model.mechanisms.find(entry => entry.address === address);
    if (mechanism) return mechanism.label + ' · ' + zoneName(model, mechanism.zone);
    const chip = model.chips.find(entry => entry.address === address);
    return chip
        ? itemName(model, chip) + ' · ' + zoneName(model, chip.zone)
        : address.startsWith('objective/')
          ? t('levelGuide.object.' + address.replace('/', '.'))
          : doorName(model, address);
};
const totalObjects = (item: {count: number; generatorsPerCluster?: number}) => item.count * (item.generatorsPerCluster ?? 1);

/** 以原始宿主筛选；任务效果只能借物品卡查看，不能改写为这件物品的触发。 */
function Effects({source, ctx, objectiveContext = false}: {source: string; ctx: Ctx; objectiveContext?: boolean}) {
    const effects = ctx.model.layout.effects;
    if (effects === undefined) return <p className="gm-card-note">{t('levelGuide.levelGuideMap.effect.unavailable')}</p>;
    const entries = effects.filter(effect => effect.source === source);
    if (!entries.length) return null;
    return (
        <>
            {objectiveContext && (
                <p className="gm-card-note">
                    {t('levelGuide.levelGuideMap.effect.objectiveContext')}{' '}
                    <Link address={source} label={t('levelGuide.object.' + source.replace('/', '.'))} onSelect={ctx.onSelect} />
                </p>
            )}
            <EventEffects effects={entries} zoneName={address => zoneName(ctx.model, address)} dimensionName={dimensionName} onSelect={ctx.onSelect} />
        </>
    );
}

/** 扫描段的读法：由原生块名里的词组合，「SecurityScan_Big_RequireAll」→「全员大圈」。 */
function scanSegmentName(kind: string): string {
    const size = /Bigger/.test(kind) ? 'bigger' : /Big/.test(kind) ? 'big' : /Medium/.test(kind) ? 'medium' : /Small/.test(kind) ? 'small' : '';
    const parts = [/RequireAll/.test(kind) && 'all', /Sustained/.test(kind) && 'sustained', /Moving/.test(kind) && 'moving', size && 'size.' + size]
        .filter(Boolean)
        .map(part => card('scan.' + part));
    const shape = /Cluster/.test(kind) ? card(/Six/.test(kind) ? 'scan.clusterSix' : 'scan.cluster') : card('scan.circle');
    return [...parts, shape].reduce((a, b) => t('glance.scanPartJoin', {a, b}));
}
function scanSequence(scan: NonNullable<LayoutDoor['scan']>) {
    const runs: {name: string; count: number}[] = [];
    for (const component of scan.components) {
        const name = scanSegmentName(component.kind),
            last = runs.at(-1);
        if (last?.name === name) last.count++;
        else runs.push({name, count: 1});
    }
    return runs;
}

function enemyAmount(amount: LayoutZone['enemies'][number]['amount']) {
    if (amount.kind === 'tier') return card('tier.' + amount.tier);
    return amount.min === amount.max ? card('enemyExact', {count: amount.min}) : card('enemyEstimate', {min: amount.min, max: amount.max});
}

const waveSpawnText = (kind: NonNullable<NonNullable<NonNullable<LayoutDoor['scan']>['waves']>['spawn']>['kind']) =>
    t(
        'levelGuide.stepEffect.' +
            (kind === 'OnSpawnPoints'
                ? 'fixedSpawn'
                : kind === 'FromElevatorDirection'
                  ? 'spawnElevator'
                  : kind.startsWith('InSuppliedCourseNode')
                    ? 'spawnReference'
                    : 'spawnRelative')
    );

/** 血门的一组敌人：「白皮、菜花 · 约 3–6 只」。 */
const bloodGroup = (group: NonNullable<NonNullable<LayoutDoor['bloodDoor']>['front']>) =>
    [group.types.length ? list(group.types.map(enemyName)) : '', enemyAmount(group.amount)].filter(Boolean).join(' · ');

function DoorFacts({door, ctx}: {door: LayoutDoor; ctx: Ctx}) {
    const {model, onSelect} = ctx;
    const keyIdentity = model.keyIdentities.get(door.address);
    const terminalCondition = door.lock.kind === 'locked' && model.relations.some(relation => relation.kind === 'terminal' && relation.target === door.address);
    const lockIcon =
        door.lock.kind === 'keycard'
            ? mapObjectIcons.keycard
            : door.lock.kind === 'generator'
              ? mapObjectIcons.generator
              : terminalCondition
                ? mechanismIcons.terminal
                : door.lock.kind === 'locked'
                  ? mapObjectIcons.locked
                  : mapObjectIcons.door;
    const lock = door.lock.kind === 'generator' ? copy('lock.generator', {count: door.lock.cells}) : copy('lock.' + door.lock.kind);
    const waves = door.scan?.waves;
    return (
        <>
            <Row icon={lockIcon} color={keyIdentity?.color} tone={door.lock.kind === 'none' ? 'muted' : undefined}>
                {copy('gate.' + (model.bulkheadGates.has(door.address) ? 'bulkhead' : door.gate))} · {lock}
                {keyIdentity && ' · ' + keyIdentity.id}
                {door.lock.kind === 'generator' && (
                    <span className="gm-card-sub">
                        {card('generatorIn')} <Link address={door.lock.zone} label={zoneName(model, door.lock.zone)} onSelect={onSelect} />
                    </span>
                )}
            </Row>
            {door.scan && (
                <Row icon={door.scan.alarm ? mapObjectIcons.alarm : mapObjectIcons.scan} tone={door.scan.alarm ? 'danger' : undefined}>
                    <span className="gm-card-strong">
                        {door.scan.alarm ? card('alarmLevel', {level: alarmTag(door.scan.alarmClass) || '—'}) : copy('scan.plain')}
                    </span>
                    <span className="gm-card-sub gm-mono">
                        {door.scan.alarmClass} · {t('levelGuide.alarm.scanCount', {count: door.scan.scanCount})}
                    </span>
                    <ol className="gm-scan-steps">
                        {scanSequence(door.scan).map((run, index) => (
                            <li key={index}>
                                {run.name}
                                {run.count > 1 && <span className="gm-mono"> ×{formatNumber(run.count)}</span>}
                            </li>
                        ))}
                    </ol>
                </Row>
            )}
            {door.bloodDoor && (
                <Row icon={mapObjectIcons.bloodDoor} tone="danger">
                    <span className="gm-card-strong">{door.bloodDoor.front || door.bloodDoor.behind ? card('bloodDoor') : card('bloodDoorEmpty')}</span>
                    {door.bloodDoor.front && <span className="gm-card-sub">{card('bloodFront', {enemies: bloodGroup(door.bloodDoor.front)})}</span>}
                    {door.bloodDoor.behind && (
                        <span className="gm-card-sub">
                            {card('bloodBehind', {enemies: bloodGroup(door.bloodDoor.behind), count: door.bloodDoor.behindCount})}
                        </span>
                    )}
                </Row>
            )}
            {waves && (
                <Row icon={mapObjectIcons.enemy} tone="danger">
                    <span className="gm-card-strong">{t('levelGuide.guideContent.' + (waves.points.total === null ? 'ongoingWave' : 'finiteWave'))}</span>
                    {waves.stopOnScanComplete && <span className="gm-card-sub">{t('levelGuide.guideContent.scanStopsWave')}</span>}
                    <span className="gm-card-sub">
                        {card(waves.points.total === null ? (waves.stopOnScanComplete ? 'waveContinuousScan' : 'waveContinuous') : 'waveTotal', {
                            total: waves.points.total ?? 0
                        })}
                    </span>
                    <span className="gm-card-sub">{card('wavePoints', {start: waves.points.perWave.start, end: waves.points.perWave.end})}</span>
                    <span className="gm-card-sub">{card('waveWait', {start: waves.pauseBeforeStart, min: waves.wavePause.min, max: waves.wavePause.max})}</span>
                    {waves.pauseBetweenGroups > 0 && <span className="gm-card-sub">{card('waveGroupWait', {seconds: waves.pauseBetweenGroups})}</span>}
                    <span className="gm-card-sub">{waveSpawnText(waves.spawn.kind)}</span>
                    {waves.types.length > 0 && <span className="gm-card-sub">{list(waves.types.map(enemyName))}</span>}
                    {waves.points.total !== null && !waves.stopOnScanComplete && <span className="gm-card-sub">{card('keepsSpawning')}</span>}
                    {waves.terminalZone && (
                        <span className="gm-card-sub">
                            {card('terminalStops')} <Link address={waves.terminalZone} label={zoneName(model, waves.terminalZone)} onSelect={onSelect} />
                        </span>
                    )}
                </Row>
            )}
        </>
    );
}

function Sources({chips, ctx, title}: {chips: MapChip[]; ctx: Ctx; title: string}) {
    const {model, onSelect} = ctx;
    const groups = new Map<number, MapChip[]>();
    for (const chip of chips) if (chip.itemIndex !== undefined) groups.set(chip.itemIndex, [...(groups.get(chip.itemIndex) ?? []), chip]);
    if (!groups.size) return null;
    return (
        <Section title={title}>
            {[...groups.values()].map(members => {
                const first = members[0]!,
                    item = model.layout.items[first.itemIndex!]!,
                    locations = members.filter((chip, index) => members.findIndex(other => other.zone === chip.zone) === index);
                return (
                    <Row key={first.itemIndex} icon={chipIcon(first, model.layout.items)} color={guideChipColor(first)}>
                        <span className="gm-card-strong">
                            {item.generatorsPerCluster ? (
                                copy('clusterGenerators', {clusters: item.count, generators: totalObjects(item)})
                            ) : (
                                <>
                                    {itemName(model, first)} <span className="gm-mono">×{formatNumber(item.count)}</span>
                                </>
                            )}
                        </span>
                        <span className="gm-card-sub">
                            {locations.length > 1 ? card('oneOf') : card('in')}{' '}
                            {locations.map((chip, index) => (
                                <span key={chip.zone}>
                                    {index > 0 ? t('levelGuide.item.or') : ''}
                                    <Link address={chip.zone} label={zoneName(model, chip.zone)} onSelect={onSelect} />
                                </span>
                            ))}
                        </span>
                    </Row>
                );
            })}
        </Section>
    );
}

function RouteNotes({address, ctx}: {address: string; ctx: Ctx}) {
    const {guide} = ctx;
    if (ctx.compact) return null;
    const route = guide?.sections.route,
        map = guide?.sections.map;
    const selectedPlan = map?.status === 'ready' ? map.plans.find(plan => plan.strategy === ctx.route) : undefined;
    const steps = ctx.steps.filter(step => step.zones.includes(address) || step.targets.some(at => at.address === address));
    const alarm = route?.status === 'ready' ? route.alarms.find(entry => entry.door.address === address) : undefined;
    // 通关流程本身的战术标注在前，再是各种过法的；几种过法常写同一条战术，同样的话只列一次。
    const tactics = (map?.status === 'ready' ? [...map.tactics, ...(selectedPlan?.tactics ?? [])].filter(tactic => tactic.at.address === address) : []).filter(
        (tactic, index, list) => list.findIndex(other => other.kind === tactic.kind && other.note.zh === tactic.note.zh) === index
    );
    return (
        <>
            {alarm && (
                <Section title={t('levelGuide.alarm.title')}>
                    <dl className="gm-card-notes">
                        {(
                            [
                                ['scans', alarm.scans],
                                ['enemies', alarm.enemies],
                                ['waves', alarm.waves]
                            ] as const
                        ).map(([key, value]) => (
                            <div key={key}>
                                <dt>{t('levelGuide.alarm.' + key)}</dt>
                                <dd>{pick(value)}</dd>
                            </div>
                        ))}
                    </dl>
                </Section>
            )}
            {steps.length > 0 && (
                <Section title={copy('route')}>
                    <ol className="gm-card-steps">
                        {steps.map(step => (
                            <li key={step.key} data-guide-route-step={step.key} data-step-number={step.optional ? 'optional' : step.number}>
                                <span className="gm-mono">{step.optional ? t('levelGuide.guideContent.optional') : formatNumber(step.number)}</span>
                                {step.text && pick(step.text)}
                            </li>
                        ))}
                    </ol>
                </Section>
            )}
            {tactics.length > 0 && (
                <Section title={copy('tactics')}>
                    <ul className="gm-card-steps">
                        {tactics.map((tactic, index) => (
                            <li key={index}>
                                <span>{t('levelGuide.tactic.' + tactic.kind)}</span>
                                {pick(tactic.note)}
                            </li>
                        ))}
                    </ul>
                </Section>
            )}
        </>
    );
}

/** 同一目标事件表里常有几条一模一样的跃迁（同时机、同目的地、同延迟），玩家看来是一次，只列一条。 */
export const distinctWarps = (warps: LayoutWarp[]) =>
    warps.filter(
        (warp, index) =>
            warps.findIndex(
                other =>
                    other.kind === warp.kind &&
                    other.on === warp.on &&
                    other.from === warp.from &&
                    other.dimension === warp.dimension &&
                    other.zone === warp.zone &&
                    other.delay === warp.delay &&
                    other.conditional === warp.conditional
            ) === index
    );
/** 跃迁的附注：延迟几秒、是否要满足关卡条件。 */
export const warpTiming = (warp: LayoutWarp) =>
    [warp.delay > 0 ? card('warpDelay', {seconds: warp.delay}) : '', warp.conditional ? card('warpConditional') : ''].filter(Boolean).join(' · ');
/** 目的地：落点区域确定时可以点过去；落点由游戏临场挑选时只写维度。 */
function WarpPlace({address, dimension, ctx}: {address: string | null; dimension: number; ctx: Ctx}) {
    return address ? <Link address={address} label={zoneName(ctx.model, address)} onSelect={ctx.onSelect} /> : <span>{dimensionName(dimension)}</span>;
}

/** 区域的维度跃迁：从这里出发去哪，以及从哪里、因为什么会被送到这里。 */
function Warps({zone, ctx}: {zone: LayoutZone; ctx: Ctx}) {
    const warps = distinctWarps(ctx.model.layout.warps);
    const leave = warps.filter(warp => warp.from === zone.address),
        arrive = warps.filter(warp => warp.zone === zone.address);
    if (!leave.length && !arrive.length) return null;
    return (
        <Section title={copy('warps')}>
            {leave.map((warp, index) => {
                const timing = warpTiming(warp);
                return (
                    <Row key={'leave' + index} icon={mapObjectIcons.warp} tone="accent">
                        <span className="gm-card-strong">{card('warpOn.' + warp.on)}</span>
                        <span className="gm-card-sub">
                            {card(warp.kind === 'flash' ? 'warpFlash' : 'warpGo')} <WarpPlace address={warp.zone} dimension={warp.dimension} ctx={ctx} />
                        </span>
                        {timing && <span className="gm-card-sub">{timing}</span>}
                    </Row>
                );
            })}
            {arrive.map((warp, index) => {
                const timing = warpTiming(warp);
                return (
                    <Row key={'arrive' + index} icon={mapObjectIcons.warp} tone="muted">
                        <span className="gm-card-strong">{card(warp.kind === 'flash' ? 'warpArriveFlash' : 'warpArrive')}</span>
                        <span className="gm-card-sub">
                            {card('warpOn.' + warp.on)}
                            {warp.from && (
                                <>
                                    {' · '}
                                    <Link address={warp.from} label={zoneName(ctx.model, warp.from)} onSelect={ctx.onSelect} />
                                </>
                            )}
                        </span>
                        {timing && <span className="gm-card-sub">{timing}</span>}
                    </Row>
                );
            })}
        </Section>
    );
}

const tacticColor = {sneak: 'var(--ui-info)', clear: 'var(--ui-danger)', mixed: 'var(--ui-warn)'} as const;
const names = (list: PublicText[]) => list.map(name => pick(name)).join(t('glance.listSeparator'));

/** 区域建议（区域本身的属性）与所选路线在这一区的打法分开列：建议在前，写明理由；打法写这条路线要处理和放过的敌人。资料出处不显示给玩家。 */
function ZoneApproach({zone, ctx}: {zone: LayoutZone; ctx: Ctx}) {
    const tactic = ctx.zoneTactics?.get(zone.address),
        advice = zone.sneakRecommended;
    if (advice !== true && advice !== null && !tactic) return null;
    return (
        <Section title={copy('approach')}>
            {advice === true && (
                <Row icon={adviceIcon} tone="ok">
                    <span className="gm-card-strong">{t('levelGuide.zoneAdvice.sneakRecommended')}</span>
                    {(zone.sneakReasons ?? []).map(reason => (
                        <span key={reason} className="gm-card-sub">
                            {t('levelGuide.zoneAdvice.reason.' + reason)}
                        </span>
                    ))}
                </Row>
            )}
            {tactic && (
                <Row icon={tacticIcons[tactic.kind]} color={tacticColor[tactic.kind]}>
                    <span className="gm-card-strong">
                        {t('levelGuide.levelGuideMap.routeTactic')} · {t('levelGuide.zoneTactic.' + tactic.kind)}
                    </span>
                    {pick(tactic.note) && <span className="gm-card-sub">{pick(tactic.note)}</span>}
                </Row>
            )}
            {tactic?.kills.map((kill, index) => (
                <Row key={'kill' + index} icon={kill.condition ? tacticIcons.conditional : mapObjectIcons.enemy} tone={kill.condition ? 'warn' : 'danger'}>
                    <span className="gm-card-strong">{copy('labelled', {label: t('levelGuide.zoneTactic.kills'), text: names(kill.names)})}</span>
                    <span className="gm-card-sub">
                        {copy('killScope.' + kill.scope)} · {copy(kill.required ? 'killRequired' : 'killOptional')}
                    </span>
                    {kill.condition && (
                        <span className="gm-card-sub">{copy('labelled', {label: t('levelGuide.zoneTactic.conditional'), text: pick(kill.condition)})}</span>
                    )}
                </Row>
            ))}
            {tactic && tactic.spared.length > 0 && (
                <Row icon={tacticIcons.sneak} tone="muted">
                    <span className="gm-card-strong">{copy('labelled', {label: t('levelGuide.zoneTactic.spared'), text: names(tactic.spared)})}</span>
                </Row>
            )}
        </Section>
    );
}

/** 挂在这个区域、要在游戏里触发才发生的刷怪，和只给了原生相对位置的定点刷敌：不写成到达就刷，也不写成确切出生点。 */

function ZoneDetails({zone, ctx}: {zone: LayoutZone; ctx: Ctx}) {
    const {model} = ctx;
    const {items: chips, devices} = guideZoneItemGroups(model, zone.address);
    const bulkheads = model.bulkheadMarkers.filter(marker => marker.zone === zone.address);
    const certain = chips.filter(chip => chip.certain),
        possible = chips.filter(chip => !chip.certain);
    const resources = resourceKinds.filter(kind => zone.resources[kind] > 0);
    const logs = model.logs.get(zone.address) ?? [];
    return (
        <div className="gm-card" data-guide-detail={zone.address}>
            <header>
                <strong className={isStaticZone(zone) ? undefined : 'gm-mono'}>{zoneTitle(zone)}</strong>
                {zone.alias && <span>{zone.alias}</span>}
                <span>{t('levelGuide.levelGuideMap.layer.' + zone.layer)}</span>
            </header>
            {zone.address === model.layout.start && (
                <Row icon={mapObjectIcons.elevator} tone="accent">
                    {t('levelGuide.levelGuideMap.elevator')}
                </Row>
            )}
            <Warps zone={zone} ctx={ctx} />
            <ZoneApproach zone={zone} ctx={ctx} />
            {zone.placement.from === 'random' && !isStaticZone(zone) && <p className="gm-card-note">{copy('randomDirection')}</p>}
            {(certain.length > 0 || possible.length > 0) && (
                <Section title={copy('items')}>
                    {certain.map(chip => (
                        <Row key={chip.address} icon={chipIcon(chip, model.layout.items)} color={guideChipColor(chip)}>
                            <span className="gm-card-strong">{itemName(model, chip)}</span>
                            <span className="gm-card-sub">
                                {chip.kind === 'generator'
                                    ? copy('generatorFor', {door: doorName(model, chip.doorAddress!)})
                                    : card('certainHere', {count: chip.guaranteed})}
                            </span>
                        </Row>
                    ))}
                    {possible.map(chip => (
                        <Row key={chip.address} icon={chipIcon(chip, model.layout.items)} color={guideChipColor(chip)}>
                            <span className="gm-card-strong gm-card-possible">{itemName(model, chip)}</span>
                            <span className="gm-card-sub">
                                {card('possibleHere', {count: chip.count, zones: model.layout.items[chip.itemIndex!]!.zones.length})}
                            </span>
                        </Row>
                    ))}
                </Section>
            )}
            {devices.length > 0 && (
                <Section title={t('levelGuide.guideContent.devices')}>
                    {[...new Set(devices.map(chip => (chip.itemIndex === undefined ? chip.address : 'item/' + chip.itemIndex)))].map(key => {
                        const members = devices.filter(chip => (chip.itemIndex === undefined ? chip.address : 'item/' + chip.itemIndex) === key),
                            first = members[0]!;
                        const item = first.itemIndex === undefined ? undefined : model.layout.items[first.itemIndex];
                        return (
                            <Row key={key} icon={chipIcon(first, model.layout.items)} color={guideChipColor(first)}>
                                <span className="gm-card-strong">
                                    {item?.generatorsPerCluster
                                        ? copy('clusterGenerators', {clusters: item.count, generators: totalObjects(item)})
                                        : itemName(model, first)}
                                </span>
                                <span className="gm-card-sub">
                                    {first.kind === 'generator'
                                        ? copy('generatorFor', {door: doorName(model, first.doorAddress!)})
                                        : first.certain
                                          ? t('levelGuide.guideContent.deviceCount', {
                                                count: item?.generatorsPerCluster ? totalObjects(item) : first.guaranteed
                                            })
                                          : t('levelGuide.guideContent.deviceCandidate')}
                                </span>
                                {item && needsFor(model, item.target).map((need, index) => <NeedCounts key={index} need={need} />)}
                            </Row>
                        );
                    })}
                </Section>
            )}
            {bulkheads.length > 0 && (
                <Section title={copy('bulkheadEquipment')}>
                    {bulkheads.map(marker => (
                        <Row
                            key={marker.address}
                            icon={bulkheadIcons[marker.kind]}
                            color={guideMarkerColors[marker.kind === 'key' ? 'bulkhead-key' : 'bulkhead-controller']}
                        >
                            <Link address={marker.address} label={copy(marker.kind === 'key' ? 'bulkheadKey' : 'bulkheadController')} onSelect={ctx.onSelect} />
                        </Row>
                    ))}
                </Section>
            )}
            {zone.enemies.length > 0 && (
                <Section title={copy('enemies')}>
                    {zone.enemies.map((enemy, index) => (
                        <Row key={index} icon={mapObjectIcons.enemy} tone={/Boss|Biss|Buss/.test(enemy.difficulty) ? 'danger' : 'muted'}>
                            {enemy.types.length > 0 && <span className="gm-card-strong">{list(enemy.types.map(enemyName))}</span>}
                            <span className="gm-card-sub">
                                {enemyAmount(enemy.amount)} · {t('mapInspector.moreSettings.enum.eEnemyGroupType.' + enemy.group, {defaultValue: enemy.group})}
                            </span>
                        </Row>
                    ))}
                    {zone.respawn?.enabled && (
                        <Row icon={respawnIcon} tone="warn">
                            <span className="gm-card-strong">{t('levelGuide.levelGuideMap.respawn')}</span>
                            <span className="gm-card-sub">{copy('respawnInterval', {seconds: zone.respawn.intervalSeconds})}</span>
                        </Row>
                    )}
                </Section>
            )}
            {zone.respawn?.enabled && !zone.enemies.length && (
                <Row icon={respawnIcon} tone="warn">
                    {t('levelGuide.levelGuideMap.respawn')}
                </Row>
            )}
            {/* 图上每个区域图标在这里都有一句说明：灯、雾、终端、资源。 */}
            <Section title={copy('environment')}>
                {zone.dark ? (
                    <Row icon={mapObjectIcons.lightsOff} tone="muted">
                        {t('levelGuide.levelGuideMap.dark')}
                    </Row>
                ) : (
                    <Row icon={mapObjectIcons.lightsOn} tone="warn">
                        {t('levelGuide.levelGuideMap.lit')}
                    </Row>
                )}
                {zone.fog && (
                    <Row
                        icon={zone.fog === 'full' ? mapObjectIcons.fogFull : zone.fog === 'partial' ? mapObjectIcons.fogPartial : mapObjectIcons.fogNone}
                        tone="muted"
                    >
                        {t('levelGuide.levelGuideMap.fog.' + zone.fog)}
                    </Row>
                )}
                {zone.terminals > 0 && <Row icon={mapObjectIcons.terminal}>{copy('terminals', {count: zone.terminals})}</Row>}
                {resources.length > 0 && (
                    <ul className="gm-card-resources">
                        {resources.map(kind => {
                            const Glyph = resourceIcons[kind];
                            return (
                                <li key={kind} data-resource={kind}>
                                    <Glyph aria-hidden="true" />
                                    <span>{copy('resource.' + kind)}</span>
                                    <span className="gm-mono">{copy('resourceUses', {count: zone.resources[kind]})}</span>
                                </li>
                            );
                        })}
                    </ul>
                )}
            </Section>
            {logs.length > 0 && (
                <Section title={copy('logs')}>
                    {logs.map(log => (
                        <Row key={log.id} icon={FileText}>
                            <span className="gm-card-strong gm-mono">{log.readCommand}</span>
                            {log.achievements.length > 0 && <span className="gm-card-sub">{copy('logAchievements', {names: list(log.achievements)})}</span>}
                        </Row>
                    ))}
                    <p className="gm-card-note">{copy('logTerminal')}</p>
                </Section>
            )}
            <Effects source={zone.address} ctx={ctx} />
            <RouteNotes address={zone.address} ctx={ctx} />
        </div>
    );
}

const defenseColor = {foam: 'var(--ui-info)', sentry: 'var(--ui-warn)', mine: 'var(--ui-danger)'} as const;
/** 所选路线在这扇门的布防：哪一步（或整条路线）、种类、一侧与距离、攻略原文。 */
function DoorDefense({door, ctx}: {door: string; ctx: Ctx}) {
    const list = ctx.route ? doorDefense(ctx.model.layout, ctx.route, door) : [];
    if (!list.length) return null;
    return (
        <Section title={copy('defense')}>
            {list.map((marker, index) => {
                const place = defensePlace(ctx.model, marker);
                return (
                    <Row key={index} icon={defenseIcons[marker.kind]} color={defenseColor[marker.kind]}>
                        <span className="gm-card-strong">
                            {t('levelGuide.defense.' + marker.kind)} · {marker.step === null ? copy('defensePlan') : copy('defenseStep', {number: marker.step})}
                        </span>
                        {place && <span className="gm-card-sub">{place}</span>}
                        {!ctx.compact && <span className="gm-card-sub">{pick(marker.note)}</span>}
                    </Row>
                );
            })}
        </Section>
    );
}

function DoorDetails({zone, ctx}: {zone: LayoutZone; ctx: Ctx}) {
    const door = zone.door!,
        {model} = ctx;
    // 发电机门列分配给它的电池；其他门列指向它的钥匙卡。
    const keys =
        door.lock.kind === 'generator'
            ? []
            : model.chips.filter(chip => chip.kind !== 'generator' && model.layout.items[chip.itemIndex!]?.target === door.address);
    return (
        <div className="gm-card" data-guide-detail={door.address}>
            <header>
                <strong>{doorName(model, door.address)}</strong>
                <span>{t('levelGuide.levelGuideMap.layer.' + zone.layer)}</span>
            </header>
            <DoorFacts door={door} ctx={ctx} />
            <DoorDefense door={door.address} ctx={ctx} />
            {model.bulkheadGates.has(door.address) && (
                <Section title={copy('bulkheadEquipment')}>
                    {model.bulkheadLinks
                        .filter(link => link.kind === 'dc-gate' && link.target === door.address)
                        .map(link => (
                            <Row key={link.id} icon={bulkheadIcons.dc} color={guideMarkerColors['bulkhead-controller']}>
                                <Link address={link.source} label={copy('bulkheadController')} onSelect={ctx.onSelect} />
                            </Row>
                        ))}
                </Section>
            )}
            <Sources chips={keys} ctx={ctx} title={copy('sources')} />
            {door.lock.kind === 'generator' && <CellPlan assignments={model.cellAssignments.filter(entry => entry.door === door.address)} ctx={ctx} />}
            {model.mechanisms
                .filter(marker => marker.kind === 'terminal' && marker.terminal.controls.some(control => control.target === door.address))
                .map(marker => (
                    <Section key={marker.address} title={t('levelGuide.levelGuideMap.mechanism.terminal')}>
                        <Row icon={mechanismIcons.terminal} color={guideMarkerColors.terminal}>
                            <Link address={marker.address} label={targetName(model, marker.address)} onSelect={ctx.onSelect} />
                        </Row>
                        {marker.terminal.controls
                            .filter(control => control.target === door.address)
                            .map((control, index) => (
                                <CommandFacts key={index} control={control} />
                            ))}
                    </Section>
                ))}
            <RouteNotes address={door.address} ctx={ctx} />
        </div>
    );
}

function BulkheadDetails({address, ctx}: {address: string; ctx: Ctx}) {
    const marker = ctx.model.bulkheadMarkers.find(entry => entry.address === address);
    const {model, onSelect} = ctx;
    const keyPlan = useMemo(() => ({...guideBulkheadPlan(model, ctx.steps, ctx.activeStep), steps: ctx.steps}), [model, ctx.steps, ctx.activeStep]);
    if (!marker) return null;
    const kind = marker.kind,
        name = copy(kind === 'key' ? 'bulkheadKey' : 'bulkheadController');
    const key = kind === 'key' ? model.layout.bulkheads.keys[marker.index] : null;
    const controller = kind === 'dc' ? model.layout.bulkheads.controllers[marker.index] : null;
    const job = kind === 'key' ? keyPlan.jobs[marker.index] : undefined;
    const candidates = key?.zones ?? (controller?.zone ? [controller.zone] : []);
    const links =
        kind === 'key'
            ? keyPlan.links.filter(link => link.kind === 'key-dc' && link.source.startsWith(`bulkhead-key/${marker.index}/`))
            : model.bulkheadLinks.filter(link => link.kind === 'dc-gate' && link.source === address);
    const destination = (target: string) => {
        if (kind !== 'key') return doorName(model, target);
        const receiver = model.bulkheadMarkers.find(entry => entry.address === target);
        return copy('bulkheadController') + (receiver ? ' · ' + zoneName(model, receiver.zone) : '');
    };
    return (
        <div className="gm-card" data-guide-detail={address}>
            <header>
                <strong>{job ? keyJobLabel(job) : name}</strong>
            </header>
            {job && (
                <>
                    <p className="gm-card-note">{t('levelGuide.keyJob.native')}</p>
                    {job.pickup && (
                        <p className="gm-card-text">
                            {t('levelGuide.keyJob.pickupStep', {
                                step: keyPlan.steps.find(step => step.key === job.pickup!.step)?.number || t('levelGuide.keyJob.optionalStep'),
                                zone: zoneName(model, job.pickup.zone)
                            })}
                        </p>
                    )}
                    {job.use && (
                        <p className="gm-card-text">
                            {t(
                                keyPlan.steps.find(step => step.key === job.use!.step)?.optional
                                    ? 'levelGuide.keyJob.optionalUse'
                                    : 'levelGuide.keyJob.useStep',
                                {
                                    step: keyPlan.steps.find(step => step.key === job.use!.step)?.number ?? '',
                                    zone: zoneName(model, model.bulkheadMarkers.find(marker => marker.address === job.use!.controller)!.zone),
                                    job: job.use.layer
                                        ? t('levelGuide.keyJob.open', {layer: t('levelGuide.levelGuideMap.layer.' + job.use.layer)})
                                        : keyJobUse(job),
                                    door: job.use.gate ? doorName(model, job.use.gate) : ''
                                }
                            )}
                        </p>
                    )}
                </>
            )}
            {!(ctx.compact && kind === 'key') && (
                <Section title={copy('candidateZones')}>
                    {candidates.map(zone => (
                        <Row key={zone} icon={bulkheadIcons[kind]} color={guideMarkerColors[kind === 'key' ? 'bulkhead-key' : 'bulkhead-controller']}>
                            <Link address={zone} label={zoneName(model, zone)} onSelect={onSelect} />
                        </Row>
                    ))}
                </Section>
            )}
            {links.length > 0 && (
                <Section title={copy('target')}>
                    {links.map(link => (
                        <Row
                            key={link.id}
                            icon={kind === 'key' ? bulkheadIcons.dc : mapObjectIcons.door}
                            color={guideMarkerColors[kind === 'key' ? 'bulkhead-controller' : 'bulkhead']}
                        >
                            <Link address={link.target} label={destination(link.target)} onSelect={onSelect} />
                        </Row>
                    ))}
                </Section>
            )}
        </div>
    );
}

/** 钥匙/电池悬停只回答用在哪；搜寻、搬运和后续路线仍在点击后的完整详情里。
 *  同一个发电机的候选区用“或”连接，已知簇内的独立发电机仍各列一行。 */
function ItemUseDetails({chip, ctx}: {chip: MapChip; ctx: Ctx}) {
    const {model} = ctx,
        uses = new Map<string, string[]>();
    if (isPoolCell(model, chip))
        return (
            <div className="gm-card" data-guide-detail={chip.address}>
                <header>
                    <strong>{itemName(model, chip)}</strong>
                </header>
                <p className="gm-card-note">{guideItemDescription(model, chip, itemName(model, chip))}</p>
                <ChipCellPlan chip={chip} ctx={ctx} />
            </div>
        );
    for (const relation of model.relations.filter(entry => entry.source === chip.address)) {
        const receiver = model.chips.find(entry => entry.address === relation.target);
        const key = receiver?.itemIndex !== undefined && receiver.generatorIndex === undefined ? 'item/' + receiver.itemIndex : relation.target;
        uses.set(key, [...(uses.get(key) ?? []), relation.target]);
    }
    return (
        <div className="gm-card" data-guide-detail={chip.address}>
            <header>
                <strong>{itemName(model, chip)}</strong>
            </header>
            <p className="gm-card-note">{guideItemDescription(model, chip, itemName(model, chip))}</p>
            <Section title={copy('target')}>
                {uses.size ? (
                    [...uses].map(([key, targets]) => (
                        <Row key={key} icon={chip.kind === 'power-cell' ? mapObjectIcons.generator : mapObjectIcons.door}>
                            {t('levelGuide.item.target.' + chip.kind, {target: targets.map(target => targetName(model, target)).join(t('levelGuide.item.or'))})}
                        </Row>
                    ))
                ) : (
                    <p className="gm-card-note">{''}</p>
                )}
            </Section>
        </div>
    );
}

/** 门锁电池池里的电池（不是任务电池）。 */
const isPoolCell = (model: MapModel, chip: MapChip) => chip.kind === 'power-cell' && model.layout.items[chip.itemIndex!]?.target === 'power-cell-pool';

/** 电池分配的一行：「电池 ① → ZONE 509 的发电机（在 ZONE 506）」，下面写这块电池在哪（随机生成时列候选区）。 */
function CellPlan({assignments, ctx}: {assignments: CellAssignment[]; ctx: Ctx}) {
    const {model, onSelect} = ctx;
    if (!assignments.length) return null;
    return (
        <Section title={copy('cellPlan')}>
            {assignments.map(assignment => {
                const label = pairLabel(assignment.number),
                    gate = model.layout.zones.find(zone => zone.door?.address === assignment.door);
                return (
                    <Row key={assignment.number} icon={mapObjectIcons.powerCell} color={cellNumberColor(assignment.number)}>
                        <span className="gm-card-strong">
                            {t('levelGuide.pair.cell', {number: label, zone: gate?.zone ?? '', generator: zoneName(model, assignment.generatorZone)})}
                        </span>
                        <span className="gm-card-sub">
                            {assignment.zones.length > 1 ? card('oneOf') : card('in')}{' '}
                            {assignment.zones.map((zone, index) => (
                                <span key={zone}>
                                    {index > 0 ? t('levelGuide.item.or') : ''}
                                    <Link address={zone} label={zoneName(model, zone)} onSelect={onSelect} />
                                </span>
                            ))}
                        </span>
                    </Row>
                );
            })}
        </Section>
    );
}

/** 这个电池图标上的电池各自分给哪台发电机；同组还有没分配的就是备用电池。 */
function ChipCellPlan({chip, ctx}: {chip: MapChip; ctx: Ctx}) {
    const {model} = ctx,
        item = model.layout.items[chip.itemIndex!]!;
    const assigned = model.cellAssignments.filter(entry => entry.item === chip.itemIndex);
    return (
        <>
            <CellPlan assignments={assigned.filter(entry => entry.zones.includes(chip.zone))} ctx={ctx} />
            {assigned.length < item.count && <p className="gm-card-note">{t('levelGuide.pair.spare')}</p>}
        </>
    );
}

function ItemDetails({chip, ctx}: {chip: MapChip; ctx: Ctx}) {
    if (ctx.compact && (chip.kind === 'keycard' || chip.kind === 'power-cell')) return <ItemUseDetails chip={chip} ctx={ctx} />;
    const {model, onSelect} = ctx,
        item = model.layout.items[chip.itemIndex!]!;
    const members = model.chips
        .filter(entry => entry.itemIndex === chip.itemIndex)
        .filter((entry, index, list) => list.findIndex(other => other.zone === entry.zone) === index);
    const relations = model.relations.filter(entry => entry.source === chip.address);
    const incoming = model.relations
        .filter(entry => entry.target === chip.address)
        .flatMap(relation => model.chips.filter(entry => entry.address === relation.source));
    const note = (() => {
        const search = ctx.guide?.sections.search;
        return search?.status === 'ready' ? search.itemNotes.find(entry => entry.item === layoutItemKey(item))?.text : undefined;
    })();
    // 物品栏位只按真实物品身份写：口袋物品只计数，搬运物是手持的大件；没有物品身份时不猜。
    const slot = item.item?.inventorySlot?.name,
        needs = item.target.startsWith('objective/') ? needsFor(model, item.target, layoutItemKey(item)) : [];
    return (
        <div className="gm-card" data-guide-detail={chip.address}>
            <header>
                <strong>{itemName(model, chip)}</strong>
                <span className="gm-mono">{copy('itemTotal', {count: totalObjects(item)})}</span>
                {item.target.startsWith('objective/') && (
                    <span className="gm-task-badge" data-layer={item.target.slice(10)}>
                        {t('levelGuide.object.' + item.target.replace('/', '.'))}
                    </span>
                )}
                {(slot === 'InPocket' || slot === 'InLevelCarry') && (
                    <span className="gm-task-badge">{copy(slot === 'InPocket' ? 'pocketItem' : 'carryItem')}</span>
                )}
            </header>
            {!ctx.compact && needs.map((need, index) => <NeedCounts key={index} need={need} />)}
            {!ctx.compact && needs.flatMap((need, index) => (need.hsu ? [<HsuSteps key={'hsu' + index} hsu={need.hsu} />] : []))}
            {item.generatorsPerCluster && <p className="gm-card-note">{copy('clusterGenerators', {clusters: item.count, generators: totalObjects(item)})}</p>}
            {chip.generatorIndex !== undefined && <p className="gm-card-note">{copy('schematicGenerator')}</p>}
            <p className="gm-card-note">{guideItemDescription(model, chip, itemName(model, chip))}</p>
            {chip.objectiveKind && <p className="gm-card-note">{copy('areaPrecision')}</p>}
            <Section title={copy('candidateZones')}>
                {members.map(member => (
                    <Row key={member.address} icon={chipIcon(chip, model.layout.items)} color={guideChipColor(chip)}>
                        <span className={member.certain ? 'gm-card-strong' : 'gm-card-strong gm-card-possible'}>
                            <Link address={member.zone} label={zoneName(model, member.zone)} onSelect={onSelect} />
                        </span>
                        <span className="gm-card-sub">
                            {member.certain
                                ? card('certainHere', {count: member.guaranteed})
                                : card('possibleHere', {count: member.count, zones: members.length})}
                        </span>
                    </Row>
                ))}
                {item.maxPerZone !== undefined && members.length > 1 && <p className="gm-card-note">{copy('maxPerZone', {count: item.maxPerZone})}</p>}
                {chip.kind === 'keycard' && <p className="gm-card-note">{t('levelGuide.levelGuideMap.schematicKeyNote')}</p>}
            </Section>
            {isPoolCell(model, chip) ? (
                <>
                    <ChipCellPlan chip={chip} ctx={ctx} />
                    <p className="gm-card-note">{copy('powerCellUse')}</p>
                </>
            ) : (
                relations.length > 0 && (
                    <Section title={copy('target')}>
                        {relations.map(relation => (
                            <Row
                                key={relation.id}
                                icon={model.chips.some(entry => entry.address === relation.target) ? mapObjectIcons.generator : mapObjectIcons.door}
                            >
                                <Link address={relation.target} label={targetName(model, relation.target)} onSelect={onSelect} />
                            </Row>
                        ))}
                    </Section>
                )
            )}
            {incoming.length > 0 && <Sources chips={incoming} ctx={ctx} title={copy('batteryCandidates')} />}
            {chip.objectiveKind && item.target.startsWith('objective/') && <Effects source={item.target} ctx={ctx} objectiveContext />}
            {note && (
                <Section title={t('levelGuide.section.search')}>
                    <p className="gm-card-text">{pick(note)}</p>
                </Section>
            )}
        </div>
    );
}

function GeneratorDetails({chip, ctx}: {chip: MapChip; ctx: Ctx}) {
    const {model, onSelect} = ctx,
        zone = model.layout.zones.find(entry => entry.door?.address === chip.doorAddress)!;
    const door = zone.door!;
    return (
        <div className="gm-card" data-guide-detail={chip.address}>
            <header>
                <strong>{copy('generator')}</strong>
                <span>
                    <Link address={chip.zone} label={zoneName(model, chip.zone)} onSelect={onSelect} />
                </span>
            </header>
            <Row icon={mapObjectIcons.door}>
                {card('opens')} <Link address={door.address} label={doorName(model, door.address)} onSelect={onSelect} />
            </Row>
            {door.lock.kind === 'generator' && (
                <Row icon={mapObjectIcons.powerCell} color={guideMarkerColors['power-cell']}>
                    {copy('generatorCells', {count: door.lock.cells})}
                </Row>
            )}
            <CellPlan assignments={model.cellAssignments.filter(entry => entry.door === door.address)} ctx={ctx} />
        </div>
    );
}

type ObjectiveNeed = NonNullable<MapModel['layout']['objectiveNeeds']>[number];
/** 任务的数量：需要几件和能找到几件分开写，再写每区上限；没提供的写「未提供」，不用出生数代替需求数。 */
function NeedCounts({need}: {need: ObjectiveNeed}) {
    if (need.requiredCount === null && need.spawnCount === null && need.maxPerZone === null) return null;
    return (
        <dl className="gm-card-counts">
            {need.requiredCount !== null && (
                <div>
                    <dt>{copy('need.required')}</dt>
                    <dd>{formatNumber(need.requiredCount)}</dd>
                </div>
            )}
            {need.spawnCount !== null && (
                <div>
                    <dt>{copy('need.available')}</dt>
                    <dd>{formatNumber(need.spawnCount)}</dd>
                </div>
            )}
            {need.maxPerZone !== null && (
                <div>
                    <dt>{copy('need.perZone')}</dt>
                    <dd>{formatNumber(need.maxPerZone)}</dd>
                </div>
            )}
        </dl>
    );
}
/** HSU 这类装置：插入、激活、取回、交付按原生配置逐步写，没配置的步骤不写。 */
function HsuSteps({hsu}: {hsu: NonNullable<ObjectiveNeed['hsu']>}) {
    const steps = [
        hsu.itemFromStart && copy('hsu.insert', {item: hsu.itemFromStart.name}) + (hsu.bringItemInElevator ? ' · ' + copy('hsu.fromElevator') : ''),
        copy('hsu.activate') + (hsu.stopEnemyWavesOnActivation ? ' · ' + copy('hsu.stopWaves') : ''),
        hsu.itemAfterActivation && hsu.requireItemInExitScan && copy('hsu.retrieve', {item: hsu.itemAfterActivation.name}),
        hsu.itemAfterActivation && hsu.requireItemInExitScan && copy('hsu.deliver')
    ].filter((step): step is string => !!step);
    return (
        <Section title={copy('hsu.title')}>
            <ul className="gm-card-steps">
                {steps.map((step, index) => (
                    <li key={index}>{step}</li>
                ))}
            </ul>
        </Section>
    );
}
const needsFor = (model: MapModel, target: string, key?: string) =>
    (model.layout.objectiveNeeds ?? []).filter(need => need.target === target && (key === undefined || need.itemKeys.includes(key)));

function ObjectiveDetails({address, ctx}: {address: string; ctx: Ctx}) {
    const {model} = ctx;
    const sources = model.chips.filter(chip => chip.itemIndex !== undefined && model.layout.items[chip.itemIndex]!.target === address);
    const needs = needsFor(model, address);
    return (
        <div className="gm-card" data-guide-detail={address}>
            <header>
                <strong>{t('levelGuide.object.' + address.replace('/', '.'))}</strong>
            </header>
            <p className="gm-card-note">{copy('areaPrecision')}</p>
            {needs.map((need, index) => (
                <NeedCounts key={index} need={need} />
            ))}
            {needs.flatMap((need, index) => (need.hsu ? [<HsuSteps key={'hsu' + index} hsu={need.hsu} />] : []))}
            <Sources chips={sources} ctx={ctx} title={copy('sources')} />
            <Effects source={address} ctx={ctx} />
            <RouteNotes address={address} ctx={ctx} />
        </div>
    );
}

function TerminalDetails({address, ctx}: {address: string; ctx: Ctx}) {
    const parsed = parseMapObjectAddress(address);
    if (parsed?.category !== 'terminal') return null;
    const zoneAddress = formatMapObjectAddress({category: 'zone', dimension: parsed.dimension, layer: parsed.layer, zone: parsed.zone});
    const zone = ctx.model.byAddress.get(zoneAddress)?.zone;
    if (!zone) return null;
    return (
        <div className="gm-card" data-guide-detail={address}>
            <header>
                <strong className="gm-mono">
                    {isStaticZone(zone)
                        ? t('levelGuide.object.dimensionTerminal', {dimension: zone.dimension, number: parsed.placementIndex + 1})
                        : t('levelGuide.object.terminal', {zone: zone.zone, number: parsed.placementIndex + 1})}
                </strong>
            </header>
            <Row icon={mapObjectIcons.terminal} tone="muted">
                <Link address={zone.address} label={zoneName(ctx.model, zone.address)} onSelect={ctx.onSelect} />
            </Row>
            <Effects source={address} ctx={ctx} />
            <RouteNotes address={address} ctx={ctx} />
        </div>
    );
}

const mechanismCopy = (key: string, params?: Record<string, unknown>) => t('levelGuide.levelGuideMap.mechanism.' + key, params);
function CommandFacts({control}: {control: MapMechanism['terminal']['controls'][number]}) {
    return (
        <p className="gm-card-note">
            <span className="gm-mono">{control.command || mechanismCopy('command')}</span>
            {' · '}
            {mechanismCopy(control.operation === 'open' ? 'opensDoor' : 'unlocksDoor')}
            {' · '}
            {eventTiming({phase: control.trigger, delay: control.delay, condition: control.condition}).join(' · ')}
        </p>
    );
}

function MechanismDetails({marker, ctx}: {marker: MapMechanism; ctx: Ctx}) {
    const {model, onSelect} = ctx,
        {terminal} = marker;
    const password = terminal.password;
    const incoming = model.mechanisms.filter(entry => entry.kind === 'password' && entry.terminal.address === terminal.address);
    const candidate =
        marker.groupIndex === undefined || marker.candidateIndex === undefined
            ? undefined
            : password?.sourceGroups[marker.groupIndex]?.candidates[marker.candidateIndex];
    return (
        <div className="gm-card" data-guide-detail={marker.address}>
            <header>
                <strong>
                    {mechanismCopy(marker.kind)} · {marker.label}
                </strong>
                <span>
                    <Link address={marker.zone} label={zoneName(model, marker.zone)} onSelect={onSelect} />
                </span>
            </header>
            <p className="gm-card-note">{mechanismCopy('schematic')}</p>
            {marker.kind === 'terminal' && terminal.sourceKind === 'specific' && <p className="gm-card-note">{mechanismCopy('sourceZone')}</p>}
            {marker.kind === 'password' ? (
                <>
                    <Row icon={mechanismIcons.password} color={guideMarkerColors.password}>
                        <Link
                            address={terminal.address}
                            label={mechanismCopy('passwordFor', {terminal: targetName(model, terminal.address)})}
                            onSelect={onSelect}
                        />
                    </Row>
                    {candidate?.terminal ? (
                        <Row icon={mechanismIcons.terminal}>
                            <Link address={candidate.terminal} label={terminalName(model, candidate.terminal)} onSelect={onSelect} />
                        </Row>
                    ) : (
                        <p className="gm-card-note">{mechanismCopy('sourceZone')}</p>
                    )}
                </>
            ) : (
                <>
                    {terminal.controls.length > 0 && (
                        <Section title={copy('target')}>
                            {terminal.controls.map((control, index) => (
                                <div key={index}>
                                    <CommandFacts control={control} />
                                </div>
                            ))}
                        </Section>
                    )}
                    {password && (
                        <Section title={mechanismCopy('password')}>
                            {password.generated ? (
                                <>
                                    <p className="gm-card-note">
                                        {mechanismCopy('passwordParts', {count: password.partCount, groups: password.sourceGroups.length})}
                                    </p>
                                    {incoming.map(source => (
                                        <Row key={source.address} icon={mechanismIcons.password} color={guideMarkerColors.password}>
                                            <Link address={source.address} label={source.label + ' · ' + zoneName(model, source.zone)} onSelect={onSelect} />
                                        </Row>
                                    ))}
                                </>
                            ) : (
                                <p className="gm-card-note">{mechanismCopy('passwordFixed')}</p>
                            )}
                        </Section>
                    )}
                </>
            )}
            {marker.kind === 'terminal' && (
                <>
                    <Effects source={terminal.address} ctx={ctx} />
                    <RouteNotes address={terminal.address} ctx={ctx} />
                </>
            )}
        </div>
    );
}

/** 悬停卡片（compact：只有事实）和右侧详情（加上通关流程、警报说明与战术）共用的内容。 */
export const MapDetails = memo(function MapDetails({address, ...ctx}: Props) {
    const {model} = ctx;
    const notFound = <p className="gm-card-note">{copy('notFound')}</p>;
    if (/^objective\/(main|secondary|third)$/.test(address)) return <ObjectiveDetails address={address} ctx={ctx} />;
    if (ctx.model.bulkheadMarkers.some(entry => entry.address === address)) return <BulkheadDetails address={address} ctx={ctx} />;
    const mechanism = model.mechanisms.find(entry => entry.address === address);
    if (mechanism) return <MechanismDetails marker={mechanism} ctx={ctx} />;
    const chip = model.chips.find(entry => entry.address === address);
    if (chip) return chip.kind === 'generator' ? <GeneratorDetails chip={chip} ctx={ctx} /> : <ItemDetails chip={chip} ctx={ctx} />;
    if (address.startsWith('generator/')) return notFound;
    if (parseMapObjectAddress(address)?.category === 'terminal') return <TerminalDetails address={address} ctx={ctx} />;
    const zone = model.layout.zones.find(entry => entry.address === address || entry.door?.address === address);
    if (!zone) return notFound;
    return zone.address === address ? <ZoneDetails zone={zone} ctx={ctx} /> : <DoorDetails zone={zone} ctx={ctx} />;
});

/** 攻略页「搜索与物品」段的一行：物品、在哪（一定 / 可能）、用处和攻略备注。 */
export function ItemSummary({model, index, note}: {model: MapModel; index: number; note?: PublicText}) {
    const item = model.layout.items[index]!,
        members = model.chips.filter(chip => chip.itemIndex === index),
        first = members[0];
    if (!first) return null;
    const relation = model.relations.find(entry => entry.source === first.address);
    // 同一区域里的多个位置只写一次区域名；有任一确定位置就按确定显示。
    const zones = [...members.reduce((byZone, chip) => byZone.set(chip.zone, (byZone.get(chip.zone) ?? false) || chip.certain), new Map<string, boolean>())];
    return (
        <li className="gm-card gm-item-summary">
            <Row icon={chipIcon(first, model.layout.items)} color={guideChipColor(first)}>
                <span className="gm-card-strong">
                    {item.generatorsPerCluster ? (
                        copy('clusterGenerators', {clusters: item.count, generators: totalObjects(item)})
                    ) : (
                        <>
                            {itemName(model, first)} <span className="gm-mono">×{formatNumber(item.count)}</span>
                        </>
                    )}
                </span>
                <span className="gm-card-sub">
                    {zones.map(([zone, certain], position) => (
                        <span key={zone} className={certain ? undefined : 'gm-card-possible'}>
                            {position > 0 ? t('levelGuide.item.or') : ''}
                            {zoneName(model, zone)}
                        </span>
                    ))}
                    {' · '}
                    {first.certain ? card('certainHere', {count: first.guaranteed}) : card('possibleHere', {count: first.count, zones: zones.length})}
                </span>
                {relation && <span className="gm-card-sub">→ {targetName(model, relation.target)}</span>}
                {note && <span className="gm-card-text">{pick(note)}</span>}
            </Row>
        </li>
    );
}

/** 选中对象的标题：详情面板顶栏用。 */
export function detailTitle(model: MapModel, address: string): string {
    const mechanism = model.mechanisms.find(entry => entry.address === address);
    if (mechanism) return mechanismCopy(mechanism.kind) + ' · ' + mechanism.label;
    const marker = model.bulkheadMarkers.find(entry => entry.address === address);
    if (marker) return copy(marker.kind === 'key' ? 'bulkheadKey' : 'bulkheadController');
    const chip = model.chips.find(entry => entry.address === address);
    if (chip) return itemName(model, chip);
    if (address.startsWith('objective/')) return t('levelGuide.object.' + address.replace('/', '.'));
    const zone = model.layout.zones.find(entry => entry.address === address || entry.door?.address === address);
    if (zone) return zone.address === address ? zoneTitle(zone) : doorName(model, address);
    return translate('levelGuide.levelGuideMap.details');
}
