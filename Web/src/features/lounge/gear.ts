import {assetPaths} from '../../forge/asset-paths.ts';
import {isRecord, jsonEqual} from '../../forge/json.ts';
import {readPublicData} from '../../forge/public-data.ts';
import type {LoungeEquipmentSelection, LoungeEquipmentSlot} from '../../forge/api-contract.ts';
import {loungeRenderRequest, loungeWorkIdentity, type LoungeEquipmentDisplay, type LoungeRenderRequest} from '../../forge/lounge/work-display-contract.ts';

/** One choice on the weapon rack: a stock item or one of the reader's own workshop works. */
export interface GearChoice {
    key: string;
    slot: LoungeEquipmentSlot;
    name: string;
    thumbnail: string | null;
    selection: LoungeEquipmentSelection;
    own: boolean;
}
const slotOf: Record<string, LoungeEquipmentSlot> = {GearStandard: 'main', GearSpecial: 'special', GearClass: 'tool', GearMelee: 'melee'};
const localId = /^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/;

/** Stock gear from the same published workshop catalogue the server checks selections against. */
export async function stockGear(signal?: AbortSignal): Promise<GearChoice[]> {
    const catalog: unknown = await readPublicData(`${assetPaths.workshop}/catalog.json`, signal);
    if (!isRecord(catalog) || !Array.isArray(catalog.templates)) throw Error('CATALOG_UNAVAILABLE');
    const out: GearChoice[] = [];
    for (const row of catalog.templates) {
        if (!isRecord(row) || typeof row.id !== 'number' || !Number.isSafeInteger(row.id) || typeof row.name !== 'string' || !isRecord(row.baseItem)) continue;
        const slot = slotOf[String(row.baseItem.inventorySlot)];
        if (!slot) continue;
        out.push({
            key: 'builtin:' + row.id,
            slot,
            name: row.name,
            thumbnail: typeof row.thumbnail === 'string' ? '/' + row.thumbnail : null,
            selection: {source: 'builtin', gearId: row.id},
            own: false
        });
    }
    return out;
}

/** The reader's own weapon works on this device. Main and special firearms may go in either firearm slot. */
export async function ownGear(): Promise<GearChoice[]> {
    const [{openEquipmentRecords, equipmentRows}, {isConsumableProject}] = await Promise.all([
        import('../../shared/storage/workshop-projects.ts'),
        import('../../forge/equipment/workshop-data.ts')
    ]);
    const records = await openEquipmentRecords();
    try {
        const {projects} = equipmentRows(await records.list()),
            out: GearChoice[] = [];
        for (const {id, state} of projects) {
            if (isConsumableProject(state) || !localId.test(id)) continue;
            const name = state.name.slice(0, 80),
                slots: LoungeEquipmentSlot[] =
                    state.equipmentType === 'main' || state.equipmentType === 'special' ? ['main', 'special'] : [state.equipmentType];
            for (const slot of slots)
                out.push({
                    key: `local:${id}:${slot}`,
                    slot,
                    name,
                    thumbnail: null,
                    selection: {source: 'local', projectId: id, name, baseGearId: state.templateId},
                    own: true
                });
        }
        return out;
    } finally {
        records.close();
    }
}

/**
 * Resolve one immutable public weapon version into the exact content-addressed art request. Local IndexedDB projects are
 * deliberately outside this boundary: another browser cannot verify or reproduce them from a lounge presence snapshot.
 */
export async function publishedGearRenderSource(selection: Extract<LoungeEquipmentSelection, {source: 'published'}>, signal?: AbortSignal) {
    const [{loadPublishedWeapon}, {equipmentProjectSchema, isConsumableProject, validateState}, {loadEquipmentCatalog}] = await Promise.all([
        import('../../shared/api/published-projects.ts'),
        import('../../forge/equipment/workshop-data.ts'),
        import('../../shared/storage/document-library.ts')
    ]);
    const [{item, metadata}, catalog] = await Promise.all([loadPublishedWeapon(selection.publicationId, signal), loadEquipmentCatalog(signal)]);
    const project = equipmentProjectSchema.parse(item.project),
        checked = validateState(catalog, project);
    if (!checked.valid) throw Error('LOUNGE_DISPLAY_INVALID');
    if (isConsumableProject(project) || project.templateId !== selection.baseGearId) throw Error('LOUNGE_DISPLAY_IDENTITY_INVALID');
    const identity = loungeWorkIdentity(metadata);
    if (identity.kind !== 'weapon') throw Error('LOUNGE_DISPLAY_IDENTITY_INVALID');
    const appearance: LoungeEquipmentDisplay['appearance'] = {
        equipmentType: project.equipmentType,
        templateId: project.templateId,
        parts: structuredClone(project.parts),
        stats: structuredClone(project.stats),
        ...(project.partTransforms === undefined ? {} : {partTransforms: structuredClone(project.partTransforms)}),
        ...(project.extraParts === undefined ? {} : {extraParts: structuredClone(project.extraParts)}),
        ...(project.modelAttachments === undefined ? {} : {modelAttachments: structuredClone(project.modelAttachments)}),
        ...(project.nativeTables === undefined ? {} : {nativeTables: structuredClone(project.nativeTables)}),
        ...(project.borrow === undefined ? {} : {borrow: structuredClone(project.borrow)}),
        ...(project.toolFields === undefined ? {} : {toolFields: structuredClone(project.toolFields)}),
        ...(project.meleeAnimationSet === undefined ? {} : {meleeAnimationSet: project.meleeAnimationSet})
    };
    const display: LoungeEquipmentDisplay = {
        kind: 'weapon',
        identity: {...identity, kind: 'weapon'},
        slot: project.equipmentType,
        selection: structuredClone(selection),
        appearance
    };
    return {request: await loungeRenderRequest(display), project, catalog};
}

export async function publishedGearRenderRequest(
    selection: Extract<LoungeEquipmentSelection, {source: 'published'}>,
    signal?: AbortSignal
): Promise<LoungeRenderRequest> {
    return (await publishedGearRenderSource(selection, signal)).request;
}

/**
 * The reader's own published weapons, each read back through the weapon picker's checked path. Only the author may equip
 * a published work, so `ids` comes from the reader's own uploads. The server checks the stored work, which fills exactly
 * the slot it was authored for (a main weapon never goes in the special slot), and the base gun is `templateId`.
 * `failed` counts works that could not be read; they are reported, never dropped silently.
 */
export async function publishedGear(ids: readonly string[], signal?: AbortSignal): Promise<{choices: GearChoice[]; failed: number}> {
    const [{loadPublishedWeapon}, {equipmentProjectSchema, isConsumableProject}] = await Promise.all([
        import('../../shared/api/published-projects.ts'),
        import('../../forge/equipment/workshop-data.ts')
    ]);
    const settled = await Promise.allSettled(
        ids.map(async (id): Promise<GearChoice | null> => {
            const {item, metadata} = await loadPublishedWeapon(id, signal),
                parsed = equipmentProjectSchema.parse(item.project);
            if (isConsumableProject(parsed)) return null;
            return {
                key: 'published:' + id,
                slot: parsed.equipmentType,
                name: metadata.title.slice(0, 80),
                thumbnail: null,
                selection: {source: 'published', publicationId: id, baseGearId: parsed.templateId},
                own: true
            };
        })
    );
    signal?.throwIfAborted();
    const choices: GearChoice[] = [];
    let failed = 0;
    for (const result of settled) {
        if (result.status === 'rejected') failed++;
        else if (result.value) choices.push(result.value);
    }
    return {choices, failed};
}

export const sameSelection = (a: LoungeEquipmentSelection | null, b: LoungeEquipmentSelection | null) => jsonEqual(a, b);
