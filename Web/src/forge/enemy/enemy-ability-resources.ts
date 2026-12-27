import definition from '../../../../Mods/ForgeEngine/Enemy/Behavior/enemy-ability-resources.json' with {type: 'json'};
import type {NativeEnemyAbility} from './enemy-authoring-reference.ts';

interface EnemyAbilityResourceKind {
    id: string;
    ability: number;
}
interface EnemyAbilityResourceIdentity extends EnemyAbilityResourceKind {
    ordinal: number;
    resourceId: string;
}

function readDefinition(value: unknown): {separator: string; maxIndex: number; kinds: readonly EnemyAbilityResourceKind[]} {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid enemy ability resource definition');
    const row = value as Record<string, unknown>,
        kinds = row.kinds;
    if (
        Object.keys(row).length !== 5 ||
        row.format !== 'forge-enemy-ability-resources' ||
        row.version !== '1.0.0' ||
        row.separator !== ':' ||
        typeof row.maxIndex !== 'number' ||
        !Number.isSafeInteger(row.maxIndex) ||
        row.maxIndex < 0 ||
        !Array.isArray(kinds) ||
        !kinds.length
    )
        throw Error('Invalid enemy ability resource definition');
    const parsed = kinds.map(value => {
        if (value === null || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid enemy ability resource definition');
        const kind = value as Record<string, unknown>;
        if (
            Object.keys(kind).length !== 2 ||
            typeof kind.id !== 'string' ||
            !/^[a-z][a-z0-9_]*$/.test(kind.id) ||
            typeof kind.ability !== 'number' ||
            !Number.isSafeInteger(kind.ability) ||
            kind.ability < 1 ||
            kind.ability > 255
        )
            throw Error('Invalid enemy ability resource definition');
        return {id: kind.id, ability: kind.ability};
    });
    if (new Set(parsed.map(kind => kind.id)).size !== parsed.length || new Set(parsed.map(kind => kind.ability)).size !== parsed.length)
        throw Error('Invalid enemy ability resource definition');
    return {separator: row.separator, maxIndex: row.maxIndex, kinds: parsed};
}

const resources = readDefinition(definition),
    byAbility = new Map(resources.kinds.map(kind => [kind.ability, kind]));
export const enemyAbilityResourceKinds = resources.kinds;

/** The one canonical resource identity: a native ability kind plus its zero-based ordinal among enabled components of that kind. */
export function enemyAbilityResourceId(ability: number, ordinal: number): string | null {
    const kind = byAbility.get(ability);
    return kind && Number.isSafeInteger(ordinal) && ordinal >= 0 && ordinal <= resources.maxIndex ? kind.id + resources.separator + ordinal : null;
}

export function parseEnemyAbilityResourceId(value: string): EnemyAbilityResourceIdentity | null {
    const separator = value.indexOf(resources.separator);
    if (separator <= 0) return null;
    const kind = resources.kinds.find(candidate => candidate.id === value.slice(0, separator)),
        text = value.slice(separator + resources.separator.length);
    if (!kind || !/^(0|[1-9][0-9]*)$/.test(text)) return null;
    const ordinal = Number(text);
    return Number.isSafeInteger(ordinal) && ordinal <= resources.maxIndex ? {...kind, ordinal, resourceId: value} : null;
}

/** Every indexed ability that at least one real native enemy can address. Disabled rows do not instantiate and do not consume an ordinal. */
export function listedEnemyAbilityResources(lists: readonly (readonly NativeEnemyAbility[])[]): EnemyAbilityResourceIdentity[] {
    const maximum = new Map<number, number>();
    for (const list of lists) {
        const counts = new Map<number, number>();
        for (const ability of list) {
            if (!ability.Enabled) continue;
            if (!byAbility.has(ability.AbilityType)) throw Error('Unknown enemy ability kind: ' + ability.AbilityType);
            const count = (counts.get(ability.AbilityType) ?? 0) + 1;
            counts.set(ability.AbilityType, count);
            maximum.set(ability.AbilityType, Math.max(maximum.get(ability.AbilityType) ?? 0, count));
        }
    }
    return resources.kinds.flatMap(kind =>
        Array.from({length: maximum.get(kind.ability) ?? 0}, (_, ordinal) => ({
            ...kind,
            ordinal,
            resourceId: enemyAbilityResourceId(kind.ability, ordinal)!
        }))
    );
}
