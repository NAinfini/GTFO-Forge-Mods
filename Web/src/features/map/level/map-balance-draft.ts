import type {JsonValue} from '../../../forge/contracts.ts';
import type {NativeBlock} from '../../../forge/map/map-types.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import {nativeNumber, nativeObject} from '../../../forge/map/map-native-values.ts';
import {editNativeBlock} from '../../../forge/map/map-native-document.ts';

export function expeditionBalanceValue(block: NativeBlock | undefined, field: string): number | undefined {
    if (!block) return undefined;
    return nativeNumber(
        field.startsWith('ResourcePackSizes.')
            ? (block.ResourcePackSizes as number[] | undefined)?.[Number(field.split('.')[1])]
            : field.split('.').reduce<JsonValue | undefined>((value, key) => nativeObject(value)?.[key], block as JsonValue)
    );
}

/** One native edit preserves unrelated fields and gives this level its own copy. */
export function editExpeditionBalance(draft: NativeEditingDocument, data: NativeGameData, balanceId: number, changes: ReadonlyMap<string, number>): void {
    const expedition = nativeObject(draft.level.Expedition) ?? {};
    expedition.ExpeditionBalance = balanceId;
    draft.level.Expedition = expedition;
    editNativeBlock(draft, data, 'ExpeditionBalance', balanceId, row => {
        for (const [field, value] of changes) {
            if (field.startsWith('ResourcePackSizes.')) {
                const sizes = [...((row.ResourcePackSizes as number[] | undefined) ?? [])];
                sizes[Number(field.split('.')[1])] = value;
                row.ResourcePackSizes = sizes;
                continue;
            }
            const path = field.split('.'),
                last = path.pop()!,
                parent = path.reduce<NativeBlock>((value, key) => {
                    const child = nativeObject(value[key]) ?? {};
                    value[key] = child;
                    return child;
                }, row);
            parent[last] = value;
        }
    });
}
