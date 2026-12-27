import {isRecord, isFiniteNumber} from '../json.ts';
import {globalLightProblems, type GlobalLight} from './map-global-light.ts';
import {hasMessage, t} from '../../shared/i18n/i18n.ts';

/** 开局雾就是原版的单层雾（`FogSettings`）：一种颜色、一个整体浓度，低处按高度与范围再加浓，一组感染参数。
 *  字段与导出一一对应（`map-native-fog.ts` 的 `writeNativeFog`）：
 *  `density`→`FogDensity`、`height`→`DensityHeightAltitude`、`lowDensity`→`DensityHeightMaxBoost`、
 *  `lowRange`→`DensityHeightRange`、`toxic ? infectionPerSecond : 0`→`Infection`。 */
export interface FogSettings {
    enabled: boolean;
    color: string;
    density: number;
    height: number;
    lowDensity: number;
    lowRange: number;
    toxic: boolean;
    infectionPerSecond: number;
    flowDirection?: [number, number, number];
    flowSpeed?: number;
    patchSize?: number;
    preset?: number;
    /** 以这个原版雾为起点改出来的：界面据此标出改过的字段并能恢复，导出也从它复制（保留未开放的原版字段）。 */ base?: number;
}
export interface MapEnvironment {
    fog: FogSettings;
    globalLight?: GlobalLight;
}
export interface EnvironmentIssue {
    code: string;
    path: string;
    params?: Record<string, unknown>;
}

const HEX_COLOR = /^#[0-9a-f]{6}$/i;
const ENVIRONMENT_FIELDS = new Set(['fog', 'globalLight']);
const FOG_FIELDS = new Set([
    'enabled',
    'color',
    'density',
    'height',
    'lowDensity',
    'lowRange',
    'toxic',
    'infectionPerSecond',
    'flowDirection',
    'flowSpeed',
    'patchSize',
    'preset',
    'base'
]);
/** 打开毒性时感染速度还是 0 的话补成这个值：原版带感染的雾里最常见的每秒感染量。 */
export const defaultInfectionPerSecond = 0.03;

const issue = (code: string, path: string, params: Record<string, unknown> = {}): EnvironmentIssue => ({code: `environment.${code}`, path, params});

export function formatEnvironmentIssue(value: EnvironmentIssue, language = 'zh') {
    const key = String(value?.code || '').replace(/^environment\./, ''),
        localized = 'mapEnvironment.' + key;
    const message = hasMessage(localized, language) ? t(localized, value?.params || {}, language) : String(value?.code || key);
    return value?.path ? `${value.path}: ${message}` : message;
}

/** 新地图的开局雾：原版灰雾，只在地面附近加浓，无毒。导出值与旧的默认一致（整体浓度 0，低处加浓 0.025）。 */
function defaultFog(): FogSettings {
    return {enabled: true, color: '#718080', density: 0, height: 0, lowDensity: 0.025, lowRange: 0.1, toxic: false, infectionPerSecond: 0};
}
export function defaultEnvironment(): MapEnvironment {
    return {fog: defaultFog()};
}

export function validateEnvironment(value: unknown) {
    const errors: EnvironmentIssue[] = [];
    if (!isRecord(value)) return {valid: false, errors: [issue('object', '')]};
    for (const field of Object.keys(value)) if (!ENVIRONMENT_FIELDS.has(field)) errors.push(issue('unknown_field', field));
    if (value.globalLight !== undefined) for (const code of globalLightProblems(value.globalLight)) errors.push(issue('global_light.' + code, 'globalLight'));
    const fog = value.fog,
        path = 'fog';
    if (!isRecord(fog)) errors.push(issue('fog.object', path));
    else {
        for (const field of Object.keys(fog)) if (!FOG_FIELDS.has(field)) errors.push(issue('unknown_field', `${path}.${field}`));
        if (fog.preset !== undefined && (!Number.isSafeInteger(fog.preset) || Number(fog.preset) <= 0)) errors.push(issue('block_id', `${path}.preset`));
        if (fog.base !== undefined && fog.preset !== undefined) errors.push(issue('fog.preset_and_base', `${path}.base`));
        else if (fog.base !== undefined && (!Number.isSafeInteger(fog.base) || Number(fog.base) <= 0)) errors.push(issue('block_id', `${path}.base`));
        if (typeof fog.enabled !== 'boolean') errors.push(issue('boolean', `${path}.enabled`));
        if (typeof fog.color !== 'string' || !HEX_COLOR.test(fog.color)) errors.push(issue('color', `${path}.color`));
        for (const field of ['density', 'lowDensity'])
            if (!isFiniteNumber(fog[field]) || (fog[field] as number) < 0) errors.push(issue('nonnegative_number', `${path}.${field}`));
        for (const field of ['height', 'lowRange']) if (!isFiniteNumber(fog[field])) errors.push(issue('number', `${path}.${field}`));
        if (
            fog.flowDirection !== undefined &&
            (!Array.isArray(fog.flowDirection) || fog.flowDirection.length !== 3 || !fog.flowDirection.every(isFiniteNumber))
        )
            errors.push(issue('number', `${path}.flowDirection`));
        for (const field of ['flowSpeed', 'patchSize'])
            if (fog[field] !== undefined && !isFiniteNumber(fog[field])) errors.push(issue('number', `${path}.${field}`));
        if (typeof fog.toxic !== 'boolean') errors.push(issue('boolean', `${path}.toxic`));
        if (!isFiniteNumber(fog.infectionPerSecond) || fog.infectionPerSecond < 0) errors.push(issue('nonnegative_number', `${path}.infectionPerSecond`));
    }
    return {valid: errors.length === 0, errors};
}
