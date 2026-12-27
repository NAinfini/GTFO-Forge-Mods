import {createContext, useContext, useMemo, type ReactNode} from 'react';
import type {MapModelSource} from '../../forge/map/map-catalog.ts';
import {PreviewThumbnail} from '../../shared/ui/preview-thumbnail.tsx';
import {WorkPreviewImage} from '../../shared/ui/works-home.tsx';
import {placementModelArt} from './place/map-place-art.ts';
import {carryItemBases, type CarryItem} from '../../forge/device/carry-item.ts';
import {mapCarryItemId} from '../../forge/map/map-carry-items.ts';

const ModelIcons = createContext<ReadonlyMap<string, MapModelSource>>(new Map());

/** The gallery and 3D stage publish these identities; the diagram only reads their thumbnails. */
/** 自定义任务品在列表里用它底座的预览图（外观由作者模型决定，图标只表明是哪类大件）。 */
export function MapModelIcons({catalog, carryItems, children}: {catalog: readonly MapModelSource[]; carryItems?: readonly CarryItem[]; children: ReactNode}) {
    const models = useMemo(() => {
        const rows = new Map<string, MapModelSource>();
        for (const model of catalog) {
            rows.set(model.familyId ?? model.id, model);
            for (const id of model.itemIds ?? []) rows.set('item-' + id, model);
        }
        for (const item of carryItems ?? []) {
            const base = rows.get('item-' + carryItemBases[item.base]);
            if (base) rows.set('item-' + mapCarryItemId(item), base);
        }
        return rows;
    }, [catalog, carryItems]);
    return <ModelIcons.Provider value={models}>{children}</ModelIcons.Provider>;
}
export function MapPreviewIcon({thumbnail, label, capture, failure}: {thumbnail?: string; label: string; capture?: string; failure?: string}) {
    const src = thumbnail ? '/' + thumbnail.replace(/^\//, '') : null;
    const base = <PreviewThumbnail src={src} label={label} icon="box" className="map-object-icon" ratio="square" hoverPreview={false} />;
    return capture || failure ? (
        <span className="map-object-icon">
            <WorkPreviewImage capture={capture} basedOn={src} failure={failure} placeholder={base} />
        </span>
    ) : (
        base
    );
}
function ModelIcon({identity, capture, failure}: {identity: string; capture?: string; failure?: string}) {
    const model = useContext(ModelIcons).get(identity);
    return <MapPreviewIcon thumbnail={model?.thumbnail} label={model?.name ?? identity} capture={capture} failure={failure} />;
}

/** Every map legend resolves through the same published model catalog as the website gallery. */
const symbols: Record<string, string> = {
    ...placementModelArt,
    generator: 'generator',
    // HSU 任务的舱体（原版 g_hsu_unit_LOD_A）。
    hsu: 'architecture-dc67b626815b7ef7',
    'keycard-red': 'item-27',
    'keycard-blue': 'item-85',
    'keycard-green': 'item-86',
    'keycard-yellow': 'item-87',
    'keycard-white': 'item-88',
    'keycard-black': 'item-89',
    'keycard-grey': 'item-90',
    'keycard-orange': 'item-91',
    'keycard-purple': 'item-92',
    'keycard-gold': 'item-93',
    'keycard-brown': 'item-94',
    'bulkhead-key': 'item-146'
};

const keycardColors: readonly (readonly [RegExp, string])[] = [
    [/\bred\b|红色?/i, 'keycard-red'],
    [/\bblue\b|蓝色?/i, 'keycard-blue'],
    [/\bgreen\b|绿色?/i, 'keycard-green'],
    [/\byellow\b|黄色?/i, 'keycard-yellow'],
    [/\bwhite\b|白色?/i, 'keycard-white'],
    [/\bblack\b|黑色?/i, 'keycard-black'],
    [/\bgrey\b|\bgray\b|灰色?/i, 'keycard-grey'],
    [/\borange\b|橙色?/i, 'keycard-orange'],
    [/\bpurple\b|紫色?/i, 'keycard-purple'],
    [/\bgold\b|金色?/i, 'keycard-gold'],
    [/\bbrown\b|棕色?/i, 'keycard-brown']
] as const;

/** Explicit colour labels are respected; generated door keys use the green front until the game
 * assigns the actual colour at generation time. */
export function keycardArtForLabel(label: string): string {
    return keycardColors.find(([pattern]) => pattern.test(label))?.[1] ?? 'keycard-green';
}
export function MapItemIcon({itemId, kind, capture, failure}: {itemId?: number; kind?: string; capture?: string; failure?: string}) {
    return <ModelIcon identity={kind ? (symbols[kind] ?? kind) : 'item-' + itemId} capture={capture} failure={failure} />;
}
export function MapEnemyIcon({family, capture, failure}: {family: string; capture?: string; failure?: string}) {
    return (
        <span className="map-enemy-icon" data-family={family} data-shadow={family.includes('shadow') || undefined}>
            <ModelIcon identity={family} capture={capture} failure={failure} />
        </span>
    );
}
