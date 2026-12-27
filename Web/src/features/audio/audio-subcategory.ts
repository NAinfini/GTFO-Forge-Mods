// 音频库里两个最大的分类（怪物声音、武器与工具）再分一层：按条目的游戏原名归组，不另存数据。
// 同一份规则给音频库和音频选择对话框用；先匹配到的规则先得，没有匹配的进「其他」。
/** 小类的名字在 audio.json 的 subcategory.<id>。 */
type Rule = {id: string; match: RegExp};

const groups: Readonly<Record<string, readonly Rule[]>> = {
    B3: [
        {id: 'striker', match: /^(play)?(striker|melee)/},
        {id: 'shooter', match: /shooter/},
        {id: 'scout', match: /scout|scanner|statictentacle/},
        {id: 'bullrusher', match: /bullrusher/},
        {id: 'pouncer', match: /pouncer|snatcher/},
        {id: 'flyer', match: /flyer/},
        {id: 'birther', match: /birther/},
        {id: 'tank', match: /tank/},
        {id: 'immortal', match: /immort/},
        {id: 'shadow', match: /shadow/},
        {id: 'infected', match: /infect|infest|infrest|parasite/},
        {id: 'children', match: /children/},
        {id: 'exploder', match: /exploder/},
        {id: 'siren', match: /siren/},
        {id: 'desert', match: /desert/},
        {id: 'otherEnemy', match: /./}
    ],
    B4: [
        {id: 'melee', match: /melee|swing/},
        {id: 'impact', match: /bullet|casing/},
        {id: 'smg', match: /smg|machinepistol/},
        {id: 'pistol', match: /pistol|revolver|gauss|handgun/},
        {id: 'shotgun', match: /shotgun/},
        {id: 'rifle', match: /rifle|carbine|bullpup|precision|assault|burst|sniper|dmr/},
        {id: 'supplies', match: /medpack|medbag|medspray|usemed|health|pack|ammo|adrenaline|antibiotic|syringe|revive|disinfect|pickup|magazine/},
        {id: 'special', match: /glue|cannon|sentry|deployer|biotracker|implant|weaponcharge|weaponcooldown|flamer|freez|mine|grenade/},
        {id: 'tool', match: /mapper|torch|drill|weld|flashlight|scanner|cutter|flare|glowstick|decoy|marker|fog/},
        {id: 'otherWeapon', match: /./}
    ]
};

/** 这个分类有没有再分一层。 */
export const audioSubcategories = (category: string): readonly string[] => groups[category]?.map(rule => rule.id) ?? [];
/** 条目的游戏原名属于哪一小类（分类没有再分时为 undefined）。 */
export function audioSubcategoryOf(category: string, name: string): string | undefined {
    const rules = groups[category];
    if (!rules) return undefined;
    const text = name.toLowerCase().replace(/[^a-z0-9]/g, '');
    return rules.find(rule => rule.match.test(text))!.id;
}
