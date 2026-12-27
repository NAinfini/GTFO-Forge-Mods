import {defineDataResource} from '../../forge/lib/data-resource.ts';
import {t} from '../../shared/i18n/i18n.ts';
import type {VanillaFieldValue, VanillaContextRow} from '../../forge/vanilla-values.ts';
import {isRecord} from '../../forge/json.ts';

type MaterialContext = NonNullable<VanillaFieldValue['contexts']>[number];
interface EnemyMaterialProperty {
    name: string;
    values: number[];
    baseline: number | undefined;
    readings: VanillaContextRow[];
    contexts: MaterialContext[];
}
/** Match serialized material records to their native ModelDatas owner, or retain qualified captures
 * with an exact model. Serialized properties do not prove runtime support, units or visible effects. */
export function enemyMaterialProperties(
    fields: readonly {model: string; field: VanillaFieldValue | undefined; modelDatas?: unknown}[]
): EnemyMaterialProperty[] {
    const properties = new Map<string, {readings: VanillaContextRow[]; contexts: MaterialContext[]}>();
    const group = (name: string) => {
        let value = properties.get(name);
        if (!value) {
            value = {readings: [], contexts: []};
            properties.set(name, value);
        }
        return value;
    };
    for (const {model, field, modelDatas} of fields) {
        if (field?.status === 'found-offline' && field.sources?.length && Array.isArray(modelDatas)) {
            const sources = new Set(field.sources);
            for (const row of field.contexts ?? []) {
                if (typeof row.modelIndex !== 'number' || !Number.isSafeInteger(row.modelIndex) || row.modelIndex < 0) continue;
                const owner = modelDatas[row.modelIndex];
                if (
                    !isRecord(owner) ||
                    owner.ModelFile !== model ||
                    typeof row.prefab !== 'string' ||
                    ![owner.ModelFile, owner.ModelCustomization].includes(row.prefab) ||
                    typeof row.property !== 'string' ||
                    !row.property ||
                    typeof row.material !== 'string' ||
                    !row.material ||
                    !isRecord(row.shader) ||
                    typeof row.shader.file !== 'string' ||
                    !row.shader.file ||
                    typeof row.shader.pathId !== 'number' ||
                    !Number.isInteger(row.shader.pathId) ||
                    row.shader.pathId === 0 ||
                    typeof row.renderer !== 'number' ||
                    !Number.isInteger(row.renderer) ||
                    row.renderer === 0 ||
                    typeof row.value !== 'number' ||
                    !Number.isFinite(row.value) ||
                    !row.sources.length ||
                    !row.sources.every(source => sources.has(source))
                )
                    continue;
                const shaderRef = row.shader;
                const declaration = shaderProperties.get().shaders.find(shader => shader.file === shaderRef.file && shader.pathId === shaderRef.pathId);
                if (!declaration?.properties.some(property => property.name === row.property)) continue;
                group(row.property).contexts.push(row);
            }
        }
        if (
            !field ||
            !['found-ingame', 'needs-ingame'].includes(field.status) ||
            field.capture?.component !== 'Enemies.EnemyAgent' ||
            field.capture.field !== 'MaterialHandler.m_materialRefs[].m_material'
        )
            continue;
        for (const row of field.runtimeReadings ?? []) {
            const {property, material, shader} = row.context;
            if (
                row.dataBlockType !== 'Enemy' ||
                !Number.isSafeInteger(row.dataBlockId) ||
                row.dataBlockId <= 0 ||
                row.context.model !== model ||
                typeof property !== 'string' ||
                !property ||
                !material ||
                !shader ||
                !Array.isArray(row.context.renderers) ||
                typeof row.rawValue !== 'number' ||
                !Number.isFinite(row.rawValue) ||
                row.observations < 1 ||
                !row.archives.length
            )
                continue;
            group(property).readings.push(row);
        }
    }
    return [...properties]
        .map(([name, {readings, contexts}]) => {
            const values = [...new Set([...contexts.map(row => row.value as number), ...readings.map(row => row.rawValue as number)])];
            return {name, values, baseline: values.length === 1 && !readings.some(row => row.conflict) ? values[0] : undefined, readings, contexts};
        })
        .sort((a, b) => a.name.localeCompare(b.name));
}

export interface EnemyMaterialPropertyDraft {
    scope: string;
    name: string;
    value: number | null;
}
/** A donor/inventory change invalidates the pending form synchronously, without touching saved overrides. */
export function materialPropertyDraftForScope(draft: EnemyMaterialPropertyDraft | null, scope: string): EnemyMaterialPropertyDraft | null {
    return draft?.scope === scope ? draft : null;
}

/** Technical shader keys stay in saved data, never on the player path. */
export function enemyMaterialPropertyLabel(name: string, index: number): string {
    return shaderProperties.get().shaders.some(shader => shader.properties.some(property => property.name === name))
        ? t('enemy.materialFloat.property.' + name)
        : t('enemy.materialFloat.unknown', {index: index + 1});
}

const shaderProperties = defineDataResource(
    'data/native/enemy-shader-properties.json',
    value => value as {shaders: {file: string; pathId: number; properties: {name: string}[]}[]}
);
