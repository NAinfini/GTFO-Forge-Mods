import type {LevelWork} from '../../shared/editor/use-in-level-intent.ts';
import {levelWorkRevision} from '../../shared/editor/use-in-level-intent.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {documentKeyId} from '../../shared/storage/document-store.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {AuthoredEnemyVariant} from '../../forge/enemy/enemy-native-blocks.ts';
import type {EquipmentProject, WorkshopCatalog} from '../../forge/equipment/workshop-data.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import type {CustomSound} from '../../forge/custom-sound.ts';
import type {ComposedModel} from '../../forge/composed-model.ts';
import {workStorage} from '../../shared/host-ports.ts';

export type LevelWorkContent =
    | {kind: 'room'; project: MapProject}
    | {kind: 'enemy'; variant: AuthoredEnemyVariant}
    | {kind: 'gear'; state: EquipmentProject; catalog: WorkshopCatalog}
    | {kind: 'behavior'; document: GraphDocument}
    | {kind: 'audio'; sound: CustomSound}
    | {kind: 'model'; model: ComposedModel; gameReady: boolean};

/** Reject a changed local work instead of silently substituting its latest contents. */
export async function assertLevelWorkRevision(work: LevelWork, value: unknown): Promise<void> {
    if ((await levelWorkRevision(value)) !== work.revision) throw Error(t('useInLevel.changed'));
}
export async function loadLevelWork(work: LevelWork, signal: AbortSignal): Promise<LevelWorkContent> {
    signal.throwIfAborted();
    if (work.kind === 'room') {
        const [{portableRoomArchive}, {instantiateRoom}, {createMapProject}] = await Promise.all([
            import('../../forge/room/room-library-sources.ts'),
            import('../../forge/map/map-room-library.ts'),
            import('../../forge/map/map-project.ts')
        ]);
        const store = await workStorage().rooms.open();
        try {
            const record = await store.get({id: work.id, revision: work.revision}),
                archive = portableRoomArchive(await store.archive(), [record.reference]),
                project = createMapProject();
            project.rooms = [instantiateRoom(record, archive, project.zones[0]!.id)];
            project.entryRoomId = project.rooms[0]!.id;
            project.extraction = null;
            project.roomLibrary = archive;
            return {kind: 'room', project};
        } finally {
            store.close();
        }
    }
    if (work.kind === 'enemy') {
        const [{loadEnemySources}, {readEnemyDraft, prototypeById}, {loadEnemyMapVariant}] = await Promise.all([
            import('../../forge/authoring-projects.ts'),
            import('../../forge/enemy/enemy-editor-model.ts'),
            import('../enemy-editor/enemy-map-variant.ts')
        ]);
        const sources = await loadEnemySources(signal),
            store = await workStorage().enemies.open();
        try {
            const raw = await store.get(documentKeyId(work.id));
            if (!raw) throw Error(t('useInLevel.missing'));
            await assertLevelWorkRevision(work, raw);
            const draft = readEnemyDraft(raw, sources.profile),
                prototype = prototypeById(sources.profile, draft.prototypeId);
            if (!prototype) throw Error(t('useInLevel.missing'));
            return {kind: 'enemy', variant: await loadEnemyMapVariant(draft, prototype, signal)};
        } finally {
            store.close?.();
        }
    }
    if (work.kind === 'gear') {
        const {openLibraryDocuments, loadEquipmentCatalog} = await import('../../shared/storage/document-library.ts'),
            catalog = await loadEquipmentCatalog(signal),
            store = await openLibraryDocuments('weapon', catalog);
        try {
            const state = await store.get(work.id, {reload: true});
            if (!state) throw Error(t('useInLevel.missing'));
            await assertLevelWorkRevision(work, state);
            return {kind: 'gear', state, catalog};
        } finally {
            store.close();
        }
    }
    if (work.kind === 'behavior') {
        const {openGraphDocumentStore} = await import('../logic/logic-store.ts'),
            store = await openGraphDocumentStore();
        try {
            const document = await store.get(work.id, {reload: true});
            if (!document) throw Error(t('useInLevel.missing'));
            await assertLevelWorkRevision(work, document);
            return {kind: 'behavior', document};
        } finally {
            store.close();
        }
    }
    if (work.kind === 'audio') {
        const {listAudioLibrary} = await import('../../shared/storage/audio-library.ts'),
            sound = (await listAudioLibrary()).clips.find(row => row.reference.id === work.id && row.reference.revision === work.revision);
        if (!sound) throw Error(t('useInLevel.missing'));
        return {kind: 'audio', sound};
    }
    const [{loadComposedModel}, {loadModelPartsLibrary}, {flattenComposedModel}] = await Promise.all([
        import('../../shared/storage/composed-models.ts'),
        import('../../forge/model-parts-library.ts'),
        import('../../forge/composed-model.ts')
    ]);
    const model = await loadComposedModel(work.id);
    if (!model) throw Error(t('useInLevel.missing'));
    if (model.reference.revision !== work.revision) throw Error(t('useInLevel.changed'));
    const parts = await loadModelPartsLibrary(signal),
        flat = flattenComposedModel(model),
        gameReady =
            (flat.parts.length > 0 || flat.importedParts.length > 0) &&
            !flat.roomParts.length &&
            flat.parts.every(part =>
                parts.some(
                    entry =>
                        entry.availability === 'game-ready' &&
                        entry.source?.resource.id === part.resource.id &&
                        entry.source.resource.revision === part.resource.revision
                )
            );
    return {kind: 'model', model, gameReady};
}
