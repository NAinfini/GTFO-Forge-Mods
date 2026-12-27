import type {Act} from '../map-journey.ts';
import type {Point} from '../map-types.ts';
import {actionSeconds, guidePrimitive, instantiateGuideBlock as instantiateBlock, primitivesOf} from '../guide-primitives.ts';
import {sceneActKinds} from '../map-scene.ts';

// 元数据、配方、默认参数与节奏仍由现有积木库唯一维护。
export * from '../guide-primitives.ts';

function validateParams(act: Act): void {
    const fail = (reason: string): never => {
        throw new Error(`Invalid guide animation parameters (${act.zone}, ${act.kind}, ${act.block ?? act.primitive ?? 'unassigned'}): ${reason}`);
    };
    const finite = (value: unknown, path: string): void => {
        if (typeof value === 'number' && !Number.isFinite(value)) fail(path + ' must be finite');
        if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) finite(item, path + '.' + key);
    };
    finite(act, 'action');
    const point = (value: Point | null | undefined, path: string) => {
        if (!value || !Number.isFinite(value.x) || !Number.isFinite(value.y)) fail(path + ' needs a finite position');
    };
    if (!(sceneActKinds as readonly string[]).includes(act.kind)) fail('unsupported action');
    if (
        !Array.isArray(act.players) ||
        !act.players.length ||
        Array.from(act.players).some(player => !Number.isInteger(player) || player < 1 || player > 4) ||
        new Set(act.players).size !== act.players.length
    )
        fail('players must include at least one unique number from 1 to 4');
    if (typeof act.zone !== 'string' || !act.zone.trim()) fail('zone is missing');
    for (const key of ['at', 'jump', 'seconds'] as const) if (!Number.isFinite(act[key]) || act[key] < 0) fail(key + ' must be nonnegative');
    if (act.wait !== undefined && (!Number.isFinite(act.wait) || act.wait < 0)) fail('wait must be nonnegative');
    point(act.center, 'center');
    point(act.area, 'area');
    if (!Number.isFinite(act.area.width) || !Number.isFinite(act.area.height) || act.area.width <= 0 || act.area.height <= 0)
        fail('area needs positive dimensions');
    for (const key of ['burst', 'terminal', 'to'] as const) if (act[key] !== null && act[key] !== undefined) point(act[key], key);
    for (const key of ['spawns', 'sleepers', 'victims', 'chased'] as const)
        for (const [index, value] of (act[key] ?? []).entries()) point(value, key + '.' + index);
    for (const [id, value] of Object.entries(act.foundAt ?? {})) point(value, 'foundAt.' + id);
    for (const [index, boss] of (act.bosses ?? []).entries()) point(boss.at, 'bosses.' + index);
    for (const [index, entry] of (act.defense ?? []).entries()) point(entry.at, 'defense.' + index);
    const spawns = new Set<string>();
    for (const value of act.spawns ?? []) {
        const key = value.x + ',' + value.y;
        if (spawns.has(key)) fail('duplicate spawn position');
        spawns.add(key);
    }
    if (act.scan) {
        const shapes = ['team', 'big', 'small', 'cluster', 'sustained', 'moving'];
        if (act.scan.shapes.some(shape => !shapes.includes(shape))) fail('invalid scan shape');
        if (act.scan.path) {
            if (!act.scan.shapes.includes('moving') || act.scan.path.length < 2) fail('invalid moving scan path');
            act.scan.path.forEach((value, index) => point(value, 'scan.path.' + index));
        }
    }
    if (act.nativeRound) {
        const round = act.nativeRound;
        if (
            typeof round.source !== 'string' ||
            !round.source.trim() ||
            !Number.isInteger(round.round) ||
            round.round < 1 ||
            !['start', 'wave', 'code', 'verify', 'retry'].includes(round.phase)
        )
            fail('invalid native round');
        if (round.seconds !== null && (!Number.isFinite(round.seconds) || round.seconds < 0)) fail('native round seconds must be nonnegative or null');
    }
}

/** 关卡与教程进入编排前的共同入口；明确引用优先，当前场景在此归一为引用。 */
export function prepareGuideAct(act: Act): Act {
    validateParams(act);
    const id = act.block ?? primitivesOf(act)[0]!;
    guidePrimitive(id);
    const prepared = instantiateBlock({id, params: act});
    // 抵达、站定是行走引用已有的数据变体；再次归一时仍保留同一含义。
    if (id === 'move.walk' && (act.kind === 'arrive' || act.kind === 'stay')) prepared.kind = act.kind;
    prepared.primitive = id;
    prepared.seconds = actionSeconds(prepared, act.seconds);
    validateParams(prepared);
    return prepared;
}

/** 瞬时动作只延长可见反馈，不增加站定时间或推断游戏完成。 */
export function presentationSeconds(act: Act): number {
    return act.seconds || (primitivesOf(act)[0] === 'item.supply' ? 1.3 : 0.6);
}
