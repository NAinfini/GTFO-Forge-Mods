import {useEffect, useRef, useState} from 'react';
import {t} from '../../../shared/i18n/i18n.ts';
import {DialogShellBody} from '../../../shared/editor/dialog-shell.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {Check} from 'lucide-react';
import {RoomConnectionField, RoomRotationField} from './map-room-replacement-fields.tsx';
import {analyzeRoomBatchReplacement, withSoleOptions, type RoomBatchReplacement, type RoomBatchMapping} from '../../../forge/map/map-room-replacement.ts';
import type {RoomReplacementDialogOptions} from './map-room-replacement-dialog.tsx';
import type {RoomTurn} from '../../../forge/map/map-room-layout.ts';
import {roomExits} from '../../../forge/room/room-door-match.ts';
import {isStartTemplate} from '../../../forge/map/map-placement.ts';
import type {NativeRoomTemplate} from '../../../forge/map/map-types.ts';
import {roomTitle} from '../../../forge/map/map-room-title.ts';
import {RoomBrowser} from './map-room-picker.tsx';
import {sizeLabel, templateTitle} from './map-room-picker-model.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('map.replacement.' + key, params as never);
type Choice = {id: string; rotation: RoomTurn};
type Options = Required<Pick<RoomReplacementDialogOptions, 'project' | 'roomId' | 'templates' | 'signal' | 'profileOf' | 'prepare'>> & {
    initial?: Choice;
    commit: NonNullable<RoomReplacementDialogOptions['commitBatch']>;
    finish: () => void;
    back: () => void;
};

/** 一次检查所有房间的新几何，跨房间的连接一起提交、一起撤销。 */
export function RoomBatchReplacementPanel({project, roomId, initial, templates, signal, profileOf, prepare, commit, finish, back}: Options) {
    const [portal, setPortal] = useState<HTMLDivElement | null>(null),
        [choices, setChoices] = useState<Record<string, Choice>>(() => (initial ? {[roomId]: initial} : {}));
    const [active, setActive] = useState(roomId),
        [reset, setReset] = useState(0),
        [step, setStep] = useState<'choose' | 'review'>('choose');
    const [changes, setChanges] = useState<RoomBatchReplacement[]>([]),
        [review, setReview] = useState<ReturnType<typeof analyzeRoomBatchReplacement> | null>(null);
    const [mappings, setMappings] = useState<RoomBatchMapping[]>([]),
        [busy, setBusy] = useState(false),
        [error, setError] = useState('');
    const sequence = useRef(0);
    useEffect(() => {
        sequence.current++;
        setBusy(false);
        setReview(null);
        setChanges([]);
        setMappings([]);
        setError('');
        return () => {
            sequence.current++;
        };
    }, [choices, project, templates, prepare, profileOf, signal]);
    const activeRoom = project.rooms.find(room => room.id === active);
    const chosenCount = Object.values(choices).filter(row => row.id).length;
    /** 电梯井只能当起始房间；起始房间可以换成任意房间：和单间替换同一条规则。 */
    const blockedFor = (roomId: string) => (template: NativeRoomTemplate) =>
        roomId !== project.entryRoomId && isStartTemplate(template) ? tr('batchNotEntry') : '';
    const check = () => {
        const request = ++sequence.current,
            current = () => request === sequence.current && !signal.aborted;
        setBusy(true);
        setReview(null);
        setMappings([]);
        setError('');
        void (async () => {
            const next: RoomBatchReplacement[] = [];
            for (const room of project.rooms) {
                const choice = choices[room.id];
                if (!choice?.id) continue;
                const template = templates.find(row => row.id === choice.id);
                if (!template) throw Error(tr('loadFailed'));
                const prepared = await prepare(template);
                if (!current()) return;
                next.push({roomId: room.id, template, prepared, rotation: choice.rotation});
            }
            if (!next.length) return;
            const analysis = analyzeRoomBatchReplacement(project, next, profileOf);
            if (!current()) return;
            setChanges(next);
            setReview(analysis);
            setMappings(analysis.possible ? withSoleOptions(analysis.edges, analysis.automaticMappings) : []);
            setStep('review');
        })()
            .catch(() => {
                /* 界面已用 mappingInvalid 呈现 */ if (current()) setError(tr('mappingInvalid'));
            })
            .finally(() => {
                if (current()) setBusy(false);
            });
    };
    const complete = !!review?.possible && review.edges.every(edge => mappings.some(row => row.childRoomId === edge.childRoomId));
    const doorsOf = (id: string) => {
        const room = review?.project.rooms.find(row => row.id === id);
        return review && room ? roomExits(review.profileOf(room)).doors : [];
    };
    const apply = () => {
        if (!complete || busy || signal.aborted) return;
        try {
            if (commit(changes, mappings)) {
                finish();
                return;
            }
            setError(tr('commitFailed'));
        } catch {
            setError(tr('mappingInvalid'));
        }
    };
    const nameOf = (roomId: string) => {
        const room = project.rooms.find(row => row.id === roomId);
        return room ? roomTitle(project, room, templates) : roomId;
    };
    if (step === 'review')
        return (
            <DialogShellBody
                title={tr('batchTitle')}
                help={tr('batchHelp')}
                back={() => setStep('choose')}
                note={
                    error ? (
                        <span className="text-danger-ink" role="alert">
                            {error}
                        </span>
                    ) : null
                }
                primary={{label: tr('apply'), disabled: !complete || busy || signal.aborted, onClick: apply, data: {'data-batch-replacement-apply': ''}}}
            >
                <div ref={setPortal} className="grid gap-3" data-room-batch-review="">
                    <ul className="m-0 grid gap-2 p-0 text-ui-sm" aria-label={tr('batchRooms')}>
                        {changes.map(change => (
                            <li key={change.roomId} className="flex min-w-0 items-center gap-3">
                                <span className="min-w-0 truncate">{nameOf(change.roomId)}</span>
                                <span className="ml-auto min-w-0 truncate text-fg-2" title={templateTitle(change.template)}>
                                    {templateTitle(change.template)}
                                </span>
                                <span className="shrink-0 tabular-nums text-accent-ink">{tr('degrees', {degrees: change.rotation})}</span>
                            </li>
                        ))}
                    </ul>
                    {review && !review.possible && (
                        <p role="alert" className="m-0 text-danger-ink">
                            {tr('reason.replacement-no-mapping')}
                        </p>
                    )}
                    {review?.possible && review.edges.length > 0 && (
                        <div className="grid gap-1 border-t border-line pt-2 [--map-dialog-label:54%]">
                            {review.edges.map((edge, index) => (
                                <RoomConnectionField
                                    key={edge.childRoomId}
                                    index={index}
                                    label={nameOf(edge.sourceRoomId) + ' → ' + nameOf(edge.childRoomId)}
                                    source={doorsOf(edge.sourceRoomId)}
                                    doors={doorsOf(edge.childRoomId)}
                                    options={edge.options}
                                    selected={mappings.find(row => row.childRoomId === edge.childRoomId)}
                                    portal={portal}
                                    onChange={option => {
                                        setMappings(rows => [
                                            ...rows.filter(row => row.childRoomId !== edge.childRoomId),
                                            {...option, childRoomId: edge.childRoomId}
                                        ]);
                                        setError('');
                                    }}
                                />
                            ))}
                        </div>
                    )}
                </div>
            </DialogShellBody>
        );
    const choice = choices[active];
    const selected = choice && templates.find(row => row.id === choice.id);
    return (
        <DialogShellBody
            title={tr('batchTitle')}
            help={tr('batchHelp')}
            back={back}
            flush
            note={
                busy ? (
                    <span role="status">{tr('loading')}</span>
                ) : error ? (
                    <span className="text-danger-ink" role="alert">
                        {error}
                    </span>
                ) : (
                    <span>{tr('batchChosenCount', {count: chosenCount})}</span>
                )
            }
            primary={{label: tr('batchPreview'), disabled: busy || !chosenCount || signal.aborted, onClick: check, data: {'data-batch-replacement-check': ''}}}
        >
            <div className="flex min-h-0 flex-1 flex-col" data-room-batch-replacement="">
                <div
                    className="flex max-h-28 shrink-0 flex-wrap gap-1.5 overflow-y-auto border-b border-line px-5 py-2"
                    role="tablist"
                    aria-label={tr('batchRooms')}
                >
                    {project.rooms.map(room => {
                        const picked = choices[room.id]?.id ? templates.find(row => row.id === choices[room.id]!.id) : undefined;
                        return (
                            <Button
                                key={room.id}
                                size="sm"
                                role="tab"
                                aria-selected={room.id === active}
                                variant={room.id === active ? 'secondary' : 'ghost'}
                                data-batch-room={room.id}
                                title={picked ? templateTitle(picked) : undefined}
                                onClick={() => setActive(room.id)}
                            >
                                <span className="truncate">{roomTitle(project, room, templates)}</span>
                                {picked && (
                                    <>
                                        <Check className="text-accent-ink" />
                                        <span className="sr-only">{templateTitle(picked)}</span>
                                    </>
                                )}
                            </Button>
                        );
                    })}
                </div>
                {activeRoom ? (
                    <RoomBrowser
                        key={active + ':' + reset}
                        templates={templates}
                        families={false}
                        autoPick={false}
                        selectedId={choice?.id ?? null}
                        summary={selected && sizeLabel(selected)}
                        focusSearch={false}
                        getBlockedReason={blockedFor(active)}
                        onSelect={template => {
                            if (template)
                                setChoices(values =>
                                    values[active]?.id === template.id
                                        ? values
                                        : {...values, [active]: {id: template.id, rotation: values[active]?.rotation ?? activeRoom.tile?.rotation ?? 0}}
                                );
                        }}
                        details={() =>
                            choice ? (
                                <div className="grid gap-2 border-t border-line pt-3">
                                    <RoomRotationField
                                        turns={[...new Set([activeRoom.tile?.rotation ?? 0, 0, 90, 180, 270])]}
                                        value={choice.rotation}
                                        onChange={rotation => setChoices(values => ({...values, [active]: {...values[active]!, rotation}}))}
                                    />
                                    <Button
                                        size="sm"
                                        variant="ghost"
                                        className="justify-self-start"
                                        data-batch-keep=""
                                        onClick={() => {
                                            setChoices(values => {
                                                const next = {...values};
                                                delete next[active];
                                                return next;
                                            });
                                            setReset(value => value + 1);
                                        }}
                                    >
                                        {tr('batchKeepThis')}
                                    </Button>
                                </div>
                            ) : null
                        }
                    />
                ) : null}
            </div>
        </DialogShellBody>
    );
}
