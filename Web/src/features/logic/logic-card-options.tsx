import {useContext, useState} from 'react';
import {X} from 'lucide-react';
import type {CapabilityDefinition, ForgeGraphNode, GraphParameter, JsonValue} from '../../forge/contracts.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {IconButton} from '../../shared/ui/button.tsx';
import {PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {hasMessage, t} from '../../shared/i18n/i18n.ts';
import {CardField} from './logic-card-field.tsx';
import {logicShellText as shell} from './logic-shell-copy.ts';
import {LogicNotice} from './logic-errors.ts';
import {
    cardEffectRestored,
    cardOptionBlock,
    cardOptionIssueText,
    cardOptionIssues,
    cardOptionLabel,
    cardOptionRows,
    type CardOptionBlock
} from './logic-card-option-rows.ts';
import type {LogicWorkspaceState} from './logic-workspace.tsx';
import {HostLevelContext, MapObjectAddressField} from './logic-address-field.tsx';
import {sourceGroupName, sourceGroupValue} from '../../forge/graph-object-context.ts';
import {parseMapObjectReference} from '../../forge/map-object-address.ts';
import {mapObjectGroups} from '../../forge/map/map-object-groups.ts';

// 卡片的门槛（触发卡）或持续效果（动作卡）：侧栏里一行摘要，十来个选项在弹窗里一项一行，即改即生效、靠撤销反悔。
// 填错的选项在摘要下面各占一行警告。

const heading = (block: CardOptionBlock) => shell(block === 'gate' ? 'optionHeadingGate' : 'optionHeadingEffect');

/** What one option does, in a sentence behind its ⓘ: 「累计到」 and 「静默等待」 do not explain themselves. */
const optionHelp = (block: CardOptionBlock, field: string) =>
    hasMessage(`logic.optionHelp.${block}.${field}`) ? t(`logic.optionHelp.${block}.${field}`) : undefined;
/** 弹窗里的选项行：每个选项一行，标签在左；提前结束的事件一行一个，行尾删除。 */
function CardOptionFields({ws, node, meta, name}: {ws: LogicWorkspaceState; node: ForgeGraphNode; meta: CapabilityDefinition; name: string}) {
    const {disabled, onError} = ws,
        restores = cardEffectRestored(ws.document, node),
        issues = cardOptionIssues(node, meta, ws.registry, restores),
        invalid = new Set(issues.map(issue => issue.field));
    const set = (block: CardOptionBlock, field: string) => (value: JsonValue | undefined) => ws.setOption(node.id, block, field, value);
    const endOn = node.effect?.end_on ?? [],
        sources = node.gate?.source ?? [],
        hostLevel = useContext(HostLevelContext);
    const sourceName = (value: string) => {
        const group = sourceGroupName(value);
        return group !== null ? shell('optionSourceGroup', {group}) : (parseMapObjectReference(value)?.name ?? value);
    };
    const addSource = (value: string | undefined) => {
        if (value && !sources.includes(value)) set('gate', 'source')([...sources, value]);
    };
    return (
        <>
            {cardOptionRows(node, meta, ws.registry, ws.hosted, restores).map(row => {
                if (row.kind === 'profile')
                    return (
                        <p key="status-profile" className="m-0 py-1 text-ui-sm text-fg-3" data-card-option-profile>
                            {row.text}
                        </p>
                    );
                if (row.kind === 'end-on')
                    return (
                        <div key={'end-on:' + row.trigger} data-card-option-end-on={row.trigger} data-invalid={invalid.has('end_on') || undefined}>
                            <PropertyRow label={shell('optionEndOnRow', {trigger: row.label})}>
                                <IconButton
                                    label={shell('optionEndOnRemove', {trigger: row.label})}
                                    icon={<X />}
                                    size="icon-xs"
                                    variant="destructive-ghost"
                                    disabled={disabled}
                                    onClick={() => {
                                        const rest = endOn.filter(id => id !== row.trigger);
                                        set('effect', 'end_on')(rest.length ? rest : undefined);
                                    }}
                                />
                            </PropertyRow>
                        </div>
                    );
                if (row.kind === 'source')
                    return (
                        <div key={'source:' + row.value} data-card-option-source={row.value} data-invalid={invalid.has('source') || undefined}>
                            <PropertyRow label={shell('optionSourceRow', {name: sourceName(row.value)})}>
                                <IconButton
                                    label={shell('optionSourceRemove', {name: sourceName(row.value)})}
                                    icon={<X />}
                                    size="icon-xs"
                                    variant="destructive-ghost"
                                    disabled={disabled}
                                    onClick={() => {
                                        const rest = sources.filter(value => value !== row.value);
                                        set('gate', 'source')(rest.length ? rest : undefined);
                                    }}
                                />
                            </PropertyRow>
                        </div>
                    );
                if (row.kind === 'source-add') {
                    const groups = hostLevel ? mapObjectGroups(hostLevel).filter(group => !sources.includes(sourceGroupValue(group))) : [];
                    return (
                        <div key="source-add" data-card-option="gate.source" onKeyDown={event => event.stopPropagation()}>
                            <MapObjectAddressField
                                capabilityId={node.capabilityId}
                                value={undefined}
                                label={cardOptionLabel('gate', 'source')}
                                help={optionHelp('gate', 'source')}
                                disabled={disabled}
                                onError={onError}
                                onChange={value => addSource(typeof value === 'string' ? value : undefined)}
                            />
                            {groups.length > 0 && (
                                <PropertyRow label={shell('optionSourceAddGroup')}>
                                    <SelectField
                                        inline
                                        searchable
                                        label={name + ' · ' + shell('optionSourceAddGroup')}
                                        disabled={disabled}
                                        value=""
                                        items={[
                                            {value: '', label: shell('optionSourceAddGroup')},
                                            ...groups.map(group => ({value: sourceGroupValue(group), label: group}))
                                        ]}
                                        onValueChange={value => addSource(value || undefined)}
                                    />
                                </PropertyRow>
                            )}
                        </div>
                    );
                }
                if (row.kind === 'skip-from')
                    return (
                        <div key="skip-from" data-card-option="gate.skip_from" data-invalid={invalid.has('skip_count') || undefined}>
                            <PropertyRow label={shell('optionSkipFrom')} help={row.note ? shell('optionSkipFromNote') : optionHelp('gate', 'skip_from')}>
                                <SkipFromField
                                    parameter={row.parameter}
                                    value={row.value}
                                    label={name + ' · ' + shell('optionSkipFrom')}
                                    disabled={disabled}
                                    onError={onError}
                                    onChange={set('gate', 'skip_count')}
                                />
                            </PropertyRow>
                        </div>
                    );
                if (row.kind === 'end-on-add')
                    return (
                        <div key="end-on-add" data-card-option="effect.end_on" onKeyDown={event => event.stopPropagation()}>
                            <PropertyRow label={cardOptionLabel('effect', 'end_on')} help={optionHelp('effect', 'end_on')}>
                                <SelectField
                                    inline
                                    searchable
                                    label={name + ' · ' + cardOptionLabel('effect', 'end_on')}
                                    disabled={disabled}
                                    value=""
                                    items={[{value: '', label: shell('optionEndOnAdd')}, ...row.choices]}
                                    onValueChange={value => {
                                        if (value) set('effect', 'end_on')([...endOn, value]);
                                    }}
                                />
                            </PropertyRow>
                        </div>
                    );
                const label = cardOptionLabel(row.block, row.field),
                    field = name + ' · ' + label;
                const write =
                    row.editor === 'percentage'
                        ? (value: JsonValue | undefined) => set(row.block, row.field)(typeof value === 'number' ? value / 100 : value)
                        : set(row.block, row.field);
                return (
                    <div
                        key={row.block + '.' + row.field}
                        data-card-option={row.block + '.' + row.field}
                        data-invalid={invalid.has(row.field) || undefined}
                        className="data-[invalid=true]:[&_[data-slot=input]]:border-danger data-[invalid=true]:[&_[data-slot=select-trigger]]:border-danger data-[invalid=true]:[&_label]:text-danger-ink"
                    >
                        <PropertyRow label={label} help={optionHelp(row.block, row.field)}>
                            {row.editor === 'port' ? (
                                <span
                                    className="inline-flex w-full min-w-0"
                                    data-card-field={row.parameter.id}
                                    data-card-field-kind="enum"
                                    onKeyDown={event => event.stopPropagation()}
                                >
                                    <SelectField
                                        inline
                                        searchable
                                        label={field}
                                        disabled={disabled}
                                        value={typeof row.value === 'string' ? row.value : ''}
                                        items={[{value: '', label: shell('optionAmountEach')}, ...(row.choices ?? [])]}
                                        onValueChange={value => set(row.block, row.field)(value || undefined)}
                                    />
                                </span>
                            ) : (
                                <CardField
                                    field={row.parameter}
                                    kind={row.editor === 'percentage' ? 'number' : row.editor}
                                    value={row.value}
                                    label={field}
                                    placeholder={
                                        row.parameter.unit === 'tick'
                                            ? row.field === 'duration'
                                                ? shell('optionSecondsRequired')
                                                : shell('optionSeconds')
                                            : undefined
                                    }
                                    disabled={disabled}
                                    onError={onError}
                                    onChange={write}
                                />
                            )}
                        </PropertyRow>
                    </div>
                );
            })}
        </>
    );
}

/** 「第 N 次起每次触发」：写成 skip_count = N-1。不收的 N 让字段重新挂上，显示回原来的值。 */
function SkipFromField({
    parameter,
    value,
    label,
    disabled,
    onError,
    onChange
}: {
    parameter: GraphParameter;
    value: number | undefined;
    label: string;
    disabled: boolean;
    onError: (error: unknown) => void;
    onChange: (value: JsonValue | undefined) => void;
}) {
    const [refused, setRefused] = useState(0);
    return (
        <CardField
            key={refused}
            field={parameter}
            kind="number"
            value={value}
            label={label}
            disabled={disabled}
            onError={onError}
            onChange={next => {
                if (next === undefined) {
                    onChange(undefined);
                    return;
                }
                if (typeof next !== 'number' || !Number.isSafeInteger(next) || next < 1) {
                    setRefused(count => count + 1);
                    onError(new LogicNotice(shell('optionSkipFromInvalid', {value: String(next)})));
                    return;
                }
                onChange(next - 1);
            }}
        />
    );
}

/** 检查器里的门槛或持续效果：选项一项一行直接在这里改，填错的选项各一行警告（输入框同时标红）。 */
export function InspectorCardOptions({
    ws,
    node,
    meta,
    name
}: {
    ws: LogicWorkspaceState;
    node: ForgeGraphNode;
    meta: CapabilityDefinition | undefined;
    name: string;
}) {
    const restores = cardEffectRestored(ws.document, node),
        block = cardOptionBlock(meta, node, restores);
    if (!block || !meta) return null;
    const issues = cardOptionIssues(node, meta, ws.registry, restores);
    return (
        <PanelSection title={heading(block)} {...editorField('options:' + block)} data-card-options={block}>
            {issues.map((issue, index) => (
                <PanelWarning key={issue.field + ':' + issue.code + ':' + index} tone="danger">
                    {cardOptionIssueText(issue)}
                </PanelWarning>
            ))}
            <div data-card-option-fields="">
                <CardOptionFields ws={ws} node={node} meta={meta} name={name} />
            </div>
        </PanelSection>
    );
}
