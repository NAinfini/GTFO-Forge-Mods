import {t} from '../../shared/i18n/i18n.ts';
import type {JsonValue} from '../contracts.ts';
import type {GraphDocument} from '../graph-document.ts';
import {parseMapObjectReference} from '../map-object-address.ts';
import {terminalCommands} from './map-level-objects.ts';
import {mountDefinition} from './map-mounts.ts';
import {terminalCommandLimit} from './map-terminal-layout.ts';
import type {MapProject} from './map-types.ts';

// 终端自定义指令位：TERM_Command.UniqueCommand1..5 = 38..42（dump.cs TERM_Command），终端解释器构造时依次把 38..42 放进
// m_freeUniqueCommandSlots，SetupCommands 按 UniqueCommands 的顺序逐条取首项（TryGetUniqueCommandSlot），所以关卡数据里
// 第 i 条（从 0 数）是 38 + i；导出把超过五条的拆到复制出的终端上（map-terminal-layout），原终端只留前五条。
// 证据：Mods/ForgeEngine/Map/evidence/eq-map-terminal-bindings.json（静态反汇编，未进游戏核对）。

export const firstUniqueCommand = 38;
const terminalContent = 'forge.action.map.terminal_content';
const selector = 'forge.selector.target.map_object';
type MountInputs = Readonly<Record<string, JsonValue>>;

/** 卡上一个参数此刻的值：挂载给连着它的空填了值就用挂载的，否则用文档里的。只读不复制，工程草稿里的文档也能直接读。 */
function parameterOf(document: GraphDocument, inputs: MountInputs, node: GraphDocument['graph']['nodes'][number], name: string): JsonValue | undefined {
    const input = document.inputs?.find(
        row => inputs[row.id] !== undefined && row.targets.some(target => target.node === node.id && target.kind === 'parameter' && target.name === name)
    );
    return input ? inputs[input.id] : node.parameters[name];
}

/** 「增删终端指令」卡的「终端」输入接的那台终端（作者在本关放的终端 id）：接的是宿主终端自己，或一张点名终端的「地图对象」卡。
 *  `inputs` 是挂载填的空（行为编辑器里没有挂载，不传）。 */
export function terminalOfContentCard(document: GraphDocument, nodeId: string, project: Pick<MapProject, 'id'>, inputs: MountInputs = {}): string | null {
    const edge = document.graph.edges.find(row => row.to.node === nodeId && row.to.port === 'terminals');
    if (!edge) return null;
    const host = document.layout.host,
        source = document.graph.nodes.find(node => node.id === edge.from.node);
    const value =
        host && edge.from.node === host.trigger && edge.from.port === host.port
            ? host.ref
            : source?.capabilityId === selector
              ? parameterOf(document, inputs, source, 'address')
              : undefined;
    const reference = parseMapObjectReference(value);
    return reference?.category === 'terminal' && reference.levelId === project.id ? reference.objectId : null;
}

/** 这台终端此刻被占的指令位：关卡数据里的前五条，加上本关每处挂载里「添加指令」卡点名这台终端的位。`except` 里的挂载不算。 */
function usedCommandSlots(project: MapProject, terminal: string, except: ReadonlySet<string>): Set<number> {
    const used = new Set(
        terminalCommands(project, terminal)
            .slice(0, terminalCommandLimit)
            .map((_, index) => firstUniqueCommand + index)
    );
    for (const mount of project.mounts ?? []) {
        if (except.has(mount.id)) continue;
        const document = mountDefinition(project, mount.behavior)?.document;
        if (!document) continue;
        const inputs = mount.inputs ?? {};
        for (const node of document.graph.nodes) {
            const slot = node.capabilityId === terminalContent ? parameterOf(document, inputs, node, 'slot') : undefined;
            if (
                typeof slot === 'number' &&
                parameterOf(document, inputs, node, 'kind') === 'command' &&
                parameterOf(document, inputs, node, 'operation') === 'add' &&
                terminalOfContentCard(document, node.id, project, inputs) === terminal
            )
                used.add(slot);
        }
    }
    return used;
}

/** 文档里由一个空决定指令位的那些空（空连着「增删终端指令」卡的 `slot`），对应的终端由这些卡的「终端」输入按这次填的 `inputs` 认。
 *  一个空连着几台终端上的卡（同一条指令加在几台终端上）时，取在每台上都空着的那一位。 */
export function allocateTerminalCommandSlots(
    project: MapProject,
    document: GraphDocument,
    inputs: MountInputs,
    except: ReadonlySet<string> = new Set()
): Record<string, JsonValue> {
    const result: Record<string, JsonValue> = {},
        taken = new Map<string, Set<number>>();
    for (const input of document.inputs ?? []) {
        const terminals = new Set(
            input.targets.flatMap(target => {
                const node = target.kind === 'parameter' && target.name === 'slot' ? document.graph.nodes.find(row => row.id === target.node) : undefined;
                const terminal = node?.capabilityId === terminalContent ? terminalOfContentCard(document, node.id, project, inputs) : null;
                return terminal ? [terminal] : [];
            })
        );
        if (!terminals.size) continue;
        const used = [...terminals].map(terminal => {
            let row = taken.get(terminal);
            if (!row) taken.set(terminal, (row = usedCommandSlots(project, terminal, except)));
            return row;
        });
        const free = Array.from({length: terminalCommandLimit}, (_, index) => firstUniqueCommand + index).find(slot => used.every(row => !row.has(slot)));
        if (free === undefined) throw Error(t('mapFeatures.terminalFull', {count: terminalCommandLimit}));
        for (const row of used) row.add(free);
        result[input.id] = free;
    }
    return result;
}
