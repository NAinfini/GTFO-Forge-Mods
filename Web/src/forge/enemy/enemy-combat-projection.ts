import {nativeLimbDamageCap} from '../combat/native-damage.ts';
import {isRecord} from '../json.ts';
import {finiteSingle} from '../map/map-room-point.ts';
import {validateEnemyPreset, type EnemyPart, type EnemyPreset} from './enemy-presets.ts';
import type {EnemyProfileExport} from './enemy-native-blocks.ts';

interface EnemyCombatPartEdits {
    health?: number;
    breakable?: boolean;
    multiplier?: number;
    weakspot?: boolean;
    weight?: number;
    /** Only present when the author explicitly wrote the post-destruction multiplier. */
    destroyedMultiplier?: number;
    /** Zero adds no authored cap. Native caps cannot be removed by this field. */
    maxDamage?: number;
}
/** Shared editor/map projection of the native result followed by Forge's hit-time postfix.
 * An explicit destroyed multiplier replaces the native result; otherwise an authored cap still applies. */
export function projectEnemyCombatPart(part: EnemyPart, edits: EnemyCombatPartEdits = {}, nativeCapped = part.maxDamage !== undefined): EnemyPart {
    const {hp: baseHealth, maxDamage: _cap, destroyedMultiplier: baseDestroyed, destroyedMaxDamage: _destroyedCap, ...base} = part;
    const health = edits.health ?? baseHealth,
        breakable = edits.breakable ?? baseHealth !== undefined;
    const nativeCap = nativeCapped && health !== undefined ? nativeLimbDamageCap(health) : Infinity;
    const authorCap = edits.maxDamage !== undefined && edits.maxDamage > 0 ? edits.maxDamage : Infinity;
    const cap = Math.min(nativeCap, authorCap),
        destroyedCap = edits.destroyedMultiplier === undefined ? authorCap : Infinity;
    return {
        ...base,
        multiplier: edits.multiplier ?? part.multiplier,
        weakspot: edits.weakspot ?? part.weakspot,
        weight: edits.weight ?? part.weight,
        ...(breakable
            ? {
                  hp: health,
                  destroyedMultiplier: edits.destroyedMultiplier ?? baseDestroyed ?? part.multiplier,
                  ...(Number.isFinite(destroyedCap) ? {destroyedMaxDamage: destroyedCap} : {})
              }
            : {}),
        ...(Number.isFinite(cap) ? {maxDamage: cap} : {})
    };
}

const editorPart = (id: string) =>
    (({body: 'torso', 'left-arm': 'leftArm', 'right-arm': 'rightArm', 'left-leg': 'leftLeg', 'right-leg': 'rightLeg'}) as Record<string, string>)[id] ??
    id.replace(/^tumor-(\d+)$/, 'tumor$1');
const optionalNumber = (value: unknown, name: string, min: number, strict = false): number | undefined => {
    if (value === undefined) return;
    if (!finiteSingle(value) || (strict ? value <= min : value < min)) throw Error('invalidEnemyProfile:' + name);
    return value;
};
/** Reads the actual ForgeEnemy profile attached to the authored Enemy block. Appearance blocks are unrelated.
 * An unresolved part or malformed combat field makes the projection unavailable instead of dropping an edit. */
export function enemyCombatProfile(
    preset: EnemyPreset,
    profile: EnemyProfileExport | undefined,
    weakspotMultiplier: number,
    armorMultiplier: number
): EnemyPreset {
    if (!profile) return preset;
    const limbBlock = profile.blocks['forge.eec.Model.Limb'],
        combat = profile.blocks['forge.enemyCombat'];
    const edits = new Map<string, EnemyCombatPartEdits>();
    if (limbBlock !== undefined) {
        if (!isRecord(limbBlock) || !Array.isArray(limbBlock.Limbs)) throw Error('invalidEnemyProfile:Limbs');
        for (const row of limbBlock.Limbs) {
            if (
                !isRecord(row) ||
                typeof row.LimbName !== 'string' ||
                edits.has(row.LimbName) ||
                !preset.parts.some(part => editorPart(part.id) === row.LimbName)
            )
                throw Error('invalidEnemyProfile:LimbName');
            if (row.Breakable !== undefined && typeof row.Breakable !== 'boolean') throw Error('invalidEnemyProfile:Breakable');
            const nativePart = preset.parts.find(part => editorPart(part.id) === row.LimbName)!;
            // The runtime refuses the entire entry when Breakable=true cannot reach native destruction.
            // A supplied Health value does not create that native capability. Do not project a partial entry.
            if (row.Breakable === true && nativePart.hp === undefined) throw Error('invalidEnemyProfile:Breakable');
            const change: EnemyCombatPartEdits = {
                health: optionalNumber(row.Health, 'Health', 0, true),
                destroyedMultiplier: optionalNumber(row.DestroyedMultiplier, 'DestroyedMultiplier', 0),
                maxDamage: optionalNumber(row.MaxDamage, 'MaxDamage', 0, true),
                breakable: row.Breakable as boolean | undefined
            };
            if (row.LimbType !== undefined) {
                if (!['Normal', 'Weakspot', 'WeakspotCustom', 'Armor', 'ArmorCustom'].includes(String(row.LimbType)))
                    throw Error('invalidEnemyProfile:LimbType');
                const custom = optionalNumber(row.CustomMulti, 'CustomMulti', 0);
                if (String(row.LimbType).endsWith('Custom') && custom === undefined) throw Error('invalidEnemyProfile:CustomMulti');
                change.weakspot = row.LimbType === 'Weakspot' || row.LimbType === 'WeakspotCustom';
                change.multiplier = row.LimbType === 'Normal' ? 1 : (custom ?? (change.weakspot ? weakspotMultiplier : armorMultiplier));
            } else if (row.CustomMulti !== undefined) throw Error('invalidEnemyProfile:CustomMulti');
            edits.set(row.LimbName, change);
        }
    }
    if (combat !== undefined && !isRecord(combat)) throw Error('invalidEnemyProfile:Combat');
    const back = isRecord(combat) ? optionalNumber(combat.BackDamageMultiplier, 'BackDamageMultiplier', 0) : undefined;
    return validateEnemyPreset({
        ...preset,
        ...(back === undefined ? {} : {backDamageMultiplier: back}),
        parts: preset.parts.map(part => projectEnemyCombatPart(part, edits.get(editorPart(part.id))))
    });
}
