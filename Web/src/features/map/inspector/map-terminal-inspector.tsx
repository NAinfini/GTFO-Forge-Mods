import {ArrowRight, DoorOpen, Flag, KeyRound, Zap} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {ListRow} from '../../../shared/ui/list-row.tsx';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObject, nativeObjects} from '../../../forge/map/map-native-values.ts';
import {type NativeEditingDocument, type NativeGameData} from '../../../forge/map/map-native-types.ts';
import {zoneTitle} from '../../../forge/map/map-zone-alias.ts';
import {listObjectiveContexts} from '../../../forge/map/map-native-objective-context.ts';
import {zoneTerminalRoles, type TerminalRole} from '../../../forge/map/map-terminal-roles.ts';
import {terminalTargetRows} from '../canvas/map-plan-relations.ts';
import {layoutPasswordHolders} from '../../../forge/map/map-terminal-password.ts';
import type {MapProject, NativeBlock} from '../../../forge/map/map-types.ts';
import type {MapState} from '../state/map-state.ts';
import {MapFieldHeading, MapPanelSection} from '../map-info.tsx';
import {MoreSettings} from './map-more-settings.tsx';
import {ZonePositionField} from '../map-zone-position-field.tsx';
import {TerminalPrecisePlacement} from './map-terminal-placement.tsx';
import {openObjective} from './map-native-editor.tsx';
import {writePath} from '../../../forge/map/object-field-paths.ts';
import {TerminalStart, layoutZones, type LayoutZoneRow, type TerminalSettingsProps} from './map-terminal-presenter.tsx';
import {pickAndLinkTerminalToDoor} from './map-terminal-door-link.ts';
const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.terminal.' + key, params as never);

const terminalName = (project: MapProject, zones: readonly LayoutZoneRow[], zoneIndex: number, terminalIndex: number | null) => {
    const zone = zones.find(row => row.index === zoneIndex),
        zoneName = zone ? zoneTitle(project, zone.zoneId) : ts('zoneMissing', {index: zoneIndex});
    return terminalIndex === null ? ts('anyTerminalIn', {zone: zoneName}) : ts('terminalIn', {zone: zoneName, n: terminalIndex + 1});
};

/** 终端「基本」页里属于终端自己的几节：位置、开机画面与「更多原版设置」。 */
export function TerminalBasic(props: TerminalSettingsProps) {
    const targets = terminalTargetRows(props.store.doc.project!, props.zoneId, props.terminalIndex);
    return (
        <>
            <MapPanelSection variant="card" title={t('mapInspector.linkTerminalTitle')} icon={<DoorOpen />} data-terminal-door-link="">
                <Button
                    size="sm"
                    variant="secondary"
                    className="w-full"
                    data-terminal-link-door=""
                    onClick={() => void pickAndLinkTerminalToDoor(props.store, props.zoneId, props.terminalIndex)}
                >
                    <DoorOpen />
                    {t('mapInspector.linkTerminalToDoor')}
                </Button>
                {targets.map(row => (
                    <ListRow
                        key={row.key}
                        title={row.title}
                        secondary={row.detail}
                        trailing={<ArrowRight />}
                        onClick={() => void props.store.setSelection(row.selection)}
                    />
                ))}
            </MapPanelSection>
            <MapPanelSection variant="card" title={t('mapInspector.section.placement')}>
                <TerminalPrecisePlacement {...props} />
                <TerminalPlacement {...props} />
            </MapPanelSection>
            <TerminalStart {...props} />
        </>
    );
}

function TerminalPlacement({store, terminal, edit}: TerminalSettingsProps) {
    if (store.doc.project?.rooms.some(room => room.fixedItems?.some(item => item.kind === 'terminal' && item.role.placementId === terminal.authorId)))
        return null;
    // 一个字段不再套一个同名的小节：「区域内位置」就是一行。
    return (
        <div className="grid min-w-0 border-t border-line/50 pt-1.5" data-terminal-section="placement">
            <ZonePositionField
                weights={terminal.PlacementWeights}
                onCommit={weights =>
                    edit(row => {
                        row.PlacementWeights = {...nativeObject(row.PlacementWeights), ...weights};
                    })
                }
            />
        </div>
    );
}

interface TerminalRelationProps {
    store: MapState;
    view: NativeEditingDocument;
    data: NativeGameData;
    zoneId: string;
    terminalIndex: number;
}

/** 关联页的终端几节：密码段的去向与来源、指令作用到哪些对象、这台终端所在区域承担的任务终端角色。 */
export function TerminalRelations(props: TerminalRelationProps) {
    return (
        <>
            <TerminalPasswordRelations {...props} />
            <TerminalCommandTargets {...props} />
            <TerminalRoles {...props} />
        </>
    );
}

/** 这台终端的指令（原版指令事件与挂在它上面的行为）作用到的门、区域、终端和触发区。同一对象的多条指令合成一行；点一行选中那个对象。 */
function TerminalCommandTargets({store, zoneId, terminalIndex}: TerminalRelationProps) {
    const rows = terminalTargetRows(store.doc.project!, zoneId, terminalIndex);
    if (!rows.length) return null;
    return (
        <MapPanelSection title={ts('targetsTitle')} icon={<Zap />} help={ts('targetsHelp')} count={rows.length} data-terminal-targets="">
            {rows.map(row => (
                <ListRow
                    key={row.key}
                    title={row.title}
                    secondary={row.detail}
                    trailing={<ArrowRight />}
                    onClick={() => void store.setSelection(row.selection)}
                />
            ))}
        </MapPanelSection>
    );
}

/** 这台终端所在区域承担的任务终端角色。任务终端由游戏在区域里安排，不一定是这台；点一行打开任务设置。 */
function TerminalRoles({store, view, data, zoneId}: TerminalRelationProps) {
    const binding = view.bindings.zones[zoneId],
        layout = binding ? view.bindings.layouts[binding.layoutId] : undefined;
    if (!binding || !layout) return null;
    let roles: TerminalRole[] = [];
    try {
        roles = zoneTerminalRoles(listObjectiveContexts(view, data), layout.layer, layout.dimension, binding.index);
    } catch {
        roles = [];
    }
    if (!roles.length) return null;
    const title = (role: TerminalRole) =>
        role.kind === 'uplink'
            ? role.receiver
                ? ts('roleReceiver')
                : ts(role.objectiveType === 13 ? 'roleCorruptedUplink' : 'roleUplink', {n: role.terminal + 1})
            : role.kind === 'command'
              ? ts('roleCommand', {command: role.command || ts('roleCommandEmpty')})
              : role.kind === 'reactor'
                ? ts('roleReactor', {n: role.wave + 1})
                : ts(role.kind === 'download' ? 'roleDownload' : 'roleSequence');
    return (
        <MapPanelSection title={ts('rolesTitle')} icon={<Flag />} help={ts('rolesHelp')} count={roles.length} data-terminal-roles="">
            {roles.map((role, index) => (
                <ListRow key={index} title={title(role)} trailing={<ArrowRight />} onClick={() => void openObjective(store, role.context)} />
            ))}
        </MapPanelSection>
    );
}

/** 这台终端的密码段写在哪些终端上，以及它自己身上写着哪些终端的密码段。每一行点一下选中那台终端。 */
function TerminalPasswordRelations({store, view, data, zoneId, terminalIndex}: TerminalRelationProps) {
    const project = store.doc.project!,
        layout = layoutZones(view, data, zoneId);
    if (!layout) return null;
    const selfIndex = layout.zones.find(row => row.zoneId === zoneId)?.index;
    // 布局里的区域序号以绑定表为准：作者区域的块按作者 id 找回它导出时的序号。
    const blocks = layout.blocks.flatMap((block): NativeBlock[] => {
        const index = layout.zones.find(row => row.zoneId === block.authorId)?.index ?? nativeNumber(block.LocalIndex);
        return index === undefined ? [] : [{...block, LocalIndex: index}];
    });
    const holders = layoutPasswordHolders(blocks);
    const outgoing = holders.filter(row => row.owner.zoneIndex === selfIndex && row.owner.terminalIndex === terminalIndex);
    const incoming = holders.filter(
        row => row.holder.zoneIndex === selfIndex && (row.holder.terminalIndex === terminalIndex || row.holder.terminalIndex === null)
    );
    const select = (zoneIndex: number, index: number | null) => {
        const zone = layout.zones.find(row => row.index === zoneIndex);
        if (!zone || index === null) {
            if (zone) void store.setSelection({id: zone.zoneId, type: 'zone'});
            return;
        }
        void store.setSelection({id: String(index), type: 'terminal', roomId: zone.zoneId});
    };
    if (!outgoing.length && !incoming.length) return null;
    return (
        <MapPanelSection title={ts('relationsTitle')} icon={<KeyRound />} help={ts('relationsHelp')} data-terminal-relations="">
            {outgoing.length ? (
                <>
                    <MapFieldHeading title={ts('relationsOutgoing')} />
                    {outgoing.map((row, index) => (
                        <ListRow
                            key={'out' + index}
                            title={terminalName(project, layout.zones, row.holder.zoneIndex, row.holder.terminalIndex)}
                            secondary={ts('partTitle', {n: row.part + 1})}
                            trailing={<ArrowRight />}
                            onClick={() => select(row.holder.zoneIndex, row.holder.terminalIndex)}
                        />
                    ))}
                </>
            ) : null}
            {incoming.length ? (
                <>
                    <MapFieldHeading title={ts('relationsIncoming')} />
                    {incoming.map((row, index) => (
                        <ListRow
                            key={'in' + index}
                            title={terminalName(project, layout.zones, row.owner.zoneIndex, row.owner.terminalIndex)}
                            secondary={row.holder.terminalIndex === null ? ts('partMaybe', {n: row.part + 1}) : ts('partTitle', {n: row.part + 1})}
                            trailing={<ArrowRight />}
                            onClick={() => select(row.owner.zoneIndex, row.owner.terminalIndex)}
                        />
                    ))}
                </>
            ) : null}
        </MapPanelSection>
    );
}

/** 终端的“更多原版设置”：这台终端在区域里那一行的原版字段。指令与日志各有自己的页，开机状态在「基本」页
 *  （游戏只接受待机与开机就放录音日志两种），这里不再重复列出。 */
const terminalOwnPages = ['UniqueCommands', 'LocalLogFiles', 'StartingStateData.StartingState'] as const;
export function TerminalMore({view, data, zoneId, terminalIndex, terminal, edit}: TerminalSettingsProps) {
    const binding = view.bindings.zones[zoneId];
    if (!binding) return null;
    const layoutId = view.bindings.layouts[binding.layoutId].id,
        zones = nativeObjects(blockFor(view, data, 'LevelLayout', layoutId)?.Zones),
        zoneRow = zones.findIndex(row => row.authorId === zoneId);
    return (
        <MoreSettings
            rootType="TerminalPlacementData"
            value={terminal}
            view={view}
            data={data}
            owner={{type: 'LevelLayout', id: layoutId}}
            basePath={['Zones', zoneRow, 'TerminalPlacements', terminalIndex]}
            omit={terminalOwnPages}
            write={(path, next) => edit(row => writePath(row, path, next))}
        />
    );
}
