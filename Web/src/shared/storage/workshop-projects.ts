import type {ZodError} from 'zod';
import {validateState, equipmentProjectSchema, workshopStateSchema, type EquipmentProject, type WorkshopCatalog} from '../../forge/equipment/workshop-data.ts';
import {consumableProjectSchema} from '../../forge/equipment/consumable-data.ts';
import {equipmentBlockIdSchema, equipmentDomain} from '../../forge/equipment/equipment-authoring.ts';
import {readBehaviorLibrary} from '../../forge/behavior-library.ts';
import {assertPackIdentityKeyAvailable} from './content-pack-identities.ts';
import {localDocumentKey} from './equipment-heads.ts';
import {readGraphDocument} from '../../forge/graph-document.ts';
import {isRecord} from '../../forge/json.ts';
import {t} from '../i18n/i18n.ts';
import {readLocalRecord, type LocalRecord, type LocalRecords, type RecordLibrary} from './local-records.ts';
import type {LocalDocuments} from './document-store.ts';
import {newestFirst} from './work-kinds.ts';
import {workStorage} from '../host-ports.ts';

/** 一条读不成装备工程的记录：原样保留，由作者下载或删除；它不挡住其余工程。
 *  name 与 field 给界面说明是哪件、哪个字段；detail 是校验原文，只随下载文件给出。 */
export interface BrokenEquipment {
    id: string;
    updatedAt: number;
    name: string;
    field: string;
    detail: string;
    data: unknown;
}

function brokenRow(id: string, updatedAt: number, data: unknown, error: ZodError): BrokenEquipment {
    const issue = equipmentReadIssues(data, error)[0];
    return {
        id,
        updatedAt,
        name: isRecord(data) && typeof data.name === 'string' && data.name.trim() ? data.name : id,
        field: issue?.path.join('.') || '',
        detail: issue?.message ?? '',
        data
    };
}

function equipmentReadIssues(value: unknown, error: ZodError) {
    const specific =
        isRecord(value) && (value.equipmentType === 'consumable' || Object.hasOwn(value, 'item'))
            ? consumableProjectSchema.safeParse(value)
            : workshopStateSchema.safeParse(value);
    return specific.success ? error.issues : specific.error.issues;
}
function readEquipmentProject(value: unknown): EquipmentProject {
    const parsed = equipmentProjectSchema.safeParse(value);
    if (parsed.success) return parsed.data;
    throw parsed.error;
}

/** 打开装备仓库。 */
export function openEquipmentRecords(): Promise<RecordLibrary> {
    return workStorage().records('weapon');
}

/** 逐条读：合形状的工程按最近保存排序，不合形状的记录单独列出原因。 */
export function equipmentRows(rows: LocalRecord[]) {
    const projects: {id: string; state: EquipmentProject; updatedAt: number}[] = [],
        broken: BrokenEquipment[] = [];
    for (const row of rows) {
        const updatedAt = Number.isFinite(row.updatedAt) ? row.updatedAt : 0,
            parsed = equipmentProjectSchema.safeParse(row.data);
        if (parsed.success) projects.push({id: row.id, state: parsed.data, updatedAt});
        else broken.push(brokenRow(row.id, updatedAt, row.data, parsed.error));
    }
    projects.sort(newestFirst);
    return {projects, broken};
}

/** Raw but provably legal addresses remain occupied even when the rest of a work cannot be read.
 * Gear and Item-backed projects share this allocation pool; invalid values are never coerced. */
export function equipmentBlockIds(rows: readonly LocalRecord[]): Set<number> {
    return new Set(
        rows.flatMap(row => {
            const parsed = equipmentBlockIdSchema.safeParse(isRecord(row.data) ? row.data.blockId : undefined);
            return parsed.success ? [parsed.data] : [];
        })
    );
}
export function freeEquipmentBlockId(start: number, rows: readonly LocalRecord[], catalog: WorkshopCatalog): number {
    let id = equipmentBlockIdSchema.parse(start);
    const used = equipmentBlockIds(rows);
    for (const reserved of catalog.reservedIds ?? []) used.add(reserved);
    while (used.has(id) && id <= 4294967295) id++;
    if (id > 4294967295) throw Error(t('workshop.number.exhausted'));
    return id;
}
/** Rebind only definitions owned by this copied work. External references and graph literals stay exact. */
export function rebindNewEquipmentProject(project: EquipmentProject, blockId: number, id: string): EquipmentProject {
    const state = structuredClone(project),
        kind = equipmentDomain(state),
        old = String(state.blockId);
    state.blockId = blockId;
    if (state.behaviors) {
        const library = readBehaviorLibrary(state.behaviors);
        state.behaviors = {
            ...library,
            definitions: library.definitions.map(({document}) => {
                const host = document.layout.host;
                if (!host) return {document};
                if (host.kind !== kind || host.ref !== old || host.command !== undefined) throw Error(t('workshop.number.hostMismatch'));
                return {
                    document: readGraphDocument({
                        ...document,
                        layout: {...document.layout, host: {...host, ref: String(blockId), back: '/workshop?project=' + encodeURIComponent(id)}}
                    })
                };
            })
        };
    }
    return state;
}

/** openDocumentStore 用的装备文档：读写前按目录校验，列表只含能打开的工程，最近保存的在前。 */
export function equipmentDocuments(catalog: WorkshopCatalog, records: LocalRecords): LocalDocuments {
    const observed = new Map<string, LocalRecord | undefined>();
    const read = async (id: string) => {
        const row = await records.get(id);
        observed.set(id, row === undefined ? undefined : structuredClone(row));
        const data = row?.data;
        if (data === undefined) return {data: undefined, base: row ?? null};
        const state = readEquipmentProject(data);
        if (!validateState(catalog, state).valid) throw Error(t('workshop.library.fixErrors'));
        return {data: state, base: row ?? null};
    };
    const write = async (id: string, data: unknown, expected: LocalRecord | undefined) => {
        const state = equipmentProjectSchema.parse(data);
        if (!validateState(catalog, state).valid) throw Error(t('workshop.library.fixErrors'));
        // Block-number uniqueness is a cross-work invariant: only a new work or a changed number reads and guards the whole library; any other save is a single-row CAS.
        const library = !expected || !isRecord(expected.data) || expected.data.blockId !== state.blockId ? await records.list() : undefined;
        if (library && equipmentBlockIds(library.filter(row => row.id !== id)).has(state.blockId)) throw Error(t('workshop.repair.error.blockIdConflict'));
        const next = {...structuredClone(expected), id, data: structuredClone(state), updatedAt: Date.now()};
        await records.compareAndSet(id, expected, next, undefined, library);
        observed.set(id, structuredClone(next));
        return structuredClone(next);
    };
    return {
        async create(id, data) {
            assertPackIdentityKeyAvailable('weapon:' + localDocumentKey(id));
            const incoming = equipmentProjectSchema.parse(data);
            // A fresh copy may retry allocation after contention; no existing work or reviewed number is changed.
            for (let attempt = 0; attempt < 8; attempt++) {
                const library = await records.list(),
                    state = rebindNewEquipmentProject(incoming, freeEquipmentBlockId(incoming.blockId, library, catalog), id);
                if (!validateState(catalog, state).valid) throw Error(t('workshop.library.fixErrors'));
                const next = {id, data: state, updatedAt: Date.now()};
                try {
                    await records.compareAndSet(id, undefined, next, undefined, library);
                    observed.set(id, structuredClone(next));
                    return {data: structuredClone(state), base: structuredClone(next)};
                } catch (error) {
                    if (!isRecord(error) || error.code !== 'DOCUMENT_CONFLICT' || (await records.get(id)) || attempt === 7) throw error;
                }
            }
            throw Error(t('settings.changed'));
        },
        draftBase: {
            read,
            write: (id, data, _json, base) => write(id, data, base === null ? undefined : readLocalRecord(base)),
            matches: async (id, base) => JSON.stringify((await records.get(id)) ?? null) === JSON.stringify(base)
        },
        list: async () => {
            const rows = await records.list();
            // A list refresh must not bless another tab's changes to an already open draft.
            // 行是刚从库里读出来的，只交给这里；调用方拿到的是校验后另建的工程。
            for (const row of rows) if (!observed.has(row.id)) observed.set(row.id, row);
            return equipmentRows(rows).projects.map(p => ({id: p.id, name: p.state.name, state: p.state, updatedAt: p.updatedAt}));
        },
        get: async id => (await read(id)).data,
        put: (id, data) => write(id, data, observed.get(id)),
        async remove(id) {
            await records.compareAndSet(id, observed.get(id), null);
            observed.set(id, undefined);
        },
        // 读不成工程的记录按行删除与放回：只核记录外壳，不按装备格式或目录读它。
        rows: {
            async get(id) {
                const row = await records.get(id);
                if (!row) return undefined;
                return {row, name: isRecord(row.data) && typeof row.data.name === 'string' && row.data.name.trim() ? row.data.name : id};
            },
            async remove(id, row) {
                await records.compareAndSet(id, readLocalRecord(row), null);
                observed.set(id, undefined);
            },
            async restore(row) {
                const record = readLocalRecord(row),
                    id = (await records.get(record.id)) === undefined ? record.id : crypto.randomUUID(),
                    next = {...record, id};
                await records.compareAndSet(id, undefined, next);
                observed.set(id, structuredClone(next));
                return id;
            }
        },
        close: () => records.close()
    };
}
