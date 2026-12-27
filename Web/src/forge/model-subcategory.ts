// 过大的模型类别（布景杂件、组件、角色部件）再分一层。模型库页与各编辑器的模型选择器共用这一份定义：
// 按模型名里的零件词归类，同一个模型在任何列表里都落在同一个子类里；匹配不上的归「其他」。
const rules = {
    'architecture-props': [
        ['doors', /door|blade|lockpin|gate|hatch/],
        ['storage', /storage|box|shelf|container|case|crate|locker|cabinet/],
        ['gore', /gib|egg|splat|debri|dead|goo|body|infested|blood|cloth|pillow|nurse|striker/],
        ['marks', /decal|marker|bioscan|zone|area|sight|cube|sphere|cylinder|ellipse|debug/],
        [
            'machines',
            /machine|electronic|server|datacenter|display|reactor|robot|light|led|screen|terminal|console|generator|vehicle|truck|crane|elevator|hsu|lab|equipment|tech/
        ],
        ['scenery', /dig|site|mining|refinery|garden|corridor|flood|desert|alcove|concrete|truss|tile|env|main|generic|industrial|prop|m_|^sm|small|large/]
    ],
    components: [
        ['front', /^front/],
        ['sights', /sight|targeting|hologlass|peq|flashlight|light|screen/],
        ['receiver', /receiver|bolt|charging|magrelease|slide|trigger|hammer|pump|shell/],
        ['mags', /mag|rnds|rdns|drum|ammo/],
        ['stocks', /stock|grip|handle/],
        ['melee', /pommel|neck|head|spear|knife|bat/],
        ['tools', /delivery|tracker|glue|mine|nano|payload|swarm|mech/]
    ],
    'character-parts': [
        ['head', /headgear|hood|mask|head|visor|eye|face|hat|helmet|glass/],
        ['hands', /glove/],
        ['torso', /torso|jacket|vest|shirt|armor|pouch|wrap|coat|belt|body|arms|sleeve/],
        ['legs', /leg|pant|short|boot|shoe|trouser|sock/],
        ['backpack', /backpack|bag|ammo/]
    ]
} satisfies Record<string, readonly (readonly [string, RegExp])[]>;
type Subcategorised = keyof typeof rules;
const subcategorised = (category: string): category is Subcategorised => Object.hasOwn(rules, category);

/** 子类的名字（词典键写成字面量，供 i18n 检查读到）。 */
export const subcategoryLabelKeys = {
    'architecture-props': {
        doors: 'review.subcategory.props.doors',
        storage: 'review.subcategory.props.storage',
        gore: 'review.subcategory.props.gore',
        marks: 'review.subcategory.props.marks',
        machines: 'review.subcategory.props.machines',
        scenery: 'review.subcategory.props.scenery',
        other: 'review.subcategory.other'
    },
    components: {
        front: 'review.subcategory.components.front',
        sights: 'review.subcategory.components.sights',
        receiver: 'review.subcategory.components.receiver',
        mags: 'review.subcategory.components.mags',
        stocks: 'review.subcategory.components.stocks',
        melee: 'review.subcategory.components.melee',
        tools: 'review.subcategory.components.tools',
        other: 'review.subcategory.other'
    },
    'character-parts': {
        head: 'review.subcategory.characterParts.head',
        hands: 'review.subcategory.characterParts.hands',
        torso: 'review.subcategory.characterParts.torso',
        legs: 'review.subcategory.characterParts.legs',
        backpack: 'review.subcategory.characterParts.backpack',
        other: 'review.subcategory.other'
    }
} as const;

/** 这个类别再分的子类 id（含末尾的「其他」）；不再细分的类别返回空。 */
export const modelSubcategories = (category: string): string[] => (subcategorised(category) ? [...rules[category].map(rule => rule[0]), 'other'] : []);
/** 一个模型落在哪个子类；不再细分的类别返回 null。 */
export function modelSubcategory(category: string, name: string): string | null {
    if (!subcategorised(category)) return null;
    const lower = name.toLowerCase();
    return rules[category].find(rule => rule[1].test(lower))?.[0] ?? 'other';
}
export const subcategoryLabelKey = (category: string, id: string): string =>
    (subcategoryLabelKeys as Record<string, Record<string, string>>)[category]?.[id] ?? 'review.subcategory.other';
