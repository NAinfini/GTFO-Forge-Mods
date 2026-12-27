// 攻略图的区域布局（Web/public/data/level-guides/layout/<关卡>.json，定稿成品）。
// 这里只记录三类信息：区域之间怎么连、进门要什么条件、每个区域里有什么。没有真实地形和坐标，
// 那部分要等游戏内逐关导出（G1 第二段）以后才有。页面读取时按这个 schema 校验，形状对不上就当作加载失败。
import {z} from 'zod';
import {levelGuideFormat, publicSource} from './guide-public.ts';
import {guideItemKinds, guideLayers, guideObjectiveKinds, guideWaveSpawnKinds} from './guide-source.ts';
import {layoutEventEffects} from './guide-effects.ts';

/** 门的类型：普通安全门、Apex 门、隔离门（Bulkhead）。取自区域的 SecurityGateToEnter。 */
const guideGateKinds = ['security', 'apex', 'bulkhead'] as const;

const item = z.strictObject({id: z.int(), name: z.string(), inventorySlot: z.strictObject({value: z.int().nonnegative(), name: z.string().min(1)}).optional()});

/** 配置中的开门途径，不代表当前状态或触发一定可达。event 引用完整原生操作身份。 */
export type LayoutGateRequirement = {kind: 'all' | 'any'; terms: LayoutGateRequirement[]} | {kind: 'lock' | 'scan' | 'bulkhead' | 'event'; ref: string};
const gateRequirement: z.ZodType<LayoutGateRequirement> = z.lazy(() =>
    z.discriminatedUnion('kind', [
        z.strictObject({kind: z.literal('all'), terms: z.array(gateRequirement)}),
        z.strictObject({kind: z.literal('any'), terms: z.array(gateRequirement).min(1)}),
        z.strictObject({kind: z.enum(['lock', 'scan', 'bulkhead', 'event']), ref: z.string().min(1)})
    ])
);
/** requiredCount 是 target 的原生总需求，不是这组候选投放必定贡献的数量。 */
const itemUse = z
    .strictObject({
        item: z.string().min(1),
        target: z.string().nullable(),
        receiver: z.string().nullable(),
        basis: z.enum(['native-target', 'placement-purpose', 'unknown']),
        requiredCount: z.int().positive().nullable(),
        sources: z.array(publicSource).min(1)
    })
    .superRefine((use, context) => {
        if (use.basis === 'unknown' && (use.target !== null || use.receiver !== null || use.requiredCount !== null))
            context.addIssue({code: 'custom', message: '未知用途不能携带确定目标、接收器或需求'});
        if (use.basis === 'placement-purpose' && (use.target === null || use.receiver !== null))
            context.addIssue({code: 'custom', message: '投放目的必须有目标，但不能冒充确定接收器'});
        if (use.basis === 'native-target' && use.target === null) context.addIssue({code: 'custom', message: '确定用途必须有原生目标'});
    });
export type LayoutItemUse = z.infer<typeof itemUse>;

/** 配置估算只数，不是单局生成结果；档位是明确标注依据的相对分配量，不能当作只数。 */
const enemyAmount = z.discriminatedUnion('kind', [
    z.strictObject({kind: z.literal('estimate'), min: z.int().nonnegative(), max: z.int().nonnegative(), basis: z.literal('population-cost')}),
    z.strictObject({kind: z.literal('tier'), tier: z.enum(['low', 'medium', 'high']), basis: z.literal('zone-budget'), reason: z.string()})
]);
const pointRamp = z.strictObject({start: z.number(), end: z.number()});
const enemyGroup = z.strictObject({group: z.string(), difficulty: z.string(), amount: enemyAmount, enemyIds: z.array(z.int()), types: z.array(z.string())});
const bloodDoorGroup = enemyGroup.extend({sources: z.array(publicSource).min(1)});

const layoutDoor = z.strictObject({
    /** 与攻略里的门地址同一套拼写：door/维度/层/区域 LocalIndex/security。 */
    address: z.string(),
    gate: z.enum(guideGateKinds),
    requirements: gateRequirement.optional(),
    /** null = HasActiveEnemyWave=false；启用但两组为 0 时仍保留对象（假血门），不推断画面/声音表现。
     *  front 是 EnemyGroupInfrontOfDoor，固定一组；behind 是 EnemyGroupInArea，重复 behindCount 组。
     *  amount 是每组估算只数，不是门后总数；behindCount 原样保留，即使 behind=null。
     *  敌人组直接引用 EnemyGroup 块，不按 Type 随机选择同类组。0 引用为 null，未知非零引用校验失败。 */
    bloodDoor: z
        .strictObject({
            front: bloodDoorGroup.nullable(),
            behind: bloodDoorGroup.nullable(),
            behindCount: z.int().nonnegative(),
            sources: z.array(publicSource).min(1)
        })
        .nullable(),
    lock: z.discriminatedUnion('kind', [
        z.strictObject({kind: z.literal('none')}),
        /** 钥匙卡的颜色和编号是开局时才定的，DataBlock 里没有，所以这里不记录。 */
        z.strictObject({kind: z.literal('keycard')}),
        /** zone 是门对侧节点所在区域（解析后的父区域）。cells 是插入数量，不是 PlacementCount。
         *  cellCandidates 引用本门原生投放请求中的电池组及其在门外的候选区，表示有来源证据的任务依赖。
         *  电池在游戏里通用，但其他门/任务的电池和未注明用途的投放不能仅凭可达性接到本门上。
         *  不保证其他门已开、电池未消耗或随机投放一定选中这些区。 */
        z.strictObject({
            kind: z.literal('generator'),
            cells: z.int(),
            zone: z.string(),
            cellCandidates: z.array(z.strictObject({item: z.string(), zones: z.array(z.string()).min(1)}))
        }),
        z.strictObject({kind: z.literal('locked')})
    ]),
    /** 开门要做的扫描。null 表示不用扫描。alarm 为 true 时，扫描会触发警报。
     *  alarmClass 是门上显示的名字，scanCount 是扫描段数。 */
    scan: z
        .strictObject({
            puzzle: z.int(),
            alarmClass: z.string(),
            scanCount: z.int(),
            alarm: z.boolean(),
            /** 原生没有独立的数字等级；当前一律 null，禁止从 PublicAlarmName 或扫描段数猜等级。 */
            level: z.int().nonnegative().nullable(),
            /** 保持 ChainedPuzzle 数组顺序，每项是一段。type 引用 ChainedPuzzleType；kind 是原生块名，
             *  prefab 是原生预制体引用。集群内部圈数、半径、人数和移动参数未包含在 DataBlock 中，不猜。 */
            components: z.array(z.strictObject({type: z.int(), kind: z.string(), prefab: z.string()})),
            /** null 表示本扫描没有可解析的直接波次；事件另外启动的波次不冒充本扫描的波次。 */
            waves: z
                .strictObject({
                    settings: z.int(),
                    population: z.int(),
                    settingsName: z.string(),
                    populationName: z.string(),
                    enemyIds: z.array(z.int()),
                    /** 与区域 types 相同：逐个 enemyIds 查站内中文名后去重排序；任意译名缺失时整组填空数组。 */
                    types: z.array(z.string()),
                    /** 等待值是秒。wavePause 是配置范围；存活敌人费用达到 pauseAtCost.max 时计时暂停，实际间隔可更长。pauseAtCost 是费用点数。 */
                    pauseBeforeStart: z.number(),
                    pauseBetweenGroups: z.number(),
                    wavePause: z.strictObject({min: z.number(), max: z.number()}),
                    pauseAtCost: z.strictObject({min: z.number(), max: z.number()}),
                    /** 点数不是只数；total=null 表示无总预算上限。 */
                    points: z.strictObject({
                        total: z.number().positive().nullable(),
                        perWave: pointRamp,
                        perGroup: pointRamp,
                        minPerGroup: z.number(),
                        rampSeconds: z.number()
                    }),
                    /** 出生规则取最终生效值；扫描调用端的原生默认是按最近存活玩家选点。 */
                    spawn: z.strictObject({kind: z.enum(guideWaveSpawnKinds), basis: z.enum(['settings', 'caller'])}),
                    /** 每波/每组重新选择来敌方向的原生概率阈值；保留 DataBlock 原值，不夹到 0–1。 */
                    directionChange: z.strictObject({perWave: z.number().nonnegative(), perGroup: z.number().nonnegative()}),
                    /** 无总预算上限且扫描完成不停刷；仍可由终端或关卡事件停止。 */
                    infinite: z.boolean(),
                    stopOnScanComplete: z.boolean(),
                    /** 直接关警报终端所在区域；null 只表示没有这个字段配置，不表示不存在其他事件关闭途径。 */
                    terminalZone: z.string().nullable()
                })
                .nullable(),
            sources: z.array(publicSource)
        })
        .nullable()
});
export type LayoutDoor = z.infer<typeof layoutDoor>;

const layoutZone = z.strictObject({
    /** 与攻略里的区域地址同一套拼写：zone/维度/层/区域 LocalIndex/zone。 */
    address: z.string(),
    /** 区域编号：AliasOverride≥0 取它，否则 ZoneAliasStart+LocalIndex。静态维度不经过 LG_Layer.CreateZone（0x134BC70 写别名），
     *  LG_Zone.Create 0x165DD4F 回落到默认别名 0；游戏界面是否显示这个编号未实机核对，页面应按维度标注而不是写“ZONE 0”。 */
    zone: z.int(),
    layer: z.enum(guideLayers),
    dimension: z.int(),
    alias: z.string().nullable(),
    /** 从哪个区域长出来的，取自 BuildFromLocalIndex；次层、第三层的第 0 区取自 BuildSecondaryFrom / BuildThirdFrom，
     *  指向另一层的区域。null 只用于维度起点（主层电梯区、其他维度的第 0 区），它们靠电梯或跃迁到达。 */
    parent: z.string().nullable(),
    /** 原生生成的扩展来源；有独立门连接证据时与 parent 分开。 */
    buildFrom: z.string().nullable().optional(),
    /** 进入这个区域的门，建在 parent 一侧。parent 为 null 的起点区域没有门，填 null。 */
    door: layoutDoor.nullable(),
    /** 区域大小，取自 CoverageMinMax（静态维度取原生固定的覆盖率 20–100），只用来把区域画大或画小，不代表真实面积。 */
    size: z.strictObject({min: z.number(), max: z.number()}),
    /** 按关卡数据的扩展方向推出来的示意位置：方向可信，具体距离和形状要等游戏内导出后才准。
     *  x/y 是矩形中心，w/h 是宽高，单位为格；x 向右，y 向前（屏幕上方）。 */
    placement: z.strictObject({
        x: z.number(),
        y: z.number(),
        w: z.int().positive(),
        h: z.int().positive(),
        from: z.enum(['forward', 'backward', 'right', 'left', 'random']),
        expand: z.enum(['forward', 'backward', 'right', 'left', 'collapsed', 'expansional', 'random']),
        attach: z.enum(['start', 'center', 'furthest', 'between', 'random', 'index'])
    }),
    /** 初始 LightSettings 可读且类别表非空，General / Special / Independent 均无 On && Chance>0 && IntensityMul>0 的类别时为 true。
     *  区域 LightSettings=0 时沿用 Expedition.LightSettings；不包含应急灯、门灯、标识灯及后续事件，不等同于全区断电。 */
    dark: z.boolean(),
    /** 开局雾的区域覆盖：当前全部 null。FogSettings 的密度/高度渐变不能直接转成占区比例，
     *  AltitudeData 只限制随机生成的高度档位；缺实际房间/平台的可行走高度范围，禁止猜 none/partial/full。
     *  需游戏内导出初始雾状态与区域几何后才能分类；partial 表示部分覆盖，不保证恰好一半。 */
    fog: z.enum(['none', 'partial', 'full']).nullable(),
    /** 该维度存在原生改雾配置：SetFogSetting / StartRepeatingFog（含区域、终端、任务和维度事件），
     *  或任务落地/完成转雾、中央发电机雾步骤。条件、触发时机不静态求值，true 不保证每局触发；
     *  false 仅表示已导出 DataBlock 未发现这些配置，不包括玩家除雾器、敌人技能或未导出的场景脚本。 */
    fogChanges: z.boolean(),
    terminals: z.int(),
    /** 睡眠敌人与游荡敌人：amount 为配置估算只数范围或分配量档位，不输出原始 DistributionValue。
     *  enemyIds 与扫描波次共用 Enemy.persistentID；types 沿用站内中文名，未知译名不编造。
     *  估算含随机敌群、1–1.2 倍群预算与角色逐组取整，不包含实际房间可用站位及动态再生。 */
    enemies: z.array(enemyGroup),
    /** null 是建议尚未核定；这项建议与路线打法独立。 */
    sneakRecommended: z.boolean().nullable().optional(),
    sneakReasons: z
        .array(z.enum(['no-fight-task', 'pickup-only', 'many-large-enemies', 'ammo-cost', 'source-advice', 'owner-default', 'scout-first']))
        .optional(),
    sneakEvidence: z.array(publicSource).optional(),
    respawn: z
        .strictObject({
            enabled: z.boolean(),
            requireOtherZone: z.boolean(),
            roomDistance: z.int().nonnegative(),
            intervalSeconds: z.number().nonnegative(),
            countMultiplier: z.number().nonnegative(),
            /** null 表示原版导出没有提供排除表，不能当作空表。 */
            excludeEnemyIds: z.array(z.int().nonnegative()).nullable(),
            sources: z.array(publicSource).min(1)
        })
        .nullable()
        .optional(),
    /** 区域资源预算折合的使用次数：round(各资源 Multi × ExpeditionBalance 对应 PerZone × 100 / 20)。
     *  满池 100 点，每次 20 点；按总预算四舍五入，不表示已导出的单局分包结果。 */
    resources: z.strictObject({health: z.int(), ammo: z.int(), tool: z.int(), disinfection: z.int()}),
    sources: z.array(publicSource)
});
export type LayoutZone = z.infer<typeof layoutZone>;

/** 一组投放或目标地点：count 个物品或目标，zones 是候选区域（多个区域时是其中之一或分散在其中），不写位置。
 *  电梯货箱的物品标在主线起点；ZonePlacementWeights 全零仍有基础权重，不表示取消投放。
 *  maxPerZone 是单个区域最多几个（收集目标限制，或投放组推导的上限）。target 是物品的用处：钥匙卡指向要开的门；
 *  通用电池保留 power-cell-pool 作为稳定组身份；任务物品和目标电池指向 objective/<层>。
 *  发电机门通过 lock.cellCandidates 引用本门原生请求的物品组，不复制数量、不推测未注明的用途。 */
const layoutItem = z.strictObject({
    /** 可选的稳定物品组身份；来源字段更正时保留已编写攻略的引用，不用于定位。 */
    key: z.string().min(1).optional(),
    kind: z.enum(guideItemKinds),
    objectiveKind: z.enum(guideObjectiveKinds).optional(),
    item: item.optional(),
    count: z.int().positive(),
    maxPerZone: z.int().positive().optional(),
    /** 一个中央发电机簇内的发电机数；count 仍表示原生请求的簇数。展示节点是区域内示意，不是原生实例 ID 或坐标。 */
    generatorsPerCluster: z.int().positive().optional(),
    /** 任务链阶段（1 起）；只在这一层的任务链长度大于 1 时写，编号与 effects.objectiveStage 一致。 */
    stage: z.int().positive().optional(),
    zones: z.array(z.string()).min(1),
    target: z.string(),
    sources: z.array(publicSource)
});
export type LayoutItem = z.infer<typeof layoutItem>;

/** 原版只给出候选 Zone，未导出箱体坐标。控制器也是所在 Zone，不是精确机位。 */
const bulkheadSource = z.array(publicSource).min(1);
const layoutBulkheads = z.strictObject({
    keys: z.array(z.strictObject({zones: z.array(z.string()), controller: z.int().nonnegative().nullable(), sources: bulkheadSource})),
    controllers: z.array(z.strictObject({zone: z.string().nullable(), gates: z.array(z.string()), sources: bulkheadSource})),
    /** 生成器核对用；无法确定的候选位置或连接不出现在图上。 */
    gaps: z.array(z.string())
});

/** 稳定的物品组键：不包含数量、候选区域或输出顺序；同一目标的多件搬运物按原生任务槽区分。 */
export function layoutItemKey(item: LayoutItem): string {
    if (item.key) return item.key;
    if (item.target === 'power-cell-pool') {
        const origin = item.sources.find(source => source.kind === 'datablock' && source.block === 'LevelLayout');
        if (origin?.kind !== 'datablock') throw Error('通用电池缺 LevelLayout 投放来源');
        return item.kind + ':' + item.target + ':' + origin.id + ':' + origin.field;
    }
    const slot = item.sources.find(
        source =>
            source.kind === 'datablock' &&
            ((source.block === 'WardenObjective' && /^Retrieve_Items\[\d+\]$/.test(source.field)) ||
                (source.block === 'Rundown' && /\.ZonePlacementDatas\[\d+\]$/.test(source.field)))
    );
    return item.kind + ':' + item.target + (item.objectiveKind ? ':' + item.objectiveKind : '') + (slot?.kind === 'datablock' ? ':' + slot.field : '');
}

/** 物品所属阶段的任务需求；没有任务链的层 stage 缺省，按目标匹配。 */
export function layoutNeedOf(layout: PublicLevelLayout, item: Pick<LayoutItem, 'target' | 'stage'>) {
    return layout.objectiveNeeds?.find(need => need.target === item.target && need.stage === item.stage);
}

/** 缺少投影字段表示尚未提供事实，不把旧文件解释为“没有用途/无条件”。 */
export function layoutItemUses(layout: PublicLevelLayout, itemKey?: string): readonly LayoutItemUse[] {
    return (layout.itemUses ?? []).filter(use => itemKey === undefined || use.item === itemKey);
}

/** 同一原生门请求的电池投放目的；不证明具体电池的运行时消费绑定。 */
export function isLayoutDoorCell(item: LayoutItem, zone: LayoutZone): boolean {
    return (
        item.kind === 'power-cell' &&
        item.target === 'power-cell-pool' &&
        zone.door?.lock.kind === 'generator' &&
        item.sources.some(
            origin =>
                origin.kind === 'datablock' &&
                origin.block === 'LevelLayout' &&
                /^Zones\[\d+\]\.ProgressionPuzzleToEnter$/.test(origin.field) &&
                zone.sources.some(
                    source =>
                        source.kind === 'datablock' &&
                        source.block === origin.block &&
                        source.id === origin.id &&
                        origin.field === source.field + '.ProgressionPuzzleToEnter'
                ) &&
                item.zones.every(address => address.split('/').slice(1, 3).join('/') === zone.address.split('/').slice(1, 3).join('/'))
        )
    );
}

/** 触发跃迁的事件挂在哪里：传送门、终端指令、世界事件扫描完成、世界事件触发、任务开始、任务完成（去撤离）、首领死亡。 */
const guideWarpTriggers = ['portal', 'terminal-command', 'scan-done', 'world-event', 'objective-activate', 'objective-win', 'boss-death'] as const;

/** 把全队送到另一个维度的事件。warp 是 DimensionWarpTeam；flash 是 DimensionFlashTeam（短暂闪到该维度），不推断停留时长。
 *  传送门也是 warp：LG_DimensionPortal.Setup（0x1441E7C）用预制体里的目标维度造一条 DimensionWarpTeam，扫描完成后执行。 */
const layoutWarp = z.strictObject({
    kind: z.enum(['warp', 'flash']),
    on: z.enum(guideWarpTriggers),
    /** 事件挂在哪个区域的配置下（终端、扫描、世界事件、传送门所在区域，静态维度的终端与首领死亡算该维度唯一区域）。
     *  null = 任务级事件列表，没有区域归属。 */
    from: z.string().nullable(),
    /** 目标维度，0 是现实。 */
    dimension: z.int().nonnegative(),
    /** 落点区域：只有目标是静态维度（单个区域）时确定；现实或多区域维度的落点由 GetValidDimensionWarpPoint 运行时选，填 null。 */
    zone: z.string().nullable(),
    /** 事件 Delay 秒；传送门为预制体的 m_teleportDelay。 */
    delay: z.number().nonnegative(),
    /** 带 WorldEventCondition（ConditionIndex≥0），条件不成立时不执行。 */
    conditional: z.boolean(),
    sources: z.array(publicSource).min(1)
});
export type LayoutWarp = z.infer<typeof layoutWarp>;

/** 终端配置里的直接开门指令与密码来源；不把普通钥匙卡当作密码，不推测级联事件。
 *  所有位置只精确到配置终端槽或候选区域，没有房间坐标、游戏内随机别名或密码内容。 */
const layoutTerminal = z.strictObject({
    /** specific 是场景筛选配置的身份，不冒充运行期终端序号；只能标来源区域。 */
    address: z.string(),
    zone: z.string(),
    sourceKind: z.enum(['placement', 'specific']),
    slot: z.int().nonnegative(),
    sources: z.array(publicSource).min(1),
    controls: z.array(
        z.strictObject({
            command: z.string(),
            operation: z.enum(['open', 'unlock']),
            target: z.string().nullable(),
            delay: z.number().nonnegative(),
            trigger: z.string(),
            /** 原生默认 ConditionIndex=-1 表示无条件；0 是有效条件槽，不能按 falsy 当作默认值。 */
            condition: z.strictObject({index: z.int().nonnegative(), value: z.boolean()}).nullable(),
            sources: z.array(publicSource).min(1)
        })
    ),
    password: z
        .strictObject({
            generated: z.boolean(),
            partCount: z.int().nonnegative(),
            /** 原生候选表的各组原样保留；组数与 PasswordPartCount 不同时不补造其余组或复用候选。 */
            sourceGroups: z.array(
                z.strictObject({
                    candidates: z.array(z.strictObject({zone: z.string().nullable(), terminal: z.string().nullable()})),
                    sources: z.array(publicSource).min(1)
                })
            ),
            sources: z.array(publicSource).min(1)
        })
        .nullable()
});
export type LayoutTerminal = z.infer<typeof layoutTerminal>;

export const publicLevelLayout = z.strictObject({
    format: z.literal(levelGuideFormat),
    gameRevision: z.int(),
    level: z.string(),
    /** 电梯落点所在的区域地址。 */
    start: z.string(),
    /** 主线撤离区。自定义出口优先于电梯，不以 WinCondition=0 排除出口。
     *  null 表示原生数据不足以判定；elevator 表示回到 start。 */
    extraction: z
        .strictObject({kind: z.enum(['elevator', 'exit-geo', 'world-scan']), zone: z.string(), sources: z.array(publicSource)})
        .nullable()
        .optional(),
    /** 原生目标的轮次。反应堆代码区与五种计时均直接取 ReactorWaves。 */
    objectiveRounds: z
        .array(
            z.strictObject({
                target: z.string(),
                type: z.string(),
                rounds: z
                    .array(
                        z.strictObject({
                            round: z.int().positive(),
                            warmup: z.number().nonnegative().nullable(),
                            wave: z.number().nonnegative().nullable(),
                            verify: z.number().nonnegative().nullable(),
                            retryWarmup: z.number().nonnegative().nullable(),
                            retryVerify: z.number().nonnegative().nullable(),
                            confirmation: z.number().nonnegative().nullable(),
                            /** 连接终端的投放候选，不冒充本局随机选出的逐轮终端；取码区无原生确定值时保持空。 */
                            guardZones: z.array(z.string()),
                            codeZones: z.array(z.string()),
                            zoneSelection: z.enum(['fixed', 'runtime']),
                            waves: z.array(
                                z.strictObject({
                                    on: z.enum(['start', 'done', 'fail']),
                                    delay: z.number(),
                                    settings: z.int().nonnegative(),
                                    population: z.int().nonnegative(),
                                    sources: z.array(publicSource).min(1)
                                })
                            ),
                            codeZone: z.string().nullable(),
                            sources: z.array(publicSource).min(1)
                        })
                    )
                    .min(1)
            })
        )
        .optional(),
    /** zones 含现实与其他维度（zone.dimension 区分，每个维度一张独立的图）；扑击者竞技场维度不列出。 */
    zones: z.array(layoutZone),
    items: z.array(layoutItem),
    itemUses: z.array(itemUse).optional(),
    objectiveNeeds: z
        .array(
            z.strictObject({
                target: z.string(),
                objective: z.int().positive(),
                stage: z.int().positive().optional(),
                type: z.string().min(1),
                /** Empty 任务没有原生目标名时取原版任务标题（中英文）。 */
                title: z.strictObject({zh: z.string().min(1), en: z.string().min(1)}).optional(),
                requiredCount: z.int().nonnegative().nullable(),
                spawnCount: z.int().nonnegative().nullable(),
                maxPerZone: z.int().positive().nullable(),
                /** N1 对构建34873核对了登记/完成链；不能由配置请求数推导实际簇数或总电池需求。 */
                clusterCompletion: z.literal('all-registered-layer-chain-items').nullable().optional(),
                /** 生存任务：层开始后 timeToActivate 秒激活（EventsOnActivate），再过 timeToSurvive 秒完成（EventsOnGotoWin）。 */
                survival: z
                    .strictObject({timeToActivate: z.number().nonnegative(), timeToSurvive: z.number().nonnegative(), sources: z.array(publicSource).min(1)})
                    .optional(),
                itemKeys: z.array(z.string()),
                hsu: z
                    .strictObject({
                        itemFromStart: item.nullable(),
                        itemAfterActivation: item.nullable(),
                        bringItemInElevator: z.boolean(),
                        markItemInElevatorAsObjective: z.boolean(),
                        completeAfterInsertion: z.boolean(),
                        requireItemInExitScan: z.boolean(),
                        stopEnemyWavesOnActivation: z.boolean(),
                        sources: z.array(publicSource).min(1)
                    })
                    .nullable(),
                sources: z.array(publicSource).min(1)
            })
        )
        .optional(),
    defenseMarkers: z
        .array(
            z.strictObject({
                route: z.string().min(1),
                step: z.int().positive().nullable(),
                kind: z.enum(['foam', 'sentry', 'mine']),
                door: z.string(),
                side: z.string().nullable(),
                distance: z.int().nonnegative().nullable(),
                note: z.strictObject({zh: z.string(), en: z.string()}),
                sources: z.array(publicSource).min(1)
            })
        )
        .optional(),
    bulkheads: layoutBulkheads,
    /** 缺字段表示这份资料未提供终端依赖，不能把它解释为“没有终端条件”。 */
    terminals: z.array(layoutTerminal).optional(),
    /** 直接配置的终端与任务效果；缺字段表示尚未提供这类资料，不表示没有效果。
     *  source 保留真正的终端槽、区域或任务层，不把任务事件归给同区任意终端或单台发电机。 */
    effects: layoutEventEffects.optional(),
    /** 维度之间的跃迁，包括回到现实。 */
    warps: z.array(layoutWarp)
});
export type PublicLevelLayout = z.infer<typeof publicLevelLayout>;

/** 2D 攻略图的最小区间距，容得下门体、锁和警报标记；不改变任何游戏内位置。 */
const GUIDE_ZONE_GAP = 128;
export const GUIDE_DOOR_CLEARANCE = 28;
type GuideBox = {zone: LayoutZone; x: number; y: number; width: number; height: number};
const boxCenter = (box: GuideBox, axis: 'x' | 'y') => box[axis] + box[axis === 'x' ? 'width' : 'height'] / 2;

/** 相邻区域沿原始中心分离最明确的一轴连接；实际地形优先，缺地形时中心来自 DataBlock 示意。 */
export function guideBoxAxis(a: GuideBox, b: GuideBox): 'x' | 'y' {
    const dx = Math.abs(boxCenter(a, 'x') - boxCenter(b, 'x')) / ((a.width + b.width) / 2 + GUIDE_ZONE_GAP);
    const dy = Math.abs(boxCenter(a, 'y') - boxCenter(b, 'y')) / ((a.height + b.height) / 2 + GUIDE_ZONE_GAP);
    if (!dx && !dy) return ['left', 'right'].includes(b.zone.placement.from) ? 'x' : 'y';
    return dx >= dy ? 'x' : 'y';
}

/** 接点是门在两侧矩形边上的比例位置；只用于攻略排版，不改变原生坐标。 */
export type GuideBoxConnection = {child: string; parent: string; side: 'left' | 'right' | 'top' | 'bottom'; entry: number; exit: number};

/** 沿门轴拉开区域；垂直于门轴的位移由整组区域共享，保持两侧门口共线。
 *  区域对的分隔约束构成无环图，先满足门的方向，再排开非相邻区域。 */
export function separateGuideBoxes<T extends GuideBox>(input: readonly T[], connections: readonly GuideBoxConnection[] = []): T[] {
    const result = new Map<string, T>();
    let dimensionTop = 0;
    for (const dimension of [...new Set(input.map(box => box.zone.dimension))].sort((a, b) => a - b)) {
        const members = input
            .filter(box => box.zone.dimension === dimension)
            .map(box => ({...box}))
            .sort((a, b) => a.zone.address.localeCompare(b.zone.address, 'en', {numeric: true}));
        const boxes = new Map(members.map(box => [box.zone.address, box]));
        const links = connections.filter(link => boxes.has(link.parent) && boxes.has(link.child));
        const horizontal = (link: GuideBoxConnection) => link.side === 'left' || link.side === 'right';
        const aligned = new Set<string>();
        const align = (address: string) => {
            if (aligned.has(address)) return;
            aligned.add(address);
            for (const link of links.filter(link => link.parent === address)) {
                const parent = boxes.get(link.parent)!,
                    child = boxes.get(link.child)!,
                    cross = horizontal(link) ? 'y' : 'x',
                    size = horizontal(link) ? 'height' : 'width';
                child[cross] = parent[cross] + parent[size] * link.exit - child[size] * link.entry;
                align(link.child);
            }
        };
        for (const box of members.filter(box => !links.some(link => link.child === box.zone.address))) align(box.zone.address);
        const systems = (['x', 'y'] as const).map(axis => {
            const groups = new Map(members.map(box => [box.zone.address, box.zone.address]));
            for (const link of links.filter(link => horizontal(link) !== (axis === 'x'))) {
                const a = groups.get(link.parent)!,
                    b = groups.get(link.child)!;
                for (const [address, group] of groups) if (group === b) groups.set(address, a);
            }
            return {axis, groups, edges: [] as {a: string; b: string; gap: number}[]};
        });
        const add = (system: (typeof systems)[number], before: T, after: T) => {
            const a = system.groups.get(before.zone.address)!,
                b = system.groups.get(after.zone.address)!;
            if (a === b) return false;
            const pending = [b],
                seen = new Set<string>();
            while (pending.length) {
                const at = pending.pop()!;
                if (at === a) return false;
                if (seen.has(at)) continue;
                seen.add(at);
                pending.push(...system.edges.filter(edge => edge.a === at).map(edge => edge.b));
            }
            const {axis} = system,
                size = axis === 'x' ? 'width' : 'height';
            system.edges.push({a, b, gap: before[axis] + before[size] + GUIDE_ZONE_GAP - after[axis]});
            return true;
        };
        for (const link of links) {
            const parent = boxes.get(link.parent)!,
                child = boxes.get(link.child)!,
                forward = link.side === 'left' || link.side === 'top';
            if (!add(systems[horizontal(link) ? 0 : 1]!, forward ? parent : child, forward ? child : parent))
                throw Error('Guide door directions are inconsistent');
        }
        for (let a = 0; a < members.length; a++)
            for (let b = a + 1; b < members.length; b++) {
                const first = members[a]!,
                    second = members[b]!;
                if (
                    links.some(
                        link =>
                            (link.parent === first.zone.address && link.child === second.zone.address) ||
                            (link.parent === second.zone.address && link.child === first.zone.address)
                    )
                )
                    continue;
                const axis = guideBoxAxis(first, second),
                    preferred = systems[axis === 'x' ? 0 : 1]!;
                for (const system of [preferred, systems[axis === 'x' ? 1 : 0]!]) {
                    const [before, after] = boxCenter(first, system.axis) <= boxCenter(second, system.axis) ? [first, second] : [second, first];
                    if (add(system, before, after) || add(system, after, before)) break;
                }
            }
        const solve = () => {
            const positions = new Map(members.map(box => [box.zone.address, {x: box.x, y: box.y}]));
            for (const {axis, groups, edges} of systems) {
                const offsets = new Map([...groups.values()].map(group => [group, 0]));
                const degree = new Map([...offsets.keys()].map(group => [group, edges.filter(edge => edge.b === group).length]));
                const pending = [...degree].filter(([, count]) => !count).map(([group]) => group);
                while (pending.length) {
                    const group = pending.shift()!;
                    for (const edge of edges.filter(edge => edge.a === group)) {
                        offsets.set(edge.b, Math.max(offsets.get(edge.b)!, offsets.get(group)! + edge.gap));
                        degree.set(edge.b, degree.get(edge.b)! - 1);
                        if (!degree.get(edge.b)) pending.push(edge.b);
                    }
                }
                for (const box of members) positions.get(box.zone.address)![axis] += offsets.get(groups.get(box.zone.address)!)!;
            }
            return positions;
        };
        let positions = solve();
        const blocked = new Set<string>();
        // 先沿门轴及已有共线组排开阻挡物；只有相互牵制的分支才留给绘制层绕行。
        for (;;) {
            let changed = false;
            for (const link of links) {
                const parent = boxes.get(link.parent)!,
                    child = boxes.get(link.child)!,
                    axis = horizontal(link) ? 'x' : 'y',
                    cross = horizontal(link) ? 'y' : 'x';
                const size = horizontal(link) ? 'width' : 'height',
                    crossSize = horizontal(link) ? 'height' : 'width',
                    forward = link.side === 'left' || link.side === 'top';
                const p = positions.get(link.parent)!,
                    c = positions.get(link.child)!,
                    along = p[cross] + parent[crossSize] * link.exit;
                const from = p[axis] + (forward ? parent[size] : 0),
                    to = c[axis] + (forward ? 0 : child[size]);
                for (const obstacle of members) {
                    const key = link.child + '|' + obstacle.zone.address;
                    if (obstacle === parent || obstacle === child || blocked.has(key)) continue;
                    const at = positions.get(obstacle.zone.address)!,
                        margin = GUIDE_DOOR_CLEARANCE;
                    if (
                        along <= at[cross] - margin ||
                        along >= at[cross] + obstacle[crossSize] + margin ||
                        Math.max(from, to) <= at[axis] - margin ||
                        Math.min(from, to) >= at[axis] + obstacle[size] + margin
                    )
                        continue;
                    const crossSystem = systems[horizontal(link) ? 1 : 0]!,
                        axisSystem = systems[horizontal(link) ? 0 : 1]!;
                    const [before, after] = forward ? [parent, child] : [child, parent];
                    if (
                        add(crossSystem, parent, obstacle) ||
                        add(crossSystem, obstacle, parent) ||
                        add(axisSystem, obstacle, before) ||
                        add(axisSystem, after, obstacle)
                    ) {
                        positions = solve();
                        changed = true;
                        break;
                    }
                    blocked.add(key);
                }
                if (changed) break;
            }
            if (!changed) break;
        }
        const left = Math.min(...members.map(box => positions.get(box.zone.address)!.x));
        const top = Math.min(...members.map(box => positions.get(box.zone.address)!.y));
        for (const box of members) {
            const at = positions.get(box.zone.address)!;
            result.set(box.zone.address, {...box, x: 48 + at.x - left, y: dimensionTop + 64 + at.y - top});
        }
        dimensionTop = Math.max(...members.map(box => result.get(box.zone.address)!.y + box.height)) + 48 + 180;
    }
    return input.map(box => result.get(box.zone.address)!);
}
