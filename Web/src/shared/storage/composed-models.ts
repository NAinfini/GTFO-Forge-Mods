import {readComposedModel, sealComposedModel, verifyComposedModel, type ComposedModel} from '../../forge/composed-model.ts';
import {listLocalRecords, type LocalRecord, type LocalRecords} from './local-records.ts';
import {newestFirst} from './work-kinds.ts';
import {requireResource} from '../../forge/resource-schema.ts';
import {t} from '../i18n/i18n.ts';
import {isRecord} from '../../forge/json.ts';
import {formatVersion} from '../../forge/forge-version.ts';
import {workStorage} from '../host-ports.ts';

export interface StoredComposedModel {
    model: ComposedModel;
    updatedAt: number;
}
/** 读不出来的作品：只留身份、名字（原始记录里有就用）和保存时间，内容不解析。 */
export interface UnreadableComposedModel {
    id: string;
    name: string;
    updatedAt: number;
    /** 为什么打不开，已写成当前语言。 */ unreadable: string;
}
export interface ComposedModelLibrary {
    models: StoredComposedModel[];
    unreadable: UnreadableComposedModel[];
}

async function withModels<R>(run: (records: LocalRecords<ComposedModel>) => Promise<R>): Promise<R> {
    const records = (await workStorage().records('model')) as LocalRecords<ComposedModel>;
    try {
        return await run(records);
    } finally {
        records.close();
    }
}

export function newComposedModel(name: string): ComposedModel {
    return {
        schemaVersion: formatVersion,
        reference: {id: 'model:' + crypto.randomUUID(), revision: '0'.repeat(64)},
        name: name.trim() || t('modelWorkshop.untitled'),
        parts: []
    };
}

export async function listComposedModels(): Promise<ComposedModelLibrary> {
    return verifyComposedModelRows(await listLocalRecords('model'));
}

/** Verify an already-read snapshot; list readers need not open the device library twice. */
export async function verifyComposedModelRows(rows: readonly LocalRecord[]): Promise<ComposedModelLibrary> {
    const result = composedModelRows(rows);
    const checked = await Promise.all(
        result.models.map(async row => {
            try {
                return {...row, model: await verifyComposedModel(row.model)};
            } catch {
                result.unreadable.push({
                    id: row.model.reference.id,
                    name: row.model.name,
                    updatedAt: row.updatedAt,
                    unreadable: t('modelWorkshop.unreadableContent')
                });
                return null;
            }
        })
    );
    return {models: checked.filter((row): row is StoredComposedModel => row !== null), unreadable: result.unreadable};
}

export function loadComposedModel(id: string): Promise<ComposedModel | undefined> {
    return withModels(async records => {
        const row = await records.get(id);
        if (!row) return;
        const model = await verifyComposedModel(row.data);
        requireResource(model.reference.id === row.id && row.id === id, t('modelWorkshop.workUnreadable'));
        return model;
    });
}

export async function saveComposedModel(model: ComposedModel): Promise<ComposedModel> {
    const sealed = await sealComposedModel(model);
    await withModels(async records => {
        const prior = await records.get(sealed.reference.id);
        if (prior) {
            const stored = await verifyComposedModel(prior.data);
            requireResource(stored.reference.id === prior.id, t('modelWorkshop.workUnreadable'));
            requireResource(stored.reference.revision === model.reference.revision, t('modelWorkshop.changedElsewhere'));
        }
        await records.compareAndSet(sealed.reference.id, prior, {id: sealed.reference.id, data: sealed, updatedAt: Date.now()});
    });
    return sealed;
}

/** 按身份取原始记录，不解析、不校验：读不出来的作品进回收区时原样保存。 */
export function readStoredModelRow(id: string): Promise<LocalRecord | undefined> {
    return withModels(async records => (await records.get(id)) ?? undefined);
}

/** 把原始记录原样写回（回收区里读不出来的作品放回用）；已有同身份的作品时不覆盖。 */
export function restoreStoredModelRow(row: LocalRecord): Promise<void> {
    return withModels(async records => {
        if (await records.get(row.id)) throw Error(t('modelWorkshop.changedElsewhere'));
        await records.compareAndSet(row.id, undefined, row as LocalRecord<ComposedModel>);
    });
}

export function removeComposedModel(id: string): Promise<void> {
    return withModels(records => records.remove(id));
}

const rawName = (row: LocalRecord) => {
    const name = (row.data as {name?: unknown} | null)?.name;
    return typeof name === 'string' && name.trim() ? name : row.id;
};

function composedModelRows(rows: readonly LocalRecord[]): ComposedModelLibrary {
    const models: StoredComposedModel[] = [],
        unreadable: UnreadableComposedModel[] = [];
    for (const row of [...rows].sort(newestFirst)) {
        let reason = t('modelWorkshop.unreadableContent');
        try {
            const model = readComposedModel(row.data);
            if (model.reference.id !== row.id) {
                reason = t('modelWorkshop.unreadableIdentity');
                requireResource(false, reason);
            }
            models.push({model, updatedAt: row.updatedAt});
        } catch {
            unreadable.push({
                id: row.id,
                name: rawName(row),
                updatedAt: row.updatedAt,
                unreadable: isRecord(row.data) ? reason : t('site.worksRowMissing', {field: t('site.worksRowField.data')})
            });
        }
    }
    return {models, unreadable};
}
