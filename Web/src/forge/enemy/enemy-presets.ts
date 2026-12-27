import {finiteSingle} from '../map/map-room-point.ts';
import {isRecord} from '../json.ts';

// Enemy presets belong to the calculator, never to exported weapon/game data.
export interface EnemyPart {
    id: string;
    name: string;
    multiplier: number;
    weakspot: boolean;
    weight: number;
    hp?: number;
    maxDamage?: number;
    destroyedMultiplier?: number;
    destroyedMaxDamage?: number;
}
export interface EnemyPreset {
    id: string;
    name: string;
    hp: number;
    backDamageMultiplier?: number;
    parts: EnemyPart[];
}
/** The back-damage multiplier of an enemy; a preset without the field takes the common one (every built-in Striker, Shooter, Giant... has 2). */
export const enemyBackMultiplier = (preset: EnemyPreset | undefined): number => preset?.backDamageMultiplier ?? 2;
export interface CombatScenario {
    mode: 'body' | 'weakspot' | 'custom';
    partId: string;
    distance: number;
    accuracy: number;
}
const object = (value: unknown, keys: readonly string[]): value is Record<string, unknown> =>
    isRecord(value) && Object.keys(value).every(key => keys.includes(key));
const string = (value: unknown, max = Number.POSITIVE_INFINITY): value is string => typeof value === 'string' && value.trim().length > 0 && value.length <= max;
const identifier = (value: unknown): value is string => typeof value === 'string' && /^[a-zA-Z0-9_-]{1,80}$/.test(value);
const partKeys = ['id', 'name', 'multiplier', 'weakspot', 'weight', 'hp', 'maxDamage', 'destroyedMultiplier', 'destroyedMaxDamage'];
export function validateEnemyPreset(value: unknown): EnemyPreset {
    const p = value;
    if (
        !object(p, ['id', 'name', 'hp', 'backDamageMultiplier', 'parts']) ||
        !identifier(p.id) ||
        !string(p.name) ||
        !finiteSingle(p.hp) ||
        p.hp <= 0 ||
        !Array.isArray(p.parts) ||
        !p.parts.length
    )
        throw Error('invalidPreset');
    if (p.backDamageMultiplier !== undefined && (!finiteSingle(p.backDamageMultiplier) || p.backDamageMultiplier < 0)) throw Error('invalidPreset');
    const ids = new Set<string>(),
        parts: EnemyPart[] = [];
    for (const part of p.parts) {
        if (
            !object(part, partKeys) ||
            !identifier(part.id) ||
            ids.has(part.id) ||
            !string(part.name, 80) ||
            !finiteSingle(part.multiplier) ||
            part.multiplier < 0 ||
            typeof part.weakspot !== 'boolean' ||
            !finiteSingle(part.weight) ||
            part.weight < 0
        )
            throw Error('invalidPreset');
        let health: {hp: number; destroyedMultiplier: number} | undefined;
        if (part.hp !== undefined) {
            if (!finiteSingle(part.hp) || part.hp <= 0 || !finiteSingle(part.destroyedMultiplier) || part.destroyedMultiplier < 0) throw Error('invalidPreset');
            health = {hp: part.hp, destroyedMultiplier: part.destroyedMultiplier};
        } else if (part.destroyedMultiplier !== undefined) throw Error('invalidPreset');
        let maxDamage: number | undefined;
        if (part.maxDamage !== undefined) {
            if (!finiteSingle(part.maxDamage) || part.maxDamage <= 0) throw Error('invalidPreset');
            maxDamage = part.maxDamage;
        }
        let destroyedMaxDamage: number | undefined;
        if (part.destroyedMaxDamage !== undefined) {
            if (part.hp === undefined || !finiteSingle(part.destroyedMaxDamage) || part.destroyedMaxDamage <= 0) throw Error('invalidPreset');
            destroyedMaxDamage = part.destroyedMaxDamage;
        }
        ids.add(part.id);
        parts.push({
            id: part.id,
            name: part.name,
            multiplier: part.multiplier,
            weakspot: part.weakspot,
            weight: part.weight,
            ...health,
            ...(maxDamage === undefined ? {} : {maxDamage}),
            ...(destroyedMaxDamage === undefined ? {} : {destroyedMaxDamage})
        });
    }
    const backDamageMultiplier = p.backDamageMultiplier;
    return {id: p.id, name: p.name, hp: p.hp, parts, ...(backDamageMultiplier === undefined ? {} : {backDamageMultiplier})};
}
