import {z} from 'zod';
import {t} from '../../shared/i18n/i18n.ts';
import {isRecord, jsonFileText} from '../json.ts';
import {formatVersion} from '../forge-version.ts';
import {seedContentId} from '../content-ids.ts';
import {equipmentNameSchema} from '../equipment/equipment-authoring.ts';
import {
    compileModelAttachments,
    readModelAttachments,
    type CompiledModelContent,
    type MapModelAttachment,
    type ModelAttachmentSource,
    type NativeModelBindingResolver
} from '../model-assembly.ts';
import {identityModelTransform, type ModelPartAppearance} from '../composed-model.ts';
import type {ResourceTransform} from '../resource-contracts.ts';
import type {WorkshopCatalog} from '../equipment/workshop-data.ts';
import {mapPluginFolder} from '../map/map-plugin-folder.ts';

/** The three vanilla carry bodies. A body fixes what the item can be inserted into, because the first-person shell
 *  of the base item owns the slot type; the appearance layer is the only part an author replaces. */
export const carryItemBases = {'power-cell': 131, cargo: 138, hsu: 151} as const;
export type CarryItemBase = keyof typeof carryItemBases;
export const carryItemBaseKeys = Object.keys(carryItemBases) as CarryItemBase[];

export const carryItemDocumentPath = mapPluginFolder + '/forge/carry-items.forge';
export const carryItemSchemaVersion = formatVersion;

/** The terminal short name: capitals, digits and underscores, the characters a terminal command can name an item by (no spaces). */
export const carryTerminalNamePattern = /^[A-Z0-9_]+$/;

const vector = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]);
/** Hand grip anchors in the item root's local frame; an absent hand keeps the base item's own anchor. */
const gripSchema = z.strictObject({left: vector.optional(), right: vector.optional()});

/** 自定义任务品：原版搬运物底座 + 模型工坊作品当外观。模型引用与放置模型用同一种（M15）。 */
export const carryItemSchema = z.strictObject({
    format: z.literal('forge-carry-item'),
    /** Stable author id; the native Item id derives from it and the exporting package. */
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    name: equipmentNameSchema,
    /** The short name the terminal lists the item under (`terminalItemShortName`). */
    terminalName: z.string().regex(carryTerminalNamePattern),
    base: z.enum(carryItemBaseKeys as [CarryItemBase, ...CarryItemBase[]]),
    /** The model work or native part that becomes the item's body. */
    source: z.custom<ModelAttachmentSource>(value => isRecord(value) && (value.kind === 'native' || value.kind === 'composed')),
    /** The author's pose on top of the automatic fit, in the base appearance root's frame. */
    transform: z.custom<ResourceTransform>(value => isRecord(value)),
    appearance: z.custom<ModelPartAppearance>(value => isRecord(value)).optional(),
    /** Scale the model uniformly into the base body's rendered bounds before the author's transform; default on. */
    autoFit: z.boolean().default(true),
    grip: gripSchema.optional(),
    /** Cannot be put into a device, only carried and dropped. */
    noInsert: z.boolean().optional(),
    /** Cannot press or climb anything while in hand; the item has to be dropped first. */
    noInteract: z.boolean().optional()
});
export type CarryItem = z.infer<typeof carryItemSchema>;

export function readCarryItem(value: unknown): CarryItem {
    const item = carryItemSchema.parse(value);
    // The shared model reader owns every transform, source and appearance rule.
    readModelAttachments([carryItemAttachment(item, item.transform)], 'map');
    return item;
}

function carryItemAttachment(item: CarryItem, transform: ResourceTransform): MapModelAttachment {
    return {
        id: item.id,
        host: {kind: 'map'},
        source: structuredClone(item.source),
        transform: structuredClone(transform),
        ...(item.appearance ? {appearance: structuredClone(item.appearance)} : {})
    };
}

/** The base's row in the item table, or undefined when the catalog does not carry that vanilla carry item. */
function baseRow(catalog: Pick<WorkshopCatalog, 'exportBlocks'>, base: CarryItemBase): Record<string, unknown> | undefined {
    const rows = (catalog.exportBlocks as Record<string, {Blocks?: unknown} | undefined>).Item?.Blocks;
    return Array.isArray(rows)
        ? rows.find((row): row is Record<string, unknown> => isRecord(row) && row.persistentID === carryItemBases[base] && row.inventorySlot === 'InLevelCarry')
        : undefined;
}

/** The package-scoped native Item id. Two packages may use the same author id without colliding. */
export const carryItemBlockId = (scope: string, item: Pick<CarryItem, 'id'>): number => seedContentId(`${scope}/carry-item/${item.id}`, 'Item');

/** The exported Item row: a full copy of the base carry item (all three prefab lists, grips and slot behaviour stay
 *  vanilla) with only identity and naming replaced. */
export function carryItemBlock(
    catalog: Pick<WorkshopCatalog, 'exportBlocks'>,
    scope: string,
    item: CarryItem
): Record<string, unknown> & {persistentID: number} {
    const base = baseRow(catalog, item.base);
    if (!base) throw Error(t('workshop.carryItem.baseMissing', {base: item.base}));
    return {
        ...structuredClone(base),
        persistentID: carryItemBlockId(scope, item),
        name: `${item.name}_Item`,
        publicName: item.name,
        LocalizedName: 0,
        terminalItemShortName: item.terminalName,
        terminalItemLongName: item.terminalName,
        internalEnabled: true
    };
}

export interface CarryItemPackageRow {
    id: string;
    level: string;
    itemId: number;
    base: CarryItemBase;
    autoFit: boolean;
    fit: ResourceTransform;
    grip?: CarryItem['grip'];
    noInsert?: true;
    noInteract?: true;
    content: CompiledModelContent;
}

/** One document row per (carry item, level that uses it). The model closure rides in `content`, compiled by the same
 *  path as a placed model with an identity pose, so every peer loads the identical locked assembly; `fit` is the author's
 *  pose, applied by the game after its automatic fit into the base body. */
export async function carryItemPackageRow(
    scope: string,
    level: string,
    item: CarryItem,
    resolveBinding?: NativeModelBindingResolver
): Promise<CarryItemPackageRow> {
    return {
        id: item.id,
        level,
        itemId: carryItemBlockId(scope, item),
        base: item.base,
        autoFit: item.autoFit,
        fit: structuredClone(item.transform),
        ...(item.grip ? {grip: structuredClone(item.grip)} : {}),
        ...(item.noInsert ? {noInsert: true as const} : {}),
        ...(item.noInteract ? {noInteract: true as const} : {}),
        content: await compileModelAttachments([carryItemAttachment(item, identityModelTransform)], 'map', resolveBinding, false)
    };
}

export function carryItemDocument(rows: readonly CarryItemPackageRow[]): Record<string, string> {
    const seen = new Set<string>();
    for (const row of rows) {
        const key = row.level + '|' + row.id;
        if (seen.has(key)) throw Error(t('workshop.carryItem.duplicate', {id: row.id}));
        seen.add(key);
    }
    return rows.length ? {[carryItemDocumentPath]: jsonFileText({schemaVersion: carryItemSchemaVersion, items: rows})} : {};
}
