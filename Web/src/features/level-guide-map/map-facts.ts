import {FileText, type LucideIcon} from 'lucide-react';
import type {LayoutItem, LayoutZone} from '../../forge/level-guide/guide-layout.ts';
import {mapObjectIcons, objectiveIcons, objectiveItemIcon, resourceIcons, resourceKinds} from './guide-icons.ts';
import type {ChipKind, MapChip, MapModel} from './map-types.ts';
import {formatNumber} from './map-format.ts';
import {dimensionName} from './map-model.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {adviceIcon, respawnIcon} from './map-symbols.ts';

/** 区域里直接画在图上的一项事实：图标，加一个短数字。tone 决定颜色，resource 用资源色。
 *  status 在左上区域号下方；resources 与 population 合为左下两行，正中留给物品。 */
export type ZoneFact = {
    key: string;
    group: 'status' | 'resources' | 'population' | 'tactic';
    icon: LucideIcon;
    text?: string;
    tone?: 'accent' | 'danger' | 'muted' | 'warn' | 'ok' | 'log' | 'info';
    resource?: string;
    /** 悬停这个图标时的说明（日志：文件名与 READ 指令）。 */
    title?: string;
    /** 画成牌子：advice 是区域建议（虚线描边，只是建议），tactic 是所选路线的打法（实心底色），两者一眼分开。 */
    badge?: 'advice' | 'tactic';
};

/** 只显示已有的潜行建议和理由。 */
function adviceText(zone: LayoutZone): string | null {
    if (zone.sneakRecommended === true)
        return [t('levelGuide.zoneAdvice.sneakRecommended'), ...(zone.sneakReasons ?? []).map(reason => t('levelGuide.zoneAdvice.reason.' + reason))].join(
            '\n'
        );
    return null;
}
/** 区域敌人估算只数的合计。只有档位、没有估算的组不计入；一组估算都没有时返回 null。 */
function enemyRange(zone: LayoutZone): {min: number; max: number} | null {
    const estimates = zone.enemies.flatMap(enemy => (enemy.amount.kind === 'estimate' ? [enemy.amount] : []));
    if (!estimates.length) return null;
    return {min: estimates.reduce((sum, entry) => sum + entry.min, 0), max: estimates.reduce((sum, entry) => sum + entry.max, 0)};
}
const range = (value: {min: number; max: number}) =>
    value.min === value.max ? formatNumber(value.min) : `${formatNumber(value.min)}–${formatNumber(value.max)}`;

const kindIcons: Record<ChipKind, LucideIcon> = {
    keycard: mapObjectIcons.keycard,
    'power-cell': mapObjectIcons.powerCell,
    generator: mapObjectIcons.generator,
    'objective-item': mapObjectIcons.objectiveItem
};
/** 物品图标：主线目标物按目标种类（HSU、反应堆、终端……），任务物品按游戏 Item 编号的实物样子，其余按物品种类。 */
export function chipIcon(chip: {kind: ChipKind; objectiveKind?: LayoutItem['objectiveKind']; itemIndex?: number}, items?: readonly LayoutItem[]): LucideIcon {
    if (chip.objectiveKind) return objectiveIcons[chip.objectiveKind];
    const item = chip.itemIndex === undefined ? undefined : items?.[chip.itemIndex];
    return chip.kind === 'objective-item' && item?.item ? objectiveItemIcon(item.item.id) : kindIcons[chip.kind];
}

export function chipName(chip: Pick<MapChip, 'kind' | 'keyIdentity' | 'generatorIndex' | 'objectiveKind'>, item?: LayoutItem): string {
    if (chip.keyIdentity) return t('levelGuide.item.kind.keycard') + ' ' + chip.keyIdentity.id;
    if (chip.generatorIndex !== undefined) return t('levelGuide.levelGuideMap.object.generatorNumber', {number: chip.generatorIndex + 1});
    if (chip.objectiveKind) return t('levelGuide.levelGuideMap.object.' + chip.objectiveKind);
    if (chip.kind === 'generator') return t('levelGuide.levelGuideMap.object.generator');
    return item?.item?.name || t('levelGuide.item.kind.' + chip.kind);
}

/** 一开图就能看到的区域信息，按这个顺序排：落点、撤离点、跃迁、灯、雾、可选日志、终端数、敌人数，然后是四种资源的次数。 */
export function zoneFacts(zone: LayoutZone, model: Pick<MapModel, 'layout' | 'logs'>): ZoneFact[] {
    const {layout} = model,
        facts: ZoneFact[] = [],
        extraction = layout.extraction?.zone === zone.address ? layout.extraction.kind : null;
    if (layout.start === zone.address) facts.push({key: 'start', group: 'status', icon: mapObjectIcons.elevator, tone: 'accent'});
    if (extraction)
        facts.push({
            key: 'extraction',
            group: 'status',
            icon: extraction === 'elevator' ? mapObjectIcons.extractElevator : mapObjectIcons.extractExit,
            text: t('levelGuide.levelGuideMap.extractionLabel'),
            tone: 'ok'
        });
    // 从这个区域出发的跃迁：图标加目标维度，同一目标只画一次；触发方式和延迟在区域卡片里。
    for (const dimension of new Set(layout.warps.filter(warp => warp.from === zone.address).map(warp => warp.dimension)))
        facts.push({
            key: 'warp-' + dimension,
            group: 'status',
            icon: mapObjectIcons.warp,
            text: dimension === 0 ? dimensionName(0) : formatNumber(dimension),
            tone: 'accent'
        });
    if (zone.dark) facts.push({key: 'light', group: 'status', icon: mapObjectIcons.lightsOff, tone: 'muted'});
    // 雾况为 null：静态数据判定不了，不画图标，不猜。
    if (zone.fog)
        facts.push({
            key: 'fog',
            group: 'status',
            icon: zone.fog === 'full' ? mapObjectIcons.fogFull : zone.fog === 'partial' ? mapObjectIcons.fogPartial : mapObjectIcons.fogNone,
            tone: zone.fog === 'none' ? 'muted' : undefined
        });
    // 收集成就要的日志：顺路可拿，不改路线；多于一份时写份数，悬停写文件名与 READ 指令。
    const logs = model.logs.get(zone.address) ?? [];
    if (logs.length)
        facts.push({
            key: 'log',
            group: 'status',
            icon: FileText,
            text: logs.length > 1 ? formatNumber(logs.length) : undefined,
            tone: 'log',
            title: logs.map(log => t('levelGuide.levelGuideMap.logHint', {read: log.readCommand})).join('\n')
        });
    // 区域建议：建议潜行是虚线描边的牌子；待确认只画淡色图标加问号；false 不画。
    const advice = adviceText(zone);
    if (advice)
        facts.push({
            key: 'advice',
            group: 'status',
            icon: adviceIcon,
            text: zone.sneakRecommended === true ? undefined : '?',
            tone: zone.sneakRecommended === true ? 'ok' : 'muted',
            badge: zone.sneakRecommended === true ? 'advice' : undefined,
            title: advice
        });
    if (zone.respawn?.enabled) facts.push({key: 'respawn', group: 'status', icon: respawnIcon, tone: 'warn', title: t('levelGuide.levelGuideMap.respawn')});
    if (zone.terminals > 0) facts.push({key: 'terminal', group: 'population', icon: mapObjectIcons.terminal, text: formatNumber(zone.terminals)});
    const count = enemyRange(zone);
    if (zone.enemies.length)
        facts.push({
            key: 'enemy',
            group: 'population',
            icon: mapObjectIcons.enemy,
            text: count ? range(count) : undefined,
            tone: zone.enemies.some(enemy => /Boss|Biss|Buss/.test(enemy.difficulty)) ? 'danger' : undefined
        });
    for (const kind of resourceKinds)
        if (zone.resources[kind] > 0)
            facts.push({key: kind, group: 'resources', icon: resourceIcons[kind], text: formatNumber(zone.resources[kind]), resource: kind});
    return facts;
}
