import {t as authoringText} from '../../shared/i18n/i18n.ts';
import type {ObjectField, ObjectFieldsFile} from '../object-fields.ts';

export interface MapControl {
    key: string;
    host: 'map' | 'room';
    fields: string[];
    /** Existing author-document or view fields; never a new game Data declaration. */
    authoringOnly?: true;
    component: string;
    group: string;
    path?: string;
    default?: number;
    stateKey?: string;
    valueKind?: 'integer' | 'text' | 'seconds';
    /** Display unit for the Rundown player controls; values stay in native units. */
    unit?: string;
    visibility?: string[];
    tier: 'basic' | 'advanced';
    type: 'number' | 'text' | 'textarea' | 'choice' | 'boolean' | 'vector' | 'color' | 'picker';
    nameZh: string;
    nameEn: string;
    helpZh: string;
    helpEn: string;
    min?: number;
    max?: number;
    step?: number | 'any';
    integer?: boolean;
    /** 原版常见范围：只给不阻断的提示；`min` / `max` 才是数值合法性的硬边界。 */
    warnMin?: number;
    warnMax?: number;
    maxLength?: number | null;
    required?: boolean;
    rows?: number;
    degrees?: boolean;
    positive?: boolean;
    nonZero?: boolean;
    options?: {value: string; zh: string; en: string; group?: string; groupZh?: string; groupEn?: string; labelKey?: string}[];
    optionsSource?: string;
}
export type MapCondition =
    | {path: string; op: 'truthy' | 'eq' | 'ne' | 'gt' | 'ge' | 'lt' | 'le'; value?: string | number | boolean | null}
    | {all: MapCondition[]}
    | {any: MapCondition[]}
    | {not: MapCondition};
interface MapFieldEditor {
    surface: 'control' | 'external' | 'unavailable';
    owner: string;
    controls: string[];
    reason?: string;
}
interface MapProjectionSource {
    fields: {id?: string}[];
    mapRoomControls?: MapControl[];
    mapFieldEditors?: Record<string, MapFieldEditor>;
    mapRoomGroups?: {key: string; nameZh: string; nameEn: string; helpZh?: string; helpEn?: string}[];
    mapRoomVisibility?: {key: string; test: MapCondition}[];
    mapEventLayouts?: {type: number; fields: string[]; zoneTarget: boolean}[];
    mapFieldSets?: Record<string, string[]>;
}

/** Both editors consume one checked projection. Coverage is explicit, including gaps for B7. */
export function buildMapFields(file: ObjectFieldsFile, source: MapProjectionSource) {
    const controls = source.mapRoomControls ?? [],
        keys = new Set<string>(),
        ids = new Set(file.fields.filter(row => row.host === 'map').map(row => row.id));
    for (const control of controls) {
        if (!control.key || keys.has(control.key))
            throw Error(authoringText('authoringMessages.mapFieldProjection.duplicate_map_or_room_control_128b24', {value1: control.key}));
        keys.add(control.key);
        if (
            !['map', 'room'].includes(control.host) ||
            !control.component ||
            !control.group ||
            !['basic', 'advanced'].includes(control.tier) ||
            !['number', 'text', 'textarea', 'choice', 'boolean', 'vector', 'color', 'picker'].includes(control.type) ||
            ![control.nameZh, control.nameEn, control.helpZh, control.helpEn].every(value => typeof value === 'string' && value.trim())
        )
            throw Error(authoringText('authoringMessages.mapFieldProjection.the_map_or_room_control_1043ba', {value1: control.key}));
        if (!control.fields.length && !control.authoringOnly)
            throw Error(authoringText('authoringMessages.mapFieldProjection.the_control_has_no_source_7a95d3', {value1: control.key}));
        if (control.fields.some(id => !ids.has(id)))
            throw Error(authoringText('authoringMessages.mapFieldProjection.the_control_references_an_unknown_93e3a9', {value1: control.key}));
        if (
            (control.min !== undefined && !Number.isFinite(control.min)) ||
            (control.max !== undefined && !Number.isFinite(control.max)) ||
            (control.min !== undefined && control.max !== undefined && control.min > control.max) ||
            (control.warnMin !== undefined && !Number.isFinite(control.warnMin)) ||
            (control.warnMax !== undefined && !Number.isFinite(control.warnMax)) ||
            (control.warnMin !== undefined && control.warnMax !== undefined && control.warnMin > control.warnMax)
        )
            throw Error(authoringText('authoringMessages.mapFieldProjection.invalid_control_range_425d5c', {value1: control.key}));
        if (
            (control.step !== undefined && control.step !== 'any' && (!Number.isFinite(control.step) || control.step <= 0)) ||
            (control.maxLength !== undefined && control.maxLength !== null && (!Number.isInteger(control.maxLength) || control.maxLength < 1))
        )
            throw Error(authoringText('authoringMessages.mapFieldProjection.invalid_control_step_or_length_ebda25', {value1: control.key}));
        if (control.type === 'choice' && !control.options && !control.optionsSource)
            throw Error(authoringText('authoringMessages.mapFieldProjection.the_control_has_no_options_a81ccf', {value1: control.key}));
        if (
            control.options &&
            (new Set(control.options.map(row => row.value)).size !== control.options.length || control.options.some(row => !row.zh || !row.en))
        )
            throw Error(authoringText('authoringMessages.mapFieldProjection.invalid_control_options_8a2719', {value1: control.key}));
    }
    const fields = file.fields
        .filter(row => row.host === 'map')
        .map(field => {
            const editor = source.mapFieldEditors?.[field.id];
            if (!editor || !['control', 'external', 'unavailable'].includes(editor.surface) || !editor.owner || !Array.isArray(editor.controls))
                throw Error(authoringText('authoringMessages.mapFieldProjection.the_map_field_has_no_3ef45a', {value1: field.id}));
            if (editor.surface !== 'control')
                throw Error(authoringText('authoringMessages.mapFieldProjection.map_fields_must_have_editable_bda493', {value1: field.id}));
            if (!editor.controls.length) throw Error(authoringText('authoringMessages.mapFieldProjection.the_map_field_has_no_9bc3e5', {value1: field.id}));
            if (editor.controls.some(key => !keys.has(key) || !controls.find(control => control.key === key)?.fields.includes(field.id)))
                throw Error(authoringText('authoringMessages.mapFieldProjection.the_map_field_and_its_b7064d', {value1: field.id}));
            return {...field, editor};
        });
    if (controls.some(control => control.fields.some(id => !fields.find(field => field.id === id)?.editor.controls.includes(control.key))))
        throw Error(authoringText('authoringMessages.mapFieldProjection.map_controls_and_their_field_bc23fa', {}));
    const groups = source.mapRoomGroups ?? [];
    if (new Set(groups.map(row => row.key)).size !== groups.length || groups.some(row => !row.nameZh || !row.nameEn))
        throw Error(authoringText('authoringMessages.mapFieldProjection.a_map_or_room_group_9a5a98', {}));
    const visibility = source.mapRoomVisibility ?? [],
        visibilityKeys = new Set(visibility.map(row => row.key));
    const validCondition = (test: MapCondition): boolean =>
        'all' in test
            ? test.all.length > 0 && test.all.every(validCondition)
            : 'any' in test
              ? test.any.length > 0 && test.any.every(validCondition)
              : 'not' in test
                ? validCondition(test.not)
                : !!test.path && ['truthy', 'eq', 'ne', 'gt', 'ge', 'lt', 'le'].includes(test.op);
    if (
        visibilityKeys.size !== visibility.length ||
        visibility.some(row => !validCondition(row.test)) ||
        controls.some(row => row.visibility?.some(key => !visibilityKeys.has(key)))
    )
        throw Error(authoringText('authoringMessages.mapFieldProjection.invalid_map_or_room_visibility_f8ecd4', {}));
    const eventLayouts = source.mapEventLayouts ?? [];
    if (
        new Set(eventLayouts.map(row => row.type)).size !== eventLayouts.length ||
        eventLayouts.some(row => !Number.isInteger(row.type) || row.fields.some(key => !keys.has('event.WardenObjectiveEventData.' + key)))
    )
        throw Error(authoringText('authoringMessages.mapFieldProjection.invalid_map_event_field_layout_c6bded', {}));
    const fieldSets = source.mapFieldSets ?? {};
    if (Object.values(fieldSets).some(rows => !rows.length || new Set(rows).size !== rows.length || rows.some(row => typeof row !== 'string' || !row)))
        throw Error(authoringText('authoringMessages.mapFieldProjection.invalid_map_field_collection_18164b', {}));
    return {generatedBy: 'Tools/Forge/build-object-fields.ts', gameRevision: file.gameRevision, fields, controls, groups, visibility, eventLayouts, fieldSets};
}

/** The copy the browser downloads: only what the pages read. Ledger rows, placements, runtime evidence, source components and owners
 *  stay in the generated source for the tools that check them. */
export function publishedMapFields({generatedBy: _by, ...projection}: ReturnType<typeof buildMapFields>) {
    return {
        ...projection,
        fields: projection.fields.map(
            ({
                placement: _placement,
                ledgerRows: _ledgerRows,
                runtime: _runtime,
                enumSet: _enumSet,
                writeRoute: _writeRoute,
                default: _default,
                editor: {owner: _owner, reason: _reason, ...editor},
                ...field
            }) => ({...field, editor})
        ),
        controls: projection.controls.map(({component: _component, fields: _fields, authoringOnly: _only, host: _host, ...control}) => control),
        eventLayouts: projection.eventLayouts.map(({type, fields, zoneTarget}) => ({type, fields, zoneTarget}))
    };
}
export type PublishedMapFields = ReturnType<typeof publishedMapFields>;
export type PublishedMapField = PublishedMapFields['fields'][number];
export type PublishedMapControl = PublishedMapFields['controls'][number];
