import {t} from '../../shared/i18n/i18n.ts';
import type {JsonValue} from '../contracts.ts';
import type {TextResourceContract} from '../text-resource.ts';
import {readGraphDocument, writeBehaviorInputValue, type GraphDocument} from '../graph-document.ts';
import {ensureLevelObject, terminalObjectTarget, type LevelObjectSpec} from './map-level-objects.ts';
import {addMount, dropUnmountedBehaviors, mountDefinition, mountInputValue, setMountInput, type MapMount} from './map-mounts.ts';
import {libraryWith, objectAddress} from './map-object-host.ts';
import {instantiateForgeTemplate, type ForgeTemplate} from '../template-library.ts';
import {nativeObjects} from './map-native-values.ts';
import {replaceBehaviorDocument} from '../behavior-library.ts';
import {zoneTitle} from './map-zone-alias.ts';
import type {MapProject} from './map-types.ts';
import {dimensionWarps, type DimensionWarp} from './map-dimensions.ts';

// 限时旅程的顶部倒计时（合同 §4.2.7）：一份普通行为，从「限时异界」机关同样用的倒计时部件（模板 `t-dimension-countdown-command` /
// `t-dimension-countdown-door`：起点卡是那台终端接受那条指令、那扇门打开，按地址点名）实例化，挂在关卡上。它不是旅程的一部分记录：
// 行为文档 id 带着旅程 id（`journey-<旅程 id>-countdown`），和传送卡、效果身份同一种认法。秒数的事实仍是闪入事件的时长；
// 倒计时起始值是部件的「总时长」空，两处由 `followJourneyFlash` 在改闪入秒数时同步（只单向），不一致时问题面板提醒。

/** 倒计时行为的文档 id：一段旅程至多一份。 */
export const journeyCountdownId = (journeyId: string): string => `journey-${journeyId}-countdown`;
/** 进入那一刻的宿主触发对应的倒计时部件（「限时异界」机关的两个倒计时部件就是它们）。 */
export const dimensionCountdownTemplates = {'terminal-command': 't-dimension-countdown-command', 'door-open': 't-dimension-countdown-door'} as const;
/** 限时旅程的顶部倒计时：倒计时部件原样实例化，填上宿主地址、指令、总时长（闪入秒数）和标题；部件里的消息与变量名改成这段旅程自己的，
 *  两段旅程的倒计时互不串台。 */
export function journeyCountdownBehavior(
    project: MapProject,
    templates: readonly ForgeTemplate[],
    host: JourneyCountdownHost,
    journeyId: string,
    seconds: number,
    label: TextResourceContract | undefined,
    name: string
): GraphDocument {
    const template = templates.find(row => row.id === dimensionCountdownTemplates[host.event]);
    if (!template) throw Error(t('mapShell.journey.countdownMissing'));
    const located = objectAddress(project, host.spec);
    if ('reason' in located) throw Error(located.reason);
    const key = journeyId.replaceAll('-', '').slice(0, 8),
        own = (value: string) => value.replace(/^(mech\.local|countdown)\./, `journey.${key}.`);
    const document = instantiateForgeTemplate(template, journeyCountdownId(journeyId));
    document.name = name;
    const filled = textFilled(label) ? label : undefined;
    for (const [input, value] of [
        ['address', located.address],
        ['command', host.command],
        ['total', seconds],
        ['title', filled]
    ] as const) {
        const target = document.inputs?.find(row => row.id === input)?.targets[0];
        if (target && value !== undefined) writeBehaviorInputValue(document, target, value as unknown as JsonValue);
    }
    for (const node of document.graph.nodes)
        for (const field of ['name', 'message'] as const)
            if (typeof node.parameters[field] === 'string') node.parameters = {...node.parameters, [field]: own(node.parameters[field] as string)};
    return readGraphDocument(document);
}
/** 给一段已经写好的限时旅程挂上顶部倒计时：宿主按它的进入闪入找，起始秒数是闪入秒数，文字取这段旅程存下的，名字带上维度名。
 *  向导、旅程列表的开关与 `dimension.setCountdown` 共用；宿主找不到或不能点名时抛出原因。 */
export function attachJourneyCountdown(project: MapProject, templates: readonly ForgeTemplate[], journeyId: string, dimensionTitle: string): void {
    const warp = dimensionWarps(project).find(row => row.journey?.id === journeyId && row.journey.role === 'enter-timed');
    const host = warp ? journeyCountdownHost(project, warp) : {reason: t('mapShell.journey.countdownHostMissing')};
    if ('reason' in host) throw Error(host.reason);
    // 编辑草稿里的文字是代理对象，先按 JSON 取一份普通副本再写进行为。
    const stored = journeyCountdownLabel(project, journeyId),
        label = stored && (JSON.parse(JSON.stringify(stored)) as TextResourceContract);
    const name = t('mapShell.journey.countdownBehaviorName', {dimension: dimensionTitle});
    addJourneyCountdown(project, journeyCountdownBehavior(project, templates, host, journeyId, warp!.seconds ?? 0, label, name));
}
const textFilled = (text: TextResourceContract | undefined) => !!text && Object.values(text.texts).some(copy => copy?.trim());
const countdownTag = /^journey-([0-9a-f-]{36})-countdown$/;
/** 部件里起始秒数那个空的 id（模板参数 `total`）。 */
const startInput = 'total';

/** 倒计时的起点卡听谁：这台终端上那条指令被接受，或这扇区域入口门打开。行为挂在关卡上，起点卡用地址点名宿主。 */
export interface JourneyCountdownHost {
    spec: LevelObjectSpec;
    event: 'terminal-command' | 'door-open';
    command?: string;
}
/** 进入那一刻在行为里有没有对得上、又能点名是哪个对象的触发；没有就给作者看的原因。目标开始或完成在行为里只有
 *  「目标状态变化」，它的哪一种状态对应原版的开始与完成还没有核实；门的扫描完成那张触发卡不能指定是哪扇门；
 *  场景扫描不是能挂行为的对象。 */
export function journeyCountdownHost(project: MapProject, warp: DimensionWarp): JourneyCountdownHost | {reason: string} {
    const host = warp.host;
    if (host.kind === 'objective') return {reason: t('mapShell.journey.countdownObjective')};
    if (host.kind === 'zone' && host.trigger === 'EventsOnDoorScanDone') return {reason: t('mapShell.journey.countdownDoorScan')};
    if (host.kind === 'terminal') {
        const zone = project.zones.find(row => row.id === host.zoneId),
            tag = `fx/journey:${warp.journey?.id}:`;
        const index = nativeObjects(zone?.nativeFields.TerminalPlacements).findIndex(row => JSON.stringify(row.UniqueCommands ?? []).includes(tag));
        if (!zone || index < 0) return {reason: t('mapShell.journey.countdownHostMissing')};
        return {
            spec: {category: 'terminal', target: terminalObjectTarget(project, zone.id, index), name: host.command},
            event: 'terminal-command',
            command: host.command
        };
    }
    if (host.kind === 'zone' && host.trigger === 'EventsOnOpenDoor') {
        const zone = project.zones.find(row => row.id === host.zoneId);
        if (!zone?.entryDoorId) return {reason: t('mapShell.journey.countdownHostMissing')};
        return {spec: {category: 'door', target: zone.entryDoorId, name: zoneTitle(project, zone.id)}, event: 'door-open'};
    }
    return {reason: t('mapShell.journey.countdownSceneScan')};
}

/** 工程里各段旅程的倒计时：挂载、行为与此刻的起始秒数（挂载自己填了就是它，否则是行为里的值）。 */
export function journeyCountdowns(project: MapProject): {journeyId: string; mount: MapMount; document: GraphDocument; start: JsonValue | undefined}[] {
    return (project.mounts ?? []).flatMap(mount => {
        const document = mountDefinition(project, mount.behavior)?.document,
            journeyId = document?.id.match(countdownTag)?.[1];
        if (!document || !journeyId) return [];
        const input = document.inputs?.find(row => row.id === startInput);
        return [{journeyId, mount, document, start: input ? mountInputValue(document, mount, input) : undefined}];
    });
}
/** 把造好的倒计时行为挂到关卡上（与作者手挂一份行为同一条路）。 */
export function addJourneyCountdown(project: MapProject, document: GraphDocument): void {
    const {library, behaviorId} = libraryWith(project, document);
    project.behaviors = library;
    addMount(project, behaviorId, ensureLevelObject(project, {category: 'level', target: 'level', name: project.name}).id);
}
/** 去掉一段旅程的倒计时：挂载卸下，没人再挂的那份行为从库里删掉，不留孤儿。 */
export function removeJourneyCountdown(project: MapProject, journeyId: string): void {
    const rows = journeyCountdowns(project).filter(row => row.journeyId === journeyId);
    if (!rows.length) return;
    const ids = new Set(rows.map(row => row.mount.id));
    project.mounts = project.mounts.filter(row => !ids.has(row.id));
    dropUnmountedBehaviors(
        project,
        rows.map(row => row.mount.behavior)
    );
}
/** 倒计时起始值改成这个秒数：挂载自己填了值就改挂载的，否则改行为里那张卡。 */
function setCountdownStart(project: MapProject, row: ReturnType<typeof journeyCountdowns>[number], seconds: number): void {
    if (row.mount.inputs && Object.hasOwn(row.mount.inputs, startInput)) {
        setMountInput(project, row.mount.id, startInput, seconds);
        return;
    }
    const input = row.document.inputs?.find(item => item.id === startInput);
    if (!input || !project.behaviors) return;
    // 编辑草稿里的文档可能是代理对象，先按 JSON 取一份普通副本。
    const next = readGraphDocument(JSON.parse(JSON.stringify(row.document)));
    writeBehaviorInputValue(next, input.targets[0], seconds);
    project.behaviors = replaceBehaviorDocument(project.behaviors, readGraphDocument(next));
}

/** 旅程自己的倒计时文字（开关关着时也留着）；没写为 undefined，用部件默认。 */
export const journeyCountdownLabel = (project: MapProject, journeyId: string): TextResourceContract | undefined => project.journeyCountdownLabels?.[journeyId];
/** 写下或清掉一段旅程的倒计时文字；没有一种语言写了字就清掉。 */
export function setJourneyCountdownLabel(project: MapProject, journeyId: string, label: TextResourceContract | undefined): void {
    if (label && Object.values(label.texts).some(text => text?.trim())) (project.journeyCountdownLabels ??= {})[journeyId] = label;
    else if (project.journeyCountdownLabels) delete project.journeyCountdownLabels[journeyId];
    if (project.journeyCountdownLabels && !Object.keys(project.journeyCountdownLabels).length) delete project.journeyCountdownLabels;
}

/** 每次编辑之后跟着闪入事件走（只单向）：一段限时旅程的闪入秒数变了，它的倒计时起始值改成新秒数；进入事件没了
 *  （旅程被删），倒计时和它的文字一起删。行为里手改起始值不回写原版事件，两处不一致由问题面板提醒。 */
export function followJourneyFlash(before: MapProject, after: MapProject): void {
    const rows = journeyCountdowns(after),
        labelled = Object.keys(after.journeyCountdownLabels ?? {});
    if (!rows.length && !labelled.length) return;
    const flash = (project: MapProject) =>
        new Map(
            dimensionWarps(project).flatMap(warp =>
                warp.journey?.role === 'enter-timed' && warp.seconds !== undefined ? [[warp.journey.id, warp.seconds]] : []
            )
        );
    const was = flash(before),
        now = flash(after);
    for (const row of rows) {
        const seconds = now.get(row.journeyId);
        if (seconds === undefined) removeJourneyCountdown(after, row.journeyId);
        else if (was.get(row.journeyId) !== seconds) setCountdownStart(after, row, seconds);
    }
    for (const journeyId of labelled) if (!now.has(journeyId)) setJourneyCountdownLabel(after, journeyId, undefined);
}
