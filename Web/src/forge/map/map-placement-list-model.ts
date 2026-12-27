import {deepCopyForgeJson, isRecord} from '../json.ts';
import {assignNativeAuthorIds, copyNativeAuthoredValue} from './map-native-codec.ts';
import {type NativeSchemaField} from './native-schema.ts';
import type {JsonValue} from '../contracts.ts';
import type {NativeBlock} from './map-types.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** Native generated placements are lists of weighted, seeded rules, not task-device roles or coordinates. */
export const isPlacementList = (field: NativeSchemaField): boolean =>
    field.kind === 'list' && field.item?.kind === 'object' && field.item.type === 'FunctionPlacementData';

export function placementEntries(value: JsonValue | undefined): NativeBlock[] {
    if (value === undefined) return [];
    if (!Array.isArray(value) || !value.every(isRecord)) throw Error(t('map.changedProject'));
    return value as NativeBlock[];
}

export type PlacementListEdit =
    | {kind: 'add'}
    | {kind: 'duplicate' | 'remove'; index: number}
    | {kind: 'move'; index: number; to: number}
    | {kind: 'value'; index: number; field: 'Start' | 'Middle' | 'End' | 'AreaSeedOffset' | 'MarkerSeedOffset'; value: number};

/** A list edit preserves every untouched native member and row identity; duplicating creates a new identity. */
export function editPlacementList(value: JsonValue | undefined, edit: PlacementListEdit): NativeBlock[] {
    const rows = deepCopyForgeJson(placementEntries(value));
    if (edit.kind === 'add') rows.push({PlacementWeights: {Start: 1, Middle: 1, End: 1}, AreaSeedOffset: 0, MarkerSeedOffset: 0});
    else {
        if (!Number.isInteger(edit.index) || !rows[edit.index]) throw Error(t('map.changedProject'));
        if (edit.kind === 'duplicate') rows.splice(edit.index + 1, 0, copyNativeAuthoredValue(rows[edit.index]));
        else if (edit.kind === 'remove') rows.splice(edit.index, 1);
        else if (edit.kind === 'move') {
            if (!Number.isInteger(edit.to) || !rows[edit.to]) throw Error(t('map.changedProject'));
            rows.splice(edit.to, 0, rows.splice(edit.index, 1)[0]);
        } else if (edit.kind === 'value') {
            const row = rows[edit.index];
            if (edit.field === 'Start' || edit.field === 'Middle' || edit.field === 'End') {
                if (!isRecord(row.PlacementWeights)) throw Error(t('map.changedProject'));
                row.PlacementWeights[edit.field] = edit.value;
            } else row[edit.field] = edit.value;
        }
    }
    assignNativeAuthorIds({entries: rows});
    return rows;
}
