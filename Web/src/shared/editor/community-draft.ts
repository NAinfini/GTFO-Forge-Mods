import type {ContentPackOutput} from '../../forge/content-pack.ts';
import type {RoomLibraryArchive} from '../../forge/room/room-library-model.ts';
import type {LibraryProject} from '../storage/project-library.ts';
import type {PackDraft, PackIdentity} from './content-pack-draft.ts';
import {newConsentDraft, type ConsentDraft} from './publish-consent.tsx';

type PackBuilder = (identity: PackIdentity, signal: AbortSignal) => Promise<ContentPackOutput>;
export interface CommunityDraft {
    title: string;
    description: string;
    replacesId: string;
    limit: number | null;
    owner: string | null;
    titleInitialized?: boolean;
    pack?: PackDraft;
    build?: PackBuilder;
    consent: ConsentDraft;
}

export function createCommunityDraft(): CommunityDraft {
    return {title: '', description: '', replacesId: '', limit: null, owner: null, consent: newConsentDraft()};
}

/** 发布一间房：固定下来的版本加它的资源闭包（与房间工坊的备份、地图放入房间同一种快照）作为社区条目。
 *  房间工坊的导出与社区「分享」都从这里取。 */
export async function roomPublication(archive: RoomLibraryArchive): Promise<LibraryProject> {
    const root = (await import('../../forge/authoring-projects.ts')).sharedRoomRoot(archive);
    return {id: root.reference.id, kind: 'room', name: root.document.name, project: archive};
}
