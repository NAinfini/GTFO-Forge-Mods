import type {MapCommunityOrigin, StoredProjectRecord} from '../../../forge/map/map-document.ts';

/** 作品库卡片的顺序：社区共享的排在后面，其余按修改时间倒序。 */
const projectOrigin = (record: StoredProjectRecord): MapCommunityOrigin | undefined | null => record.community;
export function sortProjectRecords(records: readonly StoredProjectRecord[]): StoredProjectRecord[] {
    return [...records].sort(
        (a, b) => Number(!!projectOrigin(a)?.shared) - Number(!!projectOrigin(b)?.shared) || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
}
