import type {Color, Material, Mesh, MeshBasicMaterial, MeshStandardMaterial, Object3D} from 'three';
import {cloneMaterialWithShader} from './material-clone.ts';

export interface HoverHighlight {
    /** 给 object 下尚未上色的网格换上高亮克隆，返回这次换了几个；同一网格重复命中不叠记录。 */
    apply(object: Object3D): number;
    /** 还原全部换过的网格；level 调过时回到 1。 */
    clear(): void;
    /** clear 之后释放全部克隆。 */
    dispose(): void;
    /** 已换上的高亮材质整体调到 value（0–1）倍强度，闪烁用。 */
    level(value: number): void;
}

/** 高亮换入材质克隆、移开换回原引用：一份模型里多个网格（或同一源的多个实例）常共享材质，直接改 emissive 会连坐
 * 同源的其它网格，也无法在移开时精确还原。缓存按源材质复用，悬停切换不重复克隆。
 * 本模块只用 three 的类型：动态 import three 的预览把用自己的 THREE 建好的强调色传进来。 */
export function createHoverHighlight(accent: Color, style: {emissive?: number; mix?: number} = {}): HoverHighlight {
    const emissiveStrength = style.emissive ?? 0.34,
        mix = style.mix ?? 0.45;
    const cache = new Map<Material, Material | null>(),
        swapped = new Map<Mesh, Material | Material[]>();
    let strength = 1;
    const isColor = (value: unknown): value is Color => !!(value as Color | undefined)?.isColor;
    const paint = (copy: Material, source: Material) => {
        const emissive = (copy as MeshStandardMaterial).emissive,
            color = (copy as MeshBasicMaterial).color;
        if (isColor(emissive)) {
            emissive.copy(accent);
            (copy as MeshStandardMaterial).emissiveIntensity = emissiveStrength * strength;
            return true;
        }
        // 无 emissive 通道的材质（unlit 导入的 MeshBasicMaterial）改用基色向强调色靠拢，仍然只改克隆。
        if (isColor(color)) {
            color.copy((source as MeshBasicMaterial).color).lerp(accent, mix * strength);
            return true;
        }
        return false;
    };
    const tint = (source: Material): Material | null => {
        if (cache.has(source)) return cache.get(source)!;
        const copy = cloneMaterialWithShader(source);
        let value: Material | null = copy;
        if (!paint(copy, source)) {
            copy.dispose();
            value = null;
        }
        cache.set(source, value);
        return value;
    };
    const level = (value: number) => {
        strength = value;
        for (const [source, copy] of cache) if (copy) paint(copy, source);
    };
    const clear = () => {
        for (const [mesh, original] of swapped) mesh.material = original;
        swapped.clear();
        if (strength !== 1) level(1);
    };
    return {
        clear,
        level,
        apply(object) {
            let painted = 0;
            object.traverse(item => {
                const mesh = item as Mesh,
                    current = mesh.material;
                if (!current || swapped.has(mesh)) return;
                if (Array.isArray(current)) {
                    const next = current.map(entry => tint(entry) ?? entry);
                    if (next.some((entry, index) => entry !== current[index])) {
                        swapped.set(mesh, current);
                        mesh.material = next;
                        painted++;
                    }
                } else {
                    const next = tint(current);
                    if (next) {
                        swapped.set(mesh, current);
                        mesh.material = next;
                        painted++;
                    }
                }
            });
            return painted;
        },
        dispose() {
            clear();
            for (const value of cache.values()) value?.dispose();
            cache.clear();
        }
    };
}
