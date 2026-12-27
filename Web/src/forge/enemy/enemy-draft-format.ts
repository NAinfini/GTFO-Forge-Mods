// 敌人草稿的格式名与版本。单独成一个文件，是为了让只读草稿库元数据的地方（首页「继续工作」）
// 不必连带整个敌人编辑器模型。
import {formatVersion} from '../forge-version.ts';
import {isRecord} from '../json.ts';
export const DRAFT_FORMAT = 'forge-enemy-definition-draft';
export const DRAFT_VERSION = formatVersion;
export const PROFILE_FORMAT = 'forge-enemy-authoring-profiles';
/** Resource-independent format gate shared by the editor and opaque backups. */
export function isCurrentEnemyDraftHeader(value: Record<string, unknown>): boolean {
    const appearance = value.appearance;
    return (
        value.format === DRAFT_FORMAT &&
        value.version === DRAFT_VERSION &&
        value.profileFormat === PROFILE_FORMAT &&
        !['gameReady', 'runtimeExport', 'gameIdsAssigned', 'seedUnverifiedBlocks'].some(key => Object.hasOwn(value, key)) &&
        !(isRecord(appearance) && Object.hasOwn(appearance, 'composition'))
    );
}
