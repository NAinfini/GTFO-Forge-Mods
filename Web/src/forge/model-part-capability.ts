// 模型库零件进游戏后带不带碰撞，只由零件的类别（`model-parts.json` 的 `分组/类别`）和名字决定。
// 结构类（地面、墙、平台、门框、结构块、箱柜货架桌子、大块布景）有碰撞，梯子暂按装饰；其余小件、管线、灯、标牌、贴花、装备、武器、角色件只是装饰。

export type ModelPartCapability = 'collision' | 'decoration';

/** 整类都是结构的类别。 */
const structuralCategories: ReadonlySet<string> = new Set([
    'architecture-floors',
    'architecture-terrain',
    'architecture-ceilings',
    'architecture-walls',
    'architecture-platforms',
    'architecture-frames',
    'architecture-structure',
    'architecture-stairs',
    'storage'
]);
/** `architecture-props` 里的箱柜货架与梯子，按名字认。 */
const storageName = /shelf|rack|crate|locker|cabinet|container|storage|pallet|table|desk/i;
/** 大块布景：`area_*` 命名的整块房间布景。 */
const setPieceName = /^area_/i;
/** 梯子要模组侧的梯子节点，那一块还没做完，所以暂时只算装饰。 */
const ladderName = /ladder/i;

export function modelPartCapability(category: string, name: string): ModelPartCapability {
    const kind = category.slice(category.lastIndexOf('/') + 1);
    if (structuralCategories.has(kind)) return 'collision';
    if (ladderName.test(name)) return 'decoration';
    if (kind === 'architecture-props') return setPieceName.test(name) || storageName.test(name) ? 'collision' : 'decoration';
    return 'decoration';
}
