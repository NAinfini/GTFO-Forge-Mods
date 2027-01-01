// 草稿外观 → 预览要加载的模型。编辑器会话与项目库的只读预览共用这一份换算，两处看到的是同一只敌人。
//
// 外观按模型文件路径（原版 ModelFile）记录；外观库的每一项带同一路径（resource.source.assetPath），
// 所以路径就是两边的连接键。本体模型优先用原型自己的那一项，几个原型共用一个模型时取库里的第一项。
import {deepCopyForgeJson} from '../../forge/json.ts';
import {
    ENEMY_LIMB_REGIONS,
    ENEMY_TUMOR_PARTS,
    type EnemyAppearance,
    type EnemyDraft,
    type EnemyLimbRegion,
    type EnemyPlacementTarget,
    type EnemyTumorPart,
    setDraftAppearance
} from '../../forge/enemy/enemy-editor-model.ts';
import type {EnemyVisualEntry, EnemyVisualLibrary} from '../../forge/enemy/enemy-visual-library.ts';
import {appearanceRegionModel, resolvedRegionModel, resolvedMaterialModel, enemyEntryForModel} from './enemy-appearance-resolution.ts';
export {appearanceRegionModel, visualModelFile} from './enemy-appearance-resolution.ts';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';

/**
 * 预览里的一个来源：一个模型、它负责的肢体区域（null 是整只）、相对整只的摆放，以及区域上换成别的模型的材质。
 * 单独摆放的肿瘤各自成一个来源（tumor），其余来源把它们藏起来（omitTumors），同一个肿瘤只画一次。
 */
interface EnemyPreviewSource {
    key: string;
    entry: EnemyVisualEntry;
    regions: readonly EnemyLimbRegion[] | null;
    local: ResourceTransform;
    materials: Partial<Record<EnemyLimbRegion, EnemyVisualEntry>>;
    tumor?: EnemyTumorPart;
    omitTumors: readonly EnemyTumorPart[];
}
/** 整只的摆放套在所有来源外面，各来源的摆放都相对整只；ghost 是游戏里隐形（隐形怪外观定制）的预览。 */
export interface EnemyPreviewScene {
    whole: ResourceTransform;
    sources: EnemyPreviewSource[];
    ghost: boolean;
}

export const identityTransform = (): ResourceTransform => ({position: [0, 0, 0], rotation: [0, 0, 0, 1], scale: [1, 1, 1]});
const isIdentityTransform = (value: ResourceTransform) =>
    value.position.every(number => number === 0) &&
    value.rotation[0] === 0 &&
    value.rotation[1] === 0 &&
    value.rotation[2] === 0 &&
    value.rotation[3] === 1 &&
    value.scale.every(number => number === 1);

/** 一个对象自己的预览摆放（整只相对原位，其余相对整只）；没摆过时不动。 */
export function ownPlacement(appearance: EnemyAppearance | undefined, target: EnemyPlacementTarget): ResourceTransform {
    return deepCopyForgeJson(appearance?.placement?.[target] ?? identityTransform());
}

/**
 * 六个肢体区域按（模型，摆放）分组，每组是一个来源；只有一组时就是整只模型，不做遮罩。单独摆放的肿瘤另成来源，
 * 用躯干那一组的模型。材质只记和该区域模型不同的那些。任何一个模型在外观库里找不到时返回 null，调用方显示「预览不可用」。
 */
export function enemyPreviewSources(
    appearance: EnemyAppearance | undefined,
    ownModel: string,
    own: EnemyVisualEntry,
    library: EnemyVisualLibrary,
    ghost: boolean,
    isolate: EnemyPlacementTarget | null = null,
    removed: readonly string[] = []
): EnemyPreviewScene | null {
    const groups = new Map<
        string,
        {entry: EnemyVisualEntry; regions: EnemyLimbRegion[]; local: ResourceTransform; materials: Partial<Record<EnemyLimbRegion, EnemyVisualEntry>>}
    >();
    for (const region of ENEMY_LIMB_REGIONS) {
        const model = resolvedRegionModel(appearance?.parts, region, ownModel),
            entry = enemyEntryForModel(library, model, own);
        if (!entry) return null;
        const local = ownPlacement(appearance, region),
            key = entry.assetId + '|' + JSON.stringify(local) + (isolate === region ? '|' + region : '');
        const group = groups.get(key) ?? {entry, regions: [], local, materials: {}};
        group.regions.push(region);
        groups.set(key, group);
        const materialModel = resolvedMaterialModel(appearance, region, ownModel);
        if (materialModel && materialModel !== model) {
            const donor = enemyEntryForModel(library, materialModel, own);
            if (!donor) return null;
            group.materials[region] = donor;
        }
    }
    // 删掉的部位不画：人形的区域从各来源的区域表里去掉，肿瘤并进「藏起来」的名单，单独摆放的肿瘤不再成来源。
    const goneRegions = new Set<string>(removed),
        goneTumors = ENEMY_TUMOR_PARTS.filter(tumor => goneRegions.has(tumor));
    const allRows = [...groups.values()],
        torso = allRows.find(row => row.regions.includes('torso'))!.entry;
    const rows = allRows.map(row => ({...row, regions: row.regions.filter(region => !goneRegions.has(region))})).filter(row => row.regions.length);
    const placed = ENEMY_TUMOR_PARTS.filter(tumor => !goneRegions.has(tumor) && (!!appearance?.placement?.[tumor] || isolate === tumor)),
        omit = [...new Set([...placed, ...goneTumors])];
    const tumors = placed.map(
        (tumor): EnemyPreviewSource => ({key: tumor, entry: torso, regions: [], local: ownPlacement(appearance, tumor), materials: {}, tumor, omitTumors: []})
    );
    const trimmed = rows.some((row, index) => row.regions.length !== allRows[index]?.regions.length) || rows.length !== allRows.length;
    const limbs: EnemyPreviewSource[] =
        rows.length === 1 && !trimmed
            ? [{key: 'full', entry: rows[0].entry, regions: null, local: rows[0].local, materials: rows[0].materials, omitTumors: omit}]
            : rows.map((row, index) => ({key: 'source' + index, ...row, omitTumors: omit}));
    return {whole: ownPlacement(appearance, 'full'), sources: [...limbs, ...tumors], ghost};
}

/**
 * 编辑后的外观收成最简：和底模相同的覆盖、不起作用的换皮、原位摆放、没有发光颜色的
 * 渐变时间都去掉；什么都不剩时返回 undefined，草稿就回到原版外观。
 */
export function normalizeAppearance(value: EnemyAppearance, ownModel: string): EnemyAppearance | undefined {
    const out: EnemyAppearance = {...value};
    const fullPart = appearanceRegionModel(value.parts, 'full') ?? ownModel;
    const parts = value.parts?.filter(entry => entry.model !== (entry.region === 'full' ? ownModel : fullPart));
    if (parts?.length) out.parts = parts;
    else delete out.parts;
    const partModel = (region: EnemyLimbRegion) => resolvedRegionModel(out.parts, region, ownModel);
    const fullMaterial = appearanceRegionModel(value.materials, 'full');
    const materials = value.materials?.filter(entry => entry.region === 'full' || entry.model !== (fullMaterial ?? partModel(entry.region)));
    const reskins =
        !!materials && ENEMY_LIMB_REGIONS.some(region => (appearanceRegionModel(materials, region) ?? fullMaterial ?? partModel(region)) !== partModel(region));
    if (reskins && materials.length) out.materials = materials;
    else delete out.materials;
    const placement = Object.fromEntries(Object.entries(value.placement ?? {}).filter(([, local]) => !isIdentityTransform(local!)));
    if (Object.keys(placement).length) out.placement = placement;
    else delete out.placement;
    if (!out.attachments?.length) delete out.attachments;
    if (!out.looks?.length) delete out.looks;
    if (!out.glowColor) delete out.glowTransition;
    if (!out.pulses?.length) delete out.pulses;
    if (!out.materialFloats?.length) delete out.materialFloats;
    return Object.keys(out).length ? out : undefined;
}

/** The draft with its appearance changed by change and tidied; the draft itself when the enemy has no known model of its own.
 *  The result passes the check saving runs (setDraftAppearance throws `DRAFT_APPEARANCE:`), so an edit the work could not save is refused here. */
export function editEnemyAppearance(
    draft: EnemyDraft,
    ownModel: string | null,
    change: (appearance: EnemyAppearance, draft: EnemyDraft) => void,
    now: number
): EnemyDraft {
    if (!ownModel) return draft;
    const appearance = deepCopyForgeJson(draft.appearance ?? {});
    change(appearance, draft);
    const clean = normalizeAppearance(appearance, ownModel);
    if (clean) return setDraftAppearance(draft, clean, ownModel, now);
    const next = {...draft, updatedAt: now} as EnemyDraft;
    delete next.appearance;
    return next;
}
