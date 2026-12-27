import {useLayoutEffect, useMemo, useRef, useState} from 'react';
import {createPortal} from 'react-dom';
import {Check, CircleHelp, Crosshair, Layers, Plus, RotateCcw, Trash2} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {TransferList, type TransferGroup, type TransferItem} from '../../../shared/ui/transfer-list.tsx';
import {OptionCards, IconTile, ToneBadge} from '../../../shared/visual/pieces.tsx';
import {slotLooks, type SlotKind} from '../../../shared/visual/kinds.ts';
import {
    equipmentBehavior,
    isConsumableProject,
    type EquipmentProject,
    type WorkshopState,
    type WorkshopTemplate
} from '../../../forge/equipment/workshop-data.ts';
import {weaponFields, weaponFieldText} from '../../../forge/equipment/weapon-fields.ts';
import {toolFieldShown, weaponToolOriginal} from '../../../forge/equipment/weapon-tool-fields.ts';
import {equipmentReferenceKey, setRundownEquipment, resolveRundownEquipment, type WorkshopEquipmentItem} from '../../../forge/rundown-equipment-reference.ts';
import {
    loadoutIssues,
    loadoutMinimums,
    rundownLoadoutMode,
    rundownOfficialGear,
    slotCounts,
    type RundownLoadoutMode
} from '../../../forge/map/rundown-loadout.ts';
import {officialGearCatalog, type OfficialGear} from '../../../forge/map/rundown-official-equipment.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {useMapEquipmentLibrary, mapEquipmentReferenceReadState, type MapEquipmentProblem} from '../review/map-equipment-problems.ts';
import type {MapState} from '../state/map-state.ts';
import {isFiniteNumber} from '../../../forge/json.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('map.weaponPage.' + key, params as never);
const number = (value: unknown) => (isFiniteNumber(value) ? String(Math.round(value * 100) / 100) : '—');
const slots = [
    {key: 'GearStandard', kind: 'main'},
    {key: 'GearSpecial', kind: 'special'},
    {key: 'GearClass', kind: 'tool'}
] as const;
type MapEquipmentRow = {
    key: string;
    item: WorkshopEquipmentItem;
    state: EquipmentProject | null;
    /** No result for this exact identity yet; older failed rows remain failures. */ readState?: 'loading' | 'failed';
};
type Row = MapEquipmentRow;
/** A readable Item-backed hacking tool is still a tool; an unreadable work has no known slot. */
function slotOf(row: MapEquipmentRow): SlotKind | 'unknown' {
    return row.state?.equipmentType ?? 'unknown';
}
function equipmentRowName(row: MapEquipmentRow): string {
    if (row.state?.name) return row.state.name;
    if (row.readState) return row.item.reference.displayName || t('map.weapons');
    return row.item.name || row.item.reference.displayName || tr('unavailable');
}

/** Rundown「装备」页：上面是装备方式（保留原版装备 / 只用本 Rundown 的）和栏位下限，下面一个穿梭列表——左栏是本 Rundown
 *  的装备（原版的和我的放在一起，按栏位分组），右栏是还没加入的可选装备。加入一件时它从右栏移到左栏，
 *  左栏把它放到自己组的末尾、只在左栏里滚到它。
 *  这一页不放问题横幅：某个栏位刚变空的那一刻弹一条提示；持续存在的问题在概况、检查页和导出里。 */
export function EquipmentPage({state, rundown}: {state: MapState; rundown: MapRundown}) {
    const {library: equipment, refresh} = useMapEquipmentLibrary(state, state.doc.documentId!);
    const library = useMemo(() => {
        const seen = new Set<string>();
        return equipment.catalog
            ? {
                  catalog: equipment.catalog,
                  rows: equipment.items.flatMap(item => {
                      try {
                          const key = equipmentReferenceKey(item.reference);
                          if (seen.has(key)) return [];
                          seen.add(key);
                          let state: EquipmentProject | null = null;
                          try {
                              state = resolveRundownEquipment({weapons: [item.reference]}, equipment.items)[0] ?? null;
                          } catch {
                              /* 这件装备的引用无效：该行没有状态，按「不可用」显示；无效引用由装备问题检查逐条报告 */
                          }
                          return [{key, item, state}];
                      } catch {
                          return [];
                      }
                  })
              }
            : null;
    }, [equipment]);
    const [requested, setRequested] = useState<string | undefined>(() => new URLSearchParams(location.search).get('equipmentSelection') ?? undefined),
        root = useRef<HTMLDivElement>(null);
    const mode = rundownLoadoutMode(rundown),
        selected = rundown.weapons ?? [];
    const added = selected.map(
        reference =>
            library?.rows.find(row => row.key === equipmentReferenceKey(reference)) ?? {
                key: equipmentReferenceKey(reference),
                item: {reference, name: reference.displayName ?? tr('unavailable'), source: 'user' as const, state: null},
                state: null,
                readState: mapEquipmentReferenceReadState(equipment, equipmentReferenceKey(reference))
            }
    );
    const official = library ? officialGearCatalog(library.catalog) : [],
        officialIds = library ? rundownOfficialGear(rundown, library.catalog) : (rundown.loadout.officialGear ?? []);
    const invalidOfficial = library ? officialIds.filter(id => !official.some(gear => gear.id === id)) : [];
    const counts = useMemo(() => {
        if (!library) return null;
        try {
            return slotCounts(library.catalog, JSON.parse(JSON.stringify(added.flatMap(row => (row.state ? [row.state] : [])))), officialIds);
        } catch {
            return null;
        }
    }, [library, JSON.stringify(selected), JSON.stringify(officialIds)]);
    // 问题里的「定位」：在左栏找到那一行，只在左栏里滚到它并聚焦。
    useLayoutEffect(() => {
        if (!requested) return;
        const row = root.current?.querySelector<HTMLElement>(`[data-transfer-column=selected] [data-transfer-row="${CSS.escape('work:' + requested)}"]`);
        const box = row?.closest<HTMLElement>('[data-transfer-column]');
        if (row && box) {
            box.scrollTop = row.offsetTop - 36;
            row.focus({preventScroll: true});
            setRequested(undefined);
        }
    }, [requested, library]);
    const [selectedHeader, setSelectedHeader] = useState<HTMLElement | null>(null);
    useLayoutEffect(() => {
        setSelectedHeader(root.current?.querySelector<HTMLElement>('[data-slot=transfer-list] > section:first-of-type > header') ?? null);
    }, []);
    const thumbnail = (template: WorkshopTemplate | null | undefined) => (template?.thumbnail ? '/' + template.thumbnail.replace(/^\//, '') : null);
    const workTemplate = (row: Row) => {
        const state = row.state;
        return state && !isConsumableProject(state) && library
            ? library.catalog.templates.find((entry: WorkshopTemplate) => entry.id === state.templateId)
            : undefined;
    };
    const workItem = (row: Row): TransferItem => {
        const template = workTemplate(row),
            readState = !row.state ? row.readState : undefined;
        const detail = readState
            ? tr(readState === 'loading' ? 'loading' : 'loadFailed')
            : !row.state
              ? tr('unavailableHelp')
              : [tr('mine'), template ? factsText(template, row.state as WorkshopState) : null].filter(Boolean).join(' · ');
        return {id: 'work:' + row.key, name: equipmentRowName(row), group: slotOf(row), thumbnail: thumbnail(template), detail};
    };
    const officialKind = (gear: OfficialGear): SlotKind =>
        (({GearStandard: 'main', GearSpecial: 'special', GearClass: 'tool', GearMelee: 'melee'}) as const)[gear.slot];
    const addedKeys = new Set(added.map(row => row.key));
    const items: TransferItem[] = [
        ...official.map(
            (gear): TransferItem => ({
                id: 'official:' + gear.id,
                name: gear.name,
                group: officialKind(gear),
                thumbnail: thumbnail(gear.template),
                detail: [tr('official'), factsText(gear.template)].filter(Boolean).join(' · ')
            })
        ),
        // 读不出来的作品不能新加；已经在本 Rundown 里的照样列出来，好移出。
        ...(library?.rows ?? []).filter(row => row.state && !addedKeys.has(row.key)).map(workItem),
        ...added.map(workItem)
    ];
    const chosen = [...officialIds.map(id => 'official:' + id), ...added.map(row => 'work:' + row.key)];
    /** 按「只用本 Rundown 的装备」算出哪些栏位是空的，和装备检查是同一份判断。 */
    const emptySlotIssues = (next: RundownLoadoutMode, ids: readonly string[]) => {
        if (!library || next !== 'replace') return [];
        const states = ids
            .filter(id => id.startsWith('work:'))
            .flatMap(id => {
                const row = added.find(entry => entry.key === id.slice(5)) ?? library.rows.find(entry => entry.key === id.slice(5));
                return row?.state ? [row.state] : [];
            });
        const gear = ids.filter(id => id.startsWith('official:')).map(id => Number(id.slice(9)));
        return loadoutIssues(library.catalog, JSON.parse(JSON.stringify(states)), next, gear).filter(issue => issue.code.endsWith('.empty'));
    };
    /** 问题出现的那一刻提示一次：这次操作之前不空、之后空了的栏位。 */
    const warnNewlyEmpty = (next: RundownLoadoutMode, ids: readonly string[], before: readonly {code: string}[]) => {
        for (const issue of emptySlotIssues(next, ids))
            if (!before.some(row => row.code === issue.code)) notify(issue.message, {type: 'warning', id: 'rundown-loadout:' + issue.code});
    };
    const change = (next: string[]) => {
        warnNewlyEmpty(mode, next, emptySlotIssues(mode, chosen));
        applyChange(next);
    };
    const applyChange = (next: string[]) =>
        state.setRundownField(draft => {
            const missing = setRundownEquipment(
                draft,
                next,
                (library?.rows ?? []).map(row => ({key: row.key, reference: row.item.reference, ...(row.state ? {name: row.state.name} : {})}))
            );
            if (missing.length) console.warn('Rundown equipment: works no longer in the library were not added', missing);
        });
    const groups: TransferGroup[] = (['main', 'special', 'tool', 'melee', 'consumable', 'unknown'] as const).map(kind => ({
        id: kind,
        label: tr('slot.' + kind),
        ...(kind === 'unknown' ? {icon: CircleHelp, tone: 'neutral' as const} : slotLooks[kind])
    }));
    const toggleOfficial = (id: number) => change(chosen.filter(entry => entry !== 'official:' + id));
    return (
        <div ref={root} className="map-rundown-weapons" data-rundown-equipment="">
            <h2 className="flex items-center gap-1 text-section text-fg-1">
                {tr('title')}
                <FieldHelp text={tr('help')} />
            </h2>
            <OptionCards
                label={tr('mode')}
                value={mode}
                onChange={next => {
                    warnNewlyEmpty(next, chosen, emptySlotIssues(mode, chosen));
                    state.setRundownField(draft => {
                        draft.loadout = {...draft.loadout, mode: next};
                    });
                }}
                options={[
                    {value: 'merge', icon: Layers, tone: 'weapon', title: tr('keep'), description: tr('keepHelp')},
                    {value: 'replace', icon: Crosshair, tone: 'weapon', title: tr('only'), description: tr('onlyHelp')}
                ]}
            />
            {/* 栏位下限只在「只用本 Rundown 的武器」时有意义；保留原版装备时三张卡永远是「已满足」，不再显示。 */}
            {mode === 'replace' && (
                <div className="map-slot-requirements" aria-label={tr('requirements')}>
                    {slots.map(({key, kind}) => {
                        const look = slotLooks[kind],
                            count = counts?.[key],
                            need = loadoutMinimums[key],
                            pending = equipment.loading || !!equipment.error,
                            good = count !== undefined && count >= need;
                        return (
                            <section
                                key={kind}
                                className="map-slot-card"
                                data-slot-status={pending ? (equipment.error ? 'failed' : 'loading') : good ? 'ok' : 'missing'}
                            >
                                <IconTile {...look} />
                                <div>
                                    <h3>{tr('slot.' + kind)}</h3>
                                    <p>{need ? tr('addedNeeded', {added: count ?? '—', needed: need}) : tr('added', {count: count ?? '—'})}</p>
                                </div>
                                <ToneBadge tone={pending ? 'neutral' : good ? 'ok' : 'warn'} icon={pending ? CircleHelp : good ? Check : Plus}>
                                    {tr(pending ? (equipment.error ? 'loadFailed' : 'loading') : good ? 'ready' : 'needed', {
                                        count: Math.max(0, need - (count ?? 0))
                                    })}
                                </ToneBadge>
                            </section>
                        );
                    })}
                </div>
            )}
            {invalidOfficial.map(id => (
                <div key={id} role="alert" className="map-load-error">
                    <p>{tr('officialUnavailable', {id})}</p>
                    <Button variant="destructive" onClick={() => toggleOfficial(id)}>
                        {tr('remove')}
                    </Button>
                </div>
            ))}
            {equipment.error ? (
                <div role="alert" className="map-load-error">
                    <Button variant="secondary" onClick={() => void refresh()}>
                        <RotateCcw />
                        {tr('retry')}
                    </Button>
                    <details>
                        <summary>{tr('diagnostics')}</summary>
                        <pre className="whitespace-pre-wrap break-all">{equipment.error}</pre>
                    </details>
                </div>
            ) : equipment.loading ? (
                <LoadingCard label={tr('loading')} className="min-h-0 py-2" />
            ) : null}
            <TransferList
                items={items}
                groups={groups}
                selected={chosen}
                onSelectedChange={change}
                selectedTitle={tr('addedTitle')}
                availableTitle={tr('availableTitle')}
                emptySelected={tr('noneAdded')}
                heightClassName="h-[min(36rem,70vh)]"
            />
            {/* 「全部移出」在「已添加」那一栏的标题行末尾：穿梭框还没有给已选栏标题留动作位置，先挂进那一行。 */}
            {selectedHeader &&
                createPortal(
                    <Button size="sm" variant="destructive-ghost" data-equipment-remove-all disabled={!chosen.length} onClick={() => change([])}>
                        <Trash2 />
                        {tr('removeAll', {count: chosen.length})}
                    </Button>,
                    selectedHeader
                )}
        </div>
    );
}

/** The same problem identities and messages are shown in the loadout, check and write refusal. */
export function MapEquipmentProblemList({
    problems,
    onLocate
}: {
    problems: readonly MapEquipmentProblem[];
    onLocate: (key: string, problem: MapEquipmentProblem) => void;
}) {
    return (
        <section className="grid min-w-0 gap-2" data-map-equipment-problems="" aria-label={t('mapExport.equipmentCheckTitle')}>
            {problems.map(problem => {
                const issue = problem.referenceIssue;
                return (
                    <div key={problem.id} data-problem={problem.id} className="grid min-w-0 gap-1 rounded-control border border-line p-3">
                        <p
                            role={problem.severity === 'blocker' ? 'alert' : undefined}
                            className={
                                'm-0 text-ui-sm ' +
                                (problem.severity === 'blocker' ? 'text-danger-ink' : problem.severity === 'warning' ? 'text-warn' : 'text-fg-2')
                            }
                        >
                            {problem.message}
                        </p>
                        {problem.where && <p className="m-0 text-ui-sm text-fg-2">{problem.where}</p>}
                        {problem.referenceKey && (
                            <Button size="sm" variant="secondary" className="justify-self-start" onClick={() => onLocate(problem.referenceKey!, problem)}>
                                {t('common.action.locate')}
                            </Button>
                        )}
                        {issue && (
                            <details className="min-w-0 text-ui-sm">
                                <summary>{tr('diagnostics')}</summary>
                                <pre className="whitespace-pre-wrap wrap-anywhere">{issue.diagnostic}</pre>
                            </details>
                        )}
                    </div>
                );
            })}
        </section>
    );
}

/** 一件装备的三条事实（列表行第二行）：来自同一份原版目录与数值投影；没有枪械弹匣的工具写自己的范围、时长或伤害。 */
function factsText(template: WorkshopTemplate, state?: WorkshopState): string {
    const stats: Readonly<Record<string, unknown>> = state?.stats ?? template.stats;
    let facts: {label: string; value: unknown; unit?: string}[];
    if (template.kind === 'tool') {
        const behavior = equipmentBehavior(template).key;
        facts = weaponFields()
            .filter(field => field.editor.surface === 'tool' && field.editor.behavior === behavior)
            .flatMap(field => {
                const original = weaponToolOriginal(template.baseItem.persistentID, field.block, {path: field.path});
                const value = state?.toolFields?.[field.block]?.[field.path] ?? original?.value;
                if (typeof value !== 'number' || !Number.isFinite(value)) return [];
                return [
                    {
                        label: weaponFieldText(field),
                        value: toolFieldShown(
                            {path: field.path, type: field.type === 'integer' ? 'integer' : 'number', coneAngle: field.editor.coneAngle},
                            value
                        ),
                        unit: field.editor.coneAngle ? '°' : (field.unit ?? undefined)
                    }
                ];
            })
            .slice(0, 3);
    } else if (template.kind === 'melee')
        facts = [
            {label: t('map.weaponPage.lightDamage'), value: stats.LightAttackDamage},
            {label: t('map.weaponPage.chargedDamage'), value: stats.ChargedAttackDamage},
            {label: t('map.weaponPage.reach'), value: stats.CameraDamageRayLength, unit: 'm'}
        ];
    else
        facts = [
            {label: tr('damage'), value: stats.Damage},
            {label: tr('magazine'), value: stats.DefaultClipSize},
            {label: tr('reload'), value: stats.DefaultReloadTime, unit: 's'}
        ];
    return facts.map(fact => fact.label + ' ' + number(fact.value) + (typeof fact.value === 'number' && fact.unit ? ' ' + fact.unit : '')).join(' · ');
}
