import {lazy, Suspense, useEffect, useMemo, useRef, useState} from 'react';
import {useLocation, useRouter} from '@tanstack/react-router';
import {Button} from '../../shared/ui/button.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {LoadingCard} from '../../shared/ui/loading-state.tsx';
import {Tooltip, TooltipContent, TooltipTrigger} from '../../shared/ui/tooltip.tsx';
import {SelectField, type SelectItem} from '../../shared/ui/select.tsx';
import {Checkbox} from '../../shared/ui/checkbox.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {PanelWarning} from '../../shared/ui/panel-section.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {DialogShellBody, openDialogShell} from '../../shared/editor/dialog-shell.tsx';
import {UseInLevelReturn, useLevelText as tr} from '../../shared/editor/use-in-level.tsx';
import {readUseInLevel, type UseInLevelIntent} from '../../shared/editor/use-in-level-intent.ts';
import {parseUrlSearch} from '../../shared/lib/url-search.ts';
import {getLanguage, t, localized} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {mapLocation, mapLocationUrl} from '../../forge/page-routes.ts';
import {mapObjectChoiceSpec, mapObjectChoices} from '../../forge/map/map-object-choices.ts';
import {mapLevelObjectCategories, type LevelObjectSpec} from '../../forge/map/map-level-objects.ts';
import {roomExitStates} from '../../forge/map/map-room-layout.ts';
import {zoneTitle} from '../../forge/map/map-zone-alias.ts';
import {officialEnemyType, authoredEnemyBlock} from '../../forge/map/map-enemy-mounts.ts';
import {authoredEnemyCandidate, placeAuthoredEnemy} from '../../forge/map/map-enemy-candidates.ts';
import {enemyPlacementWays} from '../../forge/enemy/enemy-placement.ts';
import {createNativeEditingView} from '../../forge/map/map-native-authoring.ts';
import {assignEnemyToWave} from '../../forge/map/map-wave-assign.ts';
import {listedMapWaveResources, mapWaveResources, type MapWaveResource} from '../../forge/map/map-wave-resources.ts';
import type {NativeGameData} from '../../forge/map/map-native-types.ts';
import {createSystemObject} from '../../forge/map/map-system-objects.ts';
import {placeFixedItem, useFixedEnemy} from '../../forge/map/map-fixed-placement.ts';
import {isSentryTool, lockSentryTool} from '../../forge/map/map-sentry-equipment.ts';
import {createSourcePlacedModel, makePlacedModelId} from '../../forge/map/map-placed-model.ts';
import {isConsumableProject} from '../../forge/equipment/workshop-data.ts';
import {equipmentReferenceKey, namedEquipmentReference} from '../../forge/rundown-equipment-reference.ts';
import {mountDefinition, mountInputValue} from '../../forge/map/map-mounts.ts';
import {behaviorTarget} from './map-behavior-host.ts';
import {roomTitle} from '../../forge/map/map-room-title.ts';
import {objectAddress} from '../../forge/map/map-object-host.ts';
import {behaviorTargetProblem} from '../logic/behavior-fit.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {MapState, useMapStore, type MapSelection} from './state/map-state.ts';
import {decodeSelection, encodeSelection} from './state/map-selection.ts';
import {levelObjectSelection} from '../../forge/map/map-selection.ts';
import {loadLevelWork, type LevelWorkContent} from './map-use-in-level-work.ts';
import {useLevelBehavior, useLevelSound} from './map-use-in-level-actions.ts';
import {errorMessage} from '../../forge/json.ts';
import {pickPointIn3d} from './place/map-point-placement.tsx';
import {sameEdition} from './state/edition.ts';

const InputFields = lazy(async () => {
    const [{BehaviorInputField}, {HostLevelContext}] = await Promise.all([import('../logic/logic-inspector.tsx'), import('../logic/logic-address-field.tsx')]);
    return {
        default: ({
            content,
            project,
            inputs,
            onChange
        }: {
            content: Extract<LevelWorkContent, {kind: 'behavior'}>;
            project: NonNullable<MapState['doc']['project']>;
            inputs: Record<string, JsonValue>;
            onChange: (id: string, value: JsonValue | undefined) => void;
        }) => (
            <HostLevelContext.Provider value={project}>
                {content.document.inputs?.map(input => (
                    <BehaviorInputField
                        key={input.id}
                        document={content.document}
                        input={input}
                        value={Object.hasOwn(inputs, input.id) ? inputs[input.id] : mountInputValue(content.document, {}, input)}
                        disabled={false}
                        onChange={value => onChange(input.id, value)}
                        onError={error => notify(errorMessage(error), {id: 'use-level-input'})}
                    />
                ))}
            </HostLevelContext.Provider>
        )
    };
});
interface Destination {
    target: string;
    count: number;
    yaw: number;
    position: [number, number, number];
    inputs: Record<string, JsonValue>;
    role: number;
    /** 坐标没填：关掉对话框后到 3D 里点地面，点到的房间与位置代替 `target` 与 `position`。 */
    pick?: boolean;
}
interface DestinationRow extends SelectItem {
    hint?: string;
    spec?: LevelObjectSpec;
    selection?: MapSelection;
    mount?: string;
    node?: string;
    event?: number;
    connector?: {roomId: string; doorwayId: string};
    wave?: MapWaveResource;
}

function destinationRows(state: MapState, intent: UseInLevelIntent, content: LevelWorkContent, waves: MapWaveResource[]): DestinationRow[] {
    const project = state.doc.project!;
    if (intent.purpose === 'connector') {
        const grid = state.doc.grid() ?? project;
        return grid.rooms.flatMap(room =>
            roomExitStates(grid, room, state.doc.roomProfile)
                .exits.filter(exit => exit.state === 'free')
                .map((exit, index) => ({
                    value: JSON.stringify([room.id, exit.exit.doorway.id]),
                    label: roomTitle(grid, room, state.doc.nativeTemplates) + ' · ' + tr('connector') + ' ' + (index + 1),
                    connector: {roomId: room.id, doorwayId: exit.exit.doorway.id}
                }))
        );
    }
    if (intent.purpose === 'wave')
        return listedMapWaveResources(project, waves).map(wave => ({
            value: wave.address,
            label: localized({zh: wave.nameZh, en: wave.name}),
            wave,
            disabled: !!wave.unreadable || !wave.enemyMembers || wave.enemyMembers.flatMap(row => row.roles).length >= 5,
            hint:
                wave.unreadable ??
                (!wave.enemyMembers ? tr('noDestination') : wave.enemyMembers.flatMap(row => row.roles).length >= 5 ? t('enemy.waveMemberFull') : undefined)
        }));
    if (intent.purpose === 'random-enemy') return project.zones.map(zone => ({value: zone.id, label: zoneTitle(project, zone.id)}));
    if (intent.purpose === 'shape')
        return (project.placedModels ?? []).map(model => ({
            value: model.id,
            label: model.name,
            selection: {type: 'model', id: model.id, roomId: model.roomId}
        }));
    if (intent.purpose === 'host') {
        if (content.kind !== 'behavior') return [];
        const specs: LevelObjectSpec[] = [
            {category: 'level', target: 'level', name: project.name},
            {category: 'player', target: 'player', name: t('map.behaviorHostPlayersName')},
            ...mapObjectChoices(project)
                .filter(row => mapLevelObjectCategories.some(category => category === row.category))
                .map(mapObjectChoiceSpec)
        ];
        return specs.map(spec => {
            const target = behaviorTarget(project, spec),
                address = spec.category === 'level' ? null : objectAddress(project, spec);
            const reason = address && 'reason' in address ? address.reason : target ? behaviorTargetProblem(content.document, target) : tr('noDestination');
            return {
                value: JSON.stringify([spec.category, spec.target]),
                label: spec.name,
                spec,
                selection: levelObjectSelection(state.doc.project!, spec),
                disabled: !!reason,
                hint: reason ?? undefined
            };
        });
    }
    if (intent.purpose === 'sound') {
        if (content.kind !== 'audio') return [];
        return project.mounts.flatMap(mount => {
            const document = mountDefinition(project, mount.behavior)?.document,
                host = project.levelObjects.find(row => row.id === mount.host);
            return document && host
                ? document.graph.nodes
                      .filter(node => node.capabilityId === 'forge.action.presentation.audio_play')
                      .map((node, index) => ({
                          value: JSON.stringify([mount.id, node.id]),
                          label: host.name + ' · ' + document.name + ' · ' + tr('sound') + ' ' + (index + 1),
                          mount: mount.id,
                          node: node.id,
                          spec: host,
                          selection: levelObjectSelection(state.doc.project!, host)
                      }))
                : [];
        });
    }
    if (intent.purpose === 'equipment') return [{value: 'equipment', label: tr('purpose.equipment')}];
    return project.rooms.map(room => ({
        value: room.id,
        label: roomTitle(project, room, state.doc.nativeTemplates),
        selection: {type: 'room', id: room.id, roomId: room.id}
    }));
}
function contentRefusal(intent: UseInLevelIntent, content: LevelWorkContent): string | undefined {
    if (content.kind === 'gear') {
        if (intent.purpose === 'consumable' && content.state.equipmentType !== 'consumable') return tr('notConsumable');
        if (intent.purpose === 'equipment' && isConsumableProject(content.state)) return tr('notEquipment');
        if (intent.purpose === 'sentry' && !isSentryTool(content.state, content.catalog)) return tr('notSentry');
    }
    if (content.kind === 'enemy') {
        const source = officialEnemyType(String(content.variant.enemy.sourceId));
        if (intent.purpose === 'fixed-enemy' && (!source?.spawnable || !source.family)) return tr('fixedUnsupported');
        if (intent.purpose === 'random-enemy' && !authoredEnemyCandidate(content.variant.enemy)) return tr('randomUnsupported');
        if (intent.purpose === 'wave' && !enemyPlacementWays(String(content.variant.enemy.sourceId)).includes('wave')) return tr('waveUnsupported');
    }
}
function sharedUses(state: MapState, content: LevelWorkContent, waves: MapWaveResource[]): string[] {
    const project = state.doc.project!;
    if (content.kind === 'enemy') {
        const current = authoredEnemyBlock(project, content.variant.blockId);
        if (!current || JSON.stringify(current) === JSON.stringify(content.variant.enemy)) return [];
        const matches = (value: unknown) => typeof value === 'object' && value !== null && 'id' in value && value.id === content.variant.blockId;
        const memberSuffix = '/enemy/' + encodeURIComponent(content.variant.blockId);
        return [
            ...project.rooms.flatMap(room =>
                room.enemySpawns.filter(row => matches(row.typeId)).map(() => roomTitle(project, room, state.doc.nativeTemplates))
            ),
            ...project.zones.flatMap(zone => zone.enemies.filter(row => matches(row.typeId)).map(() => zoneTitle(project, zone.id))),
            ...waves
                .filter(wave => wave.enemyMembers?.some(member => member.id.endsWith(memberSuffix)))
                .map(wave => localized({zh: wave.nameZh, en: wave.name}))
        ];
    }
    if (content.kind === 'behavior') {
        const definition = project.behaviors?.definitions.find(row => row.document.id === content.document.id)?.document;
        if (!definition || JSON.stringify(definition) === JSON.stringify(content.document)) return [];
        const ids = new Set(project.behaviors?.references.filter(row => row.behavior === content.document.id).map(row => row.id));
        return project.mounts.filter(row => ids.has(row.behavior)).map(row => project.levelObjects.find(host => host.id === row.host)?.name ?? project.name);
    }
    return [];
}
function DestinationDialog({
    state,
    intent,
    content,
    waves,
    finish
}: {
    state: MapState;
    intent: UseInLevelIntent;
    content: LevelWorkContent;
    waves: MapWaveResource[];
    finish: (value: Destination | null) => void;
}) {
    useLanguage();
    const rows = useMemo(() => destinationRows(state, intent, content, waves), [state, intent, content, waves, getLanguage()]);
    const [target, setTarget] = useState(rows.find(row => !row.disabled)?.value ?? ''),
        [count, setCount] = useState('1'),
        [yaw, setYaw] = useState('0'),
        [position, setPosition] = useState(['', '', '']),
        [inputs, setInputs] = useState<Record<string, JsonValue>>({}),
        [scope, setScope] = useState(false),
        [role, setRole] = useState('');
    const selected = rows.find(row => row.value === target),
        refusal = contentRefusal(intent, content),
        uses = sharedUses(state, content, waves);
    const roles = ([0, 2, 3, 4, 1] as const).filter(role => !selected?.wave?.enemyMembers?.some(member => member.roles.includes(role)));
    // 要放进房间的东西：坐标空着就到 3D 里点地面，填了就照填的坐标放。
    const positioned = ['fixed-enemy', 'decoration', 'sentry', 'consumable'].includes(intent.purpose),
        pick = positioned && position.every(value => !value.trim());
    const numbers =
        Number.isSafeInteger(Number(count)) &&
        Number(count) > 0 &&
        Number.isFinite(Number(yaw)) &&
        yaw.trim() !== '' &&
        (pick || position.every(value => value.trim() !== '' && Number.isFinite(Number(value))));
    const reason = refusal || selected?.hint || (!selected ? tr('noDestination') : undefined);
    const disabled = !!refusal || !selected || selected.disabled || !numbers || (uses.length > 0 && !scope);
    const label =
        intent.purpose === 'connector'
            ? 'connector'
            : intent.purpose === 'host'
              ? 'host'
              : intent.purpose === 'sound'
                ? 'sound'
                : intent.purpose === 'wave'
                  ? 'wave'
                  : intent.purpose === 'shape'
                    ? 'host'
                    : intent.purpose === 'random-enemy'
                      ? 'zone'
                      : 'room';
    return (
        <DialogShellBody
            title={tr('title', {name: intent.work.name})}
            help={tr('purpose.' + intent.purpose)}
            footer
            onCancel={() => finish(null)}
            primary={{
                label: pick ? t('mapPlacement.pickIn3d') : tr('apply'),
                disabled,
                onClick: () =>
                    finish({
                        target,
                        count: Number(count),
                        yaw: Number(yaw),
                        position: position.map(Number) as [number, number, number],
                        inputs,
                        role: Number(role || roles[0] || 0),
                        pick
                    }),
                data: {'data-use-level-apply': ''}
            }}
        >
            <div className="grid min-w-0 gap-4" data-use-level-destination={intent.purpose}>
                <p className="m-0 text-ui-sm text-fg-2">{tr('source', {name: intent.work.name})}</p>
                {refusal && <PanelWarning>{refusal}</PanelWarning>}
                {rows.length > 0 ? (
                    <SelectField searchable label={tr(label)} value={target} onValueChange={setTarget} items={rows} />
                ) : (
                    <PanelWarning>{tr('noDestination')}</PanelWarning>
                )}
                {intent.purpose === 'fixed-enemy' || intent.purpose === 'random-enemy' ? (
                    <label className="grid gap-1 text-ui-sm">
                        {tr('count')}
                        <Input type="number" min={1} step={1} value={count} data-use-level-count="" onChange={event => setCount(event.currentTarget.value)} />
                    </label>
                ) : null}
                {positioned && (
                    <>
                        <fieldset className="grid grid-cols-3 gap-2">
                            <legend className="mb-1 text-ui-sm">{tr('position')}</legend>
                            {position.map((value, index) => (
                                <label key={index} className="grid gap-1 text-ui-sm">
                                    {['X', 'Y', 'Z'][index]}
                                    <Input
                                        type="number"
                                        step="any"
                                        value={value}
                                        aria-label={['X', 'Y', 'Z'][index]}
                                        onChange={event => {
                                            // 更新函数可能在事件结束后才跑，那时 currentTarget 已是 null：先把值取出来。
                                            const next = event.currentTarget.value;
                                            setPosition(old => old.map((entry, at) => (at === index ? next : entry)));
                                        }}
                                    />
                                </label>
                            ))}
                        </fieldset>
                        <label className="grid gap-1 text-ui-sm">
                            {tr('yaw')}
                            <Input type="number" step="any" value={yaw} data-use-level-yaw="" onChange={event => setYaw(event.currentTarget.value)} />
                        </label>
                    </>
                )}
                {intent.purpose === 'wave' && (
                    <SelectField
                        label={tr('role')}
                        value={role || String(roles[0] ?? '')}
                        onValueChange={setRole}
                        items={roles.map(value => ({value: String(value), label: t('mapWaves.list.role.' + value)}))}
                    />
                )}
                {content.kind === 'model' && (
                    <PanelWarning tone={content.gameReady ? 'info' : 'warn'}>{tr(content.gameReady ? 'gameAvailable' : 'previewOnly')}</PanelWarning>
                )}
                {content.kind === 'behavior' && (
                    <Suspense fallback={<LoadingCard label={tr('loading')} className="min-h-0 py-2" />}>
                        <InputFields
                            content={content}
                            project={state.doc.project!}
                            inputs={inputs}
                            onChange={(id, value) =>
                                setInputs(old => {
                                    const next = {...old};
                                    if (value === undefined) delete next[id];
                                    else next[id] = value;
                                    return next;
                                })
                            }
                        />
                    </Suspense>
                )}
                {intent.purpose === 'sound' && <p className="m-0 text-ui-sm text-fg-3">{tr('soundScope')}</p>}
                {uses.length > 0 && (
                    <div className="grid gap-2">
                        <PanelWarning>{tr('updateScope', {uses: uses.length})}</PanelWarning>
                        <ul className="my-1 pl-5 text-ui-sm">
                            {uses.map((name, index) => (
                                <li key={index}>{name}</li>
                            ))}
                        </ul>
                        <label className="flex items-center gap-2 text-ui-sm">
                            <Checkbox checked={scope} onCheckedChange={setScope} />
                            {tr('confirmScope')}
                        </label>
                    </div>
                )}
                <Tooltip disabled={!(disabled && reason)}>
                    <TooltipTrigger render={<span className="text-ui-sm text-fg-3" />}>
                        {tr(
                            intent.work.kind === 'gear' && intent.purpose === 'equipment'
                                ? 'liveEquipment'
                                : intent.work.kind === 'model'
                                  ? 'followsModel'
                                  : 'locked'
                        )}
                    </TooltipTrigger>
                    <TooltipContent>{reason}</TooltipContent>
                </Tooltip>
            </div>
        </DialogShellBody>
    );
}

/** Apply the confirmed workshop use through the existing map document writers. */
async function applyDestination(
    state: MapState,
    intent: UseInLevelIntent,
    content: LevelWorkContent,
    choice: Destination,
    waves: MapWaveResource[],
    data?: NativeGameData
): Promise<{selection?: MapSelection; equipment?: string}> {
    const project = state.doc.project!,
        row = destinationRows(state, intent, content, waves).find(row => row.value === choice.target);
    if (!row || row.disabled) throw Error(row?.hint ?? tr('noDestination'));
    const refused = contentRefusal(intent, content);
    if (refused) throw Error(refused);
    let selection = row.selection,
        changed = false;
    if (content.kind === 'room') {
        if (!row.connector) throw Error(tr('missing'));
        const before = new Set(project.rooms.map(room => room.id));
        await state.addRoomFromLibrary({
            from: row.connector,
            copy: {id: intent.work.id + '@' + intent.work.revision, name: intent.work.name, project: content.project}
        });
        if (!state.doc.project?.rooms.some(room => !before.has(room.id))) throw Error(tr('missing'));
        selection = state.sel.selection ?? undefined;
        changed = true;
    } else if (content.kind === 'enemy') {
        if (intent.purpose === 'wave') {
            if (!row.wave || !data) throw Error(tr('missing'));
            const result = await assignEnemyToWave({
                project,
                levelId: state.doc.expeditionId!,
                wave: row.wave,
                data,
                variant: content.variant,
                role: choice.role as 0 | 1 | 2 | 3 | 4,
                save: async next => {
                    changed = state.change(current => Object.assign(current, next));
                    if (!changed) throw Error(tr('changed'));
                    await state.doc.flushAndAssert(state.doc.documentId!);
                }
            });
            selection = {type: 'level-row', id: 'reinforcements/' + result.wave.composition!.id};
        } else if (intent.purpose === 'random-enemy') {
            const result = placeAuthoredEnemy(project, choice.target, content.variant, undefined, choice.count);
            selection = {type: 'enemy-budget', id: result.budget, zoneId: choice.target};
            changed = state.change(current => Object.assign(current, result.project), {select: selection});
        } else {
            selection = {type: 'enemy', id: '', roomId: choice.target};
            const target = selection;
            changed = state.change(
                next => {
                    target.id = useFixedEnemy(next, content.variant, choice.target, choice.count, choice.position, choice.yaw)[0]!;
                },
                {select: target, frame: true}
            );
        }
    } else if (content.kind === 'gear') {
        const reference = namedEquipmentReference({kind: 'workshop', documentKey: intent.work.id}, content.state.name);
        if (intent.purpose === 'equipment') {
            changed = state.setRundownField(next => {
                if (!(next.weapons ?? []).some(item => equipmentReferenceKey(item) === equipmentReferenceKey(reference)))
                    next.weapons = [...(next.weapons ?? []), reference];
            });
            return {equipment: equipmentReferenceKey(reference)};
        }
        if (intent.purpose === 'consumable') {
            // 定点物品按精确来源引用绑定（与地图物品来源选择同一条路），随地图包内嵌其 Item 行。
            if (!isConsumableProject(content.state)) throw Error(tr('notConsumable'));
            const amount = content.state.amount?.max ?? 0;
            state.setRundownField(next => {
                if (!(next.weapons ?? []).some(item => equipmentReferenceKey(item) === equipmentReferenceKey(reference)))
                    next.weapons = [...(next.weapons ?? []), reference];
            });
            const placedAt = {type: 'fixed-item' as const, id: '', roomId: choice.target};
            selection = placedAt;
            changed = state.change(
                next => {
                    placedAt.id = placeFixedItem(next, choice.target, {kind: 'item', itemId: content.state.blockId, amount, reference}, choice.position);
                },
                {select: placedAt, frame: true}
            );
        } else {
            const object = createSystemObject('sentry', content.state.name, {roomId: choice.target});
            object.position = choice.position;
            object.yaw = choice.yaw;
            object.tool = await lockSentryTool({reference, name: content.state.name, source: 'user', state: content.state}, content.catalog);
            selection = {type: 'system-object', id: object.id, roomId: choice.target};
            changed = state.change(
                next => {
                    (next.systemObjects ??= []).push(object);
                },
                {select: selection, frame: true}
            );
        }
    } else if (content.kind === 'behavior') {
        if (!row.spec) throw Error(tr('missing'));
        const target = behaviorTarget(project, row.spec),
            reason = target && behaviorTargetProblem(content.document, target);
        if (!target || reason) throw Error(reason ?? tr('noDestination'));
        changed = state.change(
            next => {
                useLevelBehavior(next, row.spec!, content.document, choice.inputs);
            },
            {select: selection}
        );
        if (!selection) await state.clearSelection();
        state.openInspectorTab('when');
    } else if (content.kind === 'audio') {
        if (!row.mount || !row.node) throw Error(tr('missing'));
        changed = state.change(next => useLevelSound(next, row.mount!, row.node!, content.sound), {select: selection});
        state.openInspectorTab('when');
    } else {
        const source = {kind: 'composed' as const, reference: content.model.reference, snapshot: content.model};
        if (intent.purpose === 'shape') {
            changed = state.change(
                next => {
                    const model = next.placedModels!.find(model => model.id === choice.target)!;
                    delete model.model;
                    delete model.image;
                    model.source = source;
                },
                {select: selection}
            );
        } else {
            const model = createSourcePlacedModel(makePlacedModelId(), content.model.name, choice.target, source, choice.position);
            model.rotation[1] = choice.yaw;
            selection = {type: 'model', id: model.id, roomId: model.roomId};
            changed = state.change(
                next => {
                    (next.placedModels ??= []).push(model);
                },
                {select: selection, frame: true}
            );
        }
    }
    if (!changed) throw Error(tr('changed'));
    return {selection};
}

const sameSelection = (a: MapSelection, b: MapSelection) => a.type === b.type && 'id' in a && 'id' in b && a.id === b.id;
/** 从行为工坊来挂行为：不弹目标列表，平面图只点亮能挂的对象，点一个就挂上；整关与全体玩家没有画布上的点，放在这一条上。 */
function HostPick({
    state,
    intent,
    content,
    error,
    onError,
    onCancel,
    onPick
}: {
    state: MapState;
    intent: UseInLevelIntent;
    content: Extract<LevelWorkContent, {kind: 'behavior'}>;
    error: string;
    onError: (message: string) => void;
    onCancel: () => void;
    onPick: (row: DestinationRow) => Promise<void>;
}) {
    useLanguage();
    const [selection, project] = useMapStore(state, s => [s.sel.selection, s.doc.project] as const);
    const rows = useMemo(() => destinationRows(state, intent, content, []), [state, intent, content, project, getLanguage()]);
    const uses = useMemo(() => sharedUses(state, content, []), [state, content, project]);
    const [scope, setScope] = useState(false),
        [busy, setBusy] = useState(false),
        picked = useRef<MapSelection | null>(null);
    const use = (row: DestinationRow) => {
        if (busy || row.disabled || (uses.length > 0 && !scope)) return;
        setBusy(true);
        onError('');
        void onPick(row)
            .catch(failure => {
                if (!state.signal.aborted) onError(errorMessage(failure));
            })
            .finally(() => {
                if (!state.signal.aborted) setBusy(false);
            });
    };
    const clicked = selection ? rows.find(row => row.selection && sameSelection(row.selection, selection)) : undefined;
    const refused = selection && (!clicked ? tr('notHost') : clicked.disabled ? clicked.hint : undefined);
    useEffect(() => {
        if (!selection || picked.current === selection) return;
        picked.current = selection;
        if (clicked && !clicked.disabled) use(clicked);
    }, [selection]);
    const whole = rows.filter(row => row.spec?.category === 'level' || row.spec?.category === 'player');
    return (
        <div
            className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2"
            data-use-level-status={busy ? 'working' : 'picking'}
        >
            <span className="min-w-0 flex-1 text-ui-sm text-fg-2" data-use-level-pick="">
                {error || (refused ? tr('notHostNamed', {reason: refused}) : tr('pickHost', {name: intent.work.name}))}
            </span>
            {uses.length > 0 && (
                <label className="flex items-center gap-2 text-ui-sm">
                    <Checkbox checked={scope} onCheckedChange={setScope} />
                    {tr('confirmScope')}
                    <FieldHelp
                        text={
                            <>
                                {tr('updateScope', {uses: uses.length})}
                                <ul className="my-1 pl-5">
                                    {uses.map((name, index) => (
                                        <li key={index}>{name}</li>
                                    ))}
                                </ul>
                            </>
                        }
                    />
                </label>
            )}
            {whole.map(row => (
                <span key={row.value} className="inline-flex items-center gap-1">
                    <Button
                        variant="outline"
                        size="sm"
                        disabled={busy || row.disabled || (uses.length > 0 && !scope)}
                        data-use-level-host={row.spec!.category}
                        onClick={() => use(row)}
                    >
                        {row.spec!.category === 'level' ? tr('wholeLevel') : row.label}
                    </Button>
                    {row.disabled && row.hint && <FieldHelp text={row.hint} />}
                </span>
            ))}
            <Button variant="ghost" size="sm" disabled={busy} onClick={onCancel}>
                {tr('cancel')}
            </Button>
        </div>
    );
}

export function MapUseInLevel({state}: {state: MapState}) {
    const router = useRouter(),
        search = useLocation({select: location => location.searchStr}),
        intent = useMemo(() => readUseInLevel(search), [search]);
    const [project, documentId, expeditionId, ready] = useMapStore(
        state,
        state => [state.doc.project, state.doc.documentId, state.doc.expeditionId, state.doc.ready] as const
    );
    const raw = new URLSearchParams(search).get('useInLevel'),
        handled = useRef(''),
        [error, setError] = useState(''),
        [busy, setBusy] = useState(false),
        [attempt, setAttempt] = useState(0);
    const navigate = async (href: string) => {
        const url = new URL(href, location.origin);
        await router.navigate({to: url.pathname, search: parseUrlSearch(url.search) as never, replace: true});
    };
    useEffect(() => {
        if (!intent || !ready || !documentId || !project || !expeditionId || mapLocation(search).expeditionId !== expeditionId) return;
        if (handled.current === raw + ':' + attempt) return;
        handled.current = raw + ':' + attempt;
        if (intent.done) {
            const selected = intent.selection && decodeSelection(encodeSelection(intent.selection as MapSelection));
            void (selected ? state.setSelection(selected) : state.clearSelection())
                .then(() => {
                    if (intent.purpose === 'host' || intent.purpose === 'sound') state.openInspectorTab('when');
                })
                .catch(state.report);
            return;
        }
        setBusy(true);
        setError('');
        void (async () => {
            const content = await loadLevelWork(intent.work, state.signal);
            state.signal.throwIfAborted();
            const base = state.doc.project;
            let waves: MapWaveResource[] = [],
                data: NativeGameData | undefined;
            if (content.kind === 'enemy') {
                data = (await state.doc.native!.context()).data;
                waves = await mapWaveResources(expeditionId, base!, createNativeEditingView(base!, data), data, {origins: 'all'});
            }
            // The saved work is read: the bar names its source while the author picks where it goes.
            setBusy(false);
            if (intent.purpose === 'host' && content.kind === 'behavior') {
                const rows = destinationRows(state, intent, content, waves);
                state.view.setHostPick(rows.flatMap(row => (!row.disabled && row.selection ? [row.selection] : [])));
                await state.clearSelection();
                setPick({content});
                return;
            }
            const choice = await openDialogShell<Destination>(
                state.signal,
                finish => <DestinationDialog state={state} intent={intent} content={content} waves={waves} finish={finish} />,
                {size: 'md'}
            );
            if (!choice) {
                if (!state.signal.aborted) await navigate(intent.back);
                return;
            }
            if (!sameEdition(state.doc.project, base) || state.doc.expeditionId !== expeditionId) throw Error(tr('changed'));
            if (choice.pick) {
                pickPointIn3d(
                    state,
                    intent.work.name,
                    (roomId, position) => {
                        if (!state.doc.project?.rooms.some(room => room.id === roomId)) return false;
                        void loadLevelWork(intent.work, state.signal)
                            .then(() => finishUse(content, {...choice, target: roomId, position}, waves, data))
                            .catch(error => {
                                if (!state.signal.aborted) setError(errorMessage(error));
                            });
                        return true;
                    },
                    choice.target
                );
                return;
            }
            await loadLevelWork(intent.work, state.signal);
            await finishUse(content, choice, waves, data);
        })()
            .catch(error => {
                if (!state.signal.aborted) setError(errorMessage(error));
            })
            .finally(() => {
                if (!state.signal.aborted) setBusy(false);
            });
    }, [intent, ready, documentId, expeditionId, !!project, raw, attempt]);
    const finishUse = async (content: LevelWorkContent, choice: Destination, waves: MapWaveResource[], data?: NativeGameData) => {
        const result = await applyDestination(state, intent!, content, choice, waves, data);
        await state.doc.flushAndAssert(state.doc.documentId!);
        const href = result.equipment
            ? mapLocationUrl('rundown', state.doc.documentId!, undefined, 'equipment')
            : mapLocationUrl('editor', state.doc.documentId!, state.doc.expeditionId!);
        const url = new URL(href, location.origin);
        url.searchParams.set('useInLevel', JSON.stringify({...intent, done: true, ...(result.selection ? {selection: result.selection} : {})}));
        if (result.equipment) url.searchParams.set('equipmentSelection', result.equipment);
        await navigate(url.pathname + url.search);
    };
    const [pick, setPick] = useState<{content: Extract<LevelWorkContent, {kind: 'behavior'}>} | null>(null);
    useEffect(() => () => state.view.setHostPick(null), [state]);
    if (!raw) return null;
    if (!intent) return <PanelWarning tone="danger">{tr('invalidIntent')}</PanelWarning>;
    if (pick && !intent.done)
        return (
            <HostPick
                state={state}
                intent={intent}
                content={pick.content}
                error={error}
                onError={setError}
                onCancel={() => {
                    state.view.setHostPick(null);
                    void navigate(intent.back);
                }}
                onPick={async row => {
                    if (state.doc.expeditionId !== expeditionId) throw Error(tr('changed'));
                    await loadLevelWork(intent.work, state.signal);
                    await finishUse(pick.content, {target: row.value, count: 1, yaw: 0, position: [0, 0, 0], inputs: {}, role: 0}, []);
                    state.view.setHostPick(null);
                    setPick(null);
                }}
            />
        );
    return (
        <div
            className="flex min-w-0 shrink-0 flex-wrap items-center gap-2 border-b border-line bg-panel px-3 py-2"
            data-use-level-status={intent.done ? 'saved' : busy ? 'working' : 'pending'}
        >
            <span className="min-w-0 flex-1 text-ui-sm text-fg-2">
                {error || tr(intent.done ? 'done' : busy ? 'loading' : 'source', {name: intent.work.name})}
            </span>
            {error && (
                <Button variant="outline" size="sm" onClick={() => setAttempt(value => value + 1)}>
                    {t('common.action.retry')}
                </Button>
            )}
            <UseInLevelReturn back={intent.back} />
        </div>
    );
}
