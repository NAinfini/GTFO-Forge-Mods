// 攻略的公开数据（Web/public/data/level-guides/，定稿成品，只存 .br）。
// 页面读取时按这里的 schema 校验，形状不对就当加载失败，不猜。
import {z} from 'zod';
import {guideBookmark} from './guide-terrain.ts';
import {guideActionSequence, guideOverviewContent, guideStepAction, guideText} from './guide-source.ts';
import {
    guideBranchOption,
    guideBranchTag,
    validateGuideBranches,
    guideDifficulties,
    guideEnemyGroups,
    guideEntryStatuses,
    guideLayers,
    guideModules,
    guideReference,
    guideReferenceTypes,
    guideRenderViews,
    guideTacticKinds,
    guideStrategyKinds,
    guideTools,
    guideZoneDecision
} from './guide-source.ts';

export const levelGuideFormat = 'gtfo-forge-level-guides';
export const levelGuideDataRoot = '/data/level-guides';

const text = guideText;
export type PublicText = z.infer<typeof text>;

/** 公开的来源。站长确认与实测的备注只给维护者看，不公开。 */
export const publicSource = z.discriminatedUnion('kind', [
    z.strictObject({kind: z.literal('datablock'), block: z.string(), id: z.int(), field: z.string()}),
    z.strictObject({
        kind: z.literal('reference'),
        type: z.enum(guideReferenceTypes),
        title: z.string(),
        author: z.string(),
        url: z.string(),
        language: z.string(),
        at: z.string().optional(),
        publishedAt: z.string().nullable().optional(),
        updatedAt: z.string().nullable().optional(),
        contentAccess: z.string().optional(),
        run: guideReference.shape.run
    }),
    z.strictObject({kind: z.literal('owner'), date: z.string()}),
    z.strictObject({kind: z.literal('game-test'), build: z.int(), date: z.string()})
]);

/** 图片：src 为 null 表示还没有这张图，页面显示待补。callouts 是图上编号框的说明，按编号列在图下方。 */
const publicShot = z.strictObject({
    id: z.string(),
    kind: z.enum(['game', 'render']),
    caption: text,
    src: z.string().nullable(),
    callouts: z.array(z.strictObject({n: z.int(), zh: z.string(), en: z.string()})),
    model: z.string().optional(),
    view: z.enum(guideRenderViews).optional()
});
export type PublicShot = z.infer<typeof publicShot>;

/** 指向机制条目的链接，带页面要显示的标题、难度与状态。 */
const publicEntryLink = z.strictObject({
    id: z.string(),
    module: z.enum(guideModules),
    title: text,
    difficulty: z.enum(guideDifficulties),
    status: z.enum(guideEntryStatuses),
    evidenceStatus: z.enum(['source-only', 'native', 'game'])
});
export type PublicEntryLink = z.infer<typeof publicEntryLink>;

const publicEntry = z
    .strictObject({
        id: z.string(),
        module: z.enum(guideModules),
        difficulty: z.enum(guideDifficulties),
        status: z.enum(guideEntryStatuses),
        evidenceStatus: z.enum(['source-only', 'native', 'game']),
        enemyGroup: z.enum(guideEnemyGroups).optional(),
        verifiedBuild: z.int().nullable(),
        obsoleteSince: z.int().optional(),
        mechanics: z.array(publicEntryLink),
        title: text,
        body: z.array(text),
        sources: z.array(publicSource),
        fields: z.array(z.strictObject({block: z.string(), path: z.string()})),
        shots: z.array(publicShot)
    })
    .refine(entry => (entry.module === 'enemies' ? entry.enemyGroup !== undefined : entry.enemyGroup === undefined), {
        path: ['enemyGroup'],
        error: '敌人图鉴必须有分组，其他模块不使用敌人分组'
    });
export type PublicEntry = z.infer<typeof publicEntry>;

/** 一个关卡对象：区域、进区域的门或终端；zone 是游戏里显示的区域编号（ZONE 50）。 */
const publicObject = z.discriminatedUnion('kind', [
    /** staticDimension：静态维度的唯一区域（及其终端），按维度称呼，不叫「ZONE 0」。 */
    z.strictObject({kind: z.literal('zone'), address: z.string(), zone: z.int(), staticDimension: z.int().optional()}),
    z.strictObject({kind: z.literal('door'), address: z.string(), zone: z.int()}),
    z.strictObject({kind: z.literal('terminal'), address: z.string(), zone: z.int(), index: z.int(), staticDimension: z.int().optional()}),
    z.strictObject({kind: z.literal('objective'), address: z.string(), layer: z.enum(guideLayers)}),
    /** 检查点查到的区域（door=false）或进那个区域的门（door=true）；address 是 `checkpoint/<id>` 或 `checkpoint/<id>/door`。
     *  只出现在流程步骤、路点、战术标注和分队里，答案由玩家在页面上选定，候选见步骤的 checkpoints。 */
    z.strictObject({kind: z.literal('checkpoint'), address: z.string(), checkpoint: z.string(), door: z.boolean()})
]);
export type PublicObject = z.infer<typeof publicObject>;

/** 终端指令：text 是完整的一行，尖括号部分换成本局实际值；页面复制时只复制到第一个尖括号之前。purpose 说明看哪一行、读到什么。 */
const publicCommand = z.strictObject({text: z.string(), purpose: text});
export type PublicCommand = z.infer<typeof publicCommand>;
/** 一组玩家（1–4，与四人配装编号一致）这一步去哪个区域；只有一组时是全队同行且没有 task。
 *  to 是区域，或检查点查到的区域（kind 'checkpoint'，door=false）。 */
const publicPartyGroup = z.strictObject({
    players: z.array(z.int().min(1).max(4)),
    to: publicObject,
    task: text.optional(),
    role: z.enum(['carry', 'guard', 'code']).optional()
});
/** 位置检查点：本局随机的东西在流程里查一次，之后的步骤只写一遍，用玩家选定的答案当参数。
 *  - subject：item = 布局物品组键（layout items 的 layoutItemKey）；item-by = 物品组随更早检查点 by 的答案而换，
 *    items 是「by 的候选区域地址 → 物品组键」；password = 上锁终端，候选是写着密码的终端所在区域；
 *    bulkhead-key = 隔离门钥匙，key 是布局 bulkheads.keys 的序号。
 *  - candidates：候选区域与进该区域的门（门可为 null：维度起点没有门），顺序即候选顺序。
 *  - steps：依赖这个答案的流程步骤序号（从 0 起，含本步）：zones、party.to 引用 checkpoint/<id>，或正文里有 {<id>}。
 *  - 正文、路点 how、分队 task 里的 `{<id>}` 由页面换成选定的区域（ZONE 20），未选时换成全部候选（ZONE 20 / 21）。 */
const publicCheckpoint = z.strictObject({
    id: z.string(),
    subject: z.discriminatedUnion('kind', [
        z.strictObject({kind: z.literal('item'), item: z.string()}),
        z.strictObject({kind: z.literal('item-by'), by: z.string(), items: z.record(z.string(), z.string())}),
        z.strictObject({kind: z.literal('password'), terminal: publicObject}),
        z.strictObject({kind: z.literal('bulkhead-key'), key: z.int().nonnegative()}),
        z.strictObject({kind: z.literal('terminal'), objective: z.enum(guideLayers)})
    ]),
    name: z.string(),
    candidates: z.array(z.strictObject({zone: publicObject, door: publicObject.nullable()})),
    commands: z.array(publicCommand),
    read: text,
    steps: z.array(z.int().nonnegative())
});
export type PublicCheckpoint = z.infer<typeof publicCheckpoint>;

const publicTactic = z.strictObject({
    kind: z.enum(guideTacticKinds),
    at: publicObject,
    note: text,
    side: publicObject.optional(),
    distance: z.int().nonnegative().optional(),
    sources: z.array(publicSource).default([])
});
const publicZoneTactic = z.strictObject({
    zone: publicObject,
    review: z.enum(['reviewed', 'pending']),
    decision: guideZoneDecision,
    approach: z.array(z.enum(['clear', 'sneak'])),
    kills: z.array(
        z.strictObject({
            enemyIds: z.array(z.int().positive()),
            scope: z.enum(['zone', 'path', 'first-room']),
            required: z.boolean(),
            roomGeometry: z.literal('unverified').optional(),
            condition: z
                .strictObject({action: z.enum(['alarm', 'scan', 'wake', 'enter-zone', 'noise']), at: publicObject, text, sources: z.array(publicSource)})
                .optional()
        })
    ),
    spared: z.array(z.int().positive()),
    note: text,
    evidence: z.array(publicSource)
});
const publicPlan = z.strictObject({
    strategy: z.string(),
    route: z.array(
        z.strictObject({
            at: publicObject,
            how: text.optional(),
            commands: z.array(publicCommand),
            sequence: guideActionSequence.optional(),
            actions: z.array(guideStepAction)
        })
    ),
    tactics: z.array(publicTactic),
    zoneTactics: z.array(publicZoneTactic).default([]),
    sources: z.array(publicSource)
});
/** 四人配装的一组：players 是 P1–P4（与分队、攻略图队员标记同号）各自的工具；tool 是 PlayerOfflineGear 名，
 *  thumbnail 是模型库给这件原版工具发布的缩略图（没有时为 null）。全队同行时只有一组且没有 role；
 *  分组时每组的 role 写这一组去哪、做什么，分组与流程里分头行动的分队一致。 */
const publicTeamGroup = z.strictObject({
    players: z.array(z.strictObject({player: z.int().min(1).max(4), tool: z.enum(guideTools), thumbnail: z.string().nullable()})),
    role: text.optional()
});
export type PublicTeamGroup = z.infer<typeof publicTeamGroup>;
export type PublicPlan = z.infer<typeof publicPlan>;

/** 每关的游戏数据摘要：代号、名称、Rundown、难度等级、各层目标类型与区域编号。全部由 DataBlock 得出。 */
const publicLevelSummary = z.strictObject({
    code: z.string(),
    name: z.string(),
    rundown: z.string(),
    tier: z.enum(['A', 'B', 'C', 'D', 'E']),
    objectives: z.array(z.strictObject({layer: z.enum(guideLayers), type: z.string()})),
    /** static：静态维度，整个维度只有一个原生合成的区域，不按区域号称呼。 */
    layers: z.array(z.strictObject({layer: z.enum(guideLayers), dimension: z.int(), static: z.boolean(), zones: z.array(z.int())})),
    hasGuide: z.boolean()
});
export type PublicLevelSummary = z.infer<typeof publicLevelSummary>;

/** 一段的公开状态：ready 有内容；pending 表示这段还没写或有待确认的问题，页面显示待补。 */
const pending = z.strictObject({status: z.literal('pending')});
const ready = <T extends z.ZodRawShape>(shape: T) => z.strictObject({status: z.literal('ready'), ...shape});
const common = {sources: z.array(publicSource)};

export const publicLevelGuide = z.strictObject({
    format: z.literal(levelGuideFormat),
    gameRevision: z.int(),
    summary: publicLevelSummary,
    bookmarks: z.array(guideBookmark),
    sections: z.strictObject({
        overview: z.union([
            ready({...guideOverviewContent, team: z.array(publicTeamGroup).min(1), loadout: z.array(text), notes: z.array(text), ...common}),
            pending
        ]),
        /** tactics：通关流程本身的战术标注；plans：「过法对比」里每种过法的路线与战术标注。 */
        map: z.union([ready({tactics: z.array(publicTactic), zoneTactics: z.array(publicZoneTactic).default([]), plans: z.array(publicPlan)}), pending]),
        route: z.union([
            ready({
                branchGroups: z
                    .array(z.strictObject({id: z.string(), title: text, options: z.array(guideBranchOption).min(2), sources: z.array(publicSource)}))
                    .default([]),
                steps: z.array(
                    z.strictObject({
                        zones: z.array(publicObject),
                        text,
                        optional: z.boolean(),
                        branch: guideBranchTag.optional(),
                        sequence: guideActionSequence.optional(),
                        deferObjectives: z.array(z.enum(guideLayers)).optional(),
                        triggers: z.array(z.string()).optional(),
                        checkpoints: z.array(publicCheckpoint),
                        commands: z.array(publicCommand),
                        tactics: z.array(publicTactic).default([]),
                        actions: z.array(guideStepAction),
                        party: z.array(publicPartyGroup).min(1)
                    })
                ),
                /** 警报门：alarmClass 是游戏里门上显示的警报名，scanCount 是扫描段数，都从游戏数据读出。 */
                alarms: z.array(
                    z.strictObject({
                        door: publicObject,
                        alarmClass: z.string(),
                        scanCount: z.int(),
                        scans: text,
                        enemies: text,
                        waves: text,
                        sources: z.array(publicSource)
                    })
                ),
                sources: z.array(publicSource)
            }).superRefine((route, context) => validateGuideBranches(route, context)),
            pending
        ]),
        strategies: z.union([
            ready({
                options: z.array(
                    z.strictObject({
                        id: z.string(),
                        kind: z.enum(guideStrategyKinds),
                        title: text,
                        steps: z.array(text),
                        risk: text,
                        minutes: z.strictObject({min: z.int(), max: z.int()}).optional(),
                        ...common
                    })
                ),
                comparison: z.array(text),
                sources: z.array(publicSource)
            }),
            pending
        ]),
        search: z.union([
            ready({itemNotes: z.array(z.strictObject({item: z.string(), text, sources: z.array(publicSource)})), notes: z.array(text), ...common}),
            pending
        ]),
        resources: z.union([ready({advice: z.array(text), ...common}), pending]),
        mechanics: z.union([ready({entries: z.array(publicEntryLink)}), pending])
    })
});
export type PublicLevelGuide = z.infer<typeof publicLevelGuide>;

export const publicGuideIndex = z.strictObject({
    format: z.literal(levelGuideFormat),
    gameRevision: z.int(),
    rundowns: z.array(z.strictObject({code: z.string(), levels: z.array(publicLevelSummary)})),
    modules: z.array(z.strictObject({id: z.enum(guideModules), entries: z.int()}))
});
export type PublicGuideIndex = z.infer<typeof publicGuideIndex>;

export const publicMechanics = z.strictObject({format: z.literal(levelGuideFormat), gameRevision: z.int(), entries: z.array(publicEntry)});
