import {useState} from 'react';
import {ChevronDown, ChevronRight, DoorOpen, Globe, Layers3, PlaneLanding, Plus} from 'lucide-react';
import {getLanguage, t} from '../../../../shared/i18n/i18n.ts';
import {Button} from '../../../../shared/ui/button.tsx';
import {extractionSummary} from '../../../../forge/map/map-extraction.ts';
import {roomTitle} from '../../../../forge/map/map-room-title.ts';
import {outlineNodes, type OutlineNode} from '../../outline/map-outline-model.tsx';
import {useNativePanel} from '../../state/map-panel-data.ts';
import {openAdd} from '../../place/map-add-context.ts';
import {authoringFields, useMapStore, type MapState} from '../../state/map-state.ts';
import {JumpLine, PanelCard, PanelStack} from './map-panel-card.tsx';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);
const SPACE_NODE_KINDS = new Set(['dimension', 'layer', 'zone', 'room']);

/** 「空间」左栏：搭建房间/区域快捷动作、出入口快捷定位与维度-区域-房间层级大纲。 */
export function MapSpacePanel({store}: {store: MapState}) {
    useMapStore(store, s => [...authoringFields(s), s.sel.selection, s.dimensionId] as const);
    const {data} = useNativePanel(store);
    const [collapsed, setCollapsed] = useState<ReadonlySet<string>>(() => new Set());
    const project = store.doc.project;
    if (!project) return null;

    const entry = project.rooms.find(room => room.id === project.entryRoomId);
    const extractionDetail = extractionSummary(project, undefined, room => roomTitle(project, room, store.doc.nativeTemplates)) ?? t('mapExtraction.unset');
    const nodes = outlineNodes(store, getLanguage(), data);
    const toggle = (id: string) =>
        setCollapsed(prev => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });

    const selectNode = (node: OutlineNode) => {
        if (node.navigate) {
            node.navigate();
            return;
        }
        if (node.kind === 'dimension') {
            void store.selectDimension(node.dimension ?? null);
            return;
        }
        if (node.selection) {
            void store.setSelection(node.selection).then(ok => {
                if (ok && (node.kind === 'room' || node.kind === 'zone')) store.view.frameView();
            });
        }
    };

    return (
        <PanelStack data-panel="rooms">
            <PanelCard icon={Plus} tone="room" title={ts('space.actionsTitle')}>
                <div className="flex flex-wrap gap-2">
                    <Button size="sm" onClick={() => void store.addRoomFromLibrary()} data-space-add-room="">
                        <Plus />
                        {ts('space.addRoom')}
                    </Button>
                    <Button size="sm" variant="secondary" onClick={() => store.createZone()} data-space-add-zone="">
                        <Layers3 />
                        {ts('space.addZone')}
                    </Button>
                    {project.native && (
                        <Button
                            size="sm"
                            variant="secondary"
                            data-graph-add-dimension=""
                            disabled={!data}
                            onClick={() => openAdd(store, {journey: {dimensionId: null, selectCreated: true}})}
                        >
                            <Globe />
                            {t('mapOutline.addDimension')}
                        </Button>
                    )}
                </div>
            </PanelCard>
            <PanelCard icon={PlaneLanding} tone="map" title={ts('space.anchorsTitle')}>
                <JumpLine
                    icon={<PlaneLanding />}
                    label={ts('space.entryRoom')}
                    detail={entry ? roomTitle(project, entry, store.doc.nativeTemplates) : t('map.entryUnavailable')}
                    onClick={() => {
                        if (entry) {
                            void store.setSelection({id: entry.id, type: 'room', roomId: entry.id}).then(ok => {
                                if (ok) store.view.frameView();
                            });
                        } else {
                            store.replaceEntry();
                        }
                    }}
                />
                <JumpLine icon={<DoorOpen />} label={ts('space.extraction')} detail={extractionDetail} onClick={() => void store.openLibrary('objectives')} />
            </PanelCard>
            <PanelCard icon={Layers3} tone="room" title={ts('space.treeTitle')} data-space-tree="">
                <div className="grid min-w-0 gap-0.5">
                    {nodes.map(node => (
                        <SpaceTreeNode
                            key={node.id}
                            node={node}
                            depth={0}
                            collapsed={collapsed}
                            selectedId={store.sel.selection?.id ?? null}
                            onToggle={toggle}
                            onSelect={selectNode}
                        />
                    ))}
                </div>
            </PanelCard>
        </PanelStack>
    );
}

function SpaceTreeNode({
    node,
    depth,
    collapsed,
    selectedId,
    onToggle,
    onSelect
}: {
    node: OutlineNode;
    depth: number;
    collapsed: ReadonlySet<string>;
    selectedId: string | null;
    onToggle: (id: string) => void;
    onSelect: (node: OutlineNode) => void;
}) {
    const children = (node.children ?? []).filter(child => SPACE_NODE_KINDS.has(child.kind));
    const isCollapsed = collapsed.has(node.id);
    const active = !!node.selection && node.selection.id === selectedId;
    return (
        <div className="grid min-w-0">
            <div
                className={`flex min-w-0 items-center gap-1 rounded-control px-1.5 py-1 text-ui-sm ${active ? 'bg-accent/15 text-fg-1 font-medium' : 'text-fg-2 hover:bg-hover'}`}
                style={{paddingLeft: `${depth * 12 + 6}px`}}
            >
                {children.length ? (
                    <button
                        type="button"
                        aria-label={node.label}
                        className="flex size-4 shrink-0 cursor-pointer items-center justify-center rounded border-0 bg-transparent p-0 text-fg-3 hover:text-fg-1"
                        onClick={() => onToggle(node.id)}
                    >
                        {isCollapsed ? <ChevronRight className="size-3.5" /> : <ChevronDown className="size-3.5" />}
                    </button>
                ) : (
                    <span className="size-4 shrink-0" />
                )}
                <button
                    type="button"
                    data-space-node={node.id}
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-1.5 border-0 bg-transparent p-0 text-left text-inherit outline-none"
                    onClick={() => onSelect(node)}
                >
                    <span className="size-3.5 shrink-0 [&>svg]:size-3.5">{node.icon}</span>
                    <span className="min-w-0 flex-1 truncate">{node.label}</span>
                    {node.problem ? <span className="size-1.5 shrink-0 rounded-full bg-danger" /> : null}
                    {node.meta ? <span className="shrink-0 text-ui-xs text-fg-3">{node.meta}</span> : null}
                </button>
            </div>
            {children.length && !isCollapsed
                ? children.map(child => (
                      <SpaceTreeNode
                          key={child.id}
                          node={child}
                          depth={depth + 1}
                          collapsed={collapsed}
                          selectedId={selectedId}
                          onToggle={onToggle}
                          onSelect={onSelect}
                      />
                  ))
                : null}
        </div>
    );
}
