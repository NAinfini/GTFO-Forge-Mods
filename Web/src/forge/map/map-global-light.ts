import {formatVersion} from '../forge-version.ts';
import {isRecord} from '../json.ts';
import type {MapProject} from './map-types.ts';
import type {NativeBindings} from './map-native-codec.ts';
import {mapPluginFolder} from './map-plugin-folder.ts';
import {nativeSingleMax} from '../native-single.ts';

export interface GlobalLight {
    brightness: number;
    color: string;
}
export type GlobalLightOverride = Partial<GlobalLight>;
/** 原生Single的表示范围；没有作者亮度上限。 */
export const nativeLightMaximum = nativeSingleMax;
export const defaultGlobalLight: GlobalLight = {brightness: 0.25, color: '#ffffff'};
const globalLightDocumentPath = mapPluginFolder + '/forge/global-light.forge';
export function globalLightProblems(value: unknown, override = false): string[] {
    if (!isRecord(value)) return ['object'];
    const errors: string[] = [];
    if (Object.keys(value).some(key => key !== 'brightness' && key !== 'color')) errors.push('unknown_field');
    if (!override || value.brightness !== undefined)
        if (typeof value.brightness !== 'number' || !Number.isFinite(value.brightness) || value.brightness < 0 || value.brightness > nativeLightMaximum)
            errors.push('brightness_invalid');
    if (!override || value.color !== undefined) if (typeof value.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(value.color)) errors.push('color_invalid');
    if (override && value.brightness === undefined && value.color === undefined) errors.push('empty');
    return errors;
}
export function collectGlobalLightDocuments(levels: readonly {project: MapProject; bindings: NativeBindings; reference: string}[]): Record<string, string> {
    const rows = levels.map(({project, bindings, reference}) => {
        const light = project.environment.globalLight;
        if (light !== undefined && globalLightProblems(light).length) throw Error('global-light-invalid');
        const zones = project.zones
            .filter(zone => zone.globalLight !== undefined)
            .map(zone => {
                if (globalLightProblems(zone.globalLight, true).length) throw Error('global-light-override-invalid');
                const binding = bindings.zones[zone.id],
                    layout = binding && bindings.layouts[binding.layoutId];
                if (!binding || !layout) throw Error('global-light-zone-unbound');
                return {dimension: layout.dimension, layer: layout.layer, zone: binding.index, ...zone.globalLight};
            });
        return {level: reference, ...light, zones};
    });
    return rows.length ? {[globalLightDocumentPath]: JSON.stringify({schemaVersion: formatVersion, levels: rows}) + '\n'} : {};
}
