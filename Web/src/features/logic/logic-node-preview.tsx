import {useEffect, useMemo, useRef, useState, type ReactNode} from 'react';
import {Play} from 'lucide-react';
import type {GraphPort, JsonValue} from '../../forge/contracts.ts';
import {graphDocumentRegistry, type GraphDocument} from '../../forge/graph-document.ts';
import {portCardinality, resolveGraphContract} from '../../forge/graph-schema.ts';
import type {LogicPreview} from '../../forge/logic-evaluator.ts';
import {nodeOptionLabel, nodePortLabel, nodeTerm, nodeUnit} from '../../forge/logic-node-copy.ts';
import {secondsText} from '../../forge/tick-time.ts';
import {Button} from '../../shared/ui/button.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {PanelBody, PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {logicText as text} from './logic-copy.ts';
import {CardField, literalField} from './logic-card-field.tsx';
import {itemResourceName} from './resource-picker-dialog.tsx';
import {FieldRow, ListField, Vector3Field} from './logic-structured-fields.tsx';

// 单张卡的预览用的样本行：一个端口一行，标签在左、样本值在右；列表样本每项一行。

const blankValue = (port: GraphPort): JsonValue =>
    port.type === 'boolean'
        ? false
        : port.type === 'number' || port.type === 'integer'
          ? 0
          : port.type === 'vector3'
            ? [0, 0, 0]
            : port.type === 'entity'
              ? {id: '', worldEpoch: 1, lifeEpoch: 1}
              : port.type === 'resource'
                ? {id: '', revision: 'simulation'}
                : '';
const namedValue = (value: JsonValue | undefined): string =>
    typeof value === 'string' ? value : value && typeof value === 'object' && !Array.isArray(value) && typeof value.id === 'string' ? value.id : '';
/** A sample entity or resource named by its id alone. */
export const sampleFromName = (port: GraphPort, value: string): JsonValue | undefined => {
    const name = value.trim();
    if (!name) return undefined;
    if (port.type === 'entity') return {id: name, worldEpoch: 1, lifeEpoch: 1};
    if (port.type === 'resource') return {id: name, revision: 'simulation'};
    return name;
};
const previewValueText = (port: GraphPort, value: JsonValue): string => {
    if (value === null || value === '') return '—';
    if (typeof value === 'boolean') return nodeTerm('option', 'boolean.' + value);
    if (typeof value === 'number') return port.unit === 'tick' ? secondsText(value) + ' ' + nodeUnit('s') : String(value);
    if (typeof value === 'string') return port.type === 'enum' ? nodeOptionLabel(port, value) : value;
    if (Array.isArray(value)) return port.type === 'vector3' ? value.join(', ') : String(value.length);
    return typeof value.id === 'string' ? (port.resourceKind === 'item' ? itemResourceName(value.id) : '#' + value.id) : '…';
};

/** 一个样本值的控件（不含标签）：列表的每一项也用它。 */
function SampleControl({
    port,
    meta,
    value,
    label,
    disabled,
    onChange,
    onError
}: {
    port: GraphPort;
    meta?: {inputs: readonly GraphPort[]};
    value: JsonValue | undefined;
    label: string;
    disabled: boolean;
    onChange: (value: JsonValue | undefined) => void;
    onError: (error: unknown) => void;
}) {
    if (port.type === 'vector3') return <Vector3Field value={value} disabled={disabled} onChange={onChange} />;
    const field = literalField(port, meta),
        kind =
            port.type === 'boolean'
                ? 'boolean'
                : port.type === 'enum'
                  ? 'enum'
                  : port.type === 'number' || port.type === 'integer'
                    ? 'number'
                    : port.type === 'string'
                      ? 'text'
                      : null;
    if (kind) return <CardField field={field} kind={kind} value={value} label={label} disabled={disabled} onChange={onChange} onError={onError} />;
    return (
        <Input
            inline
            disabled={disabled}
            value={namedValue(value)}
            placeholder={port.type === 'entity' ? text('simulationObjectName') : undefined}
            spellCheck={false}
            onChange={event => onChange(sampleFromName(port, event.target.value))}
        />
    );
}
function SampleValueField({
    port,
    meta,
    value,
    label,
    disabled = false,
    onChange,
    onError
}: {
    port: GraphPort;
    meta?: {inputs: readonly GraphPort[]};
    value: JsonValue | undefined;
    label: string;
    disabled?: boolean;
    onChange: (value: JsonValue | undefined) => void;
    onError: (error: unknown) => void;
}) {
    const one = {...port, cardinality: 'one' as const};
    const shown = port.optional ? (
        label
    ) : (
        <span>
            {label}
            <span aria-hidden="true" className="text-accent-ink">
                {' '}
                *
            </span>
        </span>
    );
    if (portCardinality(port) === 'many')
        return (
            <ListField
                value={value}
                label={shown}
                required={!port.optional}
                disabled={disabled}
                blank={() => blankValue(one)}
                onChange={onChange}
                renderItem={(item, set) => (
                    <SampleControl
                        port={one}
                        meta={meta}
                        value={item}
                        label={label}
                        disabled={disabled}
                        onChange={next => set(next ?? blankValue(one))}
                        onError={onError}
                    />
                )}
            />
        );
    return (
        <FieldRow label={shown}>
            <SampleControl port={one} meta={meta} value={value} label={label} disabled={disabled} onChange={onChange} onError={onError} />
        </FieldRow>
    );
}

/** Typed sample controls of the one-card preview. */
function LogicPortSamples({
    ports,
    capabilityId,
    values,
    onChange,
    onError,
    empty
}: {
    ports: readonly GraphPort[];
    capabilityId: string;
    values: Readonly<Record<string, JsonValue>>;
    onChange: (port: string, value: JsonValue | undefined) => void;
    onError: (error: unknown) => void;
    empty?: ReactNode;
}) {
    if (!ports.length) return empty ?? null;
    return (
        <>
            {ports.map(port => (
                <SampleValueField
                    key={port.id}
                    port={port}
                    meta={{inputs: ports}}
                    value={values[port.id]}
                    label={nodePortLabel(port, capabilityId)}
                    onChange={value => onChange(port.id, value)}
                    onError={onError}
                />
            ))}
        </>
    );
}

/** 单张卡的预览（在弹窗里）：样本一行一项，「计算」，结果一行一项，原始结果收在「技术信息」里。 */
export function LogicNodePreview({document, nodeId, onError}: {document: GraphDocument; nodeId: string; onError: (error: unknown) => void}) {
    const [inputs, setInputs] = useState<Record<string, JsonValue>>({}),
        [result, setResult] = useState<LogicPreview | null>(null),
        [busy, setBusy] = useState(false);
    const generation = useRef(0);
    const preview = useMemo(() => {
        const node = document.graph.nodes.find(row => row.id === nodeId),
            definition = node && graphDocumentRegistry(document).getCapability(node.capabilityId);
        const meta = node && definition?.graph ? resolveGraphContract(definition.graph, node.parameters, node.promotions) : undefined;
        const connected = new Set(document.graph.edges.filter(edge => edge.to.node === nodeId).map(edge => edge.to.port));
        const ports = (meta?.inputs ?? []).filter(port => port.type !== 'execution' && !connected.has(port.id) && !Object.hasOwn(node?.inputs ?? {}, port.id));
        return {node, meta, ports, outputs: meta?.outputs.filter(port => port.type !== 'execution') ?? []};
    }, [document, nodeId]);
    useEffect(() => {
        generation.current++;
        setInputs({});
        setResult(null);
        setBusy(false);
        return () => {
            generation.current++;
        };
    }, [document, nodeId]);
    const change = (port: string, value: JsonValue | undefined) => {
        generation.current++;
        setBusy(false);
        setResult(null);
        setInputs(current => {
            const next = {...current};
            if (value === undefined) delete next[port];
            else next[port] = value;
            return next;
        });
    };
    async function runPreview() {
        const ticket = ++generation.current;
        setBusy(true);
        setResult(null);
        try {
            if (new TextEncoder().encode(JSON.stringify(inputs)).byteLength > 2 * 1024 * 1024) throw Error(text('previewSize'));
            const {previewLogicNodeGraph} = await import('../../forge/logic-preview.ts');
            if (ticket !== generation.current) return;
            setResult(previewLogicNodeGraph(document, nodeId, inputs));
        } catch (failure) {
            if (ticket === generation.current) onError(failure);
        } finally {
            if (ticket === generation.current) setBusy(false);
        }
    }
    if (!preview.node || !preview.meta) return null;
    const capabilityId = preview.node.capabilityId;
    return (
        <PanelBody>
            <PanelSection title={text('previewSamples')} data-logic-preview-inputs="">
                <LogicPortSamples
                    ports={preview.ports}
                    capabilityId={capabilityId}
                    values={inputs}
                    onChange={change}
                    onError={onError}
                    empty={<p className="m-0 flex min-h-row items-center text-ui-sm text-fg-3">{text('previewNoInputs')}</p>}
                />
                <Button className="mt-1 w-fit" size="sm" variant="outline" data-logic-preview disabled={busy} onClick={() => void runPreview()}>
                    <Play />
                    {text(busy ? 'loading' : 'previewNode')}
                </Button>
            </PanelSection>
            {result && (
                <PanelSection title={text('previewResult')} aria-live="polite">
                    {Object.entries(result.outputs).map(([key, value]) => {
                        const port = preview.outputs.find(row => row.id === key);
                        return (
                            <PropertyRow
                                key={key}
                                label={typeof value === 'boolean' ? text('booleanResult') : port ? nodePortLabel(port, capabilityId) : nodeTerm('port', key)}
                            >
                                <PropertyText className="font-mono">{port ? previewValueText(port, value) : String(value)}</PropertyText>
                            </PropertyRow>
                        );
                    })}
                </PanelSection>
            )}
            {result && (
                <PanelSection title={text('technical')} collapsible>
                    <pre
                        className="m-0 break-words whitespace-pre-wrap rounded-control bg-raised px-2 py-1.5 font-mono text-label leading-relaxed"
                        data-logic-preview-result
                    >
                        {JSON.stringify(result, null, 2)}
                    </pre>
                </PanelSection>
            )}
        </PanelBody>
    );
}
