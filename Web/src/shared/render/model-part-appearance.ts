import {Color, Mesh, SRGBColorSpace, type Material, type Object3D} from 'three';
import {modelSlotLook, type ModelPartAppearance} from '../../forge/composed-model.ts';
import {t} from '../i18n/i18n.ts';

type Lit = Material & {color?: Color; emissive?: Color; emissiveMap?: unknown; emissiveIntensity?: number};
const scratch = new Color();
const ALPHA_MAP = '#include <alphamap_fragment>';

/** 保留底图与顶点色的 alpha，只在它们写完以后把表面 RGB 换回作者颜色。 */
function replaceSurfaceColor(source: Material, material: Lit): void {
    const compile = source.onBeforeCompile,
        cacheKey = source.customProgramCacheKey();
    material.onBeforeCompile = function (shader, renderer) {
        compile.call(this, shader, renderer);
        if (!shader.fragmentShader.includes(ALPHA_MAP)) throw Error(t('authoringMessages.modelAppearance.unsupportedMaterial'));
        shader.fragmentShader = shader.fragmentShader.replace(ALPHA_MAP, `diffuseColor.rgb = diffuse;\n\t${ALPHA_MAP}`);
    };
    material.customProgramCacheKey = () => cacheKey + '|forge-surface-color-v1';
}

/**
 * 把零件外观画到一个预览零件上：颜色直接替换原材质的主颜色，发光让整件按颜色 × 亮度均匀发光（不用原发光贴图），隐形的只画影子不画身体（不写颜色、不写深度，投影照常；与游戏端 ShadowsOnly 一致）。
 * 材质槽按网格遍历顺序数（与游戏端一样跨渲染器连续计数；导入模型的槽就是描述符材质下标），`slots` 里写了的槽用自己的项盖住整件的。
 * 预览模型的材质由已加载的模型缓存共用，所以这里给这一件换上自己的材质副本；返回的函数换回原材质并释放副本。
 * 存的颜色是 sRGB，Three 在写入材质时转到线性空间；亮度留给 emissiveIntensity 在线性空间相乘。
 */
export function paintModelPart(root: Object3D, look: ModelPartAppearance | undefined): () => void {
    if (!look) return () => {};
    const restored: {mesh: Mesh; material: Mesh['material']}[] = [],
        copies = new Map<string, Material>();
    const paint = (source: Material, slot: number): Material => {
        const own = modelSlotLook(look, slot);
        if (!own) return source;
        const key = source.uuid + '|' + JSON.stringify(own);
        let copy = copies.get(key);
        if (copy) return copy;
        const material = source.clone() as Lit;
        copy = material;
        copies.set(key, copy);
        if (own.tint && material.color) {
            material.color.copy(scratch.setRGB(...own.tint, SRGBColorSpace));
            replaceSurfaceColor(source, material);
        }
        if (own.glow && material.emissive) {
            material.emissive.setRGB(...own.glow.color, SRGBColorSpace);
            material.emissiveMap = null;
            material.emissiveIntensity = own.glow.brightness;
        }
        if (own.invisible) {
            material.colorWrite = false;
            material.depthWrite = false;
        }
        material.needsUpdate = true;
        return copy;
    };
    let slot = 0;
    root.traverse(node => {
        if (!(node instanceof Mesh)) return;
        restored.push({mesh: node, material: node.material});
        node.material = Array.isArray(node.material) ? node.material.map(material => paint(material, slot++)) : paint(node.material, slot++);
    });
    return () => {
        for (const row of restored) row.mesh.material = row.material;
        for (const copy of copies.values()) copy.dispose();
    };
}
