import {nativeLimbDamageCap} from '../combat/native-damage.ts';
import {type EnemyPart, type EnemyPreset} from './enemy-presets.ts';

// Health and balance multipliers: original GTFO revision 34873 assets.
// Part classification/break rules are cross-checked separately; a balancing
// block's ArmorDamageMulti alone does not make a normal body armored.
// Native source provenance is pinned by Tools/Models/build-enemy-authoring-profiles.py.
// Weights are editable aiming estimates, not measured collider areas.
const zone = (id: string, name: string, weight: number, multiplier = 1): EnemyPart => ({id, name, multiplier, weakspot: false, weight});
const breakable = (part: EnemyPart, hp: number): EnemyPart => ({...part, hp, destroyedMultiplier: part.multiplier});
// Keep the non-breaking torso separate: a limb HP value does not apply to
// every collider in this aggregate region. No projectile cap for ordinary limbs.
const limbs = (torso: number, arm: number, leg: number, hp: number, multiplier = 1, legsOnly = false): EnemyPart[] => [
    zone('body', 'Torso', torso, multiplier),
    ...['left', 'right'].map(side => {
        const part = zone(side + '-arm', side === 'left' ? 'Left arm' : 'Right arm', arm, multiplier);
        return legsOnly ? part : breakable(part, hp);
    }),
    ...['left', 'right'].map(side => breakable(zone(side + '-leg', side === 'left' ? 'Left leg' : 'Right leg', leg, multiplier), hp))
];
const head = (multiplier: number, weight: number, hp?: number): EnemyPart => ({
    id: 'head',
    name: 'Head',
    multiplier,
    weakspot: true,
    weight,
    ...(hp === undefined ? {} : {hp, destroyedMultiplier: 1})
});
const tumors = (count: number, multiplier: number, hp: number, armor: number, totalWeight: number): EnemyPart[] =>
    Array.from({length: count}, (_, index) => ({
        id: 'tumor-' + (index + 1),
        name: count === 2 ? (index === 0 ? 'Front tumor' : 'Back tumor') : count === 1 ? 'Front tumor' : 'Back tumor ' + (index + 1),
        multiplier,
        weakspot: true,
        weight: totalWeight / count,
        hp,
        maxDamage: nativeLimbDamageCap(hp),
        destroyedMultiplier: armor
    }));
export const builtinEnemyPresets: EnemyPreset[] = [
    {id: 'striker', name: 'Striker', hp: 20, backDamageMultiplier: 2, parts: [...limbs(40, 10, 10, 10), head(3, 20, 10)]},
    {id: 'shooter', name: 'Shooter', hp: 30, backDamageMultiplier: 2, parts: [...limbs(35, 10, 10, 15), head(5, 25)]},
    {id: 'giant', name: 'Giant', hp: 120, backDamageMultiplier: 2, parts: [...limbs(45, 10, 15, 15), head(1.5, 5, 15)]},
    {id: 'hybrid', name: 'Hybrid', hp: 150, backDamageMultiplier: 2, parts: [...limbs(40, 10, 10, 15), head(2, 20)]},
    {id: 'big-shooter', name: 'Big Shooter', hp: 150, backDamageMultiplier: 2, parts: [...limbs(40, 10, 10, 15), head(2, 20)]},
    {id: 'scout', name: 'Scout', hp: 42, backDamageMultiplier: 2, parts: [...limbs(35, 10, 10, 25), head(3, 25)]},
    {id: 'charger', name: 'Charger', hp: 30, backDamageMultiplier: 2, parts: [...limbs(45, 10, 10, 10), zone('head', 'Head (no precision bonus)', 15)]},
    {
        id: 'charger-scout',
        name: 'Charger Scout',
        hp: 60,
        backDamageMultiplier: 2,
        parts: [...limbs(40, 10, 10, 25), zone('head', 'Head (no precision bonus)', 20)]
    },
    // Three FleshSack limbs (7, 8, 9) in the vanilla readings of EnemyDataBlock 53.
    {id: 'nightmare-striker', name: 'Nightmare Striker', hp: 37, backDamageMultiplier: 2, parts: [...limbs(30, 10, 10, 43), ...tumors(3, 2, 43, 1, 30)]},
    {id: 'nightmare-shooter', name: 'Nightmare Shooter', hp: 18, backDamageMultiplier: 2, parts: [...limbs(40, 10, 10, 23), ...tumors(1, 3, 23, 1, 20)]},
    {
        id: 'nightmare-scout',
        name: 'Nightmare Scout',
        hp: 161,
        backDamageMultiplier: 2,
        parts: [...limbs(30, 10, 10, 81, 0.3, true), ...tumors(2, 1, 81, 0.3, 30), zone('neck', 'Invisible neck (unarmored)', 0, 1)]
    },
    {
        id: 'nightmare-giant',
        name: 'Nightmare Giant',
        hp: 640,
        backDamageMultiplier: 2,
        parts: [zone('body', 'Torso mass', 70), breakable(zone('left-leg', 'Left leg', 15), 640), breakable(zone('right-leg', 'Right leg', 15), 640)]
    },
    {
        id: 'mother',
        name: 'Mother',
        hp: 1000,
        backDamageMultiplier: 1,
        parts: [zone('body', 'Armored body (all non-tumor zones)', 40, 0.001), ...tumors(8, 5, 126, 0.001, 60)]
    },
    {
        id: 'tank',
        name: 'Tank',
        hp: 1000,
        backDamageMultiplier: 1,
        parts: [zone('body', 'Armored body (all non-tumor zones)', 40, 0.01), ...tumors(8, 3, 150, 0.01, 60)]
    }
];
export const builtinEnemyNativeIds: Record<string, [number, number]> = {
    striker: [13, 13],
    shooter: [11, 11],
    giant: [16, 16],
    hybrid: [33, 18],
    'big-shooter': [18, 18],
    scout: [20, 20],
    charger: [30, 28],
    'charger-scout': [41, 33],
    'nightmare-striker': [53, 40],
    'nightmare-shooter': [52, 39],
    'nightmare-scout': [56, 41],
    'nightmare-giant': [62, 43],
    mother: [36, 30],
    tank: [29, 29]
};
