import type {Material} from 'three';

/** three 的 Material.clone() 不带 onBeforeCompile 与 customProgramCacheKey；外观上色、裂纹等着色器注入挂在这两处，
 * 高亮、隐形等再克隆一层的路径必须用本函数，否则副本会丢掉注入、盖住下面的外观。 */
export function cloneMaterialWithShader<T extends Material>(source: T): T {
    const copy = source.clone() as T;
    copy.onBeforeCompile = source.onBeforeCompile;
    copy.customProgramCacheKey = source.customProgramCacheKey;
    return copy;
}
