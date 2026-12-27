import type {MapProject} from './map-types.ts';
import {isImmutableForgeJson, isRecord} from '../json.ts';
import {EXPEDITION_NATIVE_TYPE, nativeRefTarget} from './native-schema.ts';

const nativeItemReads = new WeakMap<NonNullable<MapProject['native']>, {zones: MapProject['zones'][number]['nativeFields'][]; ids: number[]}>();

/** Item identities that this level actually names; the work dependency itself is not an item placement. */
export function mapConsumableItemIds(project: MapProject): Set<number> {
    const ids = new Set<number>();
    let targetIds = ids;
    const add = (value: unknown) => {
        if (typeof value === 'number' && Number.isSafeInteger(value) && value > 0) targetIds.add(value);
    };
    // Native fields are references only where the imported schema says so, including list<ref>
    // and nested objective / pickup data. An authored block pointer keeps its source lookup;
    // its eventual package ownership is checked separately by the native pack compiler.
    const path: (string | number)[] = [];
    const child = (value: unknown, owner: string, key: string | number) => {
        path.push(key);
        visit(value, owner);
        path.pop();
    };
    const visit = (value: unknown, owner: string): void => {
        if (Array.isArray(value)) {
            value.forEach((row, index) => child(row, owner, index));
            return;
        }
        const target = nativeRefTarget(owner, path);
        if (target === 'Item') {
            if (typeof value === 'number') {
                add(value);
                return;
            }
            if (isRecord(value) && value.$ref === 'block' && typeof value.id === 'string') {
                const block = project.native?.blocks.find(row => row.id === value.id && row.type === 'Item');
                if (block) add(block.sourceId);
                return;
            }
        }
        if (!isRecord(value) || Object.hasOwn(value, '$ref')) return;
        for (const [key, item] of Object.entries(value)) child(item, owner, key);
    };
    // Fixed placements are an explicit authoring sidecar, not a native field-name convention.
    for (const room of project.rooms)
        for (const item of room.fixedItems ?? []) {
            if (item.kind === 'item') add(item.itemId);
            item.accepts?.forEach(add);
        }
    const native = project.native,
        cached = native && nativeItemReads.get(native);
    if (
        cached &&
        cached.zones.length === project.zones.length &&
        cached.zones.every(
            (fields, index) => isRecord(project.zones[index]) && Object.getOwnPropertyDescriptor(project.zones[index], 'nativeFields')?.value === fields
        )
    ) {
        for (const id of cached.ids) ids.add(id);
        return ids;
    }
    targetIds = new Set<number>();
    if (project.native) {
        visit(project.native.levelFields, EXPEDITION_NATIVE_TYPE);
        for (const block of project.native.blocks) visit(block.fields, block.type);
        for (const layout of project.native.layouts) visit(layout.fields, 'LevelLayout');
        for (const dimension of project.native.dimensions) visit(dimension.fields, 'Dimension');
    }
    for (const zone of project.zones) visit(zone.nativeFields, 'ExpeditionZoneData');
    if (
        native &&
        isImmutableForgeJson(native) &&
        project.zones.every(
            zone => isImmutableForgeJson(zone.nativeFields) && Object.getOwnPropertyDescriptor(zone, 'nativeFields')?.value === zone.nativeFields
        )
    )
        nativeItemReads.set(native, {zones: project.zones.map(zone => zone.nativeFields), ids: [...targetIds]});
    for (const id of targetIds) ids.add(id);
    return ids;
}
