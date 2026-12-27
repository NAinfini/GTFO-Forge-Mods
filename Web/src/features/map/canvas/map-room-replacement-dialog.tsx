import {useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react';
import {Layers} from 'lucide-react';
import {getLanguage, onLanguageChange, t} from '../../../shared/i18n/i18n.ts';
import {DialogShellBody, openDialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {RoomConnectionField, RoomRotationField} from './map-room-replacement-fields.tsx';
import {
    analyzeRoomReplacement,
    newerRoomVersion,
    planRoomUpgrade,
    replacementProfile,
    replacementProblemTexts,
    RoomReplacementRefusal,
    withSoleOptions,
    type RoomReplacementChoice
} from '../../../forge/map/map-room-replacement.ts';
import {dragGroup} from '../../../forge/map/map-room-layout.ts';
import {Switch} from '../../../shared/ui/switch.tsx';
import {roomIdentity, type RoomLibraryArchive} from '../../../forge/room/room-library-model.ts';
import {DoorwayChooser} from './map-doorway-chooser.tsx';
import type {MapProject, MapRoom, NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import type {MapSelection} from '../state/map-selection.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {roomMetres} from './map-room-picker-model.ts';
import {extractionPoint} from '../../../forge/map/map-extraction.ts';
import {roomExits} from '../../../forge/room/room-door-match.ts';
import {RoomFootprintReview} from '../inspector/map-room-footprint-review.tsx';
import {RoomBrowser} from './map-room-picker.tsx';
import {RoomBatchReplacementPanel} from './map-room-batch-replacement.tsx';
import type {RoomBatchReplacement, RoomBatchMapping} from '../../../forge/map/map-room-replacement.ts';
import './map-room-picker.css';

const tr = (key: string, params?: Record<string, unknown>) => t('map.replacement.' + key, params as never);
type Prepared = {room: MapRoom; roomLibrary: RoomLibraryArchive};
type Analysis = ReturnType<typeof analyzeRoomReplacement>;
export interface RoomReplacementDialogOptions {
    signal: AbortSignal;
    project: MapProject;
    roomId: string;
    selectedId?: string;
    templates: readonly NativeRoomTemplate[];
    batchTemplates?: readonly NativeRoomTemplate[];
    profileOf: Parameters<typeof analyzeRoomReplacement>[3];
    prepare: (template: NativeRoomTemplate) => Promise<Prepared>;
    commit: (template: NativeRoomTemplate, prepared: Prepared, choice: RoomReplacementChoice, follow: boolean) => boolean;
    commitBatch?: (changes: readonly RoomBatchReplacement[], mappings: readonly RoomBatchMapping[]) => boolean;
    /** 升到同一间房的新版本、又保不住全部连接时：留下能接上的，断开其余的并告诉作者。 */
    upgrade?: (template: NativeRoomTemplate, prepared: Prepared) => boolean;
    select: (selection: MapSelection) => void;
}
const replacementReason = (reason: string | null) => tr('reason.' + (reason || 'unknown'));
/** 替换模板和加房间用同一个房间浏览器（缩略图、选中后的大图、3D 预览），所以弹窗和选房间一样宽、一样高。 */
const ROOM_BROWSER_DIALOG = 'map-room-dialog sm:h-[min(52rem,calc(100dvh-2rem))]';
export async function chooseRoomReplacement(options: RoomReplacementDialogOptions): Promise<void> {
    await openDialogShell<void>(options.signal, (finish, signal) => <RoomReplacementDialog {...options} signal={signal} finish={() => finish(null)} />, {
        size: 'xl',
        className: ROOM_BROWSER_DIALOG
    });
}
/** The unique full mapping when one exists, plus every edge of this orientation that has exactly one legal connection. */
const orientationMappings = (analysis: Analysis, value: number) => {
    const row = analysis.rotations.find(item => item.rotation === value);
    return row ? withSoleOptions(row.edges, row.uniqueChoice?.mappings) : [];
};

/** Only the unchanged orientation's single complete mapping is automatic. Every other mapping
 * is an explicit choice of orientation and every incident connection, checked again at commit.
 * 候选模板全部列出：连接对不上的置灰，原因写在提示里（和选房间时「接不上」同一种写法）。 */
function RoomReplacementDialog({
    signal,
    project,
    roomId,
    templates,
    batchTemplates,
    commitBatch,
    upgrade,
    selectedId,
    profileOf,
    prepare,
    commit,
    select,
    finish
}: RoomReplacementDialogOptions & {finish: () => void}) {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const [portalContainer, setPortalContainer] = useState<HTMLDivElement | null>(null);
    const [batch, setBatch] = useState(false),
        [follow, setFollow] = useState(false);
    const room = project.rooms.find(row => row.id === roomId)!;
    const following = useMemo(() => dragGroup(project, room).length - 1, [project, room]);
    const known = useMemo(() => (batchTemplates ? [...templates, ...batchTemplates] : templates), [templates, batchTemplates]);
    const [templateId, setTemplateId] = useState('');
    const [preview, setPreview] = useState<{template: NativeRoomTemplate; prepared: Prepared; analysis: Analysis} | null>(null);
    const [rotation, setRotation] = useState<number | null>(null),
        [mappings, setMappings] = useState<RoomReplacementChoice['mappings']>([]);
    const [busy, setBusy] = useState(false),
        [error, setError] = useState(''),
        [retry, setRetry] = useState(0);
    const sequence = useRef(0),
        committing = useRef(false);
    // 每个候选的连接判定只算一次：列表每次重画都要问一遍哪些置灰。
    const analyses = useMemo(() => new Map<string, Analysis>(), [project, roomId, profileOf, follow]);
    const analysisOf = (template: NativeRoomTemplate): Analysis => {
        let value = analyses.get(template.id);
        if (!value) {
            value = analyzeRoomReplacement(project, roomId, template, profileOf, follow);
            analyses.set(template.id, value);
        }
        return value;
    };
    // 同一间房的新版本保不住全部连接时仍可升级：断开的连接在详情里逐条列出，不置灰。
    const upgradable = (template: NativeRoomTemplate) => !!upgrade && newerRoomVersion(room, template);
    const blockedReason = (template: NativeRoomTemplate): string => {
        const analysis = analysisOf(template);
        if (analysis.status !== 'impossible' || upgradable(template)) return '';
        if (!analysis.problems?.length) return replacementReason(analysis.reason);
        return replacementProblemTexts(project, roomId, analysis.problems, profileOf, known).join(' ');
    };
    const selectRotation = (analysis: Analysis, value: number) => {
        setRotation(value);
        setMappings(orientationMappings(analysis, value));
        setError('');
    };
    useEffect(() => {
        const request = ++sequence.current;
        setPreview(null);
        setMappings([]);
        setRotation(null);
        setError('');
        const template = templates.find(row => row.id === templateId);
        if (!template) {
            setBusy(false);
            return;
        }
        setBusy(true);
        void prepare(template)
            .then(prepared => {
                if (signal.aborted || request !== sequence.current) return;
                const analysis = analysisOf(template);
                setPreview({template, prepared, analysis});
                // Do not silently rotate when the current orientation cannot preserve all edges.
                const initial = analysis.automaticChoice?.rotation ?? analysis.rotations.find(row => row.rotation === room.tile?.rotation)?.rotation;
                if (initial !== undefined) selectRotation(analysis, initial);
            })
            .catch(() => {
                /* 界面已用 loadFailed 呈现，对话框里可重试 */ if (!signal.aborted && request === sequence.current) setError(tr('loadFailed'));
            })
            .finally(() => {
                if (!signal.aborted && request === sequence.current) setBusy(false);
            });
        return () => {
            sequence.current++;
        };
    }, [templateId, signal, project, roomId, templates, profileOf, prepare, room.tile?.rotation, retry, follow]);
    const orientation = preview?.analysis.rotations.find(row => row.rotation === rotation);
    const complete = !!orientation && orientation.edges.every(edge => mappings.some(mapping => mapping.childRoomId === edge.childRoomId));
    const uniquePorts = new Set(mappings.map(mapping => mapping.doorwayId)).size === mappings.length;
    const releasing = !!preview && preview.analysis.status === 'impossible' && upgradable(preview.template);
    const released = useMemo(() => {
        if (!releasing || !preview) return [];
        try {
            return replacementProblemTexts(project, roomId, planRoomUpgrade(project, roomId, preview.template, profileOf).released, profileOf, known);
        } catch (error) {
            return [replacementReason(error instanceof Error ? error.message : null)];
        }
    }, [releasing, preview, project, roomId, profileOf, known]);
    const apply = () => {
        if (committing.current || signal.aborted || !preview) return;
        if (releasing) {
            committing.current = true;
            try {
                if (upgrade!(preview.template, preview.prepared)) {
                    finish();
                    return;
                }
                setError(tr('commitFailed'));
            } catch (error) {
                const reason = error instanceof Error ? error.message : '';
                setError(reason.startsWith('replacement-') ? replacementReason(reason) : tr('commitFailed'));
            }
            committing.current = false;
            return;
        }
        if (rotation === null || !complete || !uniquePorts) return;
        committing.current = true;
        try {
            if (commit(preview.template, preview.prepared, {rotation: rotation as RoomReplacementChoice['rotation'], mappings}, follow)) {
                finish();
                return;
            }
            setError(tr('commitFailed'));
        } catch (error) {
            setError(
                error instanceof RoomReplacementRefusal
                    ? [replacementReason(error.message), ...replacementProblemTexts(project, roomId, error.problems, profileOf, known)].join(' ')
                    : tr('mappingInvalid')
            );
        }
        committing.current = false;
    };
    const reviewProject = preview
        ? {...project, rooms: project.rooms.map(row => (row.id === roomId ? {...row, size: preview.prepared.room.size} : row))}
        : null;
    const chosen = templates.find(row => row.id === templateId);
    const current =
        known.find(row => room.reference && row.room?.reference && roomIdentity(row.room.reference) === roomIdentity(room.reference)) ??
        known.find(row => room.sourcePrefab && row.sourcePrefab === room.sourcePrefab);
    const profile = chosen ? replacementProfile(chosen, profileOf) : profileOf(room);
    const doors = roomExits(profile).doors;
    const attached = project.rooms.flatMap(child => {
        if (!child.connection) return [];
        if (child.id === roomId) return [child.connection.doorwayId];
        return child.connection.fromRoomId === roomId ? [child.connection.fromDoorwayId] : [];
    });
    const highlighted = chosen ? mappings.map(row => row.doorwayId) : attached;
    const dimensions = (size: number[]) => roomMetres(size[0]) + ' × ' + roomMetres(size[2]) + ' m';
    const before = dimensions(room.size);
    const after = preview ? dimensions(preview.prepared.room.size) : undefined;
    const summary = !chosen ? tr('current') + ' · ' + before : !after ? null : before === after ? after : before + ' → ' + after;
    function connectionStatus() {
        if (!templates.length) return tr('none');
        if (!chosen) return t('mapNativeLibrary.confirmNeedsRoom');
        if (!preview || releasing) return '';
        if (!orientation) return tr('pickRotation');
        if (!uniquePorts) return tr('duplicateDoor');
        if (!complete) return tr('chooseDoors');
        return attached.length ? tr('matched', {total: attached.length}) : '';
    }
    const status = connectionStatus();
    // 一扇门唯一确定朝向和连接时，点图等同于手选；有多解时留给下方逐条指定。
    const choices =
        preview?.analysis.rotations.flatMap(row =>
            row.edges.length === 1 ? row.edges[0]!.options.map(option => ({rotation: row.rotation, childRoomId: row.edges[0]!.childRoomId, ...option})) : []
        ) ?? [];
    const direct = new Map<string, (typeof choices)[number] | null>();
    for (const option of choices) direct.set(option.doorwayId, direct.has(option.doorwayId) ? null : option);
    const chooseDoor = (id: string) => {
        const choice = direct.get(id);
        if (!choice) return;
        const {rotation, ...mapping} = choice;
        setRotation(rotation);
        setMappings([mapping]);
        setError('');
    };
    if (batch && batchTemplates && commitBatch)
        return (
            <RoomBatchReplacementPanel
                project={project}
                templates={batchTemplates}
                roomId={roomId}
                initial={chosen && rotation !== null && complete && uniquePorts ? {id: chosen.id, rotation} : undefined}
                signal={signal}
                profileOf={profileOf}
                prepare={prepare}
                commit={commitBatch}
                finish={finish}
                back={() => setBatch(false)}
            />
        );
    // 选中那一间的详情下面：尺寸变化、朝向、每条连接接哪个门洞，以及会受影响的东西。
    const details = (template: NativeRoomTemplate) => {
        if (template.id !== templateId) return null;
        return (
            <div ref={setPortalContainer} className="grid gap-3 border-t border-line pt-3" data-room-replacement="">
                {busy && <LoadingCard label={tr('loading')} className="min-h-0 py-2" />}
                {error && (
                    <div className="grid gap-2">
                        <p className="m-0 text-ui-sm text-danger-ink" role="alert">
                            {error}
                        </p>
                        {!preview && (
                            <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => setRetry(value => value + 1)}>
                                {tr('retry')}
                            </Button>
                        )}
                    </div>
                )}
                {preview && preview.analysis.rotations.length > 0 && (
                    <>
                        <RoomRotationField
                            turns={preview.analysis.rotations.map(row => row.rotation)}
                            value={rotation}
                            onChange={turn => selectRotation(preview.analysis, turn)}
                        />
                        {orientation?.edges.map((edge, index) => {
                            const adjacent = project.rooms.find(
                                row => row.id === (edge.direction === 'incoming' ? room.connection?.fromRoomId : edge.childRoomId)
                            );
                            return (
                                <RoomConnectionField
                                    key={edge.childRoomId}
                                    index={index}
                                    label={adjacent ? roomTitle(project, adjacent, known) : tr('neighbor')}
                                    doors={doors}
                                    options={edge.options}
                                    selected={mappings.find(row => row.childRoomId === edge.childRoomId)}
                                    portal={portalContainer}
                                    onChange={option => {
                                        setMappings(rows => [
                                            ...rows.filter(row => row.childRoomId !== edge.childRoomId),
                                            {childRoomId: edge.childRoomId, ...option}
                                        ]);
                                        setError('');
                                    }}
                                />
                            );
                        })}
                    </>
                )}
                {releasing && (
                    <div className="grid gap-1" role="status" data-replacement-released="">
                        <p className="m-0 text-ui-sm text-warn">{tr('upgradeReleases')}</p>
                        {released.map(text => (
                            <p key={text} className="m-0 text-ui-sm text-fg-2">
                                {text}
                            </p>
                        ))}
                    </div>
                )}
                {preview && extractionPoint(project)?.roomId === roomId && (
                    <p className="m-0 text-ui-sm text-warn" role="status">
                        {tr('exitWarning')}
                    </p>
                )}
                {reviewProject && (
                    <RoomFootprintReview
                        project={reviewProject}
                        templates={templates}
                        roomId={roomId}
                        select={selection => {
                            finish();
                            select(selection);
                        }}
                    />
                )}
            </div>
        );
    };
    return (
        <DialogShellBody
            title={tr('title', {room: roomTitle(project, room, known)})}
            help={tr('help')}
            flush
            actions={
                <>
                    {following > 0 && (
                        <label className="flex items-center gap-2 text-ui-sm text-fg-2" title={tr('followHint')} data-replacement-follow="">
                            <Switch size="sm" checked={follow} onCheckedChange={setFollow} />
                            {tr('follow', {count: following})}
                        </label>
                    )}
                    {batchTemplates && commitBatch ? (
                        <Button size="sm" variant="ghost" data-replacement-batch="" onClick={() => setBatch(true)}>
                            <Layers />
                            {tr('batchAction')}
                        </Button>
                    ) : null}
                </>
            }
            note={
                status && (
                    <span role={!uniquePorts ? 'alert' : 'status'} className={!uniquePorts ? 'text-danger-ink' : 'text-fg-2'}>
                        {status}
                    </span>
                )
            }
            primary={{
                label: releasing ? tr('upgradeApply') : tr('apply'),
                disabled: busy || signal.aborted || (!releasing && (!complete || !uniquePorts)),
                onClick: apply,
                data: {'data-replacement-apply': ''}
            }}
        >
            <RoomBrowser
                templates={templates}
                reference={current}
                summary={summary}
                media={
                    doors.length ? (
                        <DoorwayChooser
                            label={tr('connection')}
                            profile={profile}
                            planPath={(chosen ?? current)?.layoutPreview}
                            usable={choices.filter(row => direct.get(row.doorwayId)).map(row => row.doorwayId)}
                            chosen={highlighted}
                            onChoose={chooseDoor}
                        />
                    ) : undefined
                }
                doorwayId={highlighted[0]}
                autoPick={false}
                selectedId={selectedId ?? null}
                focusSearch
                getBlockedReason={blockedReason}
                onSelect={template => {
                    if ((template?.id ?? '') === templateId) return;
                    sequence.current++;
                    setPreview(null);
                    setMappings([]);
                    setRotation(null);
                    setTemplateId(template?.id ?? '');
                }}
                onConfirm={apply}
                details={details}
            />
        </DialogShellBody>
    );
}
