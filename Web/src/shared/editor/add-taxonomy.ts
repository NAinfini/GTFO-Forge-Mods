import type {LucideIcon} from 'lucide-react';
import {Blocks, Building2, Cog, DoorOpen, Lamp, Package, Sparkles} from 'lucide-react';
import {getLanguage, t} from '../i18n/i18n.ts';
import type {PickerCategory, PickerItem} from '../ui/add-picker.tsx';
import type {Tone} from '../visual/tone.ts';
import {roomEffectKind} from '../../forge/room/blank-room-parts.ts';
import {prefabRootNode} from '../../forge/room/blank-room-design.ts';
import type {RoomComponentEntry} from '../../forge/room/room-component-catalog.ts';
import {modelSubcategory} from '../../forge/model-subcategory.ts';
import {readableName} from '../../forge/library-names.ts';
import {objectSearchWords} from '../../forge/lib/search-words.ts';
import type {CatalogEntry, CatalogText} from '../../forge/lib/catalog-entry.ts';
import type {ModelLibraryEntry} from '../../forge/model-parts-library.ts';

// 「添加到房间」和模型工坊「添加零件」共用的唯一分类体系（两个弹窗都读这里，不各写一份）。左栏是「这是什么」（一件东西只落在一类、一个子类），筛选只管和类别无关的三件事：
// 大小、挡不挡路、出自哪种环境。原版组件（房间零件）和模型库里的模型用同一套类别，模型库的类别名和组件的用途标签
// 都折算到这里，不在弹窗里并存两套叫法。角色与敌人、装备与物品两大类沿用模型库自己的分组。

export type AddKind = 'prefab' | 'structure' | 'machinery' | 'props' | 'lights' | 'effects' | 'function';
interface KindLook {
    icon: LucideIcon;
    tone: Tone;
    label: string;
    tiers: readonly {id: string; label: string}[];
}

/** Kinds in rail order, each with its sections in order. Labels reuse the tag and library names already shown elsewhere. */
export const addKinds: readonly AddKind[] = ['prefab', 'structure', 'machinery', 'props', 'lights', 'effects', 'function'];
export function addKindLook(kind: AddKind, language = getLanguage()): KindLook {
    const tier = (id: string, key: string) => ({id: kind + '/' + id, label: t(key, {}, language)});
    switch (kind) {
        case 'prefab':
            return {
                icon: Package,
                tone: 'model',
                label: t('roomEditorPage.addDialog.kind.prefab', {}, language),
                tiers: [
                    tier('large', 'roomEditorPage.addDialog.tier.large'),
                    tier('native', 'roomEditorPage.addDialog.tier.native'),
                    tier('mine', 'modelWorkshop.myModels')
                ]
            };
        case 'structure':
            return {
                icon: Building2,
                tone: 'room',
                label: t('roomEditorPage.addDialog.kind.structure', {}, language),
                tiers: [
                    tier('wall', 'roomEditorPage.componentTag.use.wall'),
                    tier('floor', 'roomEditorPage.componentTag.use.floor'),
                    tier('ceiling', 'roomEditorPage.componentTag.use.ceiling'),
                    tier('platform', 'roomEditorPage.componentTag.use.platform'),
                    tier('stairs', 'roomEditorPage.componentTag.use.stairs'),
                    tier('door', 'roomEditorPage.componentTag.use.door'),
                    tier('passage', 'roomEditorPage.componentTag.use.passage'),
                    tier('frame', 'roomEditorPage.addDialog.tier.frame'),
                    tier('terrain', 'roomEditorPage.componentTag.use.terrain')
                ]
            };
        case 'machinery':
            return {
                icon: Cog,
                tone: 'mechanism',
                label: t('roomEditorPage.addDialog.kind.machinery', {}, language),
                tiers: [tier('machinery', 'roomEditorPage.componentTag.use.machinery'), tier('pipes', 'roomEditorPage.componentTag.use.pipes')]
            };
        case 'props':
            return {
                icon: Blocks,
                tone: 'community',
                label: t('roomEditorPage.addDialog.kind.props', {}, language),
                tiers: [
                    tier('container', 'roomEditorPage.componentTag.use.container'),
                    tier('fixture', 'roomEditorPage.componentTag.use.fixture'),
                    tier('decoration', 'roomEditorPage.componentTag.use.decoration'),
                    tier('gore', 'review.subcategory.props.gore')
                ]
            };
        case 'lights':
            return {icon: Lamp, tone: 'warn', label: t('roomEditorPage.addDialog.kind.lights', {}, language), tiers: []};
        case 'effects':
            return {
                icon: Sparkles,
                tone: 'behavior',
                label: t('roomEditorPage.addDialog.kind.effects', {}, language),
                tiers: [tier('effect', 'roomEditorPage.pieceKind.effect'), tier('decal', 'roomEditorPage.pieceKind.decal')]
            };
        case 'function':
            return {
                icon: DoorOpen,
                tone: 'guide',
                label: t('roomEditorPage.addDialog.kind.function', {}, language),
                tiers: [
                    tier('openings', 'roomEditorPage.addDialog.openings'),
                    tier('interaction', 'roomEditorPage.componentTag.use.interaction'),
                    tier('spawn', 'roomEditorPage.componentTag.use.spawn-marker'),
                    tier('sound', 'roomEditorPage.componentTag.use.sound'),
                    tier('blocking', 'roomEditorPage.addDialog.tier.blocking')
                ]
            };
    }
}

export interface AddPlace {
    kind: AddKind;
    tier: string;
}
const place = (kind: AddKind, tier?: string): AddPlace => ({kind, tier: tier ? kind + '/' + tier : kind});

/** A component as big as this (its longest side, in metres) counts as a large structure among the prefabs. */
const largeSide = 6;
const componentSide = (entry: RoomComponentEntry) => entry.binding?.bounds.render?.largestSide ?? entry.bounds?.largestSide ?? 0;

/** When a component carries several use tags, the most specific one decides where it sits. */
const useOrder: readonly [string, AddPlace][] = [
    ['light', place('lights')],
    ['stairs', place('structure', 'stairs')],
    ['door', place('structure', 'door')],
    ['platform', place('structure', 'platform')],
    ['floor', place('structure', 'floor')],
    ['ceiling', place('structure', 'ceiling')],
    ['wall', place('structure', 'wall')],
    ['passage', place('structure', 'passage')],
    ['terrain', place('structure', 'terrain')],
    ['interaction', place('function', 'interaction')],
    ['spawn-marker', place('function', 'spawn')],
    ['air-wall', place('function', 'blocking')],
    ['navigation', place('function', 'blocking')],
    ['sound', place('function', 'sound')],
    ['machinery', place('machinery', 'machinery')],
    ['pipes', place('machinery', 'pipes')],
    ['container', place('props', 'container')],
    ['fixture', place('props', 'fixture')],
    ['structure', place('structure', 'frame')],
    ['decoration', place('props', 'decoration')]
];
/** Structural uses keep a multi-part prefab in its structure section (stairs are looked for under stairs). */
const structural = new Set(['stairs', 'door', 'platform', 'floor', 'ceiling', 'wall', 'passage', 'terrain', 'structure']);

/** Model library categories (and the big props category's own sections) in the same kinds. */
function categoryPlace(category: string, name: string): AddPlace | null {
    switch (category) {
        case 'architecture-walls':
            return place('structure', 'wall');
        case 'architecture-floors':
        case 'floors':
            return place('structure', 'floor');
        case 'architecture-ceilings':
            return place('structure', 'ceiling');
        case 'architecture-platforms':
            return place('structure', 'platform');
        case 'architecture-stairs':
            return place('structure', 'stairs');
        case 'architecture-structure':
        case 'architecture-frames':
            return place('structure', 'frame');
        case 'architecture-terrain':
        case 'terrain':
            return place('structure', 'terrain');
        case 'doors':
            return place('structure', 'door');
        case 'architecture-pipes':
            return place('machinery', 'pipes');
        case 'fixtures':
            return place('props', 'fixture');
        case 'storage':
            return place('props', 'container');
        case 'prefabs':
            return place('prefab', 'native');
        case 'architecture-props': {
            if (/lamp|light/i.test(name)) return place('lights');
            switch (modelSubcategory(category, name)) {
                case 'doors':
                    return place('structure', 'door');
                case 'storage':
                    return place('props', 'container');
                case 'machines':
                    return place('machinery', 'machinery');
                case 'gore':
                    return place('props', 'gore');
                case 'marks':
                    return place('function', 'spawn');
                default:
                    return place('props', 'decoration');
            }
        }
        case 'grouped-room':
        case 'room':
        case 'hazards':
        case 'deformable-props':
        case 'environment':
            return place('props', 'decoration');
        default:
            return null;
    }
}

/** Where one component row sits. `members` are the catalog entries its vanilla spawner builds together. */
export function roomComponentPlace(entry: RoomComponentEntry, members: readonly RoomComponentEntry[]): AddPlace {
    const effect = roomEffectKind(entry.nativeName);
    if (effect) return place('effects', effect);
    // A marker composition (a refinery hall, a garden bed, a server floor) is listed as a prefab even when it is all walls and floors; placing it splits it into single models.
    if (entry.binding?.spawner === prefabRootNode) return place('prefab', componentSide(entry) >= largeSide ? 'large' : 'native');
    const uses = new Set(members.flatMap(member => member.tagIds.filter(tag => tag.startsWith('use:')).map(tag => tag.slice(4))));
    // A vanilla prefab built from several meshes (a truck, a weak door, a server rack) is one prefab, unless it is a piece of the room's shell.
    if (entry.source.kind === 'prefab' && (entry.drawCount ?? 0) >= 2 && ![...uses].some(use => structural.has(use)))
        return place('prefab', componentSide(entry) >= largeSide ? 'large' : 'native');
    const byUse = useOrder.find(([use]) => uses.has(use))?.[1];
    if (byUse) return byUse;
    return (entry.category ? categoryPlace(entry.category, entry.nativeName ?? '') : null) ?? place('props', 'decoration');
}

/** Where one model library entry sits in the room kinds, or null when it belongs to the library's character or equipment groups. */
export function modelPlace(entry: {category: string; name: string}): AddPlace | null {
    const effect = roomEffectKind(entry.name);
    if (effect && categoryPlace(entry.category, entry.name)) return place('effects', effect);
    return categoryPlace(entry.category, entry.name);
}

/** Environment filter: the game's own sub-complex names. A part every area of a complex uses (`All`) is offered in each of its areas. */
export const addEnvironments: readonly {id: string; labelKey: string; tags: readonly string[]}[] = [
    {id: 'dig-site', labelKey: 'mapNativeLibrary.envDigSite', tags: ['region:mining:0', 'region:mining:5']},
    {id: 'refinery', labelKey: 'mapNativeLibrary.envRefinery', tags: ['region:mining:1', 'region:mining:5']},
    {id: 'storage', labelKey: 'mapNativeLibrary.envStorage', tags: ['region:mining:2', 'region:service:2', 'region:mining:5']},
    {id: 'reactor', labelKey: 'mapNativeLibrary.envReactor', tags: ['region:mining:7']},
    {id: 'data-center', labelKey: 'mapNativeLibrary.envDataCenter', tags: ['region:tech:3', 'region:tech:5']},
    {id: 'lab', labelKey: 'mapNativeLibrary.envLab', tags: ['region:tech:4', 'region:tech:5']},
    {id: 'floodways', labelKey: 'mapNativeLibrary.envFloodways', tags: ['region:service:6', 'region:service:5']},
    {id: 'gardens', labelKey: 'mapNativeLibrary.envGardens', tags: ['region:service:11', 'region:service:5']}
];

/** A tidied vanilla name for a part with no translated name: the asset prefixes and serial numbers that say nothing to an author are dropped
 *  ("Prop Gardens Pipe Corner A 2m 001" → "Gardens Pipe Corner A 2m"). The original name stays searchable. */
export function tidyPartName(name: string): string {
    const words = readableName(name).split(' ');
    while (words.length > 1 && /^(prop|props|bp|env|kit|generic|buildingpart|building|part|g|c)$/i.test(words[0]!)) words.shift();
    while (words.length > 1 && /^(\d{3}|lod\d+|v\d+)$/i.test(words.at(-1)!)) words.pop();
    const tidy = words.join(' ');
    return tidy ? tidy[0]!.toLocaleUpperCase() + tidy.slice(1) : name;
}

/** The model library groups that keep their own rail entries; every other model goes into the kinds above. */
export const keptGroups: ReadonlySet<string> = new Set(['charactersEnemies', 'equipmentItems']);

/** A model library card placed in the kinds; a card of a kept group stays where it is. */
export function placeModelItem(item: PickerItem, entry: {category: string; name: string}): PickerItem {
    if (keptGroups.has(item.category)) return item;
    const at = modelPlace(entry) ?? {kind: 'props' as AddKind, tier: 'props/decoration'};
    return {...item, category: at.kind, tier: at.tier, name: tidyPartName(item.name), detail: undefined, keywords: item.name + ' ' + item.keywords};
}

/** The rail: the kinds, then the kept library groups among `groups`; only those that hold a card. */
export function addCategories(items: readonly PickerItem[], groups: readonly PickerCategory[]): PickerCategory[] {
    return [
        ...addKinds.map(kind => {
            const look = addKindLook(kind);
            return {id: kind, icon: look.icon, tone: look.tone, label: look.label, tiers: look.tiers};
        }),
        ...groups.filter(group => keptGroups.has(group.id))
    ].filter(category => items.some(item => item.category === category.id));
}

/** Every card is also found by its category and section names and by the object words of its vanilla name in both languages; sorted by name. */
export function searchableItems(items: readonly PickerItem[]): PickerItem[] {
    const labels = new Map(
        addKinds.flatMap(kind => {
            const look = addKindLook(kind);
            return [[kind, look.label] as const, ...look.tiers.map(tier => [tier.id, look.label + ' ' + tier.label] as const)];
        })
    );
    return items
        .map(item => ({
            ...item,
            keywords: [item.keywords ?? '', labels.get(item.tier ?? item.category) ?? '', objectSearchWords(item.name + ' ' + (item.keywords ?? ''))].join(' ')
        }))
        .sort((left, right) => left.name.localeCompare(right.name, getLanguage()));
}

/** 内容库的模型（`model_place` 的 `source`）：模型库里每个有原版来源的模型一条，分类就是上面这套「这是什么」（`part:<类>`、`part:<类>/<小类>`），
 *  另带能不能放进游戏（`model:game-ready|preview-only|unavailable`）。`name` 是放置时显示的名字，英文名按资产名整理（`tidyPartName`）。 */
export function modelCatalogEntries(
    library: readonly ModelLibraryEntry[],
    shownName: (entry: ModelLibraryEntry) => string,
    placementReason: (entry: ModelLibraryEntry) => string | null | undefined
): {entries: CatalogEntry[]; tagNames: Map<string, CatalogText>} {
    const tagNames = new Map<string, CatalogText>();
    for (const kind of addKinds) {
        const zh = addKindLook(kind, 'zh'),
            en = addKindLook(kind, 'en');
        tagNames.set('part:' + kind, {zh: zh.label, en: en.label});
        zh.tiers.forEach((tier, index) => tagNames.set('part:' + tier.id, {zh: zh.label + ' · ' + tier.label, en: en.label + ' · ' + en.tiers[index]!.label}));
    }
    const entries = library.flatMap(entry => {
        if (!entry.source) return [];
        const at = modelPlace(entry),
            why = placementReason(entry),
            english = tidyPartName(entry.name);
        return [
            {
                kind: 'models',
                id: entry.id,
                name: {zh: shownName(entry), en: english},
                tags: [...(at ? ['part:' + at.kind, ...(at.tier !== at.kind ? ['part:' + at.tier] : [])] : []), 'model:' + entry.availability],
                aliases: [entry.name],
                facts: {category: entry.category, canPlace: !why, ...(why ? {why} : {})},
                use: 'model_place source; interaction_add source'
            }
        ];
    });
    return {entries, tagNames};
}
