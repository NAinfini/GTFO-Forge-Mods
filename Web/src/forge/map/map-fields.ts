import {defineDataResource} from '../lib/data-resource.ts';
import type {PublishedMapFields} from './map-field-projection.ts';
const generated = defineDataResource('data/catalogs/map-fields.json', value => {
    const projection = value as PublishedMapFields;
    return {
        ...projection,
        controlsByKey: new Map(projection.controls.map(row => [row.key, row])),
        visibilityByKey: new Map(projection.visibility.map(row => [row.key, row.test]))
    };
});
import {getLanguage, t, localized} from '../../shared/i18n/i18n.ts';
import type {PublishedMapControl as MapControl, PublishedMapField as MapField, MapCondition} from './map-field-projection.ts';

export const mapFields = (): MapField[] => generated.get().fields;
export const mapRoomControls = (): MapControl[] => generated.get().controls;
export const mapEventLayouts = () => generated.get().eventLayouts;
export function mapFieldSet(key: string): readonly string[] {
    return generated.get().fieldSets[key];
}
export const mapControlsIn = (group: string) => mapRoomControls().filter(row => row.group === group);
export function mapControl(key: string): MapControl {
    const row = generated.get().controlsByKey.get(key);
    if (!row) throw Error(`Unknown map/room control: ${key}`);
    return row;
}
const interpolate = (text: string, params?: Record<string, unknown>) =>
    text.replace(/\{\{?(\w+)\}?\}/g, (match, key: string) => (params?.[key] === undefined ? match : String(params[key])));
export const mapControlText = (key: string, params?: Record<string, unknown>) =>
    interpolate(localized({zh: mapControl(key).nameZh, en: mapControl(key).nameEn}), params);
export const mapControlHelp = (key: string, params?: Record<string, unknown>) =>
    interpolate(localized({zh: mapControl(key).helpZh, en: mapControl(key).helpEn}), params);
export const mapControlChoices = (key: string) => {
    const options = mapControl(key).options;
    if (!options) throw Error(`Map/room control has no fixed options: ${key}`);
    return options.map(row => ({value: row.value, label: localized({zh: row.zh, en: row.en}), group: localized({zh: row.groupZh, en: row.groupEn})}));
};
export function mapControlProps(key: string, params?: Record<string, unknown>) {
    const row = mapControl(key);
    const unit =
        row.type === 'number' && row.unit
            ? t('map.player.unit.' + (({s: 'seconds', m: 'meters', 'm/s': 'metersPerSecond', '°': 'degrees'} as Record<string, string>)[row.unit] ?? row.unit))
            : undefined;
    return {
        label: mapControlText(key, params),
        help: mapControlHelp(key, params),
        unit,
        min: row.min,
        max: row.max,
        warnMin: row.warnMin,
        warnMax: row.warnMax,
        step: row.step,
        integer: row.integer,
        maxLength: row.maxLength,
        required: row.required,
        rows: row.rows,
        degrees: row.degrees,
        positive: row.positive,
        nonZero: row.nonZero
    };
}
export function mapGroupProps(key: string) {
    const row = generated.get().groups.find(row => row.key === key);
    if (!row) throw Error(`Unknown map/room group: ${key}`);
    return {title: localized({zh: row.nameZh, en: row.nameEn}), help: localized({zh: row.helpZh, en: row.helpEn})};
}
export function mapControlsVisible(key: string, context: Record<string, unknown>): boolean {
    const rule = generated.get().visibilityByKey.get(key);
    if (!rule) throw Error(`Unknown map/room visibility: ${key}`);
    const evaluate = (test: MapCondition): boolean => {
        if ('all' in test) return test.all.every(evaluate);
        if ('any' in test) return test.any.some(evaluate);
        if ('not' in test) return !evaluate(test.not);
        let value: unknown = context;
        for (const part of test.path.split('.')) value = value !== null && typeof value === 'object' ? Reflect.get(value, part) : undefined;
        switch (test.op) {
            case 'truthy':
                return !!value;
            case 'eq':
                return value === test.value;
            case 'ne':
                return value !== test.value;
            case 'gt':
                return typeof value === 'number' && typeof test.value === 'number' && value > test.value;
            case 'ge':
                return typeof value === 'number' && typeof test.value === 'number' && value >= test.value;
            case 'lt':
                return typeof value === 'number' && typeof test.value === 'number' && value < test.value;
            case 'le':
                return typeof value === 'number' && typeof test.value === 'number' && value <= test.value;
        }
    };
    return evaluate(rule);
}
