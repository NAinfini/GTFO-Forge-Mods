import {useMemo, useState} from 'react';
import {Plus, Trash2} from 'lucide-react';
import type {JsonValue} from '../../../forge/contracts.ts';
import {mechanismFormOfValue, type MechanismRowArg} from '../../../forge/map/commands/map-mechanism-commands.ts';
import type {MapFeatureRow} from '../../../forge/map/map-features.ts';
import {mechanismObjectChoices} from './mechanism-pick.tsx';
import {mechanismValueAuthored, type ForgeMechanism, type MechanismCatalog, type MechanismRowKind} from '../../../forge/mechanism-library.ts';
import {templateCopy} from '../../../forge/template-library.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {Button, IconButton} from '../../../shared/ui/button.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {SortableList} from '../../../shared/ui/sortable-list.tsx';
import {PropertyGroup} from '../../../shared/ui/property-row.tsx';
import {mapObjectChoiceLabel} from '../../logic/logic-address-field.tsx';
import {TextField} from '../inspector/map-fields.tsx';
import {TextResourceField} from '../inspector/text-resource-field.tsx';
import {authorTextBlank, isTextResource, type TextResourceContract} from '../../../forge/text-resource.ts';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import type {MapState} from '../state/map-state.ts';

const tr = (key: string, params?: Record<string, unknown>) => t('mapFeatures.' + key, params as never);

type RowObject = {category: string; target: string; name: string; gone?: boolean};
/** 表单里的一行：对象还没选时是 null，这样的行不提交。 */
export interface RowDraft {
    key: string;
    kind: string;
    object: RowObject | null;
    values: Record<string, JsonValue>;
    extras: Record<string, TextResourceContract | RowObject>;
}
/** 一种行的值放下时的初值：模板里那个空的默认。 */
const kindDefaults = (catalog: Pick<MechanismCatalog, 'templates'>, mechanism: ForgeMechanism, kind: MechanismRowKind): Record<string, JsonValue> => {
    const template = catalog.templates.find(row => row.id === mechanism.parts.find(part => part.id === kind.part)?.template);
    return Object.fromEntries(
        kind.values.flatMap(value => {
            const stored = template?.parameters.find(row => row.id === value.input)?.value as JsonValue | undefined;
            return stored === undefined ? [] : [[value.id, mechanismValueAuthored({}, stored)]];
        })
    );
};
export const newRowDraft = (catalog: Pick<MechanismCatalog, 'templates'>, mechanism: ForgeMechanism, kind = mechanism.rows!.kinds[0]!): RowDraft => ({
    key: crypto.randomUUID(),
    kind: kind.id,
    object: null,
    values: kindDefaults(catalog, mechanism, kind),
    extras: {}
});
export const rowDraftsOf = (rows: readonly MapFeatureRow[]): RowDraft[] =>
    rows.map((row, index) => ({key: 'row' + index, kind: row.kind, object: row.object, values: row.values, extras: row.extras}));
export const rowDraftsComplete = (rows: readonly RowDraft[]): boolean => rows.length > 0 && rows.every(row => row.object && !row.object.gone);
const objectArg = (row: RowObject) => ({category: row.category, target: row.target});
export const rowArgsOf = (rows: readonly RowDraft[]): MechanismRowArg[] =>
    rows.map(row => ({
        kind: row.kind,
        object: objectArg(row.object!),
        values: Object.fromEntries(Object.entries(row.values).map(([id, value]) => [id, mechanismFormOfValue(value)])),
        extras: Object.fromEntries(
            Object.entries(row.extras).flatMap(([id, value]): [string, NonNullable<MechanismRowArg['extras']>[string]][] =>
                isTextResource(value) ? (authorTextBlank(value) ? [] : [[id, {text: value}]]) : [[id, {object: objectArg(value)}]]
            )
        )
    }));

/** 行里给玩家看的一句话：与界面同一个多语言文字框；边打边留在这里，焦点离开这一格才交（面板每次提交都是一笔撤销）。 */
function RowText({
    id,
    label,
    value,
    onCommit
}: {
    id: string;
    label: string;
    value: TextResourceContract | undefined;
    onCommit: (next: TextResourceContract) => void;
}) {
    const [draft, setDraft] = useState<TextResourceContract | undefined>();
    return (
        <div
            className="grid min-w-0 gap-1"
            data-mechanism-row-extra={id}
            onBlur={event => {
                if (draft && !event.currentTarget.contains(event.relatedTarget as Node | null)) {
                    onCommit(draft);
                    setDraft(undefined);
                }
            }}
        >
            <span className="flex items-center gap-1 text-ui-sm text-fg-2">
                {label}
                <FieldHelp text={tr('rowKeep')} />
            </span>
            <TextResourceField label={label} value={draft ?? value} onChange={setDraft} />
        </div>
    );
}

/** 机关的行：每行一句话读下来——等什么（种类加对象），然后做什么（附带的几项，空着就不做）。有先后的行能拖动排序。
 *  放下表单和机关面板共用；提交由调用方决定（表单最后一起交，面板每次改完整了就交）。 */
export function MechanismRowsField({
    store,
    catalog,
    mechanism,
    rows,
    onChange
}: {
    store: MapState;
    catalog: Pick<MechanismCatalog, 'templates'>;
    mechanism: ForgeMechanism;
    rows: readonly RowDraft[];
    onChange: (rows: RowDraft[]) => void;
}) {
    const definition = mechanism.rows!,
        project = store.doc.project!,
        label = templateCopy(definition.label);
    const choices = useMemo(() => mechanismObjectChoices(store), [store, project]);
    const itemsFor = (accepts: readonly string[]) =>
        choices
            .filter(row => accepts.includes(row.category))
            .map(row => ({value: JSON.stringify([row.category, row.objectId]), label: mapObjectChoiceLabel(row, String)}));
    const picked = (accepts: readonly string[], value: string): RowObject | null => {
        const [category, target] = JSON.parse(value) as [string, string],
            row = choices.find(choice => accepts.includes(choice.category) && choice.category === category && choice.objectId === target);
        return row ? {category, target, name: mapObjectChoiceLabel(row, String)} : null;
    };
    const valueOf = (row: RowObject | null | undefined) => (row ? JSON.stringify([row.category, row.target]) : '');
    const patch = (key: string, change: (row: RowDraft) => RowDraft) => onChange(rows.map(row => (row.key === key ? change(row) : row)));
    const name = (row: RowDraft) =>
        definition.index ? tr('rowNumber', {number: rows.indexOf(row) + 1}) : templateCopy(definition.kinds.find(kind => kind.id === row.kind)!.label);
    const body = (row: RowDraft) => {
        const kind = definition.kinds.find(value => value.id === row.kind)!;
        return (
            <div className="grid min-w-0 gap-1 py-1" data-mechanism-row-kind={row.kind}>
                <div className="flex min-w-0 flex-wrap items-center gap-1">
                    <span className="shrink-0 text-ui-sm text-fg-3">{tr('rowWhen')}</span>
                    <div className="min-w-36 flex-1" data-mechanism-row-kind-select="">
                        <SelectField
                            label={tr('rowKind')}
                            value={row.kind}
                            items={definition.kinds.map(value => ({value: value.id, label: templateCopy(value.label)}))}
                            onValueChange={next => {
                                const chosen = definition.kinds.find(value => value.id === next)!;
                                patch(row.key, current => ({
                                    ...current,
                                    kind: chosen.id,
                                    object: current.object && chosen.accepts.includes(current.object.category) ? current.object : null,
                                    values: kindDefaults(catalog, mechanism, chosen)
                                }));
                            }}
                        />
                    </div>
                    <div className="min-w-40 flex-1" data-mechanism-row-object="">
                        <SelectField
                            searchable
                            label={tr('rowObject')}
                            value={valueOf(row.object)}
                            items={itemsFor(kind.accepts)}
                            onValueChange={next => patch(row.key, current => ({...current, object: picked(kind.accepts, next)}))}
                        />
                    </div>
                </div>
                {row.object?.gone ? <p className="m-0 text-ui-sm text-danger-ink">{tr('slotGone')}</p> : null}
                {kind.values.map(value => (
                    <div key={value.id} data-mechanism-row-value={value.id}>
                        <TextField
                            label={templateCopy(value.label)}
                            value={String(row.values[value.id] ?? '')}
                            maxLength={64}
                            onCommit={next => patch(row.key, current => ({...current, values: {...current.values, [value.id]: next}}))}
                        />
                    </div>
                ))}
                {definition.extras.map(extra => {
                    const now = row.extras[extra.id];
                    const set = (next: TextResourceContract | RowObject | null) =>
                        patch(row.key, current => {
                            const {[extra.id]: _, ...rest} = current.extras;
                            return {...current, extras: next === null || (isTextResource(next) && authorTextBlank(next)) ? rest : {...rest, [extra.id]: next}};
                        });
                    return extra.accepts ? (
                        <div key={extra.id} className="flex min-w-0 items-center gap-1" data-mechanism-row-extra={extra.id}>
                            <span className="w-28 shrink-0 text-ui-sm text-fg-2">{templateCopy(extra.label)}</span>
                            <div className="min-w-0 flex-1">
                                <SelectField
                                    searchable
                                    label={templateCopy(extra.label)}
                                    value={valueOf(now && !isTextResource(now) ? now : null)}
                                    items={itemsFor(extra.accepts)}
                                    onValueChange={next => set(picked(extra.accepts!, next))}
                                />
                            </div>
                            {now ? (
                                <IconButton
                                    variant="ghost"
                                    size="icon-xs"
                                    label={tr('rowClear', {name: templateCopy(extra.label)})}
                                    icon={<Trash2 />}
                                    onClick={() => set(null)}
                                />
                            ) : null}
                        </div>
                    ) : (
                        <RowText
                            key={extra.id}
                            id={extra.id}
                            label={templateCopy(extra.label)}
                            value={now && isTextResource(now) ? now : undefined}
                            onCommit={set}
                        />
                    );
                })}
            </div>
        );
    };
    const remove = rows.length > 1 ? (row: RowDraft) => onChange(rows.filter(value => value.key !== row.key)) : undefined;
    return (
        <div className="grid min-w-0 gap-1" data-mechanism-rows={mechanism.id}>
            <span className="text-ui-sm font-medium text-fg-2">{label}</span>
            {definition.index ? (
                <SortableList
                    label={label}
                    items={rows}
                    getId={row => row.key}
                    itemLabel={name}
                    onReorder={next => onChange(next)}
                    onRemove={remove}
                    renderItem={body}
                    itemHead={row => ({title: name(row), meta: row.object?.name})}
                />
            ) : (
                rows.map(row => (
                    <PropertyGroup
                        key={row.key}
                        title={name(row)}
                        meta={row.object?.name}
                        actions={
                            remove ? (
                                <IconButton
                                    variant="destructive-ghost"
                                    size="icon-xs"
                                    label={t('editorShell.kit.removeItem', {name: name(row)})}
                                    icon={<Trash2 />}
                                    onClick={() => remove(row)}
                                />
                            ) : undefined
                        }
                    >
                        {body(row)}
                    </PropertyGroup>
                ))
            )}
            <div>
                <Button size="sm" variant="outline" data-mechanism-row-add="" onClick={() => onChange([...rows, newRowDraft(catalog, mechanism)])}>
                    <Plus />
                    {tr('rowAdd', {rows: label})}
                </Button>
            </div>
        </div>
    );
}
