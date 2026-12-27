import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {useMemo, useState, type ComponentProps, type ReactNode} from 'react';
import {LayoutGrid, Plus, Tag} from 'lucide-react';
import {forgeVariableDeclarationIds} from '../../forge/variable-lowering.ts';
import {logicText as text} from './logic-copy.ts';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {cardRelations} from './logic-relations.ts';
import {cn} from '../../shared/lib/utils.ts';
import {behaviorModuleCapabilityId, type BehaviorModuleDefinition} from '../../forge/behavior-module.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {Empty} from '../../shared/ui/empty.tsx';
import {ListRow} from '../../shared/ui/list-row.tsx';
import {PanelHeader} from '../../shared/ui/panel-header.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {KindMark, cardKind, kindLabel} from './logic-canvas.tsx';

/** 卡片超过这么多张时左栏大纲才出现搜索框。 */
export const OUTLINE_SEARCH_FROM = 30;
import type {LogicWorkspaceState} from './logic-workspace.tsx';

// 行为编辑器左栏的页（§4.7）：大纲（只用来选）。页名与开合由共享外壳给出，
// 这里只有每页的工具条与列表。

/** Rows in these panels wrap instead of cutting a name or summary off. */
// 长名字折行时不让最后一行只剩一两个字（「…一直刷）」里孤零零的「刷）」）。
const wrapRow =
    '[&_[data-slot=list-row-title]]:whitespace-normal [&_[data-slot=list-row-secondary]]:whitespace-normal [&_[data-slot=list-row-title]]:[overflow-wrap:anywhere] [&_[data-slot=list-row-secondary]]:[overflow-wrap:anywhere] [&_[data-slot=list-row-title]]:[text-wrap:pretty] [&_[data-slot=list-row-secondary]]:[text-wrap:pretty]';

/** 左栏一页：外壳已经给了页名，这里只有页里的工具条与只在下面滚动的内容。 */
export function Page({toolbar, children, className, ...props}: Omit<ComponentProps<'div'>, 'children'> & {toolbar?: ReactNode; children?: ReactNode}) {
    return (
        <div className={cn('flex h-full min-h-0 min-w-0 flex-col', className)} {...props}>
            {toolbar != null && <div className="flex shrink-0 items-center gap-1.5 px-2 py-2">{toolbar}</div>}
            <div className="min-h-0 flex-1 overflow-auto overscroll-contain">{children}</div>
        </div>
    );
}

/** 大纲：按连线的执行顺序（最多两层），然后是数据卡、变量、帧，最后是作者自己的模块。只用来选，属性都在右栏。 */
export function OutlinePanel({
    ws,
    modules,
    onPicked,
    onAdd
}: {
    ws: LogicWorkspaceState;
    modules: readonly BehaviorModuleDefinition[] | null;
    onPicked: () => void;
    onAdd: () => void;
}) {
    const {document, names, selectedNodes, positions} = ws;
    const [query, setQuery] = useState('');
    const {flow, data, variables} = useMemo(() => {
        const exec = (node: string, port: string, side: 'inputs' | 'outputs') => ws.portOf({node, port}, side)?.type === 'execution';
        const edges = document.graph.edges.filter(edge => exec(edge.from.node, edge.from.port, 'outputs'));
        const fed = new Set(edges.map(edge => edge.to.node)),
            order: {id: string; depth: number}[] = [],
            seen = new Set<string>();
        const walk = (id: string, depth: number) => {
            if (seen.has(id)) return;
            seen.add(id);
            order.push({id, depth: Math.min(depth, 1)});
            for (const edge of edges.filter(row => row.from.node === id)) walk(edge.to.node, depth + 1);
        };
        for (const node of document.graph.nodes) if (!fed.has(node.id) && edges.some(edge => edge.from.node === node.id)) walk(node.id, 0);
        for (const node of document.graph.nodes) if (fed.has(node.id)) walk(node.id, 0);
        // A step not wired into any run yet is still a step: it stays in the order, at the top level, not among the data cards.
        const steps = (id: string) => {
            const graph = positions.get(id)?.meta?.graph;
            return !!graph && [...graph.inputs, ...graph.outputs].some(port => port.type === 'execution');
        };
        for (const node of document.graph.nodes)
            if (!seen.has(node.id) && steps(node.id)) {
                seen.add(node.id);
                order.push({id: node.id, depth: 0});
            }
        const rest = document.graph.nodes.filter(node => !seen.has(node.id)),
            declares = (id: string) => forgeVariableDeclarationIds.includes(id);
        return {
            flow: order,
            data: rest.filter(node => !declares(node.capabilityId)).map(node => node.id),
            variables: rest.filter(node => declares(node.capabilityId)).map(node => ({id: node.id, users: cardRelations(document.graph, [node.id]).cards.size}))
        };
    }, [document.graph, positions]); // eslint-disable-line react-hooks/exhaustive-deps
    // A search keeps the rows whose name or card matches, each where the order put it.
    const needle = query.trim().toLowerCase(),
        matches = (id: string) => !needle || [names.get(id), id, positions.get(id)?.node.capabilityId].some(value => value?.toLowerCase().includes(needle));
    const shownFlow = flow.filter(row => matches(row.id)),
        shownData = data.filter(matches),
        shownVariables = variables.filter(row => matches(row.id));
    const shownGroups = (document.layout.groups ?? []).filter(group => !needle || group.label.toLowerCase().includes(needle));
    const latest = useMemo(
        () => [...(modules ?? [])].map(module => ({module, name: behaviorDisplayName(module.document)})).sort((a, b) => a.name.localeCompare(b.name)),
        [modules]
    );
    const used = new Set(document.graph.nodes.map(node => node.capabilityId));
    const shownModules = latest.filter(row => !needle || row.name.toLowerCase().includes(needle));
    const item = (id: string, depth = 0, secondary?: string) => {
        const row = positions.get(id);
        return (
            <ListRow
                key={id}
                className={wrapRow}
                icon={<KindMark kind={row && cardKind(row.node.capabilityId, row.meta?.kind)} />}
                title={names.get(id)}
                secondary={secondary}
                trailing={row?.meta?.kind ? kindLabel(row.meta.kind) : undefined}
                depth={depth}
                selected={selectedNodes.includes(id)}
                data-outline-card={id}
                onClick={() => {
                    ws.focusNode(id);
                    onPicked();
                }}
            />
        );
    };
    const empty = !document.graph.nodes.length,
        searchable = document.graph.nodes.length > OUTLINE_SEARCH_FROM;
    return (
        <Page
            aria-label={shell('panelOutline')}
            data-logic-outline
            toolbar={
                <>
                    {searchable ? (
                        <SearchInput
                            className="min-w-0 flex-1"
                            value={query}
                            label={shell('outlineSearch')}
                            clearLabel={text('clearFilters')}
                            placeholder={shell('outlineSearch')}
                            onValueChange={setQuery}
                        />
                    ) : (
                        <span className="min-w-0 flex-1" />
                    )}
                    {!empty && (
                        <IconButton
                            label={shell('arrange')}
                            icon={<LayoutGrid />}
                            size="icon-sm"
                            data-logic-arrange
                            disabled={ws.disabled}
                            onClick={ws.arrange}
                        />
                    )}
                    <IconButton label={shell('addCard')} icon={<Plus />} size="icon-sm" data-logic-outline-add disabled={ws.disabled} onClick={onAdd} />
                </>
            }
        >
            <div className="px-1 pb-3">
                {empty && (
                    <p className="m-0 px-2 py-2 text-ui-sm text-fg-3" data-logic-outline-empty="">
                        {shell('outlineEmpty')}
                    </p>
                )}
                {!empty && !!needle && !shownFlow.length && !shownData.length && !shownVariables.length && !shownGroups.length && !shownModules.length && (
                    <Empty variant="inline" title={shell('outlineNoMatch')} />
                )}
                {shownFlow.length > 0 && (
                    <>
                        <PanelHeader level={3} title={shell('outlineFlow')} count={shownFlow.length} />
                        {shownFlow.map(row => item(row.id, needle ? 0 : row.depth))}
                    </>
                )}
                {shownData.length > 0 && (
                    <>
                        <PanelHeader level={3} title={shell('outlineData')} count={shownData.length} />
                        {shownData.map(id => item(id))}
                    </>
                )}
                {shownVariables.length > 0 && (
                    <section data-outline-variables="">
                        <PanelHeader level={3} title={shell('outlineVariables')} count={shownVariables.length} />
                        {shownVariables.map(row => item(row.id, 0, shell('outlineVariableUsers', {count: String(row.users)})))}
                    </section>
                )}
                {shownGroups.length > 0 && (
                    <>
                        <PanelHeader level={3} title={shell('outlineGroups')} count={shownGroups.length} />
                        {shownGroups.map(group => (
                            <ListRow
                                key={group.id}
                                className={wrapRow}
                                icon={<Tag />}
                                title={group.label}
                                trailing={shell('groupSize', {count: String(group.nodes.length)})}
                                onClick={() => {
                                    ws.select(group.nodes);
                                    const first = positions.get(group.nodes[0]);
                                    if (first) ws.centreOn(first);
                                    onPicked();
                                }}
                            />
                        ))}
                    </>
                )}
                {shownModules.length > 0 && (
                    <section data-outline-modules="">
                        <PanelHeader level={3} title={shell('moduleMine')} count={shownModules.length} />
                        {shownModules.map(row => (
                            <ListRow
                                key={row.module.id}
                                className={wrapRow}
                                icon={<KindMark kind="module" />}
                                title={row.name}
                                data-module-row={row.module.id}
                                secondary={used.has(behaviorModuleCapabilityId(row.module.id)) ? shell('moduleUsed') : undefined}
                                onClick={() => void ws.openModule(row.module)}
                            />
                        ))}
                    </section>
                )}
            </div>
        </Page>
    );
}
