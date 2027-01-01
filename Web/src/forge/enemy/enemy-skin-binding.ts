/**
 * How an imported skinned model rides a vanilla enemy's humanoid skeleton (I-ENEMY-APPEARANCE): the model keeps its own skeleton,
 * bone lengths and bind pose, and each mapped model bone copies the turn of one host bone (ForgeVisual `PoseCopy`); the root (hips) also
 * copies the host's height and sway, scaled. The mapping is the humanoid default: both skeletons go through the same humanoid matcher
 * (`animation-bone-match.ts`, the one the action importer uses) and the joints both have are paired; a host bone already taken by an
 * earlier joint (a host with fewer spine bones) leaves the later model bone unmapped, and an unmapped bone keeps its bind pose under its
 * parent. Each link carries the author's position offset for its model bone (metres, the model's own axes; the whole subtree moves with
 * it) and, when model triangles follow it, its hit piece: the model's surface skinned mostly to that bone, simplified, in that bone's own
 * rest frame, so the game hangs it on the moving model bone. The compiler writes these links as they are (explicit bone pairs only).
 */
import {deepCopyForgeJson} from '../json.ts';
import {enemyRigs as rigs} from './enemy-host-frame.ts';
import {matchHumanBones} from '../animation-bone-match.ts';
import {type ImportedModelPackage} from '../imported-model.ts';
import {readImportedMesh} from '../imported-model-format.ts';
import {buildHitMesh} from '../model-hit-mesh.ts';
import {invertAffine, transformPoint} from '../affine-matrix.ts';
import {requireResource} from '../resource-schema.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {skinJoints as joints, type EnemySkinBinding, type EnemySkinLink, type Vector3} from './enemy-skin-link.ts';

interface Node {
    name: string;
    parent: Node | null;
    children: Node[];
    index: number;
}
function tree(rows: {name: string; parent: number}[]): Node[] {
    const nodes: Node[] = rows.map((row, index) => ({name: row.name, parent: null, children: [], index}));
    rows.forEach((row, index) => {
        if (row.parent >= 0) {
            nodes[index]!.parent = nodes[row.parent]!;
            nodes[row.parent]!.children.push(nodes[index]!);
        }
    });
    return nodes;
}
/** The humanoid joints a skeleton has, by joint name: the matcher walks from the one root every joint hangs under. */
function humanoid(nodes: Node[]): Map<string, number> {
    const roots = nodes.filter(node => !node.parent),
        out = new Map<string, number>();
    for (const root of roots) {
        const {bones} = matchHumanBones(root);
        if (!bones.has('hip')) continue;
        for (const [joint, node] of bones) out.set(joint, node.index);
        break;
    }
    return out;
}

/** Why the model cannot ride this enemy, or null: a still model, a host with no humanoid skeleton, or no hips on either. */
export type EnemySkinBindingRefusal = {kind: 'still'} | {kind: 'host'} | {kind: 'joints'; missing: string[]};
export function enemySkinBindingRefusal(model: ImportedModelPackage, hostModel: string): EnemySkinBindingRefusal | null {
    const skin = model.descriptor.skin,
        host = rigs.get()[hostModel];
    if (!skin) return {kind: 'still'};
    if (!host) return {kind: 'host'};
    const own = humanoid(tree(skin.bones)),
        theirs = humanoid(tree(host.bones.map(row => ({name: row[1], parent: row[2] ?? -1}))));
    const missing = ['hip', 'spine0', 'leftUpperArm', 'rightUpperArm', 'leftUpperLeg', 'rightUpperLeg'].filter(joint => !own.has(joint) || !theirs.has(joint));
    return missing.length ? {kind: 'joints', missing} : null;
}

/**
 * The binding of `model` on the enemy whose model file is `hostModel`, offsets from `offsets` (by model bone; others zero). Throws
 * `enemy-skin-unbound` when {@link enemySkinBindingRefusal} refuses.
 */
export async function enemySkinBinding(
    model: ImportedModelPackage,
    hostModel: string,
    offsets: Readonly<Record<string, Vector3>> = {}
): Promise<EnemySkinBinding> {
    await rigs.load();
    const refusal = enemySkinBindingRefusal(model, hostModel);
    requireResource(!refusal, 'enemy-skin-unbound: ' + JSON.stringify(refusal));
    const bones = model.descriptor.skin!.bones,
        hostRows = rigs.get()[hostModel]!.bones;
    const own = humanoid(tree(bones)),
        theirs = humanoid(tree(hostRows.map(row => ({name: row[1], parent: row[2] ?? -1}))));
    const taken = new Set<number>(),
        rows: {joint: string; body: string; chain: string[]; bone: number; host: number}[] = [];
    for (const row of joints) {
        const bone = own.get(row.joint),
            host = theirs.get(row.joint);
        if (bone === undefined || host === undefined || taken.has(host)) continue;
        taken.add(host);
        rows.push({...row, bone, host});
    }
    const linkOf = new Map(rows.map((row, at) => [row.joint, at]));
    const links: EnemySkinLink[] = rows.map((row, at) => {
        const place = row.chain.indexOf(row.joint),
            next = row.chain
                .slice(place + 1)
                .map(joint => linkOf.get(joint))
                .find(link => link !== undefined);
        const before = row.chain
            .slice(0, place)
            .reverse()
            .map(joint => linkOf.get(joint))
            .find(link => link !== undefined);
        // A bone points at the next joint of its chain; the last (head, hand) continues the one before; hips and feet take the body's frame.
        const toward = next ?? -1,
            from = next === undefined && at > 0 && !row.joint.endsWith('Foot') ? (before ?? -1) : -1;
        const hostRow = hostRows[row.host]!,
            name = bones[row.bone]!.name;
        return {
            model: name,
            body: row.body,
            host: {childPath: [...hostRow[10]], childIndices: [...hostRow[11]]},
            toward,
            from,
            offset: offsets[name] ?? [0, 0, 0]
        };
    });
    // Each vertex follows the link of its heaviest bone (or that bone's nearest mapped ancestor); a triangle goes with its first corner's.
    const linkOfBone = bones.map((_, index) => {
        for (let at = index; at >= 0; at = bones[at]!.parent) {
            const link = links.findIndex(row => row.model === bones[at]!.name);
            if (link >= 0) return link;
        }
        return 0;
    });
    const mesh = readImportedMesh(model.mesh, model.descriptor),
        {joints: influence, weights} = mesh.skin!;
    const vertexLink = (vertex: number) => {
        let best = 0;
        for (let k = 1; k < 4; k++) if (weights[vertex * 4 + k]! > weights[vertex * 4 + best]!) best = k;
        return linkOfBone[influence[vertex * 4 + best]!]!;
    };
    const soups = links.map(() => [] as number[]),
        local = links.map(row => {
            const inverse = invertAffine(bones.find(bone => bone.name === row.model)!.rest);
            if (!inverse) throw Error(t('enemy.modelAttachment.skinFlatBone', {bone: row.model}));
            return inverse;
        });
    for (let at = 0; at < mesh.indices.length; at += 3) {
        const link = vertexLink(mesh.indices[at]!),
            soup = soups[link]!;
        // The hit mesh builder reads the preview's axes and winding (X mirrored, winding reversed): the model's Unity-axis corners go in that way.
        for (const index of [mesh.indices[at]!, mesh.indices[at + 2]!, mesh.indices[at + 1]!]) {
            const [x, y, z] = transformPoint(local[link]!, [mesh.positions[3 * index]!, mesh.positions[3 * index + 1]!, mesh.positions[3 * index + 2]!]);
            soup.push(-x, y, z);
        }
    }
    for (const [at, soup] of soups.entries()) {
        const hit = soup.length ? await buildHitMesh(soup) : null;
        if (hit) links[at]!.hitMesh = hit;
    }
    return {links};
}

/** The same binding with other offsets: only the offsets change, the hit pieces stay (they ride their bones). */
export function withSkinOffset(binding: EnemySkinBinding, model: string, offset: Vector3): EnemySkinBinding {
    requireResource(
        binding.links.some(link => link.model === model),
        'enemy-skin-bone: ' + model
    );
    return {links: binding.links.map(link => (link.model === model ? {...deepCopyForgeJson(link), offset: [...offset] as Vector3} : deepCopyForgeJson(link)))};
}
