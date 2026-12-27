import type {EnemyAppearance, EnemyAppearancePart, EnemyAppearanceRegion} from '../../forge/enemy/enemy-editor-model.ts';

/** An explicit regional override, before resolving inheritance. */
export function appearanceRegionModel(list: readonly EnemyAppearancePart[] | undefined, region: EnemyAppearanceRegion): string | undefined {
    return list?.find(entry => entry.region === region)?.model;
}
/** The selected region's shape: region, whole enemy, then its native model. */
export function resolvedRegionModel(list: readonly EnemyAppearancePart[] | undefined, region: EnemyAppearanceRegion, ownModel: string): string {
    return (region === 'full' ? undefined : appearanceRegionModel(list, region)) ?? appearanceRegionModel(list, 'full') ?? ownModel;
}
/** A region without a material override uses the material of its resolved shape, not necessarily the original enemy. */
export function resolvedMaterialModel(appearance: EnemyAppearance | undefined, region: EnemyAppearanceRegion, ownModel: string): string {
    return (
        appearanceRegionModel(appearance?.materials, region) ??
        appearanceRegionModel(appearance?.materials, 'full') ??
        resolvedRegionModel(appearance?.parts, region, ownModel)
    );
}

/** Only the identity projection is needed here; visual loading still validates the complete resource. */
interface EnemyModelEntry {
    resource: {source: {kind: string; assetPath?: string}};
}
export function visualModelFile(entry: EnemyModelEntry): string | null {
    const source = entry.resource.source;
    return source.kind === 'native' && typeof source.assetPath === 'string' ? source.assetPath : null;
}
/** Prefer the current actor when two native actors share one model file, exactly as the preview does. */
export function enemyEntryForModel<Entry extends EnemyModelEntry>(library: {entries: readonly Entry[]}, model: string, own: Entry | null): Entry | null {
    if (own && visualModelFile(own) === model) return own;
    return library.entries.find(entry => visualModelFile(entry) === model) ?? null;
}
