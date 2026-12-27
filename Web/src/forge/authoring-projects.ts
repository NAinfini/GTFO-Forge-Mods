import {t as englishErrorText} from '../shared/i18n/i18n.ts';
import {readGraphDocument, graphDocumentRevision, type GraphDocument} from './graph-document.ts';
import {isBehaviorModule} from './behavior-module.ts';
import {hashResourceContent} from './resource-schema.ts';
import {validateRoomArchiveShape, roomIdentity, roomCatalog, resolveRoomRecord, type RoomLibraryArchive, decodeRoomArchive} from './room/room-library-model.ts';
import {trustedRoomSnapshot, portableRoomArchive, type RoomSourceContext} from './room/room-library-sources.ts';
import type {EnemyDraft, EnemyProfile} from './enemy/enemy-editor-model.ts';
import {readEnemyVisualLibrary, parseEnemyVisualLibrary, enemyBytesHash, type EnemyVisualLibrary} from './enemy/enemy-visual-library.ts';
import {loadVerifiedDataResource, preloadDataResources} from './lib/data-resource.ts';
import {enemyHomeDataResources} from './lib/data-resource-paths.ts';
import {isRecord} from './json.ts';
import {assetPaths} from './asset-paths.ts';
import type {AuthoringProjectKind} from './api-contract.ts';
type AuthoringProject = GraphDocument | RoomLibraryArchive | EnemyDraft;
export async function authoringProjectReference(kind: string, value: unknown) {
    if (kind === 'room') return structuredClone(sharedRoomRoot(decodeRoomArchive(value)).reference);
    if (kind === 'behavior' || kind === 'behavior-module') {
        const document = readGraphDocument(value);
        return {id: document.id, revision: await graphDocumentRevision(document)};
    }
    if (kind === 'enemy') {
        if (!isRecord(value) || value.format !== 'forge-enemy-definition-draft' || typeof value.id !== 'string')
            throw Error(englishErrorText('authoringMessages.englisherrors.publicationSources'));
        return {id: value.id, revision: await hashResourceContent(value)};
    }
    return undefined;
}
export interface EnemySourceContext {
    profile: EnemyProfile;
    visuals: EnemyVisualLibrary;
}
export const ENEMY_PROFILE_METADATA_BYTES = 8 * 1024 * 1024;
export const ENEMY_VISUAL_METADATA_BYTES = 2 * 1024 * 1024;
/** The profile parser and the enemy field readers are synchronous: every loader of enemy sources fetches the enemy workshop's home inputs first (the same list the workshop preloads). */
const preloadEnemySourceData = (signal?: AbortSignal) => preloadDataResources(enemyHomeDataResources, signal);
export async function createEnemySourceContext(profileText: string, visualText: string): Promise<EnemySourceContext> {
    const {loadVanillaValues} = await import('./vanilla-values.ts');
    await loadVanillaValues('enemy');
    const profileBytes = new TextEncoder().encode(profileText);
    if (profileBytes.byteLength > ENEMY_PROFILE_METADATA_BYTES) throw Error(englishErrorText('authoringMessages.englisherrors.publicationSources'));
    if (new TextEncoder().encode(visualText).byteLength > ENEMY_VISUAL_METADATA_BYTES)
        throw Error(englishErrorText('authoringMessages.englisherrors.publicationSources'));
    await preloadEnemySourceData();
    const {parseProfiles} = await import('./enemy/enemy-editor-model.ts');
    const profile: unknown = JSON.parse(profileText);
    return {profile: parseProfiles(profile), visuals: readEnemyVisualLibrary(visualText, await enemyBytesHash(profileBytes))};
}
export async function loadEnemySources(signal?: AbortSignal): Promise<EnemySourceContext> {
    const {loadVanillaValues} = await import('./vanilla-values.ts');
    const [profile, visual] = await Promise.all(
        ['enemy-editor-profiles.json', 'enemy-visual-catalog.json'].map(file => loadVerifiedDataResource(`${assetPaths.catalogs}/${file}`, signal))
    );
    if (!profile || !visual || profile.bytes > ENEMY_PROFILE_METADATA_BYTES || visual.bytes > ENEMY_VISUAL_METADATA_BYTES)
        throw Error(englishErrorText('authoringMessages.englisherrors.publicationSources'));
    await loadVanillaValues('enemy');
    await preloadEnemySourceData(signal);
    signal?.throwIfAborted();
    const {enemyProfileResource} = await import('./enemy/enemy-editor-model.ts');
    return {profile: await enemyProfileResource.load(signal), visuals: parseEnemyVisualLibrary(visual.value, profile.sha256)};
}
/** A share is one selected authored room plus its immutable dependency archive. */
export function sharedRoomRoot(archive: RoomLibraryArchive) {
    validateRoomArchiveShape(archive);
    if (archive.heads.length !== 1) throw Error(englishErrorText('authoringMessages.englisherrors.singleRoomPublication'));
    const head = archive.heads[0];
    if (!head) throw Error(englishErrorText('authoringMessages.englisherrors.singleRoomPublication'));
    const root = archive.rooms.find(row => roomIdentity(row.reference) === roomIdentity(head));
    if (!root) throw Error(englishErrorText('authoringMessages.englisherrors.publicationSources'));
    return root;
}
type AuthoringSources = {roomSources?: () => Promise<RoomSourceContext>; enemySources?: () => Promise<EnemySourceContext>};
export function validateAuthoringProject(kind: 'behavior' | 'behavior-module', value: unknown, sources?: AuthoringSources): Promise<GraphDocument>;
export function validateAuthoringProject(kind: 'room', value: unknown, sources?: AuthoringSources): Promise<RoomLibraryArchive>;
export function validateAuthoringProject(kind: 'enemy', value: unknown, sources?: AuthoringSources): Promise<EnemyDraft>;
export function validateAuthoringProject(kind: AuthoringProjectKind, value: unknown, sources?: AuthoringSources): Promise<AuthoringProject>;
export async function validateAuthoringProject(kind: AuthoringProjectKind, value: unknown, sources: AuthoringSources = {}): Promise<AuthoringProject> {
    if (kind === 'behavior' || kind === 'behavior-module') {
        const document = readGraphDocument(value);
        // 分类就是发布契约的一部分：模块条目必须真的是模块，模块体也不许顶普通行为的名发布。
        if (kind === 'behavior-module' && !isBehaviorModule(document)) throw Error(englishErrorText('authoringMessages.englisherrors.modulePublicationKind'));
        if (kind === 'behavior' && isBehaviorModule(document)) throw Error(englishErrorText('authoringMessages.englisherrors.modulePublicationKind'));
        // 每段自定义音频的格式、上限、权利声明与 revision 都在 `readGraphDocument` 读入时核对。
        await graphDocumentRevision(document);
        return document;
    }
    if (kind === 'room') {
        const archive = decodeRoomArchive(value),
            root = sharedRoomRoot(archive);
        if (!sources.roomSources) throw Error(englishErrorText('authoringMessages.englisherrors.publicationSources'));
        const trusted = await trustedRoomSnapshot(await sources.roomSources(), archive),
            catalog = roomCatalog(archive, trusted);
        // Check every included record as well as the root; unused uploads cannot hide untrusted dependencies.
        for (const record of archive.rooms) resolveRoomRecord(record, catalog);
        resolveRoomRecord(root, catalog);
        const closure = portableRoomArchive(archive, [root.reference], trusted);
        if (closure.rooms.length !== archive.rooms.length || closure.resources.length !== archive.resources.length)
            throw Error(englishErrorText('authoringMessages.englisherrors.publicationSources'));
        return archive;
    }
    if (kind === 'enemy') {
        // 与保存同一条规则（`readEnemyDraft`）：只拒挂错宿主的行为；还没做完的行为照样导得进来，检查与导出拦它。
        // 发布是固化的那一刻，服务端在发布校验里另做 `verifyBehaviorLibrary`。
        if (!sources.enemySources) throw Error(englishErrorText('authoringMessages.englisherrors.publicationSources'));
        const {profile, visuals} = await sources.enemySources();
        const {readEnemyDraft} = await import('./enemy/enemy-editor-model.ts');
        return readEnemyDraft(value, profile, visuals.catalog);
    }
    throw Error(englishErrorText('authoringMessages.englisherrors.publicationKind'));
}
