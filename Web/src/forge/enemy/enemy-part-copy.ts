/** Translation keys only: consumers translate in the current language at render time. */
const enemyPartTranslationKeys = {
    head: 'enemy.part.head',
    torso: 'enemy.part.torso',
    leftArm: 'enemy.part.leftArm',
    rightArm: 'enemy.part.rightArm',
    leftLeg: 'enemy.part.leftLeg',
    rightLeg: 'enemy.part.rightLeg',
    core: 'enemy.part.core',
    leftAppendage: 'enemy.part.leftAppendage',
    rightAppendage: 'enemy.part.rightAppendage',
    neck: 'enemy.part.neck',
    tumor1: 'enemy.part.tumor1',
    tumor2: 'enemy.part.tumor2',
    tumor3: 'enemy.part.tumor3',
    tumor4: 'enemy.part.tumor4',
    tumor5: 'enemy.part.tumor5',
    tumor6: 'enemy.part.tumor6',
    tumor7: 'enemy.part.tumor7',
    tumor8: 'enemy.part.tumor8'
} as const;

/** Captured names are exact; a caller may separately try the original lowercase fallback. */
export function enemyPartTranslationKey(part: string) {
    return Object.hasOwn(enemyPartTranslationKeys, part) ? enemyPartTranslationKeys[part as keyof typeof enemyPartTranslationKeys] : undefined;
}
