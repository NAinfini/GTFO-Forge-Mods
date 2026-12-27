/**
 * Where a placement on an enemy bone stands in the game (I-ENEMY-APPEARANCE).
 *
 * The author places it below a joint of the published preview model, and that joint is not the game's bone. The preview's joints
 * stand upright (the model build keeps a bone's position and its turn about the vertical, not its bind orientation) and carry no
 * scale: the model's own proportions (`ModelData`) are baked into the preview's mesh. The game's bone keeps its bind orientation
 * and is scaled by those proportions, as every bone above it is. Both have the same origin.
 *
 * `enemyHostFrame` is the conversion: the transforms that, placed below the game's bone, give the preview joint's frame. The export
 * puts the authored transform of every placement behind them (`enemyHostPlacement`) and moves the hit mesh through them, so the
 * game draws and hits the placement where the preview shows it. The bind poses and the preview joints both come from
 * `enemy-rigs.json`.
 */
import {defineDataResource} from '../lib/data-resource.ts';
import {enemyRigsPath} from '../lib/data-resource-paths.ts';
import {isRecord} from '../json.ts';
import type {ResourceTransform} from '../resource-contracts.ts';
import {Matrix3, Matrix4, Quaternion as Turn, Vector3} from 'three';

/** [node, name, parent bone, bind position x y z, bind rotation x y z w, child path, sibling indices] (Tools/Models/build-enemy-rigs.ts). */
export type EnemyRigRow = [number, string, number | null, number, number, number, number, number, number, number, string[], number[]];
type Quaternion = [number, number, number, number];
interface EnemyRig {
    bones: EnemyRigRow[];
    /** Per enemy wearing the model (its actor id), per bone: the rest rotation of the preview's joint in the model root frame. */
    previews: Record<string, (Quaternion | null)[]>;
}
/** The host skeleton table (`enemy-rigs.json`), a data resource the enemy editor loads with its inputs. */
export const enemyRigs = defineDataResource(enemyRigsPath, value => (value as {models: Record<string, EnemyRig>}).models);

/** The native `ModelData` proportions act on these bones, and every bone below scales with them, as a Transform's children do.
 *  Tools/Models/build.py bakes the vanilla proportions into the preview through the same table. */
export const ENEMY_PROPORTION_BONES = {
    Neck: 'NeckScale',
    Head: 'HeadScale',
    Chest: 'ChestScale',
    LeftUpperArm: 'ArmScale',
    RightUpperArm: 'ArmScale',
    LeftUpperLeg: 'LegScale',
    RightUpperLeg: 'LegScale'
} as const;
export type EnemyProportionField = (typeof ENEMY_PROPORTION_BONES)[keyof typeof ENEMY_PROPORTION_BONES];

const multiply = (a: Readonly<Quaternion>, b: Readonly<Quaternion>): Quaternion => [
    a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
    a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
    a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
    a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2]
];
const inverse = (q: Readonly<Quaternion>): Quaternion => [-q[0], -q[1], -q[2], q[3]];
const tidy = (value: number) => {
    const rounded = Number(value.toFixed(6));
    return rounded === 0 ? 0 : rounded;
};

/**
 * The authored transform of a placement moved below the game's bone: the frame's steps, the last one folded into the transform
 * (a turn with one scale for all axes ahead of a position, turn and scale is again a position, turn and scale). A frame of one
 * step, every bone whose proportions are the same on all axes, gives one transform.
 */
export function enemyHostPlacement(frame: readonly ResourceTransform[], transform: ResourceTransform): ResourceTransform[] {
    const last = frame.at(-1);
    if (!last) return [structuredClone(transform)];
    const factor = last.scale[0],
        [x, y, z] = transform.position,
        // q · (x, y, z, 0) · q⁻¹
        turned = multiply(multiply(last.rotation, [x, y, z, 0]), inverse(last.rotation)),
        rotation = multiply(last.rotation, transform.rotation),
        length = Math.hypot(...rotation);
    return [
        ...structuredClone(frame.slice(0, -1)),
        {
            position: [tidy(turned[0] * factor), tidy(turned[1] * factor), tidy(turned[2] * factor)],
            rotation: rotation.map(value => tidy(value / length)) as Quaternion,
            scale: transform.scale.map(value => tidy(value * factor)) as [number, number, number]
        }
    ];
}

/**
 * The one position, turn and scale closest to a placement whose frame has more than one step, for a part that can carry only one
 * (a native part, rooted by one transform in its resource definition). Proportions that differ per axis put a shear between the
 * placement's axes, which no single transform holds. Kept exact: the position, and the length of each of the placement's three
 * axes (its scale). Approximated: the turn, the rotation nearest in the least-squares sense to the three exact axis directions
 * (the rotation factor of their polar decomposition). What is lost is the shear alone.
 */
export function enemyHostNearest(frame: readonly ResourceTransform[], transform: ResourceTransform): ResourceTransform {
    const linear = new Matrix4();
    for (const step of frame) linear.multiply(new Matrix4().compose(new Vector3(), new Turn(...step.rotation), new Vector3(...step.scale)));
    const axes = linear.clone().multiply(new Matrix4().makeRotationFromQuaternion(new Turn(...transform.rotation))),
        columns = [0, 1, 2].map(at => new Vector3().setFromMatrixColumn(axes, at)),
        lengths = columns.map(column => column.length());
    // Newton's iteration for the polar rotation of the unit axes: X ← (X + X⁻ᵀ) / 2.
    let turn = new Matrix3().setFromMatrix4(new Matrix4().makeBasis(columns[0]!.normalize(), columns[1]!.normalize(), columns[2]!.normalize()));
    for (let round = 0; round < 16; round++) {
        const other = turn.clone().invert().transpose().elements;
        turn = new Matrix3().fromArray(turn.elements.map((value, at) => (value + other[at]!) / 2));
    }
    const rotation = new Turn().setFromRotationMatrix(new Matrix4().setFromMatrix3(turn)).normalize(),
        position = new Vector3(...transform.position).applyMatrix4(linear);
    return {
        position: [tidy(position.x), tidy(position.y), tidy(position.z)],
        rotation: [tidy(rotation.x), tidy(rotation.y), tidy(rotation.z), tidy(rotation.w)],
        scale: transform.scale.map((value, at) => tidy(value * lengths[at]!)) as [number, number, number]
    };
}

/** One proportion of the model's vanilla `ModelData`, per axis. A zero (a part the game collapses, such as the head of
 *  Striker_Berserk) cannot be undone below its bone and is left as it is. */
function proportion(modelData: Readonly<Record<string, unknown>>, bone: string): [number, number, number] {
    const field = (ENEMY_PROPORTION_BONES as Record<string, string>)[bone],
        value = field ? modelData[field] : undefined;
    const axes = Array.isArray(value) ? value : isRecord(value) ? [value.x, value.y, value.z] : [];
    return [0, 1, 2].map(at => (typeof axes[at] === 'number' && axes[at] > 0 ? axes[at] : 1)) as [number, number, number];
}

/**
 * The transforms between the game's bone `host` of `model` and the preview joint the author placed on, parent first: one when
 * every proportion above the bone is the same on all three axes, one more per bone whose proportion is not. `actor` names the
 * enemy whose preview was shown (another enemy wearing the model stands in when it has none); `modelData` is the vanilla
 * `ModelData` of the source enemy. Null when the table has no such bone.
 */
export function enemyHostFrame(
    model: string,
    actor: string,
    host: {childPath: readonly string[]; childIndices?: readonly number[]},
    modelData: Readonly<Record<string, unknown>>
): ResourceTransform[] | null {
    const rig = enemyRigs.get()[model],
        path = host.childPath.join('/');
    const at =
        rig?.bones.findIndex(
            row => row[10].join('/') === path && (!host.childIndices || row[11].every((index, level) => index === host.childIndices![level]))
        ) ?? -1;
    const joints = rig?.previews[actor] ?? Object.values(rig?.previews ?? {})[0],
        joint = joints?.[at];
    // A node the table has no bone or no preview joint for (a few preview joints are not skin bones) has no frame to convert by.
    if (!rig || at < 0 || !joint) return null;
    const chain: number[] = [];
    for (let bone: number | null = at; bone !== null; bone = rig.bones[bone]![2]) chain.unshift(bone);
    const bind = (bone: number) => rig.bones[bone]!.slice(6, 10) as Quaternion,
        // A bone's bind turn below the bone above it; the topmost bone's is its turn in the model root's frame.
        local = (level: number) => (level === 0 ? bind(chain[0]!) : multiply(inverse(bind(chain[level - 1]!)), bind(chain[level]!))),
        scale = (level: number) => proportion(modelData, rig.bones[chain[level]!]![1]).map(value => 1 / value);
    // The inverse of the bone's own frame (each level's bind turn, then its proportion), undone from the bone upward, then the joint.
    const steps: {rotation: Quaternion; scale: number[]}[] = [{rotation: [0, 0, 0, 1], scale: scale(chain.length - 1)}];
    for (let level = chain.length - 1; level >= 0; level--) steps.push({rotation: inverse(local(level)), scale: level > 0 ? scale(level - 1) : [1, 1, 1]});
    steps.push({rotation: joint, scale: [1, 1, 1]});
    // A step scaled the same on every axis folds into the next: only a proportion that differs per axis needs a transform of its own.
    const folded: typeof steps = [];
    let current = steps[0]!;
    for (const next of steps.slice(1)) {
        const [x, y, z] = current.scale as [number, number, number];
        if (Math.abs(x - y) < 1e-9 && Math.abs(x - z) < 1e-9)
            current = {rotation: multiply(current.rotation, next.rotation), scale: next.scale.map(value => value * x)};
        else {
            folded.push(current);
            current = next;
        }
    }
    folded.push(current);
    return folded.map(step => {
        const length = Math.hypot(...step.rotation);
        return {
            position: [0, 0, 0],
            rotation: step.rotation.map(value => tidy(value / length)) as Quaternion,
            scale: step.scale.map(tidy) as [number, number, number]
        };
    });
}
