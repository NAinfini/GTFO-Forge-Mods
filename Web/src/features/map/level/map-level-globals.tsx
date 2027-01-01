import {mapControlChoices, mapControlsVisible, mapGroupProps} from '../../../forge/map/map-fields.ts';

import {MapField} from '../inspector/map-fields.tsx';
/** Level values share stable registered declarations through explicit card selections. */
import {useState} from 'react';
import {Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {errorMessage} from '../../../forge/json.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {openDialog} from '../../../shared/ui/dialog-host.tsx';
import {Checkbox} from '../../../shared/ui/checkbox.tsx';
import type {MapProject} from '../../../forge/map/map-types.ts';
import {
    levelGlobalInitial,
    levelGlobals,
    levelGlobalUses,
    levelVariableUseBinding,
    levelVariableUsesBinding,
    levelVariableBindingKey,
    newLevelVariableId,
    addLevelVariable,
    editLevelVariable,
    removeLevelVariable,
    variableInitialMatches,
    variableResourceKind,
    type MapVariable,
    type VariableValueType
} from '../../../forge/map/map-variables.ts';
import {behaviorDisplayName} from '../../../forge/behavior-name.ts';
import {resourceReferenceFromValue} from '../../logic/resource-selection.ts';
import {LevelGlobalResourceDefault} from './map-level-global-resource.tsx';
import {MapPanelSection as Section} from '../map-info.tsx';

import {ListDetail, ListDetailDialog, ListDetailEmpty, ListDetailPane, listDetailDialogClass, type ListDetailGroup} from '../inspector/map-list-detail.tsx';
import type {MapState} from '../state/map-state.ts';
import {sameEdition} from '../state/edition.ts';

const ts = (key: string, params?: Record<string, unknown>) => t('mapShell.' + key, params as never);
const typeName = (type: VariableValueType | null) =>
    type ? mapControlChoices('map-level-globals.levelGlobalTypeLabel').find(row => row.value === type)!.label : ts('levelGlobalTypeUnset');

function initialText(row: MapVariable): string {
    const value = levelGlobalInitial(row);
    if (row.type === 'flag') return ts(value === true ? 'levelGlobalFlagOn' : 'levelGlobalFlagOff');
    if (row.type === 'text') return value ? `“${String(value)}”` : t('mapLevel.levelGlobalTextEmpty');
    if (row.type === 'entity' || row.type.startsWith('handle')) return t('mapLevel.levelGlobalEntityEmpty');
    if (variableResourceKind(row.type)) return t(value ? 'mapLevel.levelGlobalResourceDefault' : 'mapLevel.levelGlobalResourceUnset');
    return String(value);
}

/** A new registration has an opaque identity and an independently editable display name. */
type EditGlobals = (edit: (project: MapProject) => void) => boolean;
function addLevelGlobal(change: EditGlobals): string | null {
    let id = '';
    return change(next => {
        id = addLevelVariable(next);
    })
        ? id
        : null;
}
/** An explicit registration binds the displayed group of cards, never later namesakes. */
function registerLevelGlobal(project: MapProject, change: EditGlobals, uses: readonly Use[]): string | null {
    const declaration = uses[0].declaration,
        type = declaration.type ?? 'number';
    const initial = variableInitialMatches(type, declaration.initial) ? (declaration.initial as MapVariable['initial']) : null,
        id = newLevelVariableId();
    const base = declaration.name;
    let name = base,
        n = 2;
    while (project.variables.some(row => row.name === name)) {
        const suffix = ` (${n++})`;
        name = base + suffix;
    }
    return change(next => {
        next.variables = [...next.variables, {id, name, scope: 'level', type, initial, bindings: uses.map(levelVariableUseBinding)}];
    })
        ? id
        : null;
}

/** 关卡设置里那一行的摘要：登记了几个，还有几个行为里用到、没登记的名字。 */
export function levelGlobalsSummary(project: NonNullable<MapState['doc']['project']>): string {
    const count = levelGlobals(project).length,
        unregistered = unregisteredUses(project).length;
    const registered = count ? t('mapLevel.levelGlobalCount', {count}) : t('mapLevel.levelGlobalsEmpty');
    return unregistered ? registered + ' · ' + t('mapLevel.levelGlobalUnregisteredCount', {count: unregistered}) : registered;
}
type Use = ReturnType<typeof levelGlobalUses>[number];
/** Unbound cards are grouped by label for presentation only; registering is an explicit choice. */
function unregisteredUses(project: NonNullable<MapState['doc']['project']>): Use[] {
    return levelGlobalUses(project).filter(use => !levelGlobals(project).some(row => levelVariableUsesBinding(row, levelVariableUseBinding(use))));
}
function globalSummary(row: MapVariable, uses: readonly Use[]): string {
    if (row.bindings === undefined) return t('mapLevel.levelGlobalBindingsRequired');
    const mine = uses.filter(use => levelVariableUsesBinding(row, levelVariableUseBinding(use))),
        mismatched = mine.some(use => use.declaration.type !== row.type);
    return `${typeName(row.type)} · ${initialText(row)} · ${mismatched ? t('mapLevel.levelGlobalMismatch') : mine.length ? t('mapLevel.levelGlobalUsedBy', {count: mine.length}) : t('mapLevel.levelGlobalUnused')}`;
}
const UNREGISTERED = 'unregistered:';

/** 打开关卡全局值弹窗；`initialId` 是一开始选中的全局值。 */
export function openLevelGlobals(store: MapState, initialId: string | null = null) {
    void openDialog(store.signal, finish => <LevelGlobalsDialog store={store} initialId={initialId} close={() => finish(null)} />, {
        size: 'lg',
        className: listDetailDialogClass
    });
}

function LevelGlobalsDialog({store, initialId, close}: {store: MapState; initialId: string | null; close: () => void}) {
    const [original] = useState(() => store.doc.project),
        [project, setProject] = useState(() => (original ? structuredClone(original) : null)),
        [error, setError] = useState('');
    if (!project) return null;
    const change: EditGlobals = edit => {
        const next = {...project, variables: structuredClone(project.variables)};
        try {
            edit(next);
        } catch (failure) {
            setError(errorMessage(failure));
            return false;
        }
        setProject(next);
        setError('');
        return true;
    };
    const save = () => {
        if (!sameEdition(store.doc.project, original)) {
            setError(t('mapGameUi.theProjectChangedReopenThisView'));
            return;
        }
        if (
            store.change(next => {
                next.variables = structuredClone(project.variables);
            })
        )
            close();
    };
    return (
        <ListDetailDialog title={t('mapLevel.levelGlobals')} close={close} error={error || undefined} primary={{label: t('mapInspector.save'), onClick: save}}>
            <LevelGlobalsEditor project={project} change={change} initialId={initialId} />
        </ListDetailDialog>
    );
}

function LevelGlobalsEditor({project, change, initialId}: {project: MapProject; change: EditGlobals; initialId: string | null}) {
    // The selection follows stable registration identity through display-name edits.
    const [picked, setPicked] = useState(initialId);
    const globals = levelGlobals(project),
        uses = levelGlobalUses(project),
        unbound = unregisteredUses(project);
    const unregistered = [...new Map(unbound.map(use => [use.declaration.name, use])).values()];
    const ids = [...globals.map(row => row.id), ...unregistered.map(use => UNREGISTERED + use.declaration.name)];
    const selected = picked !== null && ids.includes(picked) ? picked : (ids[0] ?? null);
    const row = globals.find(entry => entry.id === selected),
        pending = unregistered.find(use => UNREGISTERED + use.declaration.name === selected);
    const groups: ListDetailGroup[] = [
        {
            id: 'registered',
            title: t('mapLevel.levelGlobals'),
            rows: globals.map(entry => ({id: entry.id, title: entry.name, secondary: globalSummary(entry, uses), attrs: {'data-level-global': entry.id}})),
            add: {
                label: t('mapLevel.levelGlobalAdd'),
                onClick: () => {
                    const id = addLevelGlobal(change);
                    if (id) setPicked(id);
                }
            },
            empty: t('mapLevel.levelGlobalsEmpty')
        },
        ...(unregistered.length
            ? [
                  {
                      id: 'unregistered',
                      title: t('mapLevel.levelGlobalUnregistered'),
                      rows: unregistered.map(use => ({
                          id: UNREGISTERED + use.declaration.name,
                          title: use.declaration.name,
                          secondary: behaviorDisplayName(use.document),
                          attrs: {'data-unregistered-global': use.declaration.name}
                      }))
                  }
              ]
            : [])
    ];
    return (
        <ListDetail label={t('mapLevel.levelGlobals')} groups={groups} selected={selected} onSelect={setPicked}>
            {row ? (
                <LevelGlobalDetail
                    project={project}
                    change={change}
                    row={row}
                    removed={() => setPicked(ids[ids.indexOf(row.id) + 1] ?? ids[ids.indexOf(row.id) - 1] ?? null)}
                />
            ) : pending ? (
                <ListDetailPane
                    label={pending.declaration.name}
                    title={pending.declaration.name}
                    status={typeName(pending.declaration.type)}
                    data-unregistered-detail={pending.declaration.name}
                >
                    <UsedBy uses={unbound.filter(use => use.declaration.name === pending.declaration.name)} type={pending.declaration.type} />
                    <Button
                        className="justify-self-start"
                        onClick={() => {
                            const id = registerLevelGlobal(
                                project,
                                change,
                                unbound.filter(use => use.declaration.name === pending.declaration.name)
                            );
                            if (id) setPicked(id);
                        }}
                    >
                        {t('mapLevel.levelGlobalRegister')}
                    </Button>
                </ListDetailPane>
            ) : (
                <ListDetailEmpty>
                    <p className="map-help">{t('mapLevel.levelGlobalsEmpty')}</p>
                </ListDetailEmpty>
            )}
        </ListDetail>
    );
}

function UsedBy({uses, type}: {uses: readonly Use[]; type: VariableValueType | null}) {
    return (
        <Section {...mapGroupProps('mapLevel.levelGlobalBehaviors')} count={uses.length || undefined}>
            {uses.length ? (
                <ul className="map-row-list">
                    {uses.map(use => (
                        <li key={levelVariableBindingKey(levelVariableUseBinding(use))}>
                            <span className="map-row-main">
                                <span>{behaviorDisplayName(use.document)}</span>
                                {use.declaration.type !== type ? (
                                    <small>{t('mapLevel.levelGlobalUseMismatch', {type: typeName(use.declaration.type)})}</small>
                                ) : null}
                            </span>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="map-help">{t('mapLevel.levelGlobalNoBehaviors')}</p>
            )}
        </Section>
    );
}

function LevelGlobalDetail({project, change, row, removed}: {project: MapProject; change: EditGlobals; row: MapVariable; removed: () => void}) {
    const id = row.id,
        resourceKind = variableResourceKind(row.type);
    const resourceDefault = (value: MapVariable) => resourceReferenceFromValue(value.initial) ?? null;
    const others = project.variables.filter(entry => entry !== row),
        uses = levelGlobalUses(project);
    const update = (edit: (target: MapVariable) => void) =>
        change(next => {
            const target = next.variables.find(entry => entry.id === id);
            if (target) edit(target);
        });
    const remove = () => {
        if (change(next => removeLevelVariable(next, id))) removed();
    };
    const patch = (value: Parameters<typeof editLevelVariable>[2]) => change(next => void editLevelVariable(next, id, value));
    return (
        <ListDetailPane
            label={row.name}
            title={row.name}
            status={globalSummary(row, levelGlobalUses(project))}
            data-level-global-detail={id}
            actions={
                <IconButton
                    variant="destructive-ghost"
                    label={t('mapLevel.levelGlobalDelete') + ' ' + row.name}
                    icon={<Trash2 />}
                    size="icon-sm"
                    data-delete-level-global="true"
                    onClick={remove}
                />
            }
        >
            <MapField
                control="map-level-globals.levelGlobalName"
                value={row.name}
                validate={text => (others.some(entry => entry.name === text) ? t('mapLevel.levelGlobalNameTaken') : null)}
                onCommit={name => patch({name})}
            />
            <MapField
                control="map-level-globals.levelGlobalTypeLabel"
                value={row.type}
                onCommit={type => patch({type: type as VariableValueType, initial: null})}
            />
            {mapControlsVisible('map-level-globals.visible.1', {row}) ? (
                <MapField control="map-level-globals.levelGlobalInitial" value={Number(levelGlobalInitial(row))} onCommit={value => patch({initial: value})} />
            ) : mapControlsVisible('map-level-globals.visible.2', {row}) ? (
                <MapField
                    control="map-level-globals.levelGlobalInitialOn"
                    value={levelGlobalInitial(row) === true}
                    onCommit={value => patch({initial: value})}
                />
            ) : mapControlsVisible('map-level-globals.visible.3', {row}) ? (
                <MapField
                    control="map-level-globals.levelGlobalInitial.2"
                    value={String(levelGlobalInitial(row))}
                    onCommit={value => patch({initial: value})}
                />
            ) : resourceKind ? (
                <LevelGlobalResourceDefault
                    kind={resourceKind}
                    label={t('mapLevel.levelGlobalResourceDefault')}
                    value={resourceDefault(row)}
                    project={project}
                    onChange={value => patch({initial: value})}
                />
            ) : (
                <p className="map-help">{t(row.type === 'entity' ? 'mapLevel.levelGlobalEntityInitial' : 'mapLevel.levelGlobalHandleInitial')}</p>
            )}
            <Section {...mapGroupProps('mapLevel.levelGlobalBehaviors')}>
                {row.bindings === undefined ? (
                    <>
                        <p role="alert">{t('mapLevel.levelGlobalBindingsRequired')}</p>
                        <Button
                            variant="secondary"
                            onClick={() =>
                                update(target => {
                                    target.bindings = [];
                                })
                            }
                        >
                            {t('mapLevel.levelGlobalKeepUnused')}
                        </Button>
                    </>
                ) : null}
                <ul className="map-row-list">
                    {uses.map(use => {
                        const binding = levelVariableUseBinding(use),
                            key = levelVariableBindingKey(binding),
                            checked = levelVariableUsesBinding(row, binding);
                        const occupied = others.some(other => levelVariableUsesBinding(other, binding));
                        return (
                            <li key={key}>
                                <label className="flex items-center gap-2">
                                    <Checkbox
                                        checked={checked}
                                        disabled={occupied && !checked}
                                        onCheckedChange={selected =>
                                            update(target => {
                                                target.bindings = selected
                                                    ? [...(target.bindings ?? []), binding]
                                                    : (target.bindings ?? []).filter(value => levelVariableBindingKey(value) !== key);
                                            })
                                        }
                                    />
                                    <span>
                                        {behaviorDisplayName(use.document)} · {use.declaration.name}
                                    </span>
                                    {use.declaration.type !== row.type ? (
                                        <small>{t('mapLevel.levelGlobalUseMismatch', {type: typeName(use.declaration.type)})}</small>
                                    ) : null}
                                </label>
                            </li>
                        );
                    })}
                </ul>
                {(row.bindings ?? [])
                    .filter(binding => !uses.some(use => levelVariableBindingKey(levelVariableUseBinding(use)) === levelVariableBindingKey(binding)))
                    .map(binding => (
                        <div key={levelVariableBindingKey(binding)} className="flex items-center gap-2">
                            <span>{t('mapLevel.levelGlobalBindingMissing')}</span>
                            <Button
                                variant="secondary"
                                onClick={() =>
                                    update(target => {
                                        target.bindings = (target.bindings ?? []).filter(
                                            value => levelVariableBindingKey(value) !== levelVariableBindingKey(binding)
                                        );
                                    })
                                }
                            >
                                {t('mapLevel.levelGlobalDelete')}
                            </Button>
                        </div>
                    ))}
            </Section>
        </ListDetailPane>
    );
}
