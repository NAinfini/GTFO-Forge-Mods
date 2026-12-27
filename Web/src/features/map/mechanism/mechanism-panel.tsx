import {useEffect, useState} from 'react';
import {Blocks, Copy, Scissors, Trash2, Workflow} from 'lucide-react';
import {
    mapFeatureEdited,
    mapFeatureMessage,
    mapFeatureRemovalImpact,
    mapFeatureRows,
    mapFeatureSlotValue,
    mapFeatureValue,
    mechanismOf,
    type MapFeature
} from '../../../forge/map/map-features.ts';
import {mechanismFormOfValue} from '../../../forge/map/commands/map-mechanism-commands.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import {mechanismGate, mechanismSlotAsked, mechanismValueAsked} from '../../../forge/mechanism-library.ts';
import {mountDefinition} from '../../../forge/map/map-mounts.ts';
import {impactCodes, impactText} from '../../../forge/map/map-object-delete.ts';
import type {LevelObjectSpec} from '../../../forge/map/map-level-objects.ts';
import {templateCopy} from '../../../forge/template-library.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {DialogShell} from '../../../shared/editor/dialog-shell.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {confirm} from '../../../shared/ui/alert-dialog.tsx';
import {JumpLine, PanelCard} from '../level/panels/map-panel-card.tsx';
import {mechanismCatalog} from '../mechanism-catalog.ts';
import {useMapStore, type MapState} from '../state/map-state.ts';
import {MechanismMessageField, MechanismValueField, ReactorEventWaveLine} from './mechanism-fields.tsx';
import {reactorEventWaveMechanism} from '../../../forge/map/map-objective-checks.ts';
import {MechanismPlaceDialog} from './mechanism-form.tsx';
import {MechanismRowsField, rowArgsOf, rowDraftsComplete, rowDraftsOf, type RowDraft} from './mechanism-rows.tsx';
import {SlotField, type SlotItem} from './mechanism-slots.tsx';

const tr = (key: string, params?: Record<string, unknown>) => t('mapFeatures.' + key, params as never);

/** 已放下的机关：格子、数值、对外消息在这里改（即改即存，每次一笔撤销），流程图入口，复制、拆开、删除。 */
function MechanismPanelDialog({store, feature}: {store: MapState; feature: MapFeature}) {
    const project = store.doc.project!,
        catalog = mechanismCatalog(),
        mechanism = mechanismOf(catalog, feature.mechanism);
    const edited = mapFeatureEdited(project, feature, mechanism),
        [picking, setPicking] = useState(false),
        [drafts, setDrafts] = useState<Record<string, string | null>>({}),
        // 行还没填完整（新加的一行没选对象）时先留在这里，填完整那一刻才提交。
        [pendingRows, setPendingRows] = useState<RowDraft[] | null>(null),
        // 选项换成要装新部件的一项、而新部件要的值还没选（「指定一种敌人」还没选敌人）时，先留在这里，选好那个值时一起交。
        [pendingValues, setPendingValues] = useState<Record<string, JsonValue>>({});
    const valueOf = (id: string) =>
        pendingValues[id] !== undefined ? pendingValues[id] : mapFeatureValue(project, feature, mechanism.values.find(value => value.id === id)!, mechanism);
    const close = () => store.view.closeMechanism();
    const nothingEdited = !edited.slots.length && !edited.values.length && !edited.messages.length;
    const command = (id: string, args: Record<string, unknown>) => store.command(id, {feature: feature.id, ...args});
    // 改格子和数值可能要写原版效果，要先加载原版数据：走批量命令。
    const commandAsync = (id: string, args: Record<string, unknown>) =>
        store.commandBatch([{command: id, args: {feature: feature.id, ...args}}]).then(result => result.ok);
    const pendingArgs = (except?: string) => {
        const also = Object.fromEntries(
            Object.entries(pendingValues)
                .filter(([id]) => id !== except)
                .map(([id, row]) => [id, mechanismFormOfValue(row)])
        );
        return Object.keys(also).length ? {also} : {};
    };
    const objectsOf = (next: SlotItem[]) => next.flatMap(item => (item.kind === 'object' ? [{category: item.category, target: item.target}] : []));
    const valueField = (value: (typeof mechanism.values)[number]) => (
        <MechanismValueField
            key={value.id}
            store={store}
            value={value}
            current={valueOf(value.id)}
            onCommit={next =>
                void commandAsync('mechanism.setValue', {value: value.id, to: mechanismFormOfValue(next), ...pendingArgs(value.id)}).then(done =>
                    setPendingValues(done ? {} : {...pendingValues, [value.id]: next})
                )
            }
        />
    );
    const values = mechanism.values.filter(value => !edited.values.includes(value.id) && mechanismValueAsked(mechanism, value, valueOf));
    const commitMessage = (id: string, name: string | null) => {
        if (name !== null && !name.trim()) return;
        if (command('mechanism.setMessage', {message: id, ...(name === null ? {} : {name: name.trim()})})) setDrafts(({[id]: _, ...rest}) => rest);
    };
    const remove = () => {
        const impact = mapFeatureRemovalImpact(project, feature.id);
        const run = () =>
            store.undoableDelete(tr('removed', {name: feature.name}), () =>
                store.command('mechanism.remove', {feature: feature.id, confirm: impactCodes(impact)})
            );
        if (!impact.length) {
            run();
            return;
        }
        void confirm({title: tr('removeTitle', {name: feature.name}), message: impactText(impact), confirmLabel: tr('remove'), danger: true}).then(ok => {
            if (ok) run();
        });
    };
    const split = () =>
        void confirm({title: tr('splitTitle', {name: feature.name}), message: tr('splitMessage'), confirmLabel: tr('split')}).then(ok => {
            if (ok && command('mechanism.split', {})) close();
        });
    const openPart = (spec: LevelObjectSpec, documentId: string) => {
        close();
        void store.openObjectBehavior(spec, {documentId});
    };
    return (
        <DialogShell
            open={!picking}
            onOpenChange={open => {
                if (!open) close();
            }}
            size="md"
            title={feature.name}
            help={templateCopy(mechanism.description)}
        >
            <div className="grid min-w-0 gap-3" data-mechanism-panel={feature.id}>
                {!nothingEdited ? (
                    <p className="m-0 text-ui-sm text-warn" data-mechanism-edited="">
                        {tr('edited')}
                    </p>
                ) : null}
                {values.filter(mechanismGate).map(valueField)}
                {mechanism.slots
                    .filter(slot => mechanismSlotAsked(mechanism, slot, valueOf))
                    .map(slot => {
                        const items: SlotItem[] = mapFeatureSlotValue(project, feature, slot, mechanism).map(row => ({
                            kind: 'object',
                            category: row.category,
                            target: row.target,
                            name: row.name,
                            gone: row.gone
                        }));
                        const locked = edited.slots.includes(slot.id);
                        return (
                            <SlotField
                                key={slot.id}
                                store={store}
                                slot={slot}
                                items={items}
                                allowNew={false}
                                disabled={locked}
                                hint={locked ? tr('slotEdited') : undefined}
                                onPicking={setPicking}
                                onChange={next => {
                                    // 选项刚换成要挂在这个格子上的一项（触发方式改成门）、还没交上去：连同选项一起交。
                                    const [first] = Object.entries(pendingValues);
                                    void (
                                        first
                                            ? commandAsync('mechanism.setValue', {
                                                  value: first[0],
                                                  to: mechanismFormOfValue(first[1]),
                                                  ...pendingArgs(first[0]),
                                                  slots: {[slot.id]: objectsOf(next)}
                                              })
                                            : commandAsync('mechanism.setSlot', {slot: slot.id, objects: objectsOf(next)})
                                    ).then(done => {
                                        if (done && first) setPendingValues({});
                                    });
                                }}
                            />
                        );
                    })}
                {values.filter(value => !mechanismGate(value)).map(valueField)}
                {mechanism.id === reactorEventWaveMechanism ? (
                    <ReactorEventWaveLine
                        store={store}
                        objective={mapFeatureValue(project, feature, mechanism.values.find(value => value.id === 'objective')!)}
                        wave={mapFeatureValue(project, feature, mechanism.values.find(value => value.id === 'wave')!)}
                        leave={close}
                    />
                ) : null}
                {mechanism.rows ? (
                    <>
                        <MechanismRowsField
                            store={store}
                            catalog={catalog}
                            mechanism={mechanism}
                            rows={pendingRows ?? rowDraftsOf(mapFeatureRows(project, feature, mechanism))}
                            onChange={next => setPendingRows(rowDraftsComplete(next) && command('mechanism.setRows', {rows: rowArgsOf(next)}) ? null : next)}
                        />
                        {pendingRows ? (
                            <p className="m-0 text-ui-sm text-warn" data-mechanism-rows-pending="">
                                {tr('rowIncomplete', {rows: templateCopy(mechanism.rows.label)})}
                            </p>
                        ) : null}
                    </>
                ) : null}
                {mechanism.messages
                    .filter(message => message.scope === 'choice' && !edited.messages.includes(message.id))
                    .map(message => {
                        const now = mapFeatureMessage(project, feature, message),
                            shown = drafts[message.id] !== undefined ? drafts[message.id]! : now && now.scope === 'level' ? now.name : null;
                        return (
                            <MechanismMessageField
                                key={message.id}
                                message={message}
                                name={shown}
                                onChange={next => {
                                    if (next === null) commitMessage(message.id, null);
                                    else setDrafts(current => ({...current, [message.id]: next}));
                                }}
                                onCommit={() => {
                                    const draft = drafts[message.id];
                                    if (draft) commitMessage(message.id, draft);
                                }}
                            />
                        );
                    })}
                <div className="grid min-w-0 gap-1" data-mechanism-flow="">
                    <span className="flex items-center gap-1 text-ui-sm font-medium text-fg-2">{tr('flow')}</span>
                    {feature.mounts.map(row => {
                        const mount = project.mounts.find(value => value.id === row.id),
                            document = mount && mountDefinition(project, mount.behavior)?.document;
                        const host = mount && project.levelObjects.find(value => value.id === mount.host);
                        if (!mount || !document || !host) return null;
                        return (
                            <JumpLine
                                key={row.id}
                                icon={<Workflow />}
                                label={
                                    templateCopy(
                                        catalog.templates.find(value => value.id === mechanism.parts.find(part => part.id === row.part)?.template)?.label ?? {}
                                    ) || document.name
                                }
                                detail={host.name}
                                data-mechanism-part={row.part}
                                onClick={() => openPart({category: host.category, target: host.target, name: host.name}, document.id)}
                            />
                        );
                    })}
                </div>
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Button
                        size="sm"
                        variant="outline"
                        data-mechanism-connections=""
                        onClick={() => {
                            close();
                            store.view.openConnections(feature.id);
                        }}
                    >
                        <Workflow />
                        {tr('viewFlow')}
                    </Button>
                    <Button size="sm" variant="outline" data-mechanism-copy="" onClick={() => store.view.openMechanism(feature.id, true)}>
                        <Copy />
                        {tr('copy')}
                    </Button>
                    <Button size="sm" variant="outline" data-mechanism-split="" onClick={split}>
                        <Scissors />
                        {tr('split')}
                    </Button>
                    <Button size="sm" variant="destructive-ghost" data-mechanism-remove="" onClick={remove}>
                        <Trash2 />
                        {tr('remove')}
                    </Button>
                </div>
            </div>
        </DialogShell>
    );
}

/** 机关的两个弹窗（面板、复制表单）：由 `view.mechanism` 决定开哪个；机关没了就自己关上。 */
export function MechanismDialogs({store}: {store: MapState}) {
    const [request, project] = useMapStore(store, s => [s.view.mechanism, s.doc.project] as const);
    const feature = request && (project?.features ?? []).find(row => row.id === request.feature);
    useEffect(() => {
        if (request && !feature) store.view.closeMechanism();
    }, [store, request, feature]);
    if (!request || !feature) return null;
    return request.copy ? (
        <MechanismPlaceDialog
            key={'copy' + feature.id}
            store={store}
            mechanismId={feature.mechanism}
            copyOf={feature}
            close={() => store.view.closeMechanism()}
        />
    ) : (
        <MechanismPanelDialog key={feature.id} store={store} feature={feature} />
    );
}

const mechanismLabel = (catalog: ReturnType<typeof mechanismCatalog>, feature: MapFeature) => {
    const row = catalog.mechanisms.find(value => value.id === feature.mechanism);
    return row ? templateCopy(row.label) : undefined;
};
const goneSlots = (project: NonNullable<MapState['doc']['project']>, feature: MapFeature, catalog: ReturnType<typeof mechanismCatalog>) => {
    const mechanism = catalog.mechanisms.find(row => row.id === feature.mechanism);
    return !!mechanism?.slots.some(slot => mapFeatureSlotValue(project, feature, slot, mechanism).some(row => row.gone));
};

export function MechanismListCard({store}: {store: MapState}) {
    const [project] = useMapStore(store, s => [s.doc.project] as const);
    if (!project?.features?.length) return null;
    const features = project.features,
        catalog = mechanismCatalog();
    return (
        <PanelCard icon={Blocks} tone="behavior" title={tr('listTitle')} meta={String(features.length)} data-mechanism-list="">
            {features.map(feature => (
                <JumpLine
                    key={feature.id}
                    icon={<Blocks />}
                    label={feature.name}
                    detail={goneSlots(project, feature, catalog) ? tr('listGone') : mechanismLabel(catalog, feature)}
                    data-mechanism-row={feature.id}
                    onClick={() => store.view.openMechanism(feature.id)}
                />
            ))}
        </PanelCard>
    );
}
