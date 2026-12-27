import type {GraphDocument} from '../../forge/graph-document.ts';
import type {MapProject} from '../../forge/map/map-types.ts';
import type {WeaponPropertyProfileProject} from '../../forge/weapon/weapon-property-profiles.ts';
import type {LogicErrorTarget} from './logic-errors.ts';
import type {LevelVariableChoice} from '../../forge/map/map-variables.ts';

// 行为覆盖层（FORGE-FRAMEWORK §3.6、§4.5 W3）：宿主编辑器（地图、武器、敌人）从对象的「触发」页打开挂在
// 它身上的行为时，行为画布铺满编辑区。编辑的就是宿主作品里的那一份：每一笔改动经 `context.edit` 写回宿主，
// 走宿主的同一条撤销历史，改完即生效，没有「更新」「保存」按钮。卡片、端口、检查与节点库和行为编辑器是同一套。

/** 宿主告诉覆盖层行为放在自己作品的哪里。三样都是纯函数；整份对象要保持引用不变（useMemo）。 */
export interface BehaviorOverlaySource<D> {
    /** 覆盖层顶上「回到〈宿主名〉」里的名字，例如「这扇门」「卡莎」。 */
    hostName: (document: D, target: string) => string;
    /** 宿主作品里挂在 target 上的那份行为；已经不在（例如撤销掉了）时返回 null。 */
    read: (document: D, target: string) => GraphDocument | null;
    /** 把改好的行为放回宿主作品，返回新的作品（不可变更新）。 */
    write: (document: D, target: string, behavior: GraphDocument) => D;
    /** 行为里挑地图对象（门、终端……）时读的那一关；地图宿主给出正在编辑的这一关，其余宿主不给。 */
    level?: (document: D, target: string) => MapProject | null;
    /** 行为挂在武器上时那把武器：「武器属性档案」卡从它的属性档案里选；其余宿主不给。 */
    weapon?: (document: D, target: string) => WeaponPropertyProfileProject | null;
    /** 把行为里一张「本关卡」变量声明卡登记到关卡变量（选已有的或新建），写回宿主作品；不给的宿主，变量名只能手填。 */
    bindVariable?: (document: D, target: string, node: string, choice: LevelVariableChoice) => D;
    /** 打开时选中并显露问题指向的卡片和端口。 */
    initialTarget?: (target: string, document?: D) => LogicErrorTarget | undefined;
}

export {behaviorOverlayHost} from './behavior-overlay-host.tsx';
