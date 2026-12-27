import {defineDataResource} from '../lib/data-resource.ts';
// 官方关卡攻略的内容形状与字段规则（模块、步骤、动作、概览任务层）。攻略已定稿为 Web/public/data/level-guides/ 的成品，
// 外部资料登记仍在 catalog/level-guides/sources.json。
import {z} from 'zod';

/** 11 个机制模块，顺序就是页面上的顺序（合同 §4.3.1 的模块表）。 */
export const guideModules = [
    'basics',
    'enemies',
    'stealth',
    'movement',
    'combat',
    'alarms',
    'progression',
    'objectives',
    'resources',
    'advanced',
    'bugs'
] as const;
export type GuideModule = (typeof guideModules)[number];
/** 敌人图鉴的阅读顺序；只用于 enemies 模块。 */
export const guideEnemyGroups = ['overview', 'common', 'special', 'bosses'] as const;
/** 入门 / 中期 / 后期。 */
export const guideDifficulties = ['beginner', 'intermediate', 'advanced'] as const;
export type GuideDifficulty = (typeof guideDifficulties)[number];
/** 已核实 / 待游戏复现 / 已失效。待游戏复现的条目不公开。 */
export const guideEntryStatuses = ['verified', 'pending-repro', 'obsolete'] as const;
/** 每关攻略固定七段，顺序就是页面顺序。 */
export const guideSections = ['overview', 'map', 'route', 'strategies', 'search', 'resources', 'mechanics'] as const;
/** 攻略图原有物品标注种类；具体任务目标用 objectiveKind 区分。 */
export const guideItemKinds = ['keycard', 'power-cell', 'objective-item'] as const;
export const guideObjectiveKinds = ['hsu', 'reactor', 'terminal', 'generator-cluster', 'generator'] as const;
/** 攻略图上的战术标注种类：挂雷、守门、站位，以及区域内可潜行或必须清敌的行动。 */
export const guideTacticKinds = ['mine', 'foam', 'sentry', 'hold', 'position', 'stealth', 'clear'] as const;
/** 只有 completion-method 是同一必做目标的独立通关方法；其他分类保留有用的步骤图，不计作额外通关路线。
 *  本局随机的位置不是过法：用流程步骤里的检查点（guideCheckpoint）查一次，后面的步骤只写一遍。 */
export const guideStrategyKinds = ['completion-method', 'optional-objective', 'defense-variant'] as const;
export type GuideStrategyKind = (typeof guideStrategyKinds)[number];
/** 模型库渲染图的视角。 */
export const guideRenderViews = ['front', 'side', 'back', 'three-quarter', 'top'] as const;
/** 外部资料的种类。 */
export const guideReferenceTypes = ['video', 'article', 'forum', 'wiki', 'owner-ruling'] as const;
/** 目标所在的层；和地图对象地址里的层号 0 / 1 / 2 一一对应。 */
export const guideLayers = ['main', 'secondary', 'third'] as const;
/** 轮次和操作是攻略引擎输入，正文不参与求值。一个步骤可以包含同一轮的多个阶段。 */
export const guideActionSequence = z.strictObject({
    objective: z.enum(guideLayers),
    round: z.int().positive(),
    actions: z.array(z.strictObject({round: z.int().positive(), phase: z.enum(['start', 'wave', 'code', 'verify', 'retry'])})).optional(),
    operations: z.array(z.string().min(1)).optional()
});

const cjk = /[㐀-鿿豈-﫿]/;
const kebab = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const isoDate = /^\d{4}-\d{2}-\d{2}$/;

const zhText = z
    .string({error: issue => (issue.input === undefined ? '缺中文' : '中文必须是字符串')})
    .trim()
    .min(1, {error: '缺中文'})
    .superRefine((value, context) => {
        // 名称被删后留下的行内空位不能进入产物；完整泛称（完成扫描、团队扫描）和换行不属于空位。
        // 这里只拒绝坏源文，不按邻近区域、波次或另一语言猜测要填哪个扫描。
        for (const match of value.matchAll(/(?:的|准备|留给|守完)[ \t\u00a0\u3000]+扫描/gu))
            context.addIssue({code: 'custom', message: `扫描名称有空位（字符 ${match.index + 1}：「${match[0]}」）；请核对对应扫描并补正文`});
    });
const enText = z
    .string({error: issue => (issue.input === undefined ? '缺英文' : '英文必须是字符串')})
    .trim()
    .min(1, {error: '缺英文'})
    .refine(value => !cjk.test(value), {error: '英文里混有中文，没翻译完'});
/** 一段玩家看得到的文字：中英文都必须有。 */
export const guideText = z.strictObject(
    {zh: zhText, en: enText},
    {error: issue => (issue.input === undefined ? '缺中英文' : '文字必须写成 {"zh": …, "en": …}')}
);

export const guideBranchOption = z.strictObject({id: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/), label: guideText});
export const guideBranchTag = z.strictObject({
    group: z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/),
    options: z
        .array(z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/))
        .min(1)
        .refine(options => new Set(options).size === options.length, {error: '分支标签的选项不能重复'})
});
/** 选项 ID 在一关内唯一；无 branch 标签的步骤由全部选项共用。 */
export function validateGuideBranches(
    route: {branchGroups: {id: string; options: {id: string}[]}[]; steps: {branch?: {group: string; options: string[]}}[]},
    context: z.RefinementCtx,
    path: (string | number)[] = []
) {
    const groups = new Set<string>(),
        options = new Set<string>();
    route.branchGroups.forEach((group, index) => {
        if (groups.has(group.id)) context.addIssue({code: 'custom', path: [...path, 'branchGroups', index, 'id'], message: '分支组 ID 重复'});
        groups.add(group.id);
        group.options.forEach((option, at) => {
            if (options.has(option.id))
                context.addIssue({code: 'custom', path: [...path, 'branchGroups', index, 'options', at, 'id'], message: '分支选项 ID 在本关必须唯一'});
            options.add(option.id);
            if (!route.steps.some(step => step.branch?.group === group.id && step.branch.options.includes(option.id)))
                context.addIssue({code: 'custom', path: [...path, 'branchGroups', index, 'options', at], message: '分支选项至少需要一个步骤'});
        });
    });
    route.steps.forEach((step, index) => {
        if (step.branch) {
            const group = route.branchGroups.find(group => group.id === step.branch!.group);
            if (!group || step.branch.options.some(option => !group.options.some(entry => entry.id === option)))
                context.addIssue({code: 'custom', path: [...path, 'steps', index, 'branch'], message: '步骤引用了未声明的分支组或选项'});
        }
    });
}
const paragraphs = z.array(guideText);

const entryId = z.string().regex(kebab, {error: '条目 id 只能用小写字母、数字和连字符'});

/** 一条来源。四种：游戏数据、外部资料、站长确认、我们自己在游戏里实测。 */
const guideSource = z.discriminatedUnion(
    'kind',
    [
        /** 游戏数据：DataBlock 名、那一行的 persistentID、行内字段路径（`Zones[3].ProgressionPuzzleToEnter`）。
         *  路径必须在那一行的真实数据里解析得到。 */
        z.strictObject({kind: z.literal('datablock'), block: z.string().min(1), id: z.int().nonnegative(), field: z.string().min(1)}),
        /** 外部资料：sources.json 里登记的 id，`at` 写视频时间点或文章小节。 */
        z.strictObject({kind: z.literal('reference'), source: z.string().regex(kebab), at: z.string().trim().min(1).optional()}),
        /** 站长确认：日期与确认了什么（note 只给维护者看，不公开）。 */
        z.strictObject({kind: z.literal('owner'), date: z.string().regex(isoDate), note: z.string().trim().min(1)}),
        /** 项目自己在游戏里实测：游戏构建号、日期、测了什么（note 不公开）。 */
        z.strictObject({kind: z.literal('game-test'), build: z.int().positive(), date: z.string().regex(isoDate), note: z.string().trim().min(1)})
    ],
    {error: '来源必须是 datablock、reference、owner 或 game-test 之一'}
);
const sources = z.array(guideSource).min(1, {error: '缺来源'});

/** 正文核对是资料证据，不是项目实机验证；旧的局部复核允许不填 evidence。 */
const reviewText = z.string().trim().min(1);
const publicSourceUrl = z.url({protocol: /^https$/, error: '正文来源必须是公开 https 地址'});
const guideBodyEvidence = z.strictObject({
    url: publicSourceUrl,
    level: reviewText,
    gameRevision: z.int().positive(),
    edition: z.enum(['ALT', 'original', 'modded', 'unknown']),
    versionBasis: reviewText,
    coverage: z.enum(['full-topic', 'partial']),
    content: z.enum(['body', 'video', 'title-only', 'unavailable']),
    location: z
        .discriminatedUnion('kind', [
            z.strictObject({kind: z.literal('section'), heading: reviewText, excerpt: reviewText}),
            z
                .strictObject({kind: z.literal('time'), startSeconds: z.number().nonnegative(), endSeconds: z.number().positive(), excerpt: reviewText})
                .refine(location => location.endSeconds > location.startSeconds, {error: '正文时间范围必须递增'})
        ])
        .optional()
});
const guideCheckedSource = z.strictObject({reference: entryId, locator: reviewText, evidence: guideBodyEvidence.optional()});
type CheckedSource = z.infer<typeof guideCheckedSource>;
/** 不以空缺口推导成功；完成态必须显式提供逐条正文和适用版本。 */
function validateCompleteSources(entries: CheckedSource[], level: string, revision: number, context: z.RefinementCtx, path: (string | number)[]) {
    const official = /^R([1-8])(?:[A-E][1-4]|[ABC]X)$/.exec(level);
    if (!official) context.addIssue({code: 'custom', path, message: '完成复核必须绑定官方关卡'});
    if (!entries.length) context.addIssue({code: 'custom', path, message: '完成复核缺正文来源'});
    entries.forEach((source, index) => {
        const evidence = source.evidence,
            at = [...path, index, 'evidence'];
        if (!evidence) {
            context.addIssue({code: 'custom', path: at, message: '完成复核缺正文证据，标题或目录不能替代正文'});
            return;
        }
        if (evidence.level !== level || evidence.gameRevision !== revision)
            context.addIssue({code: 'custom', path: at, message: '正文证据关卡或游戏构建与复核不一致'});
        if (!official || evidence.edition !== (Number(official[1]) <= 5 ? 'ALT' : 'original'))
            context.addIssue({code: 'custom', path: [...at, 'edition'], message: '正文证据必须适用于当前官方原版 / ALT，旧版或模组不能完成复核'});
        if (evidence.coverage !== 'full-topic' || !['body', 'video'].includes(evidence.content) || !evidence.location)
            context.addIssue({code: 'custom', path: at, message: '完成复核必须有完整主题的正文、章节或时间定位'});
        if (evidence.content === 'body' && evidence.location?.kind === 'time')
            context.addIssue({code: 'custom', path: [...at, 'location'], message: '文章正文必须定位章节'});
    });
}
const scopeEvidence = z.strictObject({
    gameRevision: z.int().positive(),
    scope: z.enum(['main-only', 'includes-optional']),
    sourcesChecked: z.array(guideCheckedSource).min(1)
});
const rulesEvidence = z
    .strictObject({
        gameRevision: z.int().positive(),
        effectiveFrom: z.iso.date(),
        effectiveThrough: z.iso.date(),
        sourcesChecked: z.array(guideCheckedSource).min(1)
    })
    .refine(evidence => evidence.effectiveFrom <= evidence.effectiveThrough, {error: '规则证据有效日期范围必须递增'});

/** sources.json：外部资料登记表。 */
const guideContentAccess = ['full-text', 'search-index', 'runtime', 'capture', 'metadata-only'] as const;
const searchRecord = z.strictObject({engine: reviewText, query: reviewText, resultUrl: publicSourceUrl, date: z.iso.date(), quote: reviewText});
export const guideReference = z
    .strictObject({
        id: z.string().regex(kebab),
        status: z.enum(['active', 'excluded']).default('active'),
        exclusion: z.enum(['outdated', 'excluded-claims-only']).optional(),
        type: z.enum(guideReferenceTypes),
        title: z.string().trim().min(1),
        author: z.string().trim().min(1),
        url: z.url({protocol: /^https$/, error: '链接必须是 https 地址'}).optional(),
        language: z.string().regex(/^[a-z]{2}$/),
        accessed: z.string().regex(isoDate),
        publishedAt: z.string().nullable().optional(),
        updatedAt: z.string().nullable().optional(),
        contentAccess: z.enum(guideContentAccess),
        contentAccessNote: reviewText.optional(),
        searchRecord: searchRecord.optional(),
        run: z
            .strictObject({
                id: z.string().min(1),
                level: z.string(),
                date: z.iso.date(),
                seconds: z.number().positive(),
                playerCount: z.int().positive(),
                runners: z.array(z.string().min(1)),
                completion: z.enum(['Any%', '100%']),
                glitchCategory: z.enum(['Glitchless', 'Glitched']),
                logs: z.enum(['Logs', 'Logless']),
                guideCompletionClaim: z.string().nullable(),
                categoryDisagreement: z.boolean(),
                actualMainOnly: z.enum(['unconfirmed', 'confirmed', 'refuted']),
                missionScope: z.string().min(1),
                videos: z.array(z.url()),
                ruleReferences: z.array(entryId),
                missionScopeEvidence: scopeEvidence.optional(),
                rulesEvidence: rulesEvidence.optional(),
                rulesAtRunDateConfirmed: z.boolean(),
                checkedAt: z.string().min(1),
                missing: z.array(z.string().min(1))
            })
            .superRefine((run, context) => {
                if (run.playerCount !== run.runners.length) context.addIssue({code: 'custom', path: ['runners'], message: '成绩人数与名单必须一致'});
                if (run.actualMainOnly !== 'unconfirmed') {
                    const evidence = run.missionScopeEvidence;
                    if (!evidence) context.addIssue({code: 'custom', path: ['missionScopeEvidence'], message: '已确认任务范围缺精确原记录及正文证据'});
                    else {
                        if (evidence.scope !== (run.actualMainOnly === 'confirmed' ? 'main-only' : 'includes-optional'))
                            context.addIssue({code: 'custom', path: ['missionScopeEvidence', 'scope'], message: 'Main 范围结论与正文证据矛盾'});
                        validateCompleteSources(evidence.sourcesChecked, run.level, evidence.gameRevision, context, ['missionScopeEvidence', 'sourcesChecked']);
                        if (
                            !evidence.sourcesChecked.some(source => {
                                if (!source.evidence || !URL.canParse(source.evidence.url)) return false;
                                const url = new URL(source.evidence.url);
                                return (
                                    ['speedrun.com', 'www.speedrun.com'].includes(url.hostname) && url.pathname.replace(/\/$/, '').endsWith('/runs/' + run.id)
                                );
                            })
                        )
                            context.addIssue({
                                code: 'custom',
                                path: ['missionScopeEvidence'],
                                message: '任务范围必须引用精确竞速原记录，分类入口或其他 run 不算'
                            });
                    }
                }
                if (run.rulesAtRunDateConfirmed) {
                    const evidence = run.rulesEvidence;
                    if (!evidence || !run.ruleReferences.length)
                        context.addIssue({code: 'custom', path: ['rulesEvidence'], message: '当日规则确认缺规则来源和有效日期证据'});
                    else {
                        if (evidence.effectiveFrom > run.date || evidence.effectiveThrough < run.date)
                            context.addIssue({code: 'custom', path: ['rulesEvidence'], message: '规则证据有效日期未覆盖成绩日期'});
                        if (evidence.sourcesChecked.some(source => !run.ruleReferences.includes(source.reference)))
                            context.addIssue({code: 'custom', path: ['rulesEvidence', 'sourcesChecked'], message: '当日规则正文来源必须登记在 ruleReferences'});
                        if (run.missionScopeEvidence && evidence.gameRevision !== run.missionScopeEvidence.gameRevision)
                            context.addIssue({code: 'custom', path: ['rulesEvidence', 'gameRevision'], message: '规则与任务范围证据的游戏构建不一致'});
                        validateCompleteSources(evidence.sourcesChecked, run.level, evidence.gameRevision, context, ['rulesEvidence', 'sourcesChecked']);
                    }
                }
            })
            .optional()
    })
    .superRefine((reference, context) => {
        if (reference.type !== 'owner-ruling' && reference.url === undefined)
            context.addIssue({code: 'custom', path: ['url'], message: '只有所有者裁定可以没有链接，其他来源必须是 https 地址'});
        if (reference.type === 'owner-ruling' && reference.url !== undefined)
            context.addIssue({code: 'custom', path: ['url'], message: '所有者裁定是对话裁定，不带链接'});
        if ((reference.status === 'excluded') !== (reference.exclusion !== undefined))
            context.addIssue({code: 'custom', path: ['exclusion'], message: '排除状态与排除原因必须一致'});
    });
/** 所有引用入口只按登记状态判断，不以 ID、定位或适用范围推断排除。 */
function guideReferenceProblem(id: string, references: ReadonlyMap<string, {status?: string}>): string | null {
    const reference = references.get(id);
    if (!reference) return '资料 ' + id + ' 没有在 sources.json 登记';
    return reference.status === 'excluded' ? '已排除来源不能作为依据：' + id : null;
}
/** 投影前检查完整源文档的登记；历史研究可保留已排除的引用，但不能用它解除限定或完成复核。 */
export function validateGuideReferences(
    value: unknown,
    context: Pick<z.RefinementCtx, 'addIssue'>,
    references: Parameters<typeof guideReferenceProblem>[1],
    path: (string | number)[] = []
): void {
    if (Array.isArray(value)) value.forEach((entry, index) => validateGuideReferences(entry, context, references, [...path, index]));
    else if (value && typeof value === 'object') {
        const object = value as Record<string, unknown>;
        if (object.kind === 'reference') {
            if (!references.has(String(object.source)))
                context.addIssue({code: 'custom', path: [...path, 'source'], message: '资料 ' + object.source + ' 没有在 sources.json 登记'});
        }
        for (const [key, entry] of Object.entries(object)) validateGuideReferences(entry, context, references, [...path, key]);
    }
}

/** 关卡对象引用：地图对象地址 `<类别>/<维度>/<层>/<区域 LocalIndex>/<键>`（forge/map-object-address.ts 的同一套拼写），
 *  攻略里只收三类：`zone/…/zone`、`door/…/security`（进这个区域的那扇门）、`terminal/…/<序号>`。 */
const objectAddress = z.string().regex(/^(?:zone|door|terminal)\/\d+\/[0-2]\/\d+\/[a-z0-9]+$/, {
    error: '对象引用必须写成 zone/维度/层/区域/zone、door/维度/层/区域/security 或 terminal/维度/层/区域/序号'
});

const zoneAddress = z.string().regex(/^zone\/\d+\/[0-2]\/\d+\/zone$/, {error: '区域地址写成 zone/维度/层/区域/zone'});
/** 步骤、路点与战术标注引用的对象：固定对象地址，或检查点查到的区域与它的门。 */
const flowAddress = z.string().regex(/^(?:(?:zone|door|terminal)\/\d+\/[0-2]\/\d+\/[a-z0-9]+|checkpoint\/[a-z0-9]+(?:-[a-z0-9]+)*(?:\/door)?)$/, {
    error: '对象引用写成 zone/…/zone、door/…/security、terminal/…/序号、checkpoint/<id> 或 checkpoint/<id>/door'
});

/** 玩家 1–4（与四人配装的玩家编号一致）。 */
const guidePlayers = [1, 2, 3, 4] as const;
/** 补给搬运的种类与区域；不记录随机箱体坐标，也不把资源可用次数当成包数。 */
const guidePartyCarry = z
    .strictObject({
        kinds: z
            .array(z.enum(['ammo', 'tool']))
            .min(1)
            .refine(kinds => new Set(kinds).size === kinds.length, {error: '搬运种类不能重复'}),
        from: z
            .array(zoneAddress)
            .min(1)
            .refine(zones => new Set(zones).size === zones.length, {error: '搬运来源区域不能重复'}),
        to: zoneAddress
    })
    .refine(carry => !carry.from.includes(carry.to), {error: '搬运目的区域不能与来源区域相同'});
/** 原版工具栏的工具，按 PlayerOfflineGear 名写；构建时再核对它在游戏数据的工具列表里（Web/public/data/workshop/catalog.json）。 */
export const guideTools = [
    'Bio_Tracker',
    'Mine_Deployer',
    'Glue_distance',
    'SentryGun_Burst',
    'SentryGun_Auto_staggering',
    'SentryGun_Semi_Sniper',
    'SentryGun_ShotgunSemi'
] as const;
export type GuideTool = (typeof guideTools)[number];
/** 路线上的一个路点：一个区域、门或终端；关键点写一句怎么跑，要输入的指令单列。 */
/** 一步（或路点）里要演出的动作，由真实关卡数据推导并核对，说明文字必须与它一致：
 *  clear 在这个区域清掉常驻敌人（逐区打法里写明的必杀敌种一并打）；sneak 在这个区域安静地只打写明要杀的敌种；
 *  scan 完成 at 指的门（或检查点的门）的开门扫描，at 是区域时是那个区域里的装置扫描；terminal 在这个终端操作。 */
export const guideStepAction = z.discriminatedUnion('kind', [
    z.strictObject({kind: z.enum(['clear', 'sneak']), zone: zoneAddress}),
    z.strictObject({
        kind: z.literal('scan'),
        at: flowAddress.refine(address => !address.startsWith('terminal/'), {error: '扫描动作指向门（开门扫描）或区域（装置扫描）'})
    }),
    z.strictObject({kind: z.literal('terminal'), terminal: flowAddress.refine(address => address.startsWith('terminal/'), {error: '终端动作指向终端'})})
]);
export type GuideStepAction = z.infer<typeof guideStepAction>;
/** 主会话逐区裁定的依据；人口只参与密度判断，不能代替路线动作。 */
export const guideZoneDecision = z.strictObject({
    basis: z.enum(['source-confirmed', 'rule-derived', 'pending']),
    rules: z
        .array(z.string().refine(value => Object.hasOwn(guideZoneRules.get(), value), {error: '未知的打法规则'}))
        .min(1)
        .refine(values => new Set(values).size === values.length, {error: '打法规则不能重复'})
});
/** 每条路线自己的区域打法；只有真正的资料/关卡身份冲突保留 pending。 */
const guideZoneTactic = z
    .strictObject({
        zone: zoneAddress,
        review: z.enum(['reviewed', 'pending']),
        decision: guideZoneDecision,
        approach: z
            .array(z.enum(['clear', 'sneak']))
            .max(2)
            .refine(values => new Set(values).size === values.length, {error: '行动方式不能重复'}),
        kills: z.array(
            z.strictObject({
                enemyIds: z.array(z.int().positive()).min(1),
                scope: z.enum(['zone', 'path', 'first-room']),
                required: z.boolean().default(false),
                roomGeometry: z.literal('unverified').optional(),
                condition: z
                    .strictObject({action: z.enum(['alarm', 'scan', 'wake', 'enter-zone', 'noise']), at: objectAddress, text: guideText, sources})
                    .optional()
            })
        ),
        spared: z.array(z.int().positive()),
        note: guideText,
        evidence: sources
    })
    .superRefine(validateZoneTactic);
function validateZoneTactic(
    tactic: {
        review: string;
        decision: {basis: string; rules: string[]};
        approach: string[];
        kills: {enemyIds: number[]; scope: string; roomGeometry?: string; condition?: unknown}[];
        spared: number[];
        evidence: {kind: string; source?: string}[];
    },
    context: Pick<z.RefinementCtx, 'addIssue'>
) {
    if ((tactic.review === 'pending') !== (tactic.decision.basis === 'pending'))
        context.addIssue({code: 'custom', path: ['decision'], message: '待审状态与判定依据不一致'});
    const pendingRules = Object.entries(guideZoneRules.get())
        .filter(([, rule]) => rule.pending)
        .map(([id]) => id);
    if (tactic.decision.basis === 'pending' && !tactic.decision.rules.some(rule => pendingRules.includes(rule)))
        context.addIssue({code: 'custom', path: ['decision', 'rules'], message: '待审只用于资料冲突或关卡身份未确认'});
    if (tactic.decision.basis !== 'pending' && tactic.decision.rules.some(rule => pendingRules.includes(rule)))
        context.addIssue({code: 'custom', path: ['decision', 'rules'], message: '依据尚待确认的规则不能标记为已审或来源确认'});
    if (tactic.decision.basis === 'source-confirmed' && !tactic.evidence.some(source => source.kind === 'reference'))
        context.addIssue({code: 'custom', path: ['evidence'], message: '资料确认的打法必须引用攻略资料'});
    if (tactic.decision.basis === 'rule-derived' && !tactic.evidence.some(source => source.kind === 'owner'))
        context.addIssue({code: 'custom', path: ['evidence'], message: '规则推导必须记录主会话或所有者裁定'});
    for (const [index, kill] of tactic.kills.entries())
        if ((kill.scope === 'first-room') !== (kill.roomGeometry === 'unverified') || (kill.scope === 'first-room' && !kill.condition))
            context.addIssue({code: 'custom', path: ['kills', index], message: '首房击杀须保留条件和未核实的房间范围；其他范围不带房间几何结论'});
    if (tactic.review === 'pending' && (tactic.approach.length || tactic.kills.length || tactic.spared.length))
        context.addIssue({code: 'custom', message: '待审打法不能带已决定的行动、击杀或保留敌种'});
    if (tactic.review === 'reviewed' && !tactic.approach.length) context.addIssue({code: 'custom', path: ['approach'], message: '已审打法必须说明行动方式'});
    const unconditional = tactic.kills.filter(kill => !kill.condition).flatMap(kill => kill.enemyIds);
    if (tactic.spared.some(id => unconditional.includes(id))) context.addIssue({code: 'custom', path: ['spared'], message: '同种敌人不能同时无条件击杀与保留'});
    for (const ids of [tactic.spared, ...tactic.kills.map(kill => kill.enemyIds)])
        if (new Set(ids).size !== ids.length) context.addIssue({code: 'custom', message: '敌种不能重复'});
    if (!tactic.evidence.some(source => source.kind === 'datablock') || !tactic.evidence.some(source => source.kind === 'reference' || source.kind === 'owner'))
        context.addIssue({code: 'custom', path: ['evidence'], message: '打法要同时引用本区原生数据和攻略资料或所有者裁定'});
}

/** 概览文字的源与公开格式共用；附加任务在这里写 overload，原生层仍用 third。 */
export const guideOverviewContent = {
    brief: guideText.optional(),
    objectives: z.strictObject({main: guideText.optional(), secondary: guideText.optional(), overload: guideText.optional()}).optional(),
    cautions: paragraphs.optional()
};

/** 动画所需的原生波次与补给搬运。单独投影，避免给现有严格布局/攻略格式写入消费者尚不接受的字段。 */
export const guideWaveSpawnKinds = [
    'InRelationToClosestAlivePlayer',
    'InSuppliedCourseNodeZone',
    'InSuppliedCourseNode',
    'InSuppliedCourseNode_OnPosition',
    'ClosestToSuppliedNodeButNoBetweenPlayers',
    'OnSpawnPoints',
    'FromElevatorDirection'
] as const;
const waveEvidence = z.discriminatedUnion('kind', [
    z.strictObject({kind: z.literal('datablock'), block: z.string().min(1), id: z.int().positive(), field: z.string().min(1)}),
    z.strictObject({kind: z.literal('runtime'), type: z.string().min(1), member: z.string().min(1)})
]);
const nativeGuideTrigger = z.strictObject({
    on: z.string().min(1),
    index: z.int().nonnegative().nullable(),
    event: z.string().nullable(),
    phase: z.strictObject({value: z.int(), name: z.string().min(1)}).nullable(),
    delay: z.number().nullable(),
    condition: z.strictObject({index: z.int().min(0).max(15), value: z.boolean()}).nullable(),
    objectFilter: z.string().nullable(),
    requiresGameTrigger: z.boolean()
});
export const guideAnimationFile = z.strictObject({
    format: z.literal('gtfo-forge-level-guide-animation'),
    gameRevision: z.int().positive(),
    level: z.string(),
    waves: z.array(
        z.strictObject({
            /** 唯一原生发生位置；effect 对应 layout.effects 的下标，door 对应直接警报门。 */
            id: z.string().min(1),
            source: z.string().min(1),
            effect: z.int().nonnegative().nullable(),
            door: objectAddress.nullable(),
            settings: z.int().nonnegative(),
            population: z.int().nonnegative(),
            resolved: z.boolean(),
            /** 不停刷：SurvivalWaveSettings.m_populationPointsTotal ≤ 0（没有总预算），扫描波次还要 DisableSurvivalWaveOnComplete 为 false；一直刷到停波事件或撤离。 */
            endless: z.boolean(),
            trigger: nativeGuideTrigger.optional(),
            filter: z
                .strictObject({
                    status: z.enum(['resolved', 'empty-include', 'missing-settings', 'missing-population']),
                    mode: z.enum(['include', 'exclude']).nullable(),
                    roles: z.array(z.string())
                })
                .optional(),
            enemyKinds: z.array(z.strictObject({id: z.int().positive(), name: guideText})),
            spawn: z
                .strictObject({
                    kind: z.enum(guideWaveSpawnKinds),
                    basis: z.enum(['settings', 'caller']),
                    /** 原生调用的参考区域，不是实际出生点；动态选点规则不伪造坐标。 */
                    referenceZone: zoneAddress.nullable(),
                    areaDistance: z.number().nonnegative().nullable(),
                    objectFilter: z.string().nullable()
                })
                .nullable(),
            missing: z.array(z.enum(['settings', 'population', 'caller-spawn-rule'])),
            sources: z.array(waveEvidence).min(1)
        })
    ),
    carries: z.array(
        z.strictObject({step: z.int().positive(), group: z.int().nonnegative(), players: z.array(z.literal(guidePlayers)).min(1), carry: guidePartyCarry})
    ),
    clears: z.array(
        z.strictObject({
            route: z.string().min(1),
            zone: zoneAddress,
            condition: z.enum(['always', 'first-room']),
            enemyKinds: z.array(z.strictObject({id: z.int().positive(), name: guideText})).min(1),
            sources
        })
    ),
    zoneTactics: z
        .array(guideZoneTactic.safeExtend({route: z.string().min(1), enemyKinds: z.array(z.strictObject({id: z.int().positive(), name: guideText}))}))
        .default([]),
    events: z
        .array(
            z.strictObject({
                id: z.string().min(1),
                source: z.string().min(1),
                zone: zoneAddress.nullable(),
                kind: z.string().min(1),
                trigger: nativeGuideTrigger,
                target: z.strictObject({dimension: z.int(), layer: z.int(), zoneIndex: z.int(), configuredZone: zoneAddress.nullable()}),
                /** 仅保留原生相对位置与对象筛选器，不冒充实机生成坐标。 */
                pointSpawn: z
                    .strictObject({
                        enemyId: z.int().positive(),
                        count: z.int().nonnegative(),
                        position: z.strictObject({x: z.number(), y: z.number(), z: z.number()}),
                        objectFilter: z.string().nullable()
                    })
                    .nullable(),
                sources: z.array(waveEvidence).min(1)
            })
        )
        .default([])
});
export type GuideAnimationFile = z.infer<typeof guideAnimationFile>;

const guideZoneRules = defineDataResource(
    'data/level-guides/reference/zone-rules.json',
    value => value as Record<string, {description: string; pending: boolean}>
);
