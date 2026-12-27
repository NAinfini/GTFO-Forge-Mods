import {readPublicData} from '../../forge/public-data.ts';
import {openEquipmentRecords} from './workshop-projects.ts';
import {localDocumentKey} from './equipment-heads.ts';
import {equipmentNameSchema} from '../../forge/equipment/equipment-authoring.ts';
import {isRecord, errorMessage} from '../../forge/json.ts';
import type {DocumentStore} from './document-store.ts';
import type {LocalRecord, LocalRecords} from './local-records.ts';
import {openLibraryDocuments} from './document-library.ts';
import {equipmentReferenceKey, namedEquipmentReference, type RundownEquipmentReference} from '../../forge/rundown-equipment-reference.ts';
import {assetPaths} from '../../forge/asset-paths.ts';
import {loadVanillaValues} from '../../forge/vanilla-values.ts';
import type {WorkshopEquipmentItem} from '../../forge/rundown-equipment-reference.ts';
import type {MapRundown} from '../../forge/map/map-document.ts';
import {
    isConsumableProject,
    equipmentProjectSchema,
    readWorkshopCatalog,
    readWorkshopExportBlocks,
    type EquipmentProject,
    type WorkshopCatalog
} from '../../forge/equipment/workshop-data.ts';
import {t} from '../i18n/i18n.ts';
import {createPackDraft, preparePackDraft} from '../editor/content-pack-draft.ts';
import {mapRundownEquipmentReferences, rewriteProjectEquipment} from '../../forge/map/map-consumables.ts';
import type {WorkOrigin} from '../../forge/published-project-identity.ts';
/** The author's workshop documents. A selected work that is missing stays an explicit, removable failed row;
 *  the package resolver decides whether that row blocks export. */
export async function loadRundownEquipment(
    catalog: WorkshopCatalog,
    rundown: Pick<MapRundown, 'weapons'> & Partial<Pick<MapRundown, 'expeditions'>>,
    signal?: AbortSignal,
    {requirePackageIdentity = true}: {requirePackageIdentity?: boolean} = {}
): Promise<WorkshopEquipmentItem[]> {
    const references = mapRundownEquipmentReferences(rundown);
    signal?.throwIfAborted();
    const local = await loadWorkshopEquipment(catalog);
    signal?.throwIfAborted();
    const selected = new Set(references.map(equipmentReferenceKey));
    return local.map(item => {
        const stored = references.find(reference => equipmentReferenceKey(reference) === equipmentReferenceKey(item.reference));
        if (stored) item = {...item, reference: stored};
        const parsed = equipmentProjectSchema.safeParse(item.state);
        if (parsed.success) item = {...item, name: parsed.data.name, reference: namedEquipmentReference(item.reference, parsed.data.name)};
        if (
            !requirePackageIdentity ||
            item.error ||
            !selected.has(equipmentReferenceKey(item.reference)) ||
            !parsed.success ||
            !isConsumableProject(parsed.data)
        )
            return item;
        const draft = preparePackDraft(createPackDraft('weapon:' + item.reference.documentKey), parsed.data.name, 'weapon');
        if (draft.saved !== true) return {...item, error: t('workshop.pack.identityNotSaved')};
        const {team, name, entry, version} = draft;
        return {...item, packageIdentity: {team, name, entry, version, displayName: draft.displayName ?? parsed.data.name}};
    });
}
/** Save a copy as the author's own work and hand back the reference to it. */
async function saveEquipmentCopy(documents: DocumentStore<EquipmentProject>, state: EquipmentProject): Promise<string> {
    const key = await documents.create(state);
    await documents.flush(key);
    const saved = documents.entry(key);
    if (saved?.status !== 'saved') throw saved?.error || Error(t('workshop.library.failed'));
    return key;
}
/** A community weapon as one of the author's works: the copy already in the workshop, else a new copy with attribution. */
export async function communityEquipmentCopy(
    catalog: WorkshopCatalog,
    project: unknown,
    origin: WorkOrigin,
    signal?: AbortSignal
): Promise<RundownEquipmentReference> {
    const existing = (await loadWorkshopEquipment(catalog)).find(row => equipmentProjectSchema.safeParse(row.state).data?.origin?.id === origin.id);
    signal?.throwIfAborted();
    if (existing) return structuredClone(existing.reference);
    const state = equipmentProjectSchema.parse({...(project as object), origin});
    const documents = await openLibraryDocuments('weapon', catalog);
    try {
        return namedEquipmentReference({kind: 'workshop', documentKey: await saveEquipmentCopy(documents, state)}, state.name);
    } finally {
        documents.close();
    }
}
/** Importing a community Rundown or level: its carried equipment becomes the importer's own works and its references point at them. */
export async function adoptCarriedEquipment(rundown: MapRundown, origin: WorkOrigin | undefined, signal?: AbortSignal): Promise<void> {
    const owners = [rundown, ...rundown.expeditions.map(row => row.project)].filter(owner => owner.carriedEquipment?.length);
    if (!owners.length) return;
    const catalog = await loadRundownEquipmentCatalog(signal),
        // A work already in the workshop from the same origin is reused, as `communityEquipmentCopy` does, so importing again adds no duplicate.
        adopted = new Map<string, string>();
    for (const row of await loadWorkshopEquipment(catalog)) {
        const id = equipmentProjectSchema.safeParse(row.state).data?.origin?.id;
        if (id) adopted.set(id, row.reference.documentKey);
    }
    signal?.throwIfAborted();
    const documents = await openLibraryDocuments('weapon', catalog);
    try {
        for (const owner of owners) {
            const keys = new Map<string, string>();
            for (const row of owner.carriedEquipment!) {
                const parsed = equipmentProjectSchema.parse(row.state),
                    state = parsed.origin || !origin ? parsed : {...parsed, origin};
                signal?.throwIfAborted();
                const known = state.origin ? adopted.get(state.origin.id) : undefined,
                    key = known ?? (await saveEquipmentCopy(documents, state));
                if (state.origin) adopted.set(state.origin.id, key);
                keys.set(row.documentKey, key);
            }
            if (owner === rundown) {
                rundown.weapons = rundown.weapons?.map(reference => ({...reference, documentKey: keys.get(reference.documentKey) ?? reference.documentKey}));
                for (const row of rundown.expeditions) rewriteProjectEquipment(row.project, keys);
            } else rewriteProjectEquipment(owner as MapRundown['expeditions'][number]['project'], keys);
            delete owner.carriedEquipment;
        }
    } finally {
        documents.close();
    }
}
// User-authored workshop documents are the only source here; the resource catalog that would supply
// native and mod entries does not exist yet, so nothing is labelled as one.
export async function loadWorkshopEquipment(catalog: WorkshopCatalog): Promise<WorkshopEquipmentItem[]> {
    const documents = await openLibraryDocuments('weapon', catalog);
    try {
        // The document coordinator intentionally lists readable projects only. Read broken records as
        // metadata here, without admitting their invalid bytes as an editable or repaired document.
        const records = await openEquipmentRecords();
        try {
            return await readWorkshopEquipmentRows(documents, records);
        } finally {
            records.close();
        }
    } finally {
        documents.close();
    }
}

/** Shared listing projection: broken bytes are metadata only and never admitted as valid editor state.
 *  The library is read in full once (the document list); the rows it leaves out are found from the catalog and read one by one. */
async function readWorkshopEquipmentRows(
    documents: Pick<DocumentStore<EquipmentProject>, 'list' | 'get'>,
    records: Pick<LocalRecords, 'catalog' | 'get'>
): Promise<WorkshopEquipmentItem[]> {
    const listed = await documents.list(),
        known = new Set(listed.map(row => row.key)),
        raw = (await Promise.all((await records.catalog()).filter(entry => !known.has(localDocumentKey(entry.id))).map(entry => records.get(entry.id)))).filter(
            (row): row is LocalRecord => row !== undefined
        );
    const rows = await Promise.all(
        listed.map(async (row): Promise<WorkshopEquipmentItem> => {
            const reference = {kind: 'workshop' as const, documentKey: row.key};
            const rawName = equipmentNameSchema.safeParse(row.name),
                name = rawName.success ? rawName.data : '';
            try {
                const state = await documents.get(row.key);
                if (!state) throw Error('Equipment document is missing');
                return {reference: namedEquipmentReference(reference, state.name), source: 'user', name: state.name, state};
            } catch (error) {
                return {reference, source: 'user', name, state: null, error: errorMessage(error)};
            }
        })
    );
    for (const row of raw) {
        const reference = {kind: 'workshop' as const, documentKey: localDocumentKey(row.id)};
        const parsed = equipmentProjectSchema.safeParse(row.data),
            rawName = equipmentNameSchema.safeParse(isRecord(row.data) ? row.data.name : undefined);
        rows.push({
            reference,
            source: 'user',
            name: rawName.success ? rawName.data : '',
            state: null,
            error: parsed.success ? 'Equipment record is not available in the document list' : parsed.error.message
        });
    }
    return rows;
}

// This catalog route is shared by the browser and export workers. It has no authoring UI or identity writes.
// Fetch current workshop documents; selections persist references only.
export async function loadRundownEquipmentCatalog(signal?: AbortSignal) {
    const fetchJson = (file: string): Promise<unknown> => readPublicData(`${assetPaths.workshop}/${file}`, signal);
    // Equipment checks read vanilla values synchronously, so the projection is loaded before the catalog is returned.
    const [base, exports] = await Promise.all([fetchJson('catalog.json'), fetchJson('export.json'), loadVanillaValues('equipment')]);
    return {...readWorkshopCatalog(base), exportBlocks: readWorkshopExportBlocks(exports)};
}
