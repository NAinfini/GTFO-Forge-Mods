/**
 * The stored shape of an imported skinned model's ride on a vanilla enemy's humanoid skeleton (I-ENEMY-APPEARANCE) and its admission.
 * Kept apart from the binding builder (`enemy-skin-binding.ts`, which needs the rig table and the humanoid matcher) so the compiler and the
 * map export read stored bindings without loading either.
 */
import {readHitMesh, type ModelHitMesh} from '../model-hit-mesh.ts';
import {isRecord, isFiniteNumber} from '../json.ts';
import {requireResource} from '../resource-schema.ts';

export type Vector3 = [number, number, number];
/** One model bone and the host bone it copies. `body` is the humanoid bone it stands for (Unity's `HumanBodyBones` name); `toward` and
 *  `from` give the bone its direction (the link it points at, or the link it continues), -1 for none. */
export interface EnemySkinLink {
    model: string;
    body: string;
    host: {childPath: string[]; childIndices: number[]};
    toward: number;
    from: number;
    offset: Vector3;
    hitMesh?: ModelHitMesh;
}
export interface EnemySkinBinding {
    links: EnemySkinLink[];
}

/** The humanoid joints in link order (parents first), the Unity humanoid bone each stands for, and the chain that gives it a direction. */
export const skinJoints: readonly {joint: string; body: string; chain: string[]}[] = (() => {
    const trunk = ['hip', 'spine0', 'spine1', 'spine2', 'neck', 'head'],
        bodies = ['Hips', 'Spine', 'Chest', 'UpperChest', 'Neck', 'Head'];
    const rows = trunk.map((joint, at) => ({joint, body: bodies[at]!, chain: trunk}));
    for (const side of ['left', 'right'] as const) {
        const Side = side === 'left' ? 'Left' : 'Right',
            arm = [side + 'Shoulder', side + 'UpperArm', side + 'LowerArm', side + 'Hand'],
            leg = [side + 'UpperLeg', side + 'LowerLeg', side + 'Foot'];
        rows.push(...arm.map((joint, at) => ({joint, body: Side + ['Shoulder', 'UpperArm', 'LowerArm', 'Hand'][at]!, chain: arm})));
        rows.push(...leg.map((joint, at) => ({joint, body: Side + ['UpperLeg', 'LowerLeg', 'Foot'][at]!, chain: leg})));
    }
    return rows;
})();

/** Admits a stored binding: 1 to 64 links, the first the hips with no offset (the placement moves the whole model), toward/from in range and
 *  never both, offsets within a metre, unique model bones, a host path of names with matching sibling indices. */
export function readEnemySkinBinding(value: unknown): EnemySkinBinding {
    requireResource(
        isRecord(value) && Object.keys(value).length === 1 && Array.isArray(value.links) && value.links.length >= 1 && value.links.length <= 64,
        'enemy-skin-binding'
    );
    const seen = new Set<string>(),
        rows = value.links as unknown[];
    const links = rows.map((row, at): EnemySkinLink => {
        requireResource(
            isRecord(row) && Object.keys(row).every(key => ['model', 'body', 'host', 'toward', 'from', 'offset', 'hitMesh'].includes(key)),
            'enemy-skin-binding'
        );
        const {model, body, host, toward, from, offset} = row;
        requireResource(
            typeof model === 'string' &&
                model.length > 0 &&
                model.length <= 200 &&
                !seen.has(model) &&
                typeof body === 'string' &&
                skinJoints.some(entry => entry.body === body),
            'enemy-skin-binding'
        );
        seen.add(model);
        requireResource(
            isRecord(host) &&
                Object.keys(host).length === 2 &&
                Array.isArray(host.childPath) &&
                Array.isArray(host.childIndices) &&
                host.childPath.length >= 1 &&
                host.childPath.length <= 64 &&
                host.childPath.length === host.childIndices.length &&
                host.childPath.every(name => typeof name === 'string' && name.length > 0) &&
                host.childIndices.every(index => Number.isSafeInteger(index) && (index as number) >= 0),
            'enemy-skin-binding'
        );
        requireResource(
            Number.isSafeInteger(toward) &&
                Number.isSafeInteger(from) &&
                (toward as number) >= -1 &&
                (from as number) >= -1 &&
                (toward as number) < rows.length &&
                (from as number) < rows.length &&
                toward !== at &&
                from !== at &&
                ((toward as number) < 0 || (from as number) < 0),
            'enemy-skin-binding'
        );
        requireResource(
            Array.isArray(offset) &&
                offset.length === 3 &&
                offset.every(entry => isFiniteNumber(entry) && Math.abs(entry) <= 1) &&
                (at > 0 || offset.every(entry => entry === 0)),
            'enemy-skin-binding'
        );
        return {
            model,
            body,
            host: {childPath: [...(host.childPath as string[])], childIndices: [...(host.childIndices as number[])]},
            toward: toward as number,
            from: from as number,
            offset: [...offset] as Vector3,
            ...(row.hitMesh !== undefined ? {hitMesh: readHitMesh(row.hitMesh)} : {})
        };
    });
    requireResource(links[0]!.body === 'Hips', 'enemy-skin-binding');
    return {links};
}
