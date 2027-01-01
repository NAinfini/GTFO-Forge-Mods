import type {AudioClip} from '../../forge/api-contract.ts';
import showcase from './home-showcase.generated.json';

interface Name {
    zh: string;
    en: string;
}
export type ShowcaseModel = Name & {/** 模型库里打开它的标识。 */ id: string; image: string};
export type ShowcaseSound = Name & {key: string; clip: AudioClip};
/** 一块区域：中心 x、y，宽、高，任务层（0 主要、1 次要、2 附加）；坐标与攻略图的方块图相同，y 向上。 */
type ShowcaseZone = [x: number, y: number, w: number, h: number, layer: number];
export interface ShowcaseLevel {
    code: string;
    name: string;
    rundown: string;
    zones: ShowcaseZone[];
}
export interface HomeShowcase {
    format: 'forge-home-showcase';
    formatVersion: string;
    generatedBy: string;
    counts: Record<'models' | 'sounds', number>;
    enemies: ShowcaseModel[];
    weapons: ShowcaseModel[];
    sounds: ShowcaseSound[];
    levels: ShowcaseLevel[];
}
/** 首页摆出来的模型、声音和关卡。摆谁写在 `home-showcase.json`，其余由 `Tools/Forge/build-browse-projections.ts` 从发布的目录取。 */
export const homeShowcase = showcase as unknown as HomeShowcase;
