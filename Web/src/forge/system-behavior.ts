import type {GraphEntityKind, ResourceDomain} from './generated/wire.ts';
import type {ForgeGraphEdge, ForgeGraphNode, JsonValue} from './contracts.ts';
import {chooseAuthoringBinding, usableBindings, wiredReceiverKinds} from './binding-selection.ts';
import {createGraphDocument, graphDocumentRegistry, readGraphDocument, resolvedDocumentContracts, type GraphDocument} from './graph-document.ts';
import {validateForgeAuthoringGraph} from './graph.ts';
import {logicPrimitiveVersion} from './logic-primitives.ts';
import {forgeEngineManifest} from './runtime-manifest.ts';
import {canonicalProjectionJson} from './json.ts';
import {kernelRuntimeContract} from './variable-lowering.ts';
import type {ForgeRegistry} from './registry.ts';
import {formatVersion} from './forge-version.ts';

export interface SystemBehaviorNode {
    id: string;
    capabilityId: string;
    parameters?: Record<string, JsonValue>;
    inputs?: Record<string, JsonValue>;
}
interface SystemBehaviorSpec {
    id: string;
    name: string;
    domain: ResourceDomain;
    nodes: SystemBehaviorNode[];
    edges: ForgeGraphEdge[];
    entrypoints: string[];
    notes?: string;
}

/** 一个生成步骤的模组支持：这个能力只有一个模组实现时就是它，有几个实现时由这一步收件人的实体种类
 *  决定（`chooseAuthoringBinding`）。生成出来的图必须能跑，所以定不下来的选择在这里直接拒绝，
 *  而不是按发行顺序钉一个——`forge.action.combat.heal` 就是这样：敌人模组和地图模组各挂一个 binding，
 *  钉错了这一步在游戏里根本动不了目标。 */
function bindingFor(registry: ForgeRegistry, capabilityId: string, receiverKinds: readonly GraphEntityKind[] | undefined): string {
    const definition = logicPrimitiveVersion(capabilityId);
    if (!definition?.graph) throw Error('Unknown system behavior capability: ' + capabilityId);
    const runtime = forgeEngineManifest().registry.capabilities.find(row => row.id === capabilityId);
    const lowered = kernelRuntimeContract(definition);
    if (
        runtime &&
        canonicalProjectionJson({kind: runtime.kind, graph: runtime.graph ?? null}) !== canonicalProjectionJson({kind: lowered.kind, graph: lowered.graph})
    )
        return '';
    const choice = chooseAuthoringBinding(registry, definition, usableBindings(registry, definition), receiverKinds);
    if (choice.refusal) throw Error('System behavior binding: ' + choice.refusal);
    return choice.bindingId;
}
/** 节点锁定的版本必须和文档注册表里那一份相等：注册表优先用发行清单里的能力行，清单里没有的能力
 *  才回落到词表版本。没有这一层，已发布的 control 能力会让整张系统图在校验时直接报版本不一致。 */
function capabilityVersionFor(capabilityId: string, definitionVersion: string): string {
    return forgeEngineManifest().registry.capabilities.find(row => row.id === capabilityId)?.version ?? definitionVersion;
}
export function buildSystemBehavior(spec: SystemBehaviorSpec): GraphDocument {
    const nodes: ForgeGraphNode[] = spec.nodes.map((row, index) => {
        const definition = logicPrimitiveVersion(row.capabilityId);
        if (!definition) throw Error('Unknown system behavior capability: ' + row.capabilityId);
        return {
            id: row.id,
            capabilityId: row.capabilityId,
            capabilityVersion: capabilityVersionFor(row.capabilityId, definition.version),
            bindingId: '',
            parameters: structuredClone(row.parameters ?? {}),
            ...(row.inputs && Object.keys(row.inputs).length ? {inputs: structuredClone(row.inputs)} : {})
        };
    });
    const base = createGraphDocument(spec.id, spec.domain);
    const document = {
        ...base,
        name: spec.name,
        graph: {
            schemaVersion: formatVersion,
            domain: spec.domain,
            authority: 'host' as const,
            nodes,
            edges: structuredClone(spec.edges),
            entrypoints: [...spec.entrypoints]
        },
        // null reads the release manifest (graphDocumentManifest), so the revision does not serialize the whole manifest.
        manifest: null,
        layout: {
            nodes: Object.fromEntries(nodes.map((node, index) => [node.id, {x: 40 + (index % 3) * 360, y: 40 + Math.floor(index / 3) * 240}])),
            notes: spec.notes ?? 'System-generated from a dedicated authoring surface.'
        }
    };
    // 绑定在连线之后才定：一步收件人的实体种类要看它自己那条线接在谁身上，所以先把节点按契约读一遍，
    // 用文档自己的解析合同取种类，再钉模组支持。定不下来的选择由 `bindingFor` 拒绝，不会写出半张图。
    const checked = readGraphDocument(document),
        registry = graphDocumentRegistry(checked),
        contracts = resolvedDocumentContracts(checked, registry);
    checked.graph.nodes = checked.graph.nodes.map(node => ({
        ...node,
        bindingId: bindingFor(
            registry,
            node.capabilityId,
            wiredReceiverKinds(checked.graph.edges, contracts, logicPrimitiveVersion(node.capabilityId)?.graph, node.id)
        )
    }));
    validateForgeAuthoringGraph(checked.graph, registry);
    return checked;
}
