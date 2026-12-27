import families from './enemy-skin-families.json' with {type: 'json'};

// 敌人额外部件随骨骼变形：哪两套原版骨架之间有核对过的骨骼映射。映射只来自生成器写出的那一份（同目录 enemy-skin-families.json）
// （Tools/Models/build-enemy-skin-mappings.ts：层级位置配对，绑定姿态逐骨核对），预览、导出和游戏读同一份，这里不再计算。

/** 一根骨骼在模型根下的位置：名字与每一层的兄弟序号，和 ForgeEngine NativeModelRuntime.ResolveChild 的寻址一致。 */
export interface EnemySkinBone {
    path: string[];
    indices: number[];
}
/** 部件自己骨架上的一根骨骼，和目标骨架上对应的那一根。 */
export interface EnemySkinBonePair {
    source: EnemySkinBone;
    target: EnemySkinBone;
}
/** 不能变形的原因：两套骨架没有核对过的映射；有同名骨骼但绑定姿态对不上时带最大偏差（米）。 */
export type EnemySkinRefusal = {kind: 'unmapped'} | {kind: 'pose'; positionError: number};

interface Member {
    model: string;
    bones: EnemySkinBone[];
}
// The file stores each bone as a [path, indices] pair and each refused pair as [source, target, position error] over `models`, to stay small in the bundle.
const familyOf = new Map<string, Member[]>();
for (const family of families.families) {
    const members: Member[] = family.members.map(member => ({
        model: member.model,
        bones: (member.bones as [string[], number[]][]).map(([path, indices]) => ({path, indices}))
    }));
    for (const member of members) familyOf.set(member.model, members);
}

/** 部件模型（原版 `*_CB.prefab` 资源名）挂到目标模型（敌人的 `ModelDatas[0].ModelFile`）时的骨骼映射，没有就是 null。 */
export function enemySkinMapping(sourceModel: string, targetModel: string): EnemySkinBonePair[] | null {
    const members = familyOf.get(sourceModel);
    const source = members?.find(member => member.model === sourceModel),
        target = members?.find(member => member.model === targetModel);
    if (!source || !target) return null;
    return source.bones.map((bone, index) => ({source: structuredClone(bone), target: structuredClone(target.bones[index]!)}));
}

/** 没有映射时说明为什么：同名骨骼姿态对不上（带偏差），或者根本没有可配对的骨架。有映射时返回 null。 */
export function enemySkinRefusal(sourceModel: string, targetModel: string): EnemySkinRefusal | null {
    if (enemySkinMapping(sourceModel, targetModel)) return null;
    const source = families.models.indexOf(sourceModel),
        target = families.models.indexOf(targetModel);
    const row = (families.refused as [number, number, number][]).find(([from, to]) => from === source && to === target);
    return row ? {kind: 'pose', positionError: row[2]} : {kind: 'unmapped'};
}
