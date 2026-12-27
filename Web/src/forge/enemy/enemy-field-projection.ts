import {t as authoringText} from '../../shared/i18n/i18n.ts';
import type {ObjectField, ObjectFieldsFile} from '../object-fields.ts';

export type EnemyFieldGroup = 'parts' | 'size' | 'durability' | 'movement' | 'attack' | 'senses' | 'wake' | 'appearance' | 'spawn' | 'placement';
type EnemyForgeGroup =
    | 'wake'
    | 'marker'
    | 'detection'
    | 'cost'
    | 'movement'
    | 'melee'
    | 'glow'
    | 'feeler'
    | 'scoutScream'
    | 'birthing'
    | 'pouncer'
    | 'fogSphere'
    | 'scanner';
export interface EnemyFieldEditor {
    surface: 'native' | 'forge' | 'part' | 'combat' | 'placement' | 'appearance' | 'ability' | 'external' | 'unavailable';
    group: EnemyFieldGroup;
    order: number;
    writable: boolean;
    vanilla: 'profile' | 'game';
    parameterId?: string;
    valueShape?: string;
    component?: string;
    control?: string;
    controlNameZh?: string;
    controlNameEn?: string;
    controlType?: 'number' | 'integer' | 'boolean' | 'color' | 'choice' | 'pair' | 'timing';
    forgeGroup?: EnemyForgeGroup;
    validation?: {min?: number; max?: number; warnMin?: number; warnMax?: number; reason?: string; integer?: boolean};
    min?: number;
    max?: number;
    exclusiveMin?: true;
    unit?: 's' | 'm' | 'deg';
    channel?: 'alpha' | 'intensity';
    defaultIntensity?: number;
    parts?: readonly [string, string];
    requires?: string;
    dependencyIssue?: string;
    maximumField?: string;
    ordered?: boolean;
    optionsSource?: 'sound' | 'customization' | 'material' | 'abilities' | 'vanilla';
    options?: {value: string; zh: string; en: string}[];
    visibleWhen?: {parameter?: string; field?: string; equals?: unknown; contains?: string; ability?: number; prefab?: string};
    enabledWhen?: {field: string; equals?: unknown; values?: unknown[]};
    default?: number | boolean;
    toggleDefault?: boolean;
    step?: number;
    maxItems?: number;
    maxCooldown?: number;
    maxLength?: number;
    reason?: string;
    derivedFrom?: string[];
}
export type EnemyField = ObjectField & {editor: EnemyFieldEditor};
export interface EnemyComposite {
    key: string;
    nameZh: string;
    nameEn: string;
    helpZh: string;
    helpEn: string;
    fields: string[];
    type: 'number';
    min: number;
    max?: number;
    step: number;
    default: number;
    editor: {surface: 'part' | 'appearance'; group: 'parts' | 'appearance'; control: string; stateOnly?: true; writable: true};
}

/** Pure enemy projection of the same field table used by the weapon generator. */
export function buildEnemyFields(file: ObjectFieldsFile, source: {fields: {id?: string; editor?: unknown}[]; enemyComposites?: EnemyComposite[]}) {
    const declarations = new Map(source.fields.filter(row => row.id?.startsWith('enemy.')).map(row => [row.id!, row]));
    const fields = file.fields
        .filter(field => field.host === 'enemy')
        .map(field => {
            const declaration = declarations.get(field.id) ?? declarations.get(field.id.replace(/\.[xy]$/, ''));
            const editor = declaration?.editor as EnemyFieldEditor | undefined;
            if (
                !editor ||
                !['native', 'forge', 'part', 'combat', 'placement', 'appearance', 'ability', 'external', 'unavailable'].includes(editor.surface) ||
                !['parts', 'size', 'durability', 'movement', 'attack', 'senses', 'wake', 'appearance', 'spawn', 'placement'].includes(editor.group) ||
                typeof editor.writable !== 'boolean' ||
                !Number.isFinite(editor.order) ||
                !['profile', 'game'].includes(editor.vanilla)
            )
                throw Error(authoringText('authoringMessages.enemyFieldProjection.the_enemy_field_has_no_6051c5', {value1: field.id}));
            if (
                editor.surface === 'native' &&
                (!editor.parameterId ||
                    !['bool', 'number', 'int', 'range', 'vector2', 'vector3', 'abilities', 'customization', 'sound', 'choice', 'controllers'].includes(
                        editor.valueShape ?? ''
                    ))
            )
                throw Error(authoringText('authoringMessages.enemyFieldProjection.the_enemy_draft_field_or_5237d1', {value1: field.id}));
            if (
                editor.surface === 'forge' &&
                (!editor.forgeGroup || !['number', 'integer', 'boolean', 'color', 'choice', 'pair', 'timing'].includes(editor.controlType ?? ''))
            )
                throw Error(authoringText('authoringMessages.enemyFieldProjection.the_enemy_extension_control_type_01d414', {value1: field.id}));
            if (
                editor.options &&
                (editor.options.some(option => typeof option.value !== 'string' || !option.zh?.trim() || !option.en?.trim()) ||
                    new Set(editor.options.map(option => option.value)).size !== editor.options.length)
            )
                throw Error(authoringText('authoringMessages.enemyFieldProjection.invalid_enemy_field_options_31eade', {value1: field.id}));
            if (['external', 'unavailable'].includes(editor.surface) && !editor.reason)
                throw Error(authoringText('authoringMessages.enemyFieldProjection.an_explanation_of_missing_support_7ee012', {value1: field.id}));
            return {...field, editor};
        })
        .sort((a, b) => a.editor.order - b.editor.order);
    const ids = new Set(fields.map(field => field.id));
    for (const field of fields) {
        for (const path of [field.editor.requires, field.editor.maximumField])
            if (path && !ids.has(`enemy.${field.block}.${path}`))
                throw Error(authoringText('authoringMessages.enemyFieldProjection.invalid_field_dependency_ed2b96', {value1: field.id, value2: path}));
    }
    const composites = source.enemyComposites ?? [];
    for (const control of composites)
        if ((!control.editor.stateOnly && !control.fields.length) || control.fields.some(id => !ids.has(id)) || !control.nameZh || !control.nameEn)
            throw Error(authoringText('authoringMessages.enemyFieldProjection.invalid_combined_enemy_control_035dd9', {value1: control.key}));
    return {
        generatedBy: 'Web/src/forge/enemy/enemy-field-projection.ts',
        fieldTableGeneratedBy: 'Tools/Forge/build-object-fields.ts',
        gameRevision: file.gameRevision,
        fields,
        composites
    };
}
