/** 独立查阅页面的地址与内容类别；目录和页面共用这一份顺序。 */
export const combatPages = [
    {reference: 'combat-guns', category: 'guns'},
    {reference: 'combat-melee', category: 'melee'},
    {reference: 'combat-tools', category: 'tools'},
    {reference: 'combat-enemies', category: 'enemies'},
    {reference: 'combat-loadouts', category: 'loadouts'}
] as const;
export type CombatPageReference = (typeof combatPages)[number]['reference'];
export type CombatTab = (typeof combatPages)[number]['category'];
export const isCombatPageReference = (value: unknown): value is CombatPageReference => combatPages.some(page => page.reference === value);
