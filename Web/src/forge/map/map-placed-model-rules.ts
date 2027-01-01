import {identityModelTransform, validateModelPartAppearance, type ModelPartAppearance} from '../composed-model.ts';
import {readModelAttachments, type ModelAttachmentSource} from '../model-assembly.ts';
import type {MapProject} from './map-types.ts';
import {readTextResource, type TextResourceContract} from '../text-resource.ts';
import {errorMessage, isRecord, deepCopyForgeJson} from '../json.ts';

// 随机模型点（合同 M16）：作者把一件模型作品（或模型库零件）交给一个或几个区域，游戏在生成完成后按关卡种子与规则 id
// 从这些区域的「大件」点位里确定性抽出 `count` 个没被原版物品占用的点，在每个点上放一个这件模型。每个实例与定点模型
// 一样是一个地图对象；规则本身是 `model-rule` 宿主（含义是「这条规则生成的每一个实例」）。
//
// 游戏用与定点模型同一份已编译的模型装配，所以导出时每个实例位占一行 `composed-models.forge`（编号 `<规则>-<序号>`，
// 房间取规则第一个区域的任一房间，只用来通过格式检查，真正的落点由游戏在点位上决定）。

export interface MapPlacedModelRule {
    id: string;
    name: string;
    /** 作用区域，至少一个；点位从这些区域里所有房间的「大件」点位里抽。 */
    zoneIds: string[];
    source: ModelAttachmentSource;
    appearance?: ModelPartAppearance;
    /** 最多放几个：点位不够时放不满，游戏会记下实际放了几个。 */
    count: number;
    /** 交互键：每个放下的模型各带一个，挂在模型根上（与定点模型的交互键同一种交互点）。 */
    interaction?: {prompt: TextResourceContract; duration: number};
}

/** 打开或关掉一条规则的交互键（与定点模型的交互键默认提示、按住时长相同）。 */
export function setPlacedModelRuleInteraction(project: MapProject, ruleId: string, prompt: TextResourceContract | null): void {
    const rule = project.placedModelRules?.find(row => row.id === ruleId);
    if (!rule) throw Error('Random model rule does not exist');
    if (prompt) rule.interaction ??= {prompt: deepCopyForgeJson(prompt), duration: 60};
    else delete rule.interaction;
}

/** 一条随机规则最多产出的实例数：模组 `SpawnRuleManifest.MaximumExpected`（`spawn-rules.forge` 的 `expected`，超过整条规则被拒）。 */
export const placedModelRuleMaximumCount = 4096;
const ruleFields = ['id', 'name', 'zoneIds', 'source', 'appearance', 'count', 'interaction'] as const;
/** 与模组 `SpawnRuleManifest.IdIsValid` 同一文法：字母、数字与 `-`，1 到 64 个字符。 */
const ruleIdPattern = /^[A-Za-z0-9-]{1,64}$/;

export interface PlacedModelRuleProblem {
    path: string;
    code: string;
    params: Record<string, string | number>;
}

export function makePlacedModelRuleId(): string {
    return 'model-rule-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

/** 第 `index`（从 0 起）个实例位的模型编号。 */
export const placedModelRuleSlotId = (ruleId: string, index: number): string => `${ruleId}-${index + 1}`;

export function createPlacedModelRule(id: string, name: string, zoneIds: readonly string[], source: ModelAttachmentSource, count: number): MapPlacedModelRule {
    return {id, name, zoneIds: [...zoneIds], source: deepCopyForgeJson(source), count};
}

/** 规则的结构与引用：字段、编号、区域在工程里、件数、模型来源与外观。 */
export function placedModelRuleIssues(project: {zones?: readonly {id: string}[]; placedModelRules?: readonly unknown[]}): PlacedModelRuleProblem[] {
    const problems: PlacedModelRuleProblem[] = [],
        zones = new Set((project.zones ?? []).map(zone => zone.id)),
        seen = new Set<string>();
    for (const [index, value] of (project.placedModelRules ?? []).entries()) {
        const at = (field: string) => `placedModelRules[${index}]${field ? '.' + field : ''}`;
        if (!isRecord(value)) {
            problems.push({path: at(''), code: 'rule_object', params: {}});
            continue;
        }
        for (const field of Object.keys(value))
            if (!ruleFields.includes(field as never)) problems.push({path: at(field), code: 'unknown_field', params: {field}});
        const id = value.id;
        if (typeof id !== 'string' || !ruleIdPattern.test(id)) problems.push({path: at('id'), code: 'rule_id', params: {}});
        else if (seen.has(id)) problems.push({path: at('id'), code: 'duplicate_id', params: {id}});
        else seen.add(id);
        if (typeof value.name !== 'string' || !value.name.trim() || value.name.trim() !== value.name)
            problems.push({path: at('name'), code: 'text', params: {}});
        if (!Array.isArray(value.zoneIds) || !value.zoneIds.length || new Set(value.zoneIds).size !== value.zoneIds.length)
            problems.push({path: at('zoneIds'), code: 'rule_zones', params: {}});
        else if (value.zoneIds.some(zone => typeof zone !== 'string' || !zones.has(zone))) problems.push({path: at('zoneIds'), code: 'rule_zones', params: {}});
        if (typeof value.count !== 'number' || !Number.isInteger(value.count) || value.count < 1 || value.count > placedModelRuleMaximumCount)
            problems.push({path: at('count'), code: 'rule_count', params: {max: placedModelRuleMaximumCount}});
        try {
            readModelAttachments(
                [{id: typeof id === 'string' ? id : 'rule', host: {kind: 'map'}, source: value.source, transform: identityModelTransform}],
                'map'
            );
        } catch (error) {
            problems.push({path: at('source'), code: 'source', params: {reason: errorMessage(error)}});
        }
        if (value.appearance !== undefined) {
            try {
                validateModelPartAppearance(value.appearance);
            } catch {
                problems.push({path: at('appearance'), code: 'appearance', params: {}});
            }
        }
        if (value.interaction !== undefined) {
            const interaction = value.interaction,
                valid =
                    isRecord(interaction) &&
                    Object.keys(interaction).every(field => field === 'prompt' || field === 'duration') &&
                    typeof interaction.duration === 'number' &&
                    Number.isSafeInteger(interaction.duration) &&
                    interaction.duration >= 1 &&
                    interaction.duration <= 2147483647;
            let prompt = valid;
            if (valid)
                try {
                    readTextResource((interaction as Record<string, unknown>).prompt);
                } catch {
                    prompt = false;
                }
            if (!prompt) problems.push({path: at('interaction'), code: 'interaction', params: {}});
        }
    }
    return problems;
}

export const placedModelRulesOfZone = (project: Pick<MapProject, 'placedModelRules'>, zoneId: string): readonly MapPlacedModelRule[] =>
    (project.placedModelRules ?? []).filter(rule => rule.zoneIds.includes(zoneId));

/** 改一条规则的件数。 */
export function setPlacedModelRuleCount(project: MapProject, ruleId: string, count: number): void {
    const rule = project.placedModelRules?.find(row => row.id === ruleId);
    if (!rule) throw Error('Random model rule does not exist');
    if (!Number.isInteger(count) || count < 1 || count > placedModelRuleMaximumCount) throw Error('Model count is outside 1..' + placedModelRuleMaximumCount);
    rule.count = count;
}

/** 删一条规则；挂在它上面的行为宿主由「悬空宿主」检查点名。 */
export function removePlacedModelRule(project: MapProject, ruleId: string): void {
    project.placedModelRules = (project.placedModelRules ?? []).filter(rule => rule.id !== ruleId);
    if (!project.placedModelRules.length) delete project.placedModelRules;
}
