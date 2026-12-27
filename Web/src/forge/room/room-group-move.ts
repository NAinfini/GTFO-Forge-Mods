import {Matrix4} from 'three';
import type {ResourceTransform} from '../resource-contracts.ts';
import {decomposeRoomMatrix, roomLocalMatrix} from './room-part-transform.ts';

interface GroupMovePart {
    id: string;
    parent: string | null;
    local: ResourceTransform;
}

/**
 * 多个零件作为一个整体动：`delta` 是文档坐标系里的世界变换（绕公共轴心的平移、旋转或缩放）。
 * 每个选中的零件世界位姿左乘 delta，再除掉自己父级的世界位姿写回局部变换；父级不同也一样，父子关系不变。
 * 选中零件的后代随祖先走、局部变换不变，不单独算。某个结果拆不回 TRS（含剪切）时整批返回 null。
 */
export function roomGroupLocals(parts: readonly GroupMovePart[], ids: readonly string[], delta: readonly number[]): Map<string, ResourceTransform> | null {
    const byId = new Map(parts.map(part => [part.id, part])),
        world = new Map<string, Matrix4>();
    const worldOf = (id: string): Matrix4 => {
        const known = world.get(id);
        if (known) return known;
        const part = byId.get(id);
        if (!part) throw Error('Unknown room part ' + id);
        const own = new Matrix4().fromArray(roomLocalMatrix(part.local));
        const result = part.parent ? new Matrix4().multiplyMatrices(worldOf(part.parent), own) : own;
        world.set(id, result);
        return result;
    };
    const chosen = new Set(ids),
        movers = ids.filter((id, at) => {
            if (ids.indexOf(id) !== at) return false;
            for (let cursor = byId.get(id)?.parent; cursor; cursor = byId.get(cursor)?.parent) if (chosen.has(cursor)) return false;
            return true;
        });
    const move = new Matrix4().fromArray([...delta]),
        result = new Map<string, ResourceTransform>();
    for (const id of movers) {
        const part = byId.get(id);
        if (!part) return null;
        const moved = new Matrix4().multiplyMatrices(move, worldOf(id));
        const local = part.parent ? new Matrix4().multiplyMatrices(worldOf(part.parent).clone().invert(), moved) : moved;
        const next = decomposeRoomMatrix(local.elements);
        if (!next) return null;
        result.set(id, next);
    }
    return result;
}
