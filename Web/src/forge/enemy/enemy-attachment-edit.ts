import {deepCopyForgeJson} from '../json.ts';
import type {EnemyModelAttachment, EnemyModelHost, ModelAttachmentSource} from '../model-assembly.ts';
import type {ModelHitMesh} from '../model-hit-mesh.ts';
import type {ResourceTransform} from '../resource-contracts.ts';
import type {EnemySkinBinding} from './enemy-skin-link.ts';

// 挂在敌人身上的模型部件的纯改动：界面的按钮与聊天命令共用，各写各的就是两份算法。

/** 改回刚性挂点：去掉随骨骼变形的标记。 */
export function withoutDeform(row: EnemyModelAttachment): EnemyModelAttachment {
    const {deform: _deform, ...rest} = row;
    return rest;
}
/** 打开随骨骼变形：部件改挂整只（摆放仍是静止姿势下相对整只的位置）。 */
export const withDeform = (row: EnemyModelAttachment, whole: EnemyModelHost): EnemyModelAttachment => ({...row, host: deepCopyForgeJson(whole), deform: true});

/** 复制出的部件：同一个模型与设置，挨着原件沿 x 挪开 5 厘米，以便看出是两个。 */
export function duplicatedAttachment(row: EnemyModelAttachment, id: string): EnemyModelAttachment {
    const [x, y, z] = row.transform.position;
    return {...deepCopyForgeJson(row), id, transform: {...deepCopyForgeJson(row.transform), position: [x + 0.05, y, z]}};
}

/** 新挂上的部件。带骨架的模型（skin）套在整只上、不缩放；其余按挂点与来源的真实几何（fit）摆，受击形状用模型自己的网格。 */
export function newAttachment(
    id: string,
    source: ModelAttachmentSource,
    host: EnemyModelHost,
    fit: {transform: ResourceTransform; hitMesh: ModelHitMesh | null} | null,
    skin: EnemySkinBinding | null
): EnemyModelAttachment {
    const transform = fit?.transform ?? {position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]};
    return {id, host, source, transform, hit: null, ...(fit?.hitMesh ? {hitMesh: fit.hitMesh} : {}), ...(skin ? {skin} : {})} as EnemyModelAttachment;
}

/** 换掉部件的模型：受击网格按新模型重取；换成带骨架的模型就套到整只上，换掉带骨架的模型就回到普通挂件；随骨骼变形在新模型上对不上时取消。 */
export function replacedAttachment(
    row: EnemyModelAttachment,
    change: {source: ModelAttachmentSource; hitMesh: ModelHitMesh | null; skin: EnemySkinBinding | null; whole: EnemyModelHost},
    deformRefused: (row: EnemyModelAttachment) => boolean
): EnemyModelAttachment {
    const {hitMesh: _old, skin: _skin, ...rest} = row;
    if (change.skin) return {...withoutDeform(rest), host: change.whole, source: change.source, skin: change.skin};
    const next = {...rest, source: change.source, ...(change.hitMesh ? {hitMesh: change.hitMesh} : {})};
    return next.deform && deformRefused(next) ? withoutDeform(next) : next;
}
