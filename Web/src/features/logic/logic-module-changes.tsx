import {useMemo} from 'react';
import {Minus, Plus, SlidersHorizontal, Undo2} from 'lucide-react';
import type {GraphCost, JsonValue} from '../../forge/contracts.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import {behaviorModulePorts} from '../../forge/behavior-module.ts';
import {behaviorChanges, revertBehaviorChange, type BehaviorChange} from './logic-diff.ts';
import {logicText as text} from './logic-copy.ts';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {nodeNames, nodeOptionLabel, nodeParameterLabel, nodeUnit} from '../../forge/logic-node-copy.ts';
import {isTickUnit, secondsText} from '../../forge/tick-time.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {cardCostSummary, cardOptionSummary} from './logic-card-option-rows.ts';
import type {LogicWorkspaceState} from './logic-workspace.tsx';

/** A module body being edited: what changed since it was opened. */
export interface ModuleEditing {
    changes: BehaviorChange[];
    discard: () => void;
    revert: (change: BehaviorChange) => void;
    describe: (change: BehaviorChange) => string;
}

/** A changed value as the field shows it: a yes/no or a choice in the words the inspector offers, typed text as written. */
const valueText = (field: {id: string; type?: string; unit?: string; set?: string; schema?: string}, value: JsonValue | undefined) =>
    value === undefined
        ? text('unset')
        : typeof value === 'boolean' || (typeof value === 'string' && field.type === 'enum')
          ? nodeOptionLabel(field, value)
          : typeof value === 'number' && isTickUnit(field.unit)
            ? secondsText(value) + ' ' + nodeUnit('s')
            : typeof value === 'string'
              ? value
              : JSON.stringify(value);

/** Null outside a module body, or when the text it was opened with is not at hand. */
export function useModuleEditing(ws: LogicWorkspaceState, baseline: GraphDocument | null): ModuleEditing | null {
    const {document, moduleBody} = ws;
    const changes = useMemo(() => (moduleBody && baseline ? behaviorChanges(baseline, document) : []), [moduleBody, baseline, document]);
    if (!moduleBody || !baseline) return null;
    const before = nodeNames(baseline.graph.nodes, id => ws.registry.getCapability(id), baseline.layout.nodeNames);
    const name = (id: string) => ws.names.get(id) ?? before.get(id) ?? id;
    const ports = new Map(behaviorModulePorts(document).map(row => [row.key, row.name || ws.portLabel(row.inner, row.side)]));
    const parameterOf = (node: string, parameter: string) => {
        const capability = document.graph.nodes.find(row => row.id === node)?.capabilityId;
        return capability ? ws.registry.getCapability(capability)?.graph?.parameters.find(row => row.id === parameter) : undefined;
    };
    const wire = (edge: {from: {node: string; port: string}; to: {node: string; port: string}}) => ({
        from: name(edge.from.node) + ' · ' + ws.portLabel(edge.from, 'outputs'),
        to: name(edge.to.node) + ' · ' + ws.portLabel(edge.to, 'inputs')
    });
    const describe = (change: BehaviorChange): string => {
        switch (change.kind) {
            case 'node-added':
                return shell('changeNodeAdded', {node: name(change.node)});
            case 'node-removed':
                return shell('changeNodeRemoved', {node: name(change.node)});
            case 'parameter': {
                const parameter = parameterOf(change.node, change.parameter),
                    field = parameter ?? {id: change.parameter},
                    capability =
                        (document.graph.nodes.find(row => row.id === change.node) ?? baseline.graph.nodes.find(row => row.id === change.node))?.capabilityId ??
                        '';
                return shell('changeValue', {
                    node: name(change.node),
                    field: nodeParameterLabel(capability, change.parameter),
                    from: valueText(field, change.from),
                    to: valueText(field, change.to)
                });
            }
            case 'input': {
                const endpoint = {node: change.node, port: change.port},
                    field = ws.portOf(endpoint, 'inputs') ?? {id: change.port};
                return shell('changeValue', {
                    node: name(change.node),
                    field: ws.portLabel(endpoint, 'inputs'),
                    from: valueText(field, change.from),
                    to: valueText(field, change.to)
                });
            }
            case 'option': {
                const capabilityId = (document.graph.nodes.find(row => row.id === change.node) ?? baseline.graph.nodes.find(row => row.id === change.node))
                    ?.capabilityId;
                const meta = capabilityId ? ws.registry.getCapability(capabilityId) : undefined,
                    block = change.block;
                const said = (value: typeof change.from) =>
                    block === 'cost'
                        ? cardCostSummary(value as GraphCost | undefined) || text('unset')
                        : meta && capabilityId && value
                          ? cardOptionSummary({id: change.node, capabilityId, capabilityVersion: '', bindingId: '', parameters: {}, [block]: value}, meta) ||
                            text('unset')
                          : text('unset');
                return shell('changeValue', {
                    node: name(change.node),
                    field: shell(block === 'gate' ? 'optionHeadingGate' : block === 'effect' ? 'optionHeadingEffect' : 'optionHeadingCost'),
                    from: said(change.from),
                    to: said(change.to)
                });
            }
            case 'node':
                return shell('changeNode', {node: name(change.node)});
            case 'name':
                return shell('changeName', {from: change.from || before.get(change.node) || change.node, to: change.to || name(change.node)});
            case 'wire-added':
                return shell('changeWireAdded', wire(change.edge));
            case 'wire-removed':
                return shell('changeWireRemoved', wire(change.edge));
            case 'port-text':
                return shell('changePortText', {port: ports.get(change.row) ?? change.row});
            case 'title':
                return shell('changeTitle', {from: change.from, to: change.to});
            case 'notes':
                return shell('changeNotes');
            case 'layout':
                return shell('changeLayout');
            case 'other':
                return shell('changeOther');
        }
    };
    return {
        changes,
        describe,
        discard: () => ws.onChange(structuredClone(baseline)),
        revert: change => {
            if (change.kind === 'other') return;
            try {
                ws.onChange(revertBehaviorChange(ws.latest.current, baseline, change));
            } catch (error) {
                ws.onError(error);
            }
        }
    };
}

const changeIcon = (change: BehaviorChange) =>
    change.kind === 'node-added' || change.kind === 'wire-added' ? (
        <Plus className="size-4 shrink-0 text-ok" />
    ) : change.kind === 'node-removed' || change.kind === 'wire-removed' ? (
        <Minus className="size-4 shrink-0 text-danger" />
    ) : (
        <SlidersHorizontal className="size-4 shrink-0 text-info" />
    );

/** One row per change since the module was opened, each with its own take-back (icon at the row's end). */
export function ModuleChanges({module, disabled}: {module: ModuleEditing; disabled: boolean}) {
    if (!module.changes.length) return <p className="m-0 flex min-h-row items-center text-ui-sm text-fg-3">{shell('noModuleChanges')}</p>;
    return (
        <div className="grid gap-0.5" data-logic-module-changes>
            {module.changes.map((change, index) => {
                const message = module.describe(change);
                return (
                    <div
                        key={change.kind + ':' + index}
                        className="flex min-h-row w-full items-center gap-2 text-ui text-fg-1"
                        data-module-change={change.kind}
                    >
                        {changeIcon(change)}
                        <span className="min-w-0 flex-1 py-1 [overflow-wrap:anywhere]">{message}</span>
                        {change.kind !== 'other' && (
                            <IconButton
                                variant="destructive-ghost"
                                className="shrink-0"
                                size="icon-xs"
                                label={shell('revert') + ': ' + message}
                                icon={<Undo2 />}
                                disabled={disabled}
                                data-module-revert={index}
                                onClick={() => module.revert(change)}
                            />
                        )}
                    </div>
                );
            })}
        </div>
    );
}
