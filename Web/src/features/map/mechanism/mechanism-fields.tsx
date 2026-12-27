import type {JsonValue} from '../../../forge/contracts.ts';
import {mechanismResourceMany, type ForgeMechanism, type MechanismMessage} from '../../../forge/mechanism-library.ts';
import {isTextResource, type TextResourceContract} from '../../../forge/text-resource.ts';
import {TextResourceField} from '../inspector/text-resource-field.tsx';
import {templateCopy} from '../../../forge/template-library.ts';
import {t} from '../../../shared/i18n/i18n.ts';
import {FieldHelp} from '../../../shared/ui/field-help.tsx';
import {Input} from '../../../shared/ui/input.tsx';
import {ToggleGroup, ToggleGroupItem} from '../../../shared/ui/toggle-group.tsx';
import {lazy, Suspense, useState} from 'react';
import {CheckField, ChoiceField, NumberInput, TextField} from '../inspector/map-fields.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {reactorEventWaveTarget} from '../../../forge/map/map-objective-checks.ts';
import {objectiveKey} from '../../../forge/map/map-objective-zones.ts';
import {dimensionName} from '../../../forge/map/map-dimensions.ts';
import type {MapState} from '../state/map-state.ts';

const MechanismResourceField = lazy(() => import('./mechanism-resource-field.tsx'));
const tr = (key: string, params?: Record<string, unknown>) => t('mapFeatures.' + key, params as never);

/** 一个值：资源（波次）从本关选；数字、文字、是否各用自己的控件。`current` 没有（资源还没选）时只有资源值画出来。 */
export function MechanismValueField({
    store,
    value,
    current,
    onCommit
}: {
    store: MapState;
    value: ForgeMechanism['values'][number];
    current: JsonValue | undefined;
    onCommit: (next: JsonValue) => void;
}) {
    const label = templateCopy(value.label);
    const [draft, setDraft] = useState<TextResourceContract | undefined>();
    // 可选文字没填时它的部件没装，读不到值：按空文字画。
    if (current === undefined && value.optional && value.default === '') current = '';
    // 玩家看得到的一句话：与别处同一个多语言文字框，各语言一起存回；边打边留在这里，焦点离开才交（面板每次提交是一笔撤销）。
    if (isTextResource(current))
        return (
            <div
                className="grid min-w-0 gap-1"
                data-mechanism-value={value.id}
                onBlur={event => {
                    if (draft && !event.currentTarget.contains(event.relatedTarget as Node | null)) {
                        onCommit(draft as unknown as JsonValue);
                        setDraft(undefined);
                    }
                }}
            >
                <span className="text-ui-sm font-medium text-fg-2">{label}</span>
                <TextResourceField label={label} value={draft ?? current} onChange={setDraft} />
            </div>
        );
    // 维度：本关建好的维度按序号选；还没有维度时说去哪里建。
    if (value.resource === 'dimension') {
        const project = store.doc.project!,
            rows = project.native?.dimensions ?? [];
        return (
            <div data-mechanism-value={value.id}>
                <ChoiceField
                    label={label}
                    help={rows.length ? undefined : tr('dimensionNone')}
                    value={typeof current === 'number' ? String(current) : ''}
                    choices={rows.map(row => ({value: String(row.index), label: dimensionName(project, row.id)}))}
                    onCommit={next => onCommit(Number(next))}
                />
            </div>
        );
    }
    if (value.resource)
        return (
            <Suspense fallback={null}>
                <MechanismResourceField
                    store={store}
                    kind={value.resource}
                    many={mechanismResourceMany(value.resource)}
                    optional={!!value.optional}
                    label={label}
                    current={current}
                    onCommit={onCommit}
                />
            </Suspense>
        );
    if (value.choices)
        return (
            <div data-mechanism-value={value.id}>
                <ChoiceField
                    label={label}
                    value={typeof current === 'string' ? current : String(value.default)}
                    choices={value.choices.map(choice => ({value: choice.id, label: templateCopy(choice.label)}))}
                    onCommit={onCommit}
                />
            </div>
        );
    if (typeof current === 'number')
        return (
            <div data-mechanism-value={value.id}>
                <NumberInput label={label} value={current} onCommit={onCommit} {...(value.unit ? {min: 0, unit: t('mapWaves.edit.unitSeconds')} : {})} />
            </div>
        );
    if (typeof current === 'string')
        return (
            <div data-mechanism-value={value.id}>
                <TextField label={label} value={current} onCommit={onCommit} maxLength={200} />
            </div>
        );
    if (typeof current === 'boolean')
        return (
            <div data-mechanism-value={value.id}>
                <CheckField label={label} checked={current} onCommit={onCommit} />
            </div>
        );
    return null;
}
/** 「反应堆事件波」：选中的那一波在反应堆上是不是设成了「由事件验证」，旁边是去那一波设置的入口（先关掉这个弹窗）。 */
export function ReactorEventWaveLine({
    store,
    objective,
    wave,
    leave
}: {
    store: MapState;
    objective: JsonValue | undefined;
    wave: JsonValue | undefined;
    leave: () => void;
}) {
    const target = reactorEventWaveTarget(store.doc.project!, objective, wave);
    if (!target) return null;
    const open = () => {
        leave();
        void store.setSelection({type: 'objective', id: objectiveKey({layer: target.layer})}).then(ok => {
            if (ok) store.openInspectorTab('waves');
        });
    };
    return (
        <div className="flex min-w-0 flex-wrap items-center gap-2" data-reactor-event-wave={target.state}>
            <span className={'text-ui-sm ' + (target.state === 'set' ? 'text-fg-2' : 'text-warn')}>{tr('reactorWave.' + target.state, {n: target.wave})}</span>
            {target.state === 'no-reactor' ? null : (
                <Button size="sm" variant="link" data-reactor-event-wave-open="" onClick={open}>
                    {tr('reactorWaveOpen')}
                </Button>
            )}
        </div>
    );
}
/** 对外消息的范围：只在本机关内，或全关可用（填一个全关名字，别的行为用这个名字收发）。名字为 null 是本机关内。 */
export function MechanismMessageField({
    message,
    name,
    onChange,
    onCommit,
    locked
}: {
    message: MechanismMessage;
    name: string | null;
    onChange: (name: string | null) => void;
    /** 名字输入框失焦：即改即存的面板在这里提交。 */ onCommit?: () => void;
    /** 复制时原来就是全关的消息范围不变，只能改全关的名字；原来在机关内的可以改成全关。 */ locked?: boolean;
}) {
    const label = templateCopy(message.label),
        level = name !== null;
    return (
        <div className="grid min-w-0 gap-1" data-mechanism-message={message.id}>
            <span className="flex items-center gap-1 text-ui-sm font-medium text-fg-2">
                {label}
                <FieldHelp text={tr('messageHelp')} />
            </span>
            <div className="flex min-w-0 flex-wrap items-center gap-2">
                {locked ? null : (
                    <ToggleGroup
                        variant="segmented"
                        aria-label={label}
                        value={[level ? 'level' : 'local']}
                        onValueChange={values => {
                            if (values[0] === 'local') onChange(null);
                            else if (values[0] === 'level' && !level) onChange('');
                        }}
                    >
                        <ToggleGroupItem value="local" data-mechanism-message-scope="local">
                            {tr('messageLocal')}
                        </ToggleGroupItem>
                        <ToggleGroupItem value="level" data-mechanism-message-scope="level">
                            {tr('messageLevel')}
                        </ToggleGroupItem>
                    </ToggleGroup>
                )}
                {level ? (
                    <Input
                        className="min-w-40 flex-1"
                        aria-label={tr('messageName', {message: label})}
                        placeholder={tr('messageName', {message: label})}
                        value={name}
                        maxLength={64}
                        data-mechanism-message-name={message.id}
                        onChange={event => onChange(event.target.value)}
                        onBlur={onCommit}
                    />
                ) : null}
            </div>
        </div>
    );
}
