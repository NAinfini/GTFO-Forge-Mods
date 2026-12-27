// The synchronous native-row consumer needs only row values, never the raw evidence catalog.
import {defineDataResource} from './lib/data-resource.ts';

const rows = defineDataResource(
    'data/catalogs/vanilla-values-native.json',
    value =>
        (
            value as {
                nativeRows: Record<string, Record<string, {value: Record<string, unknown>}>>;
            }
        ).nativeRows
);
export function vanillaNativeRowReference(kind: string, id: number): Readonly<Record<string, unknown>> | undefined {
    return rows.get()[kind]?.[String(id)]?.value;
}
export function vanillaNativeRow(kind: string, id: number): Record<string, unknown> | undefined {
    const row = vanillaNativeRowReference(kind, id);
    return row ? structuredClone(row) : undefined;
}
