import {hashResourceContent, resourceHash} from '../resource-schema.ts';
import {isRecord} from '../json.ts';
import {enemySoundIsCustom} from './enemy-sounds.ts';
import {enemyActionIsCustom} from './enemy-actions.ts';
import type {EnemyDraft} from './enemy-editor-model.ts';
import type {EnemySourceStamp} from '../map/map-types.ts';

/** 作品内容的摘要：保存时间、文件格式版本与社区出处不是内容版本。键顺序和稀疏覆盖的写法不影响摘要。 */
export async function enemySourceStamp(draft: EnemyDraft): Promise<EnemySourceStamp> {
    const {
        format: _format,
        version: _version,
        id,
        createdAt: _createdAt,
        updatedAt: _updatedAt,
        origin: _origin,
        previewShot: _previewShot,
        contentIds: _contentIds,
        profileFormat: _profileFormat,
        baseValues,
        values,
        ...content
    } = draft;
    // 声音按引用算：作者本机的记录带字节，发布存下的不带，同一份内容摘要要相同。
    const sounds =
        content.sounds &&
        Object.fromEntries(Object.entries(content.sounds).map(([slot, sound]) => [slot, enemySoundIsCustom(sound) ? sound.reference : sound]));
    const actions =
        content.actions &&
        Object.fromEntries(Object.entries(content.actions).map(([slot, action]) => [slot, enemyActionIsCustom(action) ? action.reference : action]));
    return {
        workId: id,
        digest: await hashResourceContent({...content, ...(sounds ? {sounds} : {}), ...(actions ? {actions} : {}), values: {...baseValues, ...values}})
    };
}

export function validateEnemySourceStamp(value: unknown, blockId: string): asserts value is EnemySourceStamp {
    if (
        !isRecord(value) ||
        Object.keys(value).some(key => key !== 'workId' && key !== 'digest') ||
        typeof value.workId !== 'string' ||
        !value.workId.trim() ||
        value.workId.length > 160 ||
        blockId !== 'generated:Enemy:' + value.workId ||
        typeof value.digest !== 'string' ||
        !resourceHash.test(value.digest)
    )
        throw Error('Invalid enemy source stamp');
}
