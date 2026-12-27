import type {GraphResourceKind} from '../generated/wire.ts';
import {teleportAreaPickerSource, type TeleportAreaPickerLevel} from '../map/map-teleport-areas.ts';
import {weaponPropertyProfilePickerSource, type WeaponPropertyProfileProject} from '../weapon/weapon-property-profiles.ts';
import type {NativeSchemaFile} from '../map/native-schema.ts';
import {isRecord} from '../json.ts';
import {readForgeEngineResource} from '../runtime-resources.ts';
import {t} from '../../shared/i18n/i18n.ts';

/** 作者资源保持宿主范围；没有当前关卡或武器时明确返回空表，不串用其他作品的资源。 */
export async function authoredResourcePickerSource(
    kind: 'area_field' | 'profile',
    context: {level?: TeleportAreaPickerLevel; weapon?: WeaponPropertyProfileProject; schema?: NativeSchemaFile}
) {
    if (kind === 'area_field' && context.level) return teleportAreaPickerSource(context.level);
    if (kind === 'profile' && context.weapon && context.schema) return weaponPropertyProfilePickerSource(context.weapon, context.schema);
    return {kind, vanillaSource: null, entries: []};
}

export interface ProjectResourceScope {
    kind: 'area_field' | 'profile' | 'wave';
    prefix: string;
    level?: string;
    entries: readonly {id: string; revision: string; name: string}[];
}
/** 只从本次 writer 实际写出的资源取运行修订；空表仍保留作品范围，已删除的对象不能变成外部引用。 */
export function authoredResourceExportScopes(
    files: Readonly<Record<string, string>>,
    levels: readonly {id: string; reference: string}[] = []
): ProjectResourceScope[] {
    const resources = Object.entries(files)
        .filter(([path]) => path.endsWith('.resource.forge'))
        .map(([, text]) => readForgeEngineResource(JSON.parse(text)));
    const entries = (kind: GraphResourceKind, prefix: string) =>
        resources
            .filter(row => row.kind === kind && row.reference.id.startsWith(prefix))
            .map(row => {
                if (!isRecord(row.payload) || typeof row.payload.name !== 'string' || !row.payload.name.trim())
                    throw Error(t('authoringMessages.authoredResource.nameMissing'));
                return {...row.reference, name: row.payload.name};
            });
    return [
        ...levels.map(level => {
            const prefix = 'teleport-area:' + level.id + ':';
            return {kind: 'area_field' as const, prefix, level: level.reference, entries: entries('area_field', prefix)};
        }),
        {kind: 'profile', prefix: 'weapon-profile:', entries: entries('profile', 'weapon-profile:')}
    ];
}
