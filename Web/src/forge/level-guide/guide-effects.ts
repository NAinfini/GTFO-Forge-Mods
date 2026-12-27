import {z} from 'zod';
import {publicSource} from './guide-public.ts';
import {guideWaveSpawnKinds} from './guide-source.ts';
import {errorMessage} from '../json.ts';

/** 操作地址由提取器绑定到原生字段；名称、数值及 sources 中的核对证据不参与身份。 */
export const nativeEffectIdentity = <T extends Pick<LayoutEventEffect, 'operation'>>(entry: T) =>
    `${entry.operation.block}/${entry.operation.id}/${entry.operation.field}`;

/** 每关内一个操作地址只能对应一个效果；禁止 Map/Set 静默吞掉重复投影。 */
export function indexNativeEffects(effects: readonly LayoutEventEffect[]): Map<string, LayoutEventEffect> {
    const result = new Map<string, LayoutEventEffect>();
    for (const entry of effects) {
        const identity = nativeEffectIdentity(entry),
            previous = result.get(identity);
        if (previous)
            throw Error(
                `原生操作身份重复 ${identity}：${previous.source} ${previous.on} ${previous.effect.kind} / ${entry.source} ${entry.on} ${entry.effect.kind}`
            );
        result.set(identity, entry);
    }
    return result;
}

/** 原生事件的直接效果，不求值条件、不追踪世界开关，也不把配置目标当作此刻状态。 */
const fogProfile = z.strictObject({enabled: z.boolean(), height: z.number(), density: z.number(), infection: z.number()});
const publicText = z.strictObject({zh: z.string(), en: z.string()});
/** 一次敌人波次；独立事件与扫描完成后立即触发的波次共用。 */
const waveEffect = z.strictObject({
    kind: z.literal('wave'),
    alarm: z.boolean(),
    spawnDelay: z.number().nonnegative(),
    settings: z.int().nonnegative(),
    population: z.int().nonnegative(),
    /** 两个预设均可解析才为 true；零引用不能冒充已解析波次。 */
    resolved: z.boolean(),
    endless: z.boolean().optional(),
    startDelay: z.number().nonnegative().optional(),
    enemies: z.array(z.strictObject({id: z.int(), name: publicText, count: z.int().nonnegative().nullable()})).optional(),
    /** 等待值是秒；pauseAtCost 是场上存活敌人的成本点阈值，达到 max 时暂停下一波倒计时。 */
    pauseBetweenGroups: z.number().nullable(),
    wavePause: z.strictObject({min: z.number(), max: z.number()}).nullable(),
    pauseAtCost: z.strictObject({min: z.number(), max: z.number()}).nullable(),
    /** 所有数值均为成本点预算，不是敌人只数；total=null 表示无总预算上限。 */
    points: z
        .strictObject({
            total: z.number().positive().nullable(),
            perWave: z.strictObject({start: z.number(), end: z.number()}),
            perGroup: z.strictObject({start: z.number(), end: z.number()}),
            minPerGroup: z.number(),
            rampSeconds: z.number()
        })
        .nullable(),
    /** 原生概率阈值保留 DataBlock 原值，不夹到 0–1。 */
    directionChange: z.strictObject({perWave: z.number().nonnegative(), perGroup: z.number().nonnegative()}).nullable(),
    spawn: z.strictObject({type: z.enum(guideWaveSpawnKinds).nullable(), distance: z.number().nullable(), fixed: z.boolean()}).optional()
});
const layoutEventEffect = z.strictObject({
    /** 唯一的原生操作字段地址，与下方可增补、重排的证据列表分开。 */
    operation: z.strictObject({block: z.string().min(1), id: z.int().nonnegative(), field: z.string().min(1)}),
    source: z.string(),
    on: z.enum([
        'terminal-command',
        'terminal-alarm-disabled',
        'elevator-land',
        'objective-activate',
        'objective-complete',
        'exit-scan-progress',
        'objective-exit-phase',
        'objective-before-exit',
        'objective-activation-scan',
        'objective-mid-scan',
        'objective-exit-scan',
        'hsu-activate',
        'reactor-wave',
        'terminal-sequence-start',
        'terminal-sequence-done',
        'terminal-sequence-fail',
        'generator-fog-step',
        'zone-enter',
        'door-approach',
        'door-unlock',
        'door-open',
        'door-scan-start',
        'door-scan-done',
        'portal-warp',
        'boss-death',
        'world-trigger',
        'world-scan-start',
        'world-scan-done',
        'generator-cell',
        'item-pickup',
        'uplink-start',
        'uplink-complete'
    ]),
    command: z.string().nullable(),
    /** 原生序列表中的位置；发电机雾表位置不是某一台发电机或插入电池的数量。 */
    step: z.int().positive().nullable(),
    objectiveStage: z.int().positive().nullable(),
    /** EventBreak 分段的原始次序；不推断哪次操作推进到哪段。 */
    sequenceGroup: z.int().positive().nullable(),
    /** 原生事件所在区域；触发对象筛选保留用于核对，界面不展示筛选字符串。 */
    sourceZones: z.array(z.string()).optional(),
    triggerFilter: z.string().nullable().optional(),
    /** 只有任务类型及原生分段能确定插入次数时填写。 */
    cell: z.int().positive().nullable().optional(),
    objectiveType: z.string().optional(),
    generatorCount: z.int().positive().optional(),
    objectiveCommand: z.string().optional(),
    activationOnSolve: z.boolean().optional(),
    /** 原生表允许负 Delay（例如 WardenObjective.EventsOnActivate）；保留带符号偏移，不改写成零。 */
    phase: z.enum(['None', 'OnStart', 'OnMid', 'OnEnd']).nullable(),
    delay: z.number().nullable(),
    /** -1 无条件；0 是有效条件槽。 */
    condition: z.strictObject({index: z.int().min(0).max(15), value: z.boolean()}).nullable(),
    target: z.strictObject({dimension: z.int().nonnegative().nullable(), zone: z.string().nullable(), objectFilter: z.string().nullable()}),
    effect: z.discriminatedUnion('kind', [
        z.strictObject({
            kind: z.literal('lights'),
            scope: z.enum(['all', 'zone']),
            mode: z.enum(['on', 'off', 'toggle']),
            duration: z.number().nonnegative(),
            count: z.int().nonnegative().nullable()
        }),
        z.strictObject({
            kind: z.literal('fog'),
            settings: z.int().nonnegative().optional(),
            profile: fogProfile.nullable(),
            transition: z.number().nonnegative(),
            /** 同一雾序列表上一项的配置高度；不等同于事件发生前的实时雾高。 */
            previousHeight: z.number().nullable(),
            repeat: z
                .strictObject({slot: z.int().nonnegative(), states: z.int(), stateDuration: z.number().nonnegative(), startDelay: z.number().nonnegative()})
                .nullable()
        }),
        waveEffect,
        z.strictObject({kind: z.literal('stop-waves')}),
        z.strictObject({
            kind: z.literal('scan'),
            alarm: z.boolean().nullable(),
            endless: z.boolean().optional(),
            startDelay: z.number().nonnegative().optional(),
            enemies: z.array(z.strictObject({id: z.int(), name: publicText, count: z.int().nonnegative().nullable()})).optional(),
            stopOnComplete: z.boolean().optional(),
            alarmClass: z.string().optional(),
            scanCount: z.int().nonnegative().optional(),
            stopZone: z.string().nullable().optional(),
            /** 扫描一完成任务即完成、同一任务立即拉起的无限警报波次（扫描与波次对玩家是同一件事）。 */
            completionWaves: z.array(waveEffect).min(1).optional()
        }),
        z.strictObject({kind: z.literal('stop-repeat'), slot: z.int().nonnegative()}),
        z.strictObject({kind: z.literal('door'), mode: z.enum(['open', 'unlock', 'lock'])}),
        z.strictObject({
            kind: z.literal('point-spawn'),
            enemy: z.strictObject({id: z.int(), name: publicText}),
            count: z.int().nonnegative().nullable(),
            perPoint: z.literal(1).optional()
        }),
        z.strictObject({
            kind: z.literal('blood-wave'),
            side: z.enum(['front', 'behind']),
            groups: z.int().nonnegative(),
            enemies: z.array(z.strictObject({id: z.int(), name: publicText, count: z.int().nonnegative().nullable()})),
            estimate: z.tuple([z.number(), z.number()]).nullable()
        }),
        z.strictObject({
            kind: z.literal('timer'),
            mode: z.enum(['add', 'reset', 'survival', 'activation', 'reactor']),
            seconds: z.number(),
            reactor: z
                .strictObject({
                    warmup: z.number(),
                    wave: z.number(),
                    warmupFail: z.number(),
                    verifyFail: z.number(),
                    verifyInOtherZone: z.boolean(),
                    codeZone: z.string().nullable()
                })
                .optional()
        }),
        z.strictObject({
            kind: z.literal('terminal'),
            command: z.string(),
            commandName: z.string().nullable().optional(),
            enabled: z.boolean(),
            rule: z.string()
        }),
        z.strictObject({
            kind: z.literal('objective'),
            mode: z.enum(['update', 'complete', 'progress', 'win-on-death', 'normal-death', 'win']),
            target: z.string().optional()
        }),
        z.strictObject({kind: z.literal('warp'), mode: z.enum(['warp', 'flash']), duration: z.number()}),
        z.strictObject({
            kind: z.literal('presentation'),
            mode: z.enum(['sound', 'dialogue', 'animation', 'marker', 'achievement', 'clear', 'message', 'noise', 'object-light']),
            enabled: z.boolean(),
            duration: z.number()
        })
    ]),
    /** 已并入同任务扫描效果 completionWaves 的波次；独立事件仍保留在布局里，界面不再重复显示。 */
    mergedIntoScan: z.boolean().optional(),
    sources: z.array(publicSource).min(1)
});
export type LayoutEventEffect = z.infer<typeof layoutEventEffect>;

/** 生成与公开读取共用同一碰撞检查。 */
export const layoutEventEffects = z.array(layoutEventEffect).superRefine((effects, context) => {
    try {
        indexNativeEffects(effects);
    } catch (error) {
        context.addIssue({code: 'custom', message: errorMessage(error)});
    }
});

/** 列表与地图共用原生效果分类；文案、区域名与语言不参与判断。 */
export function effectVisibility(entry: LayoutEventEffect): 'main' | 'other' | 'none' {
    const effect = entry.effect;
    switch (effect.kind) {
        case 'presentation':
            // 装置动画、任务位置提示等只改变表现，不影响游玩，收进折叠的「其他」。
            return ['sound', 'dialogue', 'message', 'marker', 'achievement', 'animation'].includes(effect.mode)
                ? 'other'
                : effect.mode === 'noise' && !effect.enabled
                  ? 'none'
                  : 'main';
        case 'objective':
            return effect.mode === 'update' ? 'other' : 'main';
        case 'scan':
            return effect.alarm === false && !effect.completionWaves ? 'other' : 'main';
        // 原生 GetBlock(0) 返回 null，UpdateFog 跳过零预设，不产生雾变化。
        case 'fog':
            return effect.settings === 0 && !effect.repeat ? 'none' : 'main';
        case 'point-spawn':
            return effect.count === 0 && !effect.perPoint ? 'none' : 'main';
        case 'blood-wave':
            return effect.groups === 0 ? 'none' : 'main';
        case 'timer':
            return effect.mode === 'add' && effect.seconds === 0 ? 'none' : 'main';
        case 'wave':
            return entry.mergedIntoScan ? 'none' : effect.resolved && effect.enemies?.length === 0 && !effect.alarm ? 'none' : 'main';
        default:
            return 'main';
    }
}
