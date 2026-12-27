import * as React from 'react';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {createListeners} from '../../forge/lib/listeners.ts';

// 3D 手柄拖动时，被拖对象的当下变换（按画布里的对象 id）：右栏的数值框读它，数字跟着手柄实时变；松手后清空，回到文档里的值。

/** 位置、旋转、缩放框的显示：七位有效数字。存下的是游戏用的单精度数，七位以内键入的数读回来还是原样（1.237 仍显示 1.237），不会被取整改写。 */
export const roomPoseFormat: Intl.NumberFormatOptions = {maximumSignificantDigits: 7, useGrouping: false};

/** 装饰模型在画布里是一串以这个前缀命名的零件（一个模型可由几块网格组成）；点中其中任何一块，选中的是整个装饰模型。 */
export const decorationScenePart = (id: string) => 'room-decoration:' + id + ':0';

type Live = ReadonlyMap<string, ResourceTransform> | null;
let live: Live = null;
const {subscribe, emit} = createListeners();

/** 画布在拖动中调用；null 表示拖动结束。 */
export function setRoomLiveTransforms(entries: readonly {id: string; local: ResourceTransform}[] | null) {
    live = entries && entries.length ? new Map(entries.map(row => [row.id, row.local])) : null;
    emit();
}

/** 当前正被手柄拖动的这些对象的变换；没有拖动时是 null。 */
export const useRoomLiveTransforms = (): Live =>
    React.useSyncExternalStore(
        subscribe,
        () => live,
        () => null
    );
