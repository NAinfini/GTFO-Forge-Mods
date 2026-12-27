import { Matrix4, Vector3 } from "three";
export const actorBoneNames = {
    Hip: "hip", Hips: "hip", Spine: "spine0", Chest: "spine2",
    Spine1: "spine0", Spine2: "spine1", Spine3: "spine2", Neck: "neck", Head: "head",
    LeftShoulder: "leftShoulder", LeftUpperArm: "leftUpperArm", LeftLowerArm: "leftLowerArm", LeftHand: "leftHand",
    RightShoulder: "rightShoulder", RightUpperArm: "rightUpperArm", RightLowerArm: "rightLowerArm", RightHand: "rightHand",
    LeftUpperLeg: "leftUpperLeg", LeftLowerLeg: "leftLowerLeg", LeftFoot: "leftFoot",
    RightUpperLeg: "rightUpperLeg", RightLowerLeg: "rightLowerLeg", RightFoot: "rightFoot",
    LeftThumb1: "leftThumb1", LeftThumb2: "leftThumb2", LeftThumb3: "leftThumb3",
    LeftIndex1: "leftIndex1", LeftIndex2: "leftIndex2", LeftIndex3: "leftIndex3",
    LeftMiddle1: "leftMiddle1", LeftMiddle2: "leftMiddle2", LeftMiddle3: "leftMiddle3",
    LeftRing1: "leftRing1", LeftRing2: "leftRing2", LeftRing3: "leftRing3",
    LeftPinky1: "leftPinky1", LeftPinky2: "leftPinky2", LeftPinky3: "leftPinky3",
    RightThumb1: "rightThumb1", RightThumb2: "rightThumb2", RightThumb3: "rightThumb3",
    RightIndex1: "rightIndex1", RightIndex2: "rightIndex2", RightIndex3: "rightIndex3",
    RightMiddle1: "rightMiddle1", RightMiddle2: "rightMiddle2", RightMiddle3: "rightMiddle3",
    RightRing1: "rightRing1", RightRing2: "rightRing2", RightRing3: "rightRing3",
    RightPinky1: "rightPinky1", RightPinky2: "rightPinky2", RightPinky3: "rightPinky3"
};
export function actorJoint(name) {
    // Blender and GLTFLoader both suffix duplicate names. Clothing pieces have
    // independent skeletons, including partial rigs rooted at the forearm.
    const canonical = name.replace(/(?:[._]\d+)+$/, "").replace(/_Roll\d*$/, "");
    return actorBoneNames[canonical];
}
export class ActorRig {
    root;
    bones = [];
    joints = new Map();
    inverse = new Matrix4();
    desired = new Matrix4();
    position = new Vector3();
    hidden = new Vector3(.0001, .0001, .0001);
    constructor(root) {
        this.root = root;
        root.updateMatrixWorld(true);
        root.traverse(object => {
            const joint = actorJoint(object.name);
            if (!object.isBone || !joint)
                return;
            this.bones.push({ bone: object, joint, rest: object.matrixWorld.clone() });
            object.matrixAutoUpdate = false;
        });
        // A garment may omit shoulders, the spine, or even everything above a
        // forearm. Recover the most complete hierarchy present across the skins;
        // do not treat each garment's first bone as a separate animated root.
        const sources = new Map();
        for (const { bone, joint, rest } of this.bones) {
            if (/_Roll\d*(?:[._]\d+)*$/.test(bone.name))
                continue;
            let parent;
            for (let ancestor = bone.parent; ancestor; ancestor = ancestor.parent) {
                const candidate = ancestor.isBone ? actorJoint(ancestor.name) : undefined;
                if (candidate && candidate !== joint) {
                    parent = candidate;
                    break;
                }
            }
            if (!sources.has(joint))
                sources.set(joint, []);
            sources.get(joint).push({ rest, parent });
        }
        const addJoint = (joint) => {
            const existing = this.joints.get(joint);
            if (existing)
                return existing.depth;
            const candidates = sources.get(joint);
            let chosen = candidates[0], depth = -1, support = -1;
            for (const source of candidates) {
                const parentDepth = source.parent ? addJoint(source.parent) : -1;
                // Parts can have an authoring offset (Hackett's backpack does).
                // Select an existing bind shared by the most parts, rather than
                // letting asset traversal order move the entire body skeleton.
                const p = source.rest.elements;
                const matches = candidates.filter(other => {
                    const q = other.rest.elements;
                    return (p[12] - q[12]) ** 2 + (p[13] - q[13]) ** 2 + (p[14] - q[14]) ** 2 < 1e-8;
                }).length;
                if (parentDepth > depth || parentDepth === depth && matches > support) {
                    chosen = source;
                    depth = parentDepth;
                    support = matches;
                }
            }
            const offset = new Vector3().setFromMatrixPosition(chosen.rest);
            if (chosen.parent)
                offset.applyMatrix4(this.joints.get(chosen.parent).inverseRest);
            this.joints.set(joint, {
                rest: chosen.rest, inverseRest: chosen.rest.clone().invert(),
                world: chosen.rest.clone(), delta: new Matrix4(),
                parent: chosen.parent, offset, depth: depth + 1
            });
            return depth + 1;
        };
        for (const joint of sources.keys())
            addJoint(joint);
    }
    apply(delta, head = true) {
        for (const [joint, target] of this.joints) {
            const transform = delta(joint);
            if (!transform)
                continue;
            target.world.multiplyMatrices(transform, target.rest);
            if (target.parent) {
                // Reference translations stretch differently proportioned actors.
                // Only the root takes motion; every child keeps its source offset
                // and takes the reference rotation in its own rest basis.
                this.position.copy(target.offset).applyMatrix4(this.joints.get(target.parent).world);
                target.world.setPosition(this.position);
            }
            target.delta.multiplyMatrices(target.world, target.inverseRest);
        }
        for (const { bone, joint, rest } of this.bones) {
            const target = this.joints.get(joint);
            if (!target || !delta(joint))
                continue;
            // All pieces share a joint delta, including roll bones. Retaining
            // each skin's bind offset keeps gloves and clothing attached.
            this.desired.multiplyMatrices(target.delta, rest);
            bone.parent.updateWorldMatrix(true, false);
            this.inverse.copy(bone.parent.matrixWorld).invert();
            bone.matrix.multiplyMatrices(this.inverse, this.desired);
            if (joint === "head" && !head)
                bone.matrix.scale(this.hidden);
            bone.updateWorldMatrix(false, false);
        }
        this.root.updateWorldMatrix(false, true);
    }
}
