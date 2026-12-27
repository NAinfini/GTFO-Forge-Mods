/** One enumeration for device works, backup counts and the home work list. */
export const workKinds = [
    {category: 'rundowns', kind: 'rundown', label: 'rundowns', recent: true},
    {category: 'rooms', kind: 'room', label: 'roomWorks', recent: true},
    {category: 'enemies', kind: 'enemy', label: 'enemyWorks', recent: true},
    {category: 'weapons', kind: 'weapon', label: 'weaponWorks', recent: true},
    {category: 'behaviors', kind: 'behavior', label: 'behaviorWorks', recent: true},
    {category: 'models', kind: 'model', label: 'modelWorks', recent: true},
    {category: 'audio', kind: 'audio', label: 'audioWorks', recent: true}
] as const;
export type WorkCategory = (typeof workKinds)[number]['category'];
export type RecentKind = Extract<(typeof workKinds)[number], {recent: true}>['kind'];
export const workCategories = workKinds.map(row => row.category);
export const recentKinds = workKinds.filter(row => row.recent).map(row => row.kind);
/** Most recently saved first: the one order every device works list uses. */
export const newestFirst = (left: {updatedAt: number}, right: {updatedAt: number}) => right.updatedAt - left.updatedAt;
export const emptyWorkCounts = () => Object.fromEntries(workCategories.map(kind => [kind, 0])) as Record<WorkCategory, number>;
