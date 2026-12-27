import {useEffect, useMemo, useState} from 'react';
import {Boxes, Gamepad2, Layers3, MessageSquareOff, Users} from 'lucide-react';
import type {ElkExtendedEdge, ElkNode} from 'elkjs/lib/elk-api.js';
import {t} from '../../../shared/i18n/i18n.ts';
import {cn} from '../../../shared/lib/utils.ts';
import {elkLayout} from '../../../shared/lib/elk-layout.ts';
import {Empty} from '../../../shared/ui/empty.tsx';
import {Switch} from '../../../shared/ui/switch.tsx';
import {mapConnections, type ConnectionEdge, type ConnectionNode} from '../../../forge/map/map-connection-model.ts';
import {authoringFields, useMapStore, type MapState} from '../state/map-state.ts';
import {levelObjectSelection} from '../../../forge/map/map-selection.ts';

/** 底部栏「连接」页：这一关里谁连着谁，只读。数据是 `mapConnections(project)` 每次现算，布局用共享的 ELK；
 *  点物品选中它，点一条线打开那份行为，点机关展开或收起它的内部。不能在这里拉线。 */

const nodeWidth = 184,
    nodeHeight = 44,
    margin = 24,
    labelLimit = 30;
const tc = (key: string, params?: Record<string, unknown>) => t('mapLevel.connections.' + key, params as never);
const clip = (text: string, limit: number) => (text.length > limit ? text.slice(0, limit - 1) + '…' : text);

interface Laid {
    key: string;
    width: number;
    height: number;
    at: Map<string, {x: number; y: number}>;
    paths: Map<string, {points: {x: number; y: number}[]; label?: {x: number; y: number; height: number}}>;
}
/** ELK 要先知道字有多宽才会给线上的字留出位置：中日韩字按两个英文字的宽。 */
const labelHeight = 16,
    labelWidth = (text: string) => [...text].reduce((sum, char) => sum + (char.charCodeAt(0) > 255 ? 13 : 7), 8);

async function layout(nodes: readonly ConnectionNode[], edges: readonly ConnectionEdge[], key: string): Promise<Laid> {
    const graph: ElkNode = {
        id: 'root',
        layoutOptions: {
            'elk.algorithm': 'layered',
            'elk.direction': 'RIGHT',
            'elk.spacing.nodeNode': '28',
            'elk.layered.spacing.nodeNodeBetweenLayers': '150',
            'elk.spacing.edgeLabel': '4',
            'elk.padding': '[top=0,left=0,bottom=0,right=0]'
        },
        children: nodes.map(node => ({id: node.id, width: nodeWidth, height: nodeHeight})),
        edges: edges.map<ElkExtendedEdge>(edge => {
            const text = clip(edge.label, labelLimit);
            return {id: edge.id, sources: [edge.from], targets: [edge.to], labels: [{text, width: labelWidth(text), height: labelHeight}]};
        })
    };
    const laid = await elkLayout(graph);
    const at = new Map((laid.children ?? []).map(child => [child.id, {x: child.x ?? 0, y: child.y ?? 0}]));
    const paths = new Map(
        (laid.edges ?? []).map(edge => {
            const section = edge.sections?.[0];
            const label = edge.labels?.[0];
            return [
                edge.id,
                {
                    points: section ? [section.startPoint, ...(section.bendPoints ?? []), section.endPoint] : [],
                    ...(label ? {label: {x: label.x ?? 0, y: label.y ?? 0, height: label.height ?? labelHeight}} : {})
                }
            ];
        })
    );
    return {key, width: laid.width ?? 0, height: laid.height ?? 0, at, paths};
}

const edgeTone = (edge: ConnectionEdge) => (edge.warn ? 'warn' : edge.kind === 'message' ? 'hue-behavior' : edge.kind === 'variable' ? 'fg-3' : 'fg-2');
const toneStroke: Record<string, string> = {warn: 'stroke-warn', ['hue-behavior']: 'stroke-hue-behavior', 'fg-3': 'stroke-fg-3', 'fg-2': 'stroke-fg-2'};
const toneFill: Record<string, string> = {warn: 'fill-warn', ['hue-behavior']: 'fill-hue-behavior', 'fg-3': 'fill-fg-3', 'fg-2': 'fill-fg-2'};

function NodeIcon({node}: {node: ConnectionNode}) {
    const className = 'size-4 shrink-0';
    return node.kind === 'feature' ? (
        <Boxes className={cn(className, 'text-hue-behavior')} />
    ) : node.kind === 'level' ? (
        <Layers3 className={className} />
    ) : node.kind === 'players' ? (
        <Users className={className} />
    ) : node.kind === 'object' ? (
        <Gamepad2 className={className} />
    ) : (
        <MessageSquareOff className={cn(className, 'text-warn')} />
    );
}

/** `onPicked`: the panel sits in a dialog over the behavior editor, which has to step aside once an object is selected or a behavior is opened. */
export function MapConnectionsPanel({store, onPicked}: {store: MapState; onPicked?: (what: 'object' | 'behavior') => void}) {
    useMapStore(store, s => [...authoringFields(s), s.view.connectionsExpanded, s.sel.selection] as const);
    const project = store.doc.project,
        expanded = store.view.connectionsExpanded;
    const [onlySelected, setOnlySelected] = useState(false);
    const selected = store.featureSpec();
    const model = useMemo(() => (project ? mapConnections(project, expanded) : {nodes: [], edges: []}), [project, expanded]);
    const shown = useMemo(() => {
        if (!onlySelected || !selected) return model;
        const own = new Set(model.nodes.filter(node => node.spec?.category === selected.category && node.spec.target === selected.target).map(node => node.id));
        const edges = model.edges.filter(edge => own.has(edge.from) || own.has(edge.to)),
            ids = new Set(edges.flatMap(edge => [edge.from, edge.to]));
        return {nodes: model.nodes.filter(node => ids.has(node.id) || own.has(node.id)), edges};
    }, [model, onlySelected, selected?.category, selected?.target]);
    const key = JSON.stringify([shown.nodes.map(node => node.id), shown.edges.map(edge => [edge.from, edge.to])]);
    const [laid, setLaid] = useState<Laid | null>(null);
    useEffect(() => {
        let stale = false;
        if (!shown.nodes.length) {
            setLaid(null);
            return;
        }
        void layout(shown.nodes, shown.edges, key).then(next => {
            if (!stale) setLaid(next);
        });
        return () => {
            stale = true;
        };
    }, [key]);
    if (!project) return null;
    const toggle = (
        <label className="flex shrink-0 items-center gap-2 text-ui-sm text-fg-2">
            <Switch aria-label={tc('onlySelected')} checked={onlySelected} disabled={!selected} onCheckedChange={setOnlySelected} data-connections-filter="" />
            {tc('onlySelected')}
        </label>
    );
    if (!model.nodes.length) return <Empty variant="inline" title={tc('emptyTitle')} description={tc('emptyHint')} />;
    const ready = laid?.key === key ? laid : null;
    const pick = (node: ConnectionNode) => {
        if (node.kind === 'feature') {
            store.view.toggleConnectionFeature(node.featureId!);
            return;
        }
        const selection = node.spec && levelObjectSelection(project, node.spec);
        if (selection) void store.focusSelection(selection).then(() => onPicked?.('object'));
    };
    const open = (edge: ConnectionEdge) => {
        if (edge.host && edge.documentId) void store.openObjectBehavior(edge.host, {documentId: edge.documentId}).then(() => onPicked?.('behavior'));
    };
    const own = selected ? model.nodes.find(node => node.spec?.category === selected.category && node.spec.target === selected.target)?.id : undefined;
    return (
        <div className="grid min-w-0 gap-2" data-connections-page="">
            <div className="flex items-center justify-end gap-3 px-1">{toggle}</div>
            <div className="max-h-full overflow-auto rounded-control border border-line bg-panel">
                {ready ? (
                    <svg width={ready.width + margin * 2} height={ready.height + margin * 2} role="group" aria-label={tc('title')} className="block">
                        <defs>
                            {Object.entries(toneFill).map(([tone, fill]) => (
                                <marker
                                    key={tone}
                                    id={'connection-arrow-' + tone}
                                    viewBox="0 0 10 10"
                                    refX="9"
                                    refY="5"
                                    markerWidth="7"
                                    markerHeight="7"
                                    orient="auto-start-reverse"
                                >
                                    <path d="M0 0L10 5L0 10z" className={fill} />
                                </marker>
                            ))}
                        </defs>
                        <g transform={`translate(${margin} ${margin})`}>
                            {shown.edges.map(edge => {
                                const path = ready.paths.get(edge.id),
                                    points = path?.points ?? [];
                                if (points.length < 2) return null;
                                const tone = edgeTone(edge),
                                    d = points.map((point, at) => (at ? 'L' : 'M') + point.x + ' ' + point.y).join(''),
                                    clickable = !!edge.host && !!edge.documentId;
                                return (
                                    <g
                                        key={edge.id}
                                        data-connection-edge={edge.kind}
                                        data-connection-label={edge.label}
                                        data-connection-from={edge.from}
                                        data-connection-to={edge.to}
                                        data-warn={edge.warn ? '' : undefined}
                                        className={clickable ? 'cursor-pointer' : undefined}
                                        role={clickable ? 'button' : undefined}
                                        tabIndex={clickable ? 0 : undefined}
                                        aria-label={clickable ? edge.label : undefined}
                                        onClick={() => open(edge)}
                                        onKeyDown={event => {
                                            if (event.key === 'Enter' || event.key === ' ') {
                                                event.preventDefault();
                                                open(edge);
                                            }
                                        }}
                                    >
                                        <path
                                            d={d}
                                            fill="none"
                                            strokeWidth="1.5"
                                            strokeDasharray={edge.kind === 'variable' ? '4 4' : undefined}
                                            className={toneStroke[tone]}
                                            markerEnd={edge.kind === 'variable' ? undefined : `url(#connection-arrow-${tone})`}
                                        />
                                        <path d={d} fill="none" stroke="transparent" strokeWidth="12" />
                                        <text
                                            x={path?.label?.x ?? points[0]!.x}
                                            y={(path?.label?.y ?? points[0]!.y) + (path?.label?.height ?? labelHeight) - 4}
                                            strokeWidth="4"
                                            paintOrder="stroke"
                                            className={cn('select-none stroke-panel text-ui-xs', toneFill[tone])}
                                        >
                                            {clip(edge.label, labelLimit)}
                                        </text>
                                    </g>
                                );
                            })}
                            {shown.nodes.map(node => {
                                const at = ready.at.get(node.id);
                                if (!at) return null;
                                const clickable = node.kind === 'feature' || !!(node.spec && levelObjectSelection(project, node.spec)),
                                    on = node.id === own;
                                return (
                                    <g
                                        key={node.id}
                                        transform={`translate(${at.x} ${at.y})`}
                                        data-connection-node={node.id}
                                        data-connection-kind={node.kind}
                                        data-state={on ? 'selected' : undefined}
                                        className={clickable ? 'cursor-pointer' : undefined}
                                        role={clickable ? 'button' : undefined}
                                        tabIndex={clickable ? 0 : undefined}
                                        aria-label={node.label}
                                        onClick={() => pick(node)}
                                        onKeyDown={event => {
                                            if (event.key === 'Enter' || event.key === ' ') {
                                                event.preventDefault();
                                                pick(node);
                                            }
                                        }}
                                    >
                                        <rect
                                            width={nodeWidth}
                                            height={nodeHeight}
                                            rx="8"
                                            strokeWidth={on ? 2 : 1}
                                            className={cn(
                                                'fill-raised',
                                                node.kind.startsWith('nobody') ? 'stroke-warn' : on ? 'stroke-hue-behavior' : 'stroke-line-strong'
                                            )}
                                            strokeDasharray={node.kind.startsWith('nobody') ? '4 3' : undefined}
                                        />
                                        <foreignObject width={nodeWidth} height={nodeHeight}>
                                            <div className="flex h-full min-w-0 items-center gap-2 px-3 text-ui-sm text-fg-1">
                                                <NodeIcon node={node} />
                                                <span className="min-w-0 flex-1 truncate" title={node.label}>
                                                    {node.label}
                                                </span>
                                                {node.kind === 'feature' ? (
                                                    <span className="shrink-0 text-ui-xs text-fg-3">{tc('featureCount', {n: node.count ?? 0})}</span>
                                                ) : null}
                                            </div>
                                        </foreignObject>
                                    </g>
                                );
                            })}
                        </g>
                    </svg>
                ) : null}
            </div>
        </div>
    );
}
