/** 装备工坊里原版表的字段（声音、准星、视野、近战蓄力、瞄具、手电……）与工具数值（地雷、哨戒炮、追踪器，由 Forge 武器模组写进游戏）：
 *  一项一行，直接放在检查器各节里。只收作者改过的值：清空或改回原值就从工程里去掉。 */
import * as React from 'react';
import {Music, Plus, RotateCcw, X} from 'lucide-react';
import {colorLook, colorValue, fromHex, toHex} from '../../forge/lib/color-value.ts';
import {
    nativeNumberLimits,
    nativeNumberProblem,
    weaponEditorText,
    weaponField,
    weaponFieldText,
    weaponFieldHelp,
    weaponOptionText,
    weaponUnitText
} from '../../forge/equipment/weapon-fields.ts';
import {usualRangeHint} from '../../forge/usual-range.ts';
import {wwiseEventId} from '../../forge/wwise-event-id.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {FieldControl, FieldRow, type FieldInput, type FieldNote, type FieldRowProps} from '../../shared/editor/field-control.tsx';
import {PanelSection, PanelWarning} from '../../shared/ui/panel-section.tsx';
import {PairCells, PropertyRow, PropertyText} from '../../shared/ui/property-row.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {editorField} from '../../shared/editor/inspector.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {audioBrowseEvents, loadAudioBrowseCatalog, type AudioBrowseCatalog} from '../audio/audio-browse-data.ts';
import {weaponNativeOriginal} from '../../forge/equipment/workshop-data.ts';
import {
    isWeaponNativeColor,
    weaponNativeColorChannels,
    weaponNativeFrameRate,
    weaponNativePathValue,
    weaponNativeShownValue,
    weaponNativeValuesEqual,
    weaponNativeTables,
    weaponNativeLabel,
    type WeaponNativeColor,
    type WeaponNativeField,
    type WeaponNativeTable
} from '../../forge/equipment/weapon-native-tables.ts';
import {
    toolBlocksFor,
    toolFieldShown,
    toolFieldStored,
    weaponToolOriginal,
    weaponToolValueHint,
    weaponToolValueProblem,
    weaponToolPairs,
    weaponToolPairChecks,
    weaponToolLabel as toolLabel,
    withToolValue,
    type WeaponToolField
} from '../../forge/equipment/weapon-tool-fields.ts';
import {vanillaReadingText, vanillaValueText, type VanillaFieldValue} from '../../forge/vanilla-values.ts';
import {equipmentCellsHelp, equipmentReadingHelp, equipmentReadingKind} from './equipment-reading.tsx';
import {helpBody} from '../../shared/ui/help-body.tsx';
import {equipmentText} from './equipment-copy.ts';
import {forgeEngineManifest} from '../../forge/runtime-manifest.ts';
import type {WorkshopCatalog, WorkshopState, WorkshopTemplate} from './workshop-types.ts';
import {CommitText, StatNumber, useCommitNumber} from './workshop-number.tsx';
import {isFiniteNumber, isRecord} from '../../forge/json.ts';

const HEX6 = /^#[0-9a-fA-F]{6}$/;

/** A help button should explain the setting, rather than repeat its label. */
const distinctFieldHelp = (label: string, help: string | undefined) => (help?.trim().replace(/[.。]+$/, '') === label.trim() ? undefined : help);

type NativeValue = NonNullable<WorkshopState['nativeTables']>[string][string];
/** 这件装备能改的原版表与它们的原行；手电光斑随「借用原版」一起选，只对某几类装备有意义的字段只在那几类上列。 */
export function nativeTablesFor(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState) {
    return weaponNativeTables().flatMap(table => {
        const original = weaponNativeOriginal(catalog, template, state, table);
        const fields = table.fields.filter(field => !field.borrowed && (!field.kinds || field.kinds.includes(template.kind)));
        return original && fields.length ? [{table: {...table, fields} as WeaponNativeTable, original}] : [];
    });
}

/** 写回原版表的一项（undefined 去掉那一项）；表空了连字段一起去掉。检查器的行与装备命令共用。 */
export function withNativeField(state: WorkshopState, block: string, path: string, value: NativeValue | undefined): WorkshopState {
    const {nativeTables: _old, ...rest} = state,
        nativeTables = withNativeValue(state.nativeTables, block, path, value);
    return nativeTables ? {...rest, nativeTables} : rest;
}
function withNativeValue(values: WorkshopState['nativeTables'], block: string, path: string, value: NativeValue | undefined): WorkshopState['nativeTables'] {
    const next = structuredClone(values ?? {}),
        fields = {...next[block]};
    if (value === undefined) delete fields[path];
    else fields[path] = value;
    if (Object.keys(fields).length) next[block] = fields;
    else delete next[block];
    return Object.keys(next).length ? next : undefined;
}

type Props = {catalog: WorkshopCatalog; template: WorkshopTemplate; state: WorkshopState; disabled: boolean; onChange: (next: WorkshopState) => void};

/** 原版表里的一组字段（`块:path`），一项一行，直接放在检查器的分节里；这件装备没有的表或字段不画。
 *  `skip` 是不显示的字段（随作品名自动写的显示名、由装备类别决定的装备位）。 */
export const HIDDEN_NATIVE_FIELDS: ReadonlySet<string> = new Set(['Item:publicName', 'Item:inventorySlot']);

export function NativeFields({catalog, template, state, disabled, onChange, fields}: Props & {fields: readonly string[]}) {
    const tables = nativeTablesFor(catalog, template, state);
    const commit = (block: string, path: string, value: NativeValue | undefined) => onChange(withNativeField(state, block, path, value));
    return (
        <>
            {fields.flatMap(key => {
                if (HIDDEN_NATIVE_FIELDS.has(key)) return [];
                const [block, path] = key.split(':') as [string, string];
                const entry = tables.find(item => item.table.block === block),
                    field = entry?.table.fields.find(item => item.path === path);
                if (!entry || !field) return [];
                const original = weaponNativePathValue(entry.original, (entry.table.pathPrefix ? entry.table.pathPrefix + '.' : '') + field.path);
                return [
                    <NativeRow
                        key={key}
                        table={entry.table}
                        field={field}
                        original={original}
                        value={state.nativeTables?.[block]?.[path]}
                        disabled={disabled}
                        onCommit={(next, base) => commit(block, path, weaponNativeValuesEqual(next, base) ? undefined : next)}
                    />
                ];
            })}
        </>
    );
}

/** 这件装备能显示的原版字段里，`fields` 有几项在场：分节没有字段就不画。 */
export function nativeFieldsPresent(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState, fields: readonly string[]): number {
    const tables = nativeTablesFor(catalog, template, state);
    return fields.filter(key => {
        if (HIDDEN_NATIVE_FIELDS.has(key)) return false;
        const [block, path] = key.split(':');
        return tables.some(item => item.table.block === block && item.table.fields.some(field => field.path === path));
    }).length;
}

/** 一条原版表字段：一项一行，显示当前值（没改就是原版值），改回原版值就从工程里去掉。颜色按原生 RGBA 浮点改；
 *  动画帧数按秒显示与填写（原版每秒 30 帧），存回块里仍是帧数；一串声音名进入一层单独改。 */
function NativeRow({
    table,
    field,
    original: raw,
    value,
    disabled,
    onCommit: write
}: {
    table: WeaponNativeTable;
    field: WeaponNativeField;
    original: unknown;
    value: unknown;
    disabled: boolean;
    onCommit: (value: NativeValue, base: unknown) => void;
}) {
    const definition = field.definition!;
    const locked = disabled || !definition.editor.writable;
    const fieldKey = `native:${table.block}:${field.path}`,
        name = weaponNativeLabel(table.block, field.path);
    const help =
        field.type === 'color'
            ? t('workshop.native.FlashlightSettings.colorHelp')
            : field.type === 'textList'
              ? [weaponFieldHelp(definition), t('workshop.native.listHelp')].filter(Boolean).join(' ')
              : weaponFieldHelp(definition);
    const seconds = (input: unknown) => (field.frames && typeof input === 'number' ? Math.round((input / weaponNativeFrameRate) * 1e6) / 1e6 : input);
    const original = seconds(weaponNativeShownValue(field, raw));
    // 填回原版的秒数就是原版帧数本身（换算来回会带出 11.00001 这样的尾数），这一项随之从工程里去掉。
    const commit = (next: NativeValue) =>
        field.frames && typeof next === 'number' ? write(next === original ? (raw as NativeValue) : next * weaponNativeFrameRate, raw) : write(next, original);
    const current = value !== undefined ? seconds(value) : original,
        changed = value !== undefined;
    const optionLabel = (value: unknown) => {
        const option = definition.editor.options?.find(entry => entry.value === value);
        return option ? weaponOptionText(option) : String(value);
    };
    const shownOriginal =
        original === undefined
            ? t('workshop.tool.gameValueUnavailable')
            : field.type === 'boolean'
              ? t(original ? 'workshop.diff.on' : 'workshop.diff.off')
              : field.type === 'enum'
                ? optionLabel(original)
                : Array.isArray(original)
                  ? original.join(', ')
                  : String(original);
    const row: Omit<FieldRowProps, 'children'> = {
        wrapper: {...editorField(fieldKey), 'data-native-field': fieldKey},
        label: name,
        help: distinctFieldHelp(name, help),
        changed,
        original: field.type === 'color' ? undefined : shownOriginal,
        restoreLabel: t('workshop.diff.resetField', {field: name}),
        restoreDisabled: locked,
        onRestore: () => commit(original as NativeValue)
    };
    if (field.type === 'number') {
        // 帧数字段按秒填，校验与提示都换算回块里的帧数再比。
        const type = field.integer ? 'integer' : 'number',
            rate = field.frames ? weaponNativeFrameRate : 1,
            shown = typeof current === 'number' ? current : undefined,
            limits = nativeNumberLimits(type);
        const hint =
            shown === undefined
                ? undefined
                : usualRangeHint(
                      name,
                      {
                          min: field.warnMin === undefined ? undefined : field.warnMin / rate,
                          max: field.warnMax === undefined ? undefined : field.warnMax / rate
                      },
                      shown
                  );
        return (
            <CommitNumberRow
                row={row}
                value={shown}
                onCommit={next => commit((next ?? original) as NativeValue)}
                validate={next => nativeNumberProblem(name, type, next * rate)}
                hint={hint ? {text: hint, tone: 'info', data: {'data-native-hint': ''}} : undefined}
                disabled={locked}
                min={limits.min / rate}
                max={limits.max / rate}
                integer={!!field.integer}
                unit={field.frames ? t('workshop.tool.unitSeconds') : weaponUnitText(field.definition?.unit)}
                vanillaValue={String(shown ?? '')}
            />
        );
    }
    if (field.type === 'textList' || field.type === 'soundId' || SOUND_TEXT_FIELDS.has(fieldKey))
        return (
            <div {...row.wrapper} className="min-w-0">
                <NativeSoundRow
                    name={name}
                    help={distinctFieldHelp(name, help)}
                    changed={changed}
                    disabled={locked}
                    single={field.type !== 'textList'}
                    ids={field.type === 'soundId'}
                    field={field}
                    value={value}
                    original={raw}
                    onCommit={next => write(next as NativeValue, raw)}
                    onRestore={() => write(raw as NativeValue, raw)}
                />
            </div>
        );
    const input: FieldInput =
        field.type === 'boolean'
            ? {kind: 'switch', checked: current === true, onChange: next => commit(next)}
            : field.type === 'enum'
              ? {
                    kind: 'choice',
                    value: String(current ?? ''),
                    items: (field.values ?? []).map(member => ({value: member, label: optionLabel(member)})),
                    onChange: next => commit(next)
                }
              : field.type === 'color'
                ? {
                      kind: 'custom',
                      control:
                          isWeaponNativeColor(current) && isWeaponNativeColor(original) ? (
                              <NativeColorControl label={name} value={current} original={original} disabled={locked} onCommit={commit} />
                          ) : (
                              <PropertyText className="text-fg-3">{t('workshop.tool.gameValueUnavailable')}</PropertyText>
                          )
                  }
                : {
                      kind: 'custom',
                      control: <CommitText value={String(current ?? '')} disabled={locked} className="font-mono" onCommit={next => commit(next)} />
                  };
    return (
        <FieldRow {...row} width={input.kind === 'custom' ? 'wide' : 'default'}>
            <FieldControl input={input} label={name} disabled={locked} />
        </FieldRow>
    );
}

/** 原版表或工具的一个数：打字先留草稿，失焦或回车校验，过了才写回，清空就回到原版。只拒绝游戏存不下的数（原生 Single / Int32）；
 *  超出原版常见范围照样写入，行下给提示（有问题时只说问题）。 */
function CommitNumberRow({
    row,
    value,
    onCommit,
    validate,
    hint,
    disabled,
    min,
    max,
    integer,
    unit,
    vanillaValue
}: {
    row: Omit<FieldRowProps, 'children'>;
    value: number | undefined;
    onCommit: (next: number | undefined) => void;
    validate: (next: number) => string | null | undefined;
    hint: FieldNote | undefined;
    disabled: boolean;
    min: number;
    max: number;
    integer: boolean;
    unit: string | undefined;
    vanillaValue: string;
}) {
    const input = useCommitNumber(value, onCommit, next => (next === undefined ? undefined : validate(next)));
    return (
        <FieldRow {...row} notes={input.problem ? [{text: input.problem, tone: 'danger'}] : [hint]}>
            <StatNumber
                value={input.value}
                onValueChange={input.onValueChange}
                onValueCommitted={input.onValueCommitted}
                pending={input.pending}
                refused={input.refused}
                invalid={!!input.problem}
                disabled={disabled}
                min={min}
                max={max}
                step={integer ? 1 : undefined}
                unit={unit}
                format={{useGrouping: false, maximumSignificantDigits: 9}}
                data={{'data-vanilla-value': vanillaValue}}
            />
        </FieldRow>
    );
}

/** 原版表里只存一个声音名的字段（换弹、掏出、蓄力 / 冷却结束、开镜、空仓）：和一串声音的字段一样用声音库选，只是只放一个。 */
export const SOUND_TEXT_FIELDS: ReadonlySet<string> = new Set([
    'native:WeaponAudio:eventReload',
    'native:Item:audioEventEquip',
    'native:WeaponAudio:eventOnChargeupEnd2D',
    'native:WeaponAudio:eventOnCooldownEnd2D',
    'native:WeaponAudio:eventOnChargeupEnd3D',
    'native:WeaponAudio:eventOnCooldownEnd3D',
    'native:WeaponAudio:eventZoomIn',
    'native:WeaponAudio:eventZoomOut',
    'native:WeaponAudio:eventClick'
]);

/** 一个声音字段：名字一行（右边「＋」或「换一个」、改过时的还原），下面一排声音小标签，每个可去掉。改过才写原版是什么。 */
function NativeSoundRow({
    name,
    help,
    changed,
    disabled,
    single,
    ids,
    field,
    value,
    original,
    onCommit,
    onRestore
}: {
    name: string;
    help?: string;
    changed: boolean;
    disabled: boolean;
    single: boolean;
    ids?: boolean;
    field: WeaponNativeField;
    value: unknown;
    original: unknown;
    onCommit: (value: string[] | string | number) => void;
    onRestore: () => void;
}) {
    const language = useLanguage();
    // 编号字段（近战音效）里存的是声音事件的编号：0 是没有声音，其余在声音库里按事件名的编号找回名字。
    const list = (input: unknown) =>
        ids
            ? typeof input === 'number' && input > 0
                ? [String(input)]
                : []
            : Array.isArray(input)
              ? (input as string[])
              : typeof input === 'string' && input
                ? [input]
                : [];
    const current = value !== undefined ? list(value) : list(original);
    const originalList = list(original);
    const save = (next: string[]) => onCommit(ids ? (next.length ? wwiseEventId(next[0]!) : 0) : single ? (next[0] ?? '') : next);
    // 只为显示名字：读声音库的小列表；完整声音目录由选择器打开时自己取。
    const [catalog, setCatalog] = React.useState<AudioBrowseCatalog | null>(null);
    const [catalogState, setCatalogState] = React.useState<'loading' | 'ready' | 'error'>('loading'),
        [reload, setReload] = React.useState(0);
    const life = React.useRef<AbortController | null>(null);
    React.useEffect(() => {
        const own = new AbortController();
        life.current = own;
        setCatalogState('loading');
        void loadAudioBrowseCatalog().then(
            value => {
                if (!own.signal.aborted) {
                    setCatalog(value);
                    setCatalogState('ready');
                }
            },
            () => {
                if (!own.signal.aborted) setCatalogState('error');
            }
        );
        return () => own.abort();
    }, [reload]);
    const events = React.useMemo(() => (catalog ? audioBrowseEvents(catalog) : null), [catalog, language]);
    const eventIds = React.useMemo(
        () => (ids && events ? new Map([...events].map(([name, event]) => [wwiseEventId(name), event] as const)) : null),
        [events, ids]
    );
    const optionFor = (sound: string) => (eventIds ? eventIds.get(Number(sound)) : events?.get(sound));
    const shown = (sound: string) =>
        catalogState === 'loading'
            ? t('workshop.native.soundLoading')
            : catalogState === 'error'
              ? t('workshop.native.soundCatalogUnavailable')
              : (optionFor(sound)?.displayName ?? t('workshop.native.soundUnknown'));
    const pick = async () => {
        const signal = life.current?.signal;
        if (!signal) return;
        const [{showAudioPickerDialog}, source] = await Promise.all([import('../audio/audio-picker-dialog.tsx'), loadAudioBrowseCatalog()]);
        if (signal.aborted) return;
        setCatalog(source);
        setCatalogState('ready');
        const purpose = field.path === 'eventOnAutoFireEnd2D' ? 'stop' : 'sound';
        const picked = await showAudioPickerDialog({purpose, name: weaponFieldText(field.definition!), signal});
        if (signal.aborted || picked?.kind !== 'game') return;
        const name = [...audioBrowseEvents(source)].find(([, event]) => event.id === picked.id)?.[0];
        if (!name) throw Error('AUDIO_EVENT_NOT_FOUND');
        save(single ? [name] : [...current, name]);
    };
    const add = () =>
        void pick().catch(() => {
            if (!life.current?.signal.aborted) notify(t('workshop.native.soundLoadFailed'), {id: 'weapon-audio-picker'});
        });
    const addLabel = t(single && current.length ? 'workshop.native.soundReplace' : 'workshop.native.soundAdd');
    return (
        <div className="grid min-w-0 gap-1 py-1" data-native-sound-row="" data-native-list={field.path} data-native-sound-list="">
            <div className="flex min-h-[26px] min-w-0 items-center gap-1">
                <span className={cn('min-w-0 flex-1 truncate text-ui text-fg-2', changed && 'text-fg-1')}>
                    {name}
                    {changed && <span aria-hidden className="ml-1.5 inline-block size-1.5 rounded-full bg-accent align-middle" />}
                </span>
                {help && <FieldHelp text={help} />}
                {/* 恢复图标的位置一直留着；原版的声音写在它的名字里，不在列表下面另起一行。 */}
                <span className="flex size-control-xs shrink-0 items-center justify-center">
                    {changed && (
                        <IconButton
                            size="icon-xs"
                            variant="ghost"
                            icon={<RotateCcw />}
                            disabled={disabled}
                            label={
                                originalList.length
                                    ? t('common.action.restoreValue', {
                                          label: t('workshop.diff.resetField', {field: name}),
                                          value: originalList.map(shown).join(', ')
                                      })
                                    : t('workshop.diff.resetField', {field: name})
                            }
                            onClick={onRestore}
                        />
                    )}
                </span>
                <IconButton
                    size="icon-xs"
                    variant="ghost"
                    icon={single && current.length ? <Music /> : <Plus />}
                    disabled={disabled}
                    label={addLabel}
                    onClick={add}
                />
            </div>
            {catalogState === 'error' && (
                <PanelWarning tone="danger" action={{label: t('workshop.native.soundRetry'), onClick: () => setReload(count => count + 1)}}>
                    {t('workshop.native.soundCatalogUnavailable')}
                </PanelWarning>
            )}
            {current.length ? (
                <ul className="m-0 flex min-w-0 list-none flex-wrap gap-1 p-0" aria-label={name}>
                    {current.map((sound, index) => (
                        <li
                            key={index + ':' + sound}
                            className="flex h-6 min-w-0 max-w-full items-center gap-1 rounded-full bg-raised py-0 pr-0.5 pl-2 text-ui-sm text-fg-1"
                        >
                            <Music aria-hidden className="size-3 shrink-0 text-hue-audio" />
                            <span className="min-w-0 truncate" title={shown(sound)}>
                                {shown(sound)}
                            </span>
                            <button
                                type="button"
                                disabled={disabled}
                                aria-label={t('workshop.native.soundRemove', {name: shown(sound)})}
                                onClick={() => save(current.filter((_, at) => at !== index))}
                                className="grid size-5 shrink-0 place-items-center rounded-full text-fg-3 outline-none hover:bg-hover hover:text-danger-ink focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent disabled:opacity-40"
                            >
                                <X className="size-3" />
                            </button>
                        </li>
                    ))}
                </ul>
            ) : (
                <p className="m-0 text-ui-sm text-fg-3">{t('workshop.native.soundEmpty')}</p>
            )}
        </div>
    );
}
/** Colour numbers use the same blur/Enter commit as other native fields: one edit, one undo. */
function NativeColorNumber({
    label,
    value,
    original,
    disabled,
    step,
    unit,
    validate,
    onCommit
}: {
    label: string;
    value: number;
    original: number;
    disabled: boolean;
    step: number;
    unit?: string;
    validate?: (next: number) => string | undefined;
    onCommit: (next: number) => void;
}) {
    const input = useCommitNumber(
        value,
        next => onCommit(next ?? original),
        next => (next === undefined ? undefined : validate ? validate(next) : nativeNumberProblem(label, 'number', next))
    );
    return (
        <div className="grid min-w-0 gap-1">
            <StatNumber
                aria-label={label}
                value={input.value}
                onValueChange={input.onValueChange}
                onValueCommitted={input.onValueCommitted}
                pending={input.pending}
                refused={input.refused}
                invalid={!!input.problem}
                disabled={disabled}
                step={step}
                unit={unit}
                format={{useGrouping: false, maximumSignificantDigits: 21}}
            />
            {input.problem && <PanelWarning tone="danger">{input.problem}</PanelWarning>}
        </div>
    );
}

// ---- 颜色 ----

/** Picker and brightness edit the real native colour; raw channels remain available for signed/HDR values. */
function NativeColorControl({
    label,
    value,
    original,
    disabled,
    onCommit
}: {
    label: string;
    value: WeaponNativeColor;
    original: WeaponNativeColor;
    disabled: boolean;
    onCommit: (color: WeaponNativeColor) => void;
}) {
    const rgba = [value.r, value.g, value.b, value.a],
        look = colorLook(rgba, 'alpha');
    const commit = (base: readonly number[], brightness: number) => {
        const [r, g, b] = colorValue(base, brightness, 'alpha', rgba);
        onCommit({r: r!, g: g!, b: b!, a: value.a});
    };
    return (
        <div data-native-color-control="" className="grid w-full min-w-0 gap-2">
            <ColorControl label={label} value={toHex(look.base)} disabled={disabled} onCommit={hex => commit(fromHex(hex), look.brightness)} />
            <PropertyRow label={t('workshop.native.colorBrightness')} data-native-color-brightness="">
                <NativeColorNumber
                    label={t('workshop.native.colorBrightness')}
                    value={look.brightness}
                    original={colorLook([original.r, original.g, original.b, original.a], 'alpha').brightness}
                    disabled={disabled}
                    step={0.1}
                    onCommit={next => commit(look.base, next)}
                />
            </PropertyRow>
            <PropertyRow label={t('workshop.tool.alpha', {field: label})} data-native-color-alpha="">
                <NativeColorNumber
                    label={t('workshop.tool.alpha', {field: label})}
                    value={value.a * 100}
                    original={original.a * 100}
                    disabled={disabled}
                    unit="%"
                    step={1}
                    validate={next => nativeNumberProblem(label, 'number', next / 100)}
                    onCommit={next => onCommit({...value, a: next / 100})}
                />
            </PropertyRow>
            <details className="min-w-0 border-t border-line pt-1" data-native-color-raw="">
                <summary className="cursor-pointer text-ui-sm text-fg-3">{t('workshop.native.colorChannels')}</summary>
                <div className="grid min-w-0 grid-cols-2 gap-2 pt-2">
                    {weaponNativeColorChannels.map(key => (
                        <div key={key} className="grid min-w-0 gap-1" data-color-channel={key}>
                            <span className="text-label text-fg-2">{key.toUpperCase()}</span>
                            <NativeColorNumber
                                label={label + ' ' + key.toUpperCase()}
                                value={value[key]}
                                original={original[key]}
                                disabled={disabled}
                                step={0.01}
                                onCommit={next => onCommit({...value, [key]: next})}
                            />
                            <span className="text-ui-sm tabular-nums text-fg-3 [overflow-wrap:anywhere]">
                                {t('workshop.diff.original', {value: String(original[key])})}
                            </span>
                        </div>
                    ))}
                </div>
            </details>
        </div>
    );
}

type Rgba = [number, number, number, number];
const channel = (value: number) =>
    Math.round(Math.min(1, Math.max(0, value)) * 255)
        .toString(16)
        .padStart(2, '0')
        .toUpperCase();
const hex6 = (rgba: readonly number[]) => '#' + rgba.slice(0, 3).map(channel).join('');
const css = (rgba: readonly number[]) =>
    `rgb(${rgba
        .slice(0, 3)
        .map(value => Math.round(value * 255))
        .join(' ')} / ${rgba[3] ?? 1})`;
export function rgbaOf(input: unknown): Rgba | null {
    const channels = Array.isArray(input)
        ? (input as number[])
        : typeof input === 'string' && /^#(?:[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(input)
          ? [...input.slice(1).matchAll(/../g)].map(part => parseInt(part[0], 16) / 255)
          : [];
    if (channels.length === 3) return [channels[0]!, channels[1]!, channels[2]!, 1];
    return channels.length === 4 ? (channels as Rgba) : null;
}

/**
 * 一个颜色：色块（点开系统取色器）、十六进制、透明度百分比。取色器拖动时只换预览，关掉取色器才提交一笔。
 * `preview` 给了就用它画色块（原版是渐变时画整条渐变）。
 */
function ColorControl({
    label,
    value,
    alpha,
    disabled,
    preview,
    onCommit
}: {
    label: string;
    value: string;
    alpha?: number;
    disabled: boolean;
    preview?: string;
    onCommit: (hex: string, alpha?: number) => void;
}) {
    const picker = React.useRef<HTMLInputElement>(null);
    const [live, setLive] = React.useState<string | null>(null);
    const latest = React.useRef({value, alpha, onCommit});
    latest.current = {value, alpha, onCommit};
    React.useEffect(() => {
        const input = picker.current;
        if (!input) return;
        // 原生 change 在取色器关上时才来；React 的 onChange 是每一次拖动。
        const done = () => {
            setLive(null);
            const next = input.value.toUpperCase();
            if (next !== latest.current.value.toUpperCase()) latest.current.onCommit(next, latest.current.alpha);
        };
        input.addEventListener('change', done);
        return () => input.removeEventListener('change', done);
    }, []);
    const percent = useCommitNumber(
        alpha === undefined ? undefined : Math.round(alpha * 1000) / 10,
        next => {
            if (next !== undefined) onCommit(value, next / 100);
        },
        next => (next === undefined || next < 0 || next > 100 ? t('workshop.validation.toolColor', {label}) : undefined)
    );
    const solid = rgbaOf(value) ?? [1, 1, 1, 1];
    const swatch = live ?? preview ?? css([solid[0], solid[1], solid[2], alpha ?? 1]);
    return (
        <div data-color-control="" className="flex w-full min-w-0 items-center gap-1">
            <label
                className={cn('relative block size-[26px] shrink-0 overflow-hidden rounded-control border border-line-strong', !disabled && 'cursor-pointer')}
                style={{background: swatch}}
            >
                <input
                    ref={picker}
                    type="color"
                    aria-label={label}
                    value={(live ?? value).slice(0, 7)}
                    disabled={disabled}
                    onChange={event => setLive(event.target.value)}
                    className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
                />
            </label>
            <CommitText
                value={value.slice(0, 7).toUpperCase()}
                disabled={disabled}
                maxLength={7}
                className="min-w-0 flex-1 font-mono uppercase"
                invalid={draft => !HEX6.test(draft.trim())}
                onCommit={next => {
                    const hex = next.trim().toUpperCase();
                    if (HEX6.test(hex)) onCommit(hex, alpha);
                }}
            />
            {alpha !== undefined && (
                <StatNumber
                    aria-label={t('workshop.tool.alpha', {field: label})}
                    value={percent.value}
                    onValueChange={percent.onValueChange}
                    onValueCommitted={percent.onValueCommitted}
                    pending={percent.pending}
                    refused={percent.refused}
                    invalid={!!percent.problem}
                    disabled={disabled}
                    min={0}
                    max={100}
                    step={1}
                    unit="%"
                    format={{useGrouping: false, maximumFractionDigits: 1}}
                    className="w-[4.5rem] shrink-0"
                />
            )}
        </div>
    );
}

// ---- 工具数值 ----

/** 工具数字框的步进边界：扫描张角是 0–360 度，其余到原生类型为止。 */
const toolLimits = (field: WeaponToolField) => (field.coneAngle ? {min: 0, max: 360} : nativeNumberLimits(field.type === 'integer' ? 'integer' : 'number'));
const implementedToolField = (id: string) =>
    (forgeEngineManifest().definitionFields ?? []).some(field => field.providerId === 'forge.module.gtfo.weapon' && field.fieldId === id);
/** 工具字段能不能改：字段表标为可写、且 Forge 武器模组已经实现。 */
export const toolFieldWritable = (block: string, path: string) => {
    const definition = weaponField('weapon.' + block + '.' + path);
    return definition.editor.writable && implementedToolField(definition.id);
};

type ToolValues = WorkshopState['toolFields'];
/** 一种工具（`weapon-tool-fields.ts` 的键）能改的工具数值：装备工坊的武器与消耗品共用这一块，只收作者改过的值。 */
export function ToolFields({
    tool,
    itemId,
    values,
    disabled,
    onChange
}: {
    tool: string;
    itemId: number;
    values: ToolValues;
    disabled: boolean;
    onChange: (next: ToolValues) => void;
}) {
    const tools = toolBlocksFor(tool)
        .map(block => ({
            ...block,
            fields: block.fields.filter(field => {
                const pair = weaponToolPairs.find(pair => pair.block === block.block && (pair.keys as readonly string[]).includes(field.path));
                return (pair?.keys ?? [field.path]).some(
                    path =>
                        values?.[block.block]?.[path] !== undefined ||
                        weaponToolOriginal(itemId, block.block, block.fields.find(entry => entry.path === path)!)?.status !== 'not-applicable'
                );
            })
        }))
        .filter(block => block.fields.length > 0);
    if (!tools.length) return null;
    return (
        <div className="contents" data-workshop-tools={tool} {...editorField('tools')}>
            {tools.map((block, index) => (
                <PanelSection
                    key={block.block}
                    data-tool-block={block.block}
                    help={index === 0 ? t('workshop.tool.help') : undefined}
                    title={weaponFieldGroup(block.block, block.fields[0]!.path)}
                >
                    {block.fields.map(field => {
                        const pair = weaponToolPairs.find(pair => pair.block === block.block && (pair.keys as readonly string[]).includes(field.path));
                        if (pair)
                            return field.path === pair.keys[0] ? (
                                <ToolRangeRow
                                    key={pair.id}
                                    pair={pair}
                                    fields={pair.keys.map(path => block.fields.find(field => field.path === path)!)}
                                    itemId={itemId}
                                    values={values?.[block.block]}
                                    disabled={disabled}
                                    onCommit={updates => {
                                        let next = values;
                                        for (const [path, value] of Object.entries(updates)) next = withToolValue(next, block.block, path, value);
                                        onChange(next);
                                    }}
                                    onRestore={() =>
                                        onChange(
                                            withToolValue(withToolValue(values, block.block, pair.keys[0], undefined), block.block, pair.keys[1], undefined)
                                        )
                                    }
                                />
                            ) : null;
                        return (
                            <ToolRow
                                key={field.path}
                                block={block.block}
                                field={field}
                                original={weaponToolOriginal(itemId, block.block, field)}
                                value={values?.[block.block]?.[field.path]}
                                disabled={disabled}
                                onCommit={value => onChange(withToolValue(values, block.block, field.path, value))}
                            />
                        );
                    })}
                </PanelSection>
            ))}
        </div>
    );
}
const weaponFieldGroup = (block: string, path: string) => weaponEditorText(weaponField('weapon.' + block + '.' + path).editor, 'group');
const chargeEndpoint = (block: string, path: string) => block === 'forge.vanilla.tool.glue-gun' && /^m_(fireDelay|forceSize|spread)(Min|Max)$/.test(path);
const mineDamage = (block: string, path: string) => block === 'forge.etc.MineDeployer' && /^Damage(Min|Max)$/.test(path);

function ToolRangeRow({
    pair,
    fields,
    itemId,
    values,
    disabled,
    onCommit,
    onRestore
}: {
    pair: (typeof weaponToolPairs)[number];
    fields: WeaponToolField[];
    itemId: number;
    values: Record<string, number | string> | undefined;
    disabled: boolean;
    onCommit: (values: Record<string, number | undefined>) => void;
    onRestore: () => void;
}) {
    const originals = fields.map(field => weaponToolOriginal(itemId, pair.block, field));
    const defaults = Object.fromEntries(fields.map((field, index) => [field.path, originals[index]?.value]));
    const effective = {...defaults, ...values};
    const [drafts, setDrafts] = React.useState<Record<string, number | null>>({}),
        [problem, setProblem] = React.useState<{path: string; message: string} | null>(null);
    // An unrelated setting in this block must not discard a held distance / count draft.
    const stored = JSON.stringify(fields.map(field => values?.[field.path] ?? null));
    React.useEffect(() => {
        setDrafts({});
        setProblem(null);
    }, [stored, itemId]);
    // 只拒绝游戏存不下的数与原生拿两端之差做除数时的相等两端；反着填照样写入，提示写在行下。
    const commit = (path: string, next: number | null) => {
        const candidate = {
            ...effective,
            ...Object.fromEntries(Object.entries(drafts).map(([key, value]) => [key, value ?? defaults[key]])),
            [path]: next ?? defaults[path]
        };
        const message =
            fields
                .map(field =>
                    candidate[field.path] === undefined ? undefined : weaponToolValueProblem(field, candidate[field.path], toolLabel(pair.block, field.path))
                )
                .find(Boolean) ?? weaponToolPairChecks(pair.block, candidate).errors[0];
        if (message) {
            setProblem({path, message});
            return false;
        }
        setProblem(null);
        setDrafts({});
        onCommit(
            Object.fromEntries(
                fields.map(field => [field.path, candidate[field.path] === defaults[field.path] ? undefined : (candidate[field.path] as number)])
            )
        );
        return true;
    };
    const hints = problem
        ? []
        : [
              ...fields.flatMap(field => {
                  const hint =
                      values?.[field.path] === undefined ? undefined : weaponToolValueHint(field, values[field.path], toolLabel(pair.block, field.path));
                  return hint ? [hint] : [];
              }),
              ...(fields.some(field => values?.[field.path] !== undefined) ? weaponToolPairChecks(pair.block, effective).warnings : [])
          ];
    const unavailable = fields.some(
        field => !weaponField('weapon.' + pair.block + '.' + field.path).editor.writable || !implementedToolField('weapon.' + pair.block + '.' + field.path)
    )
        ? t('workshop.tool.notAvailable')
        : originals.some(original => original?.status === 'not-applicable')
          ? t('workshop.tool.notApplicable')
          : undefined;
    const locked = disabled || !!unavailable;
    const label = t(`workshop.tool.pair.${pair.id}`),
        changed = fields.some(field => values?.[field.path] !== undefined);
    const readings = equipmentCellsHelp(
        originals.map((original, index) => ({label: t(`workshop.cell.${pair.cells[index]}`), help: equipmentReadingHelp(original)}))
    );
    const help = helpBody({...readings, lead: [unavailable ?? '', ...(readings.lead ?? [])]});
    return (
        <FieldRow
            wrapper={{...editorField(`tool:${pair.block}:${pair.keys[0]}`), 'data-tool-pair': pair.id}}
            label={label}
            help={help}
            width="wide"
            className="[&>div]:grid-cols-1"
            changed={changed}
            restoreDisabled={locked}
            restoreLabel={t('workshop.diff.resetField', {field: label})}
            onRestore={onRestore}
            notes={[
                problem && {text: problem.message, tone: 'danger'},
                ...hints.map(hint => ({text: hint, tone: 'info' as const, data: {'data-tool-hint': pair.id}}))
            ]}
        >
            <PairCells labels={pair.cells.map(cell => t(`workshop.cell.${cell}`)) as [string, string]}>
                {
                    fields.map((field, index) => (
                        <span key={field.path} {...editorField(`tool:${pair.block}:${field.path}`)} className="grid min-w-0 gap-1">
                            <span aria-hidden="true" className="text-ui-sm text-fg-2">
                                {t(`workshop.cell.${pair.cells[index]}`)}
                            </span>
                            <StatNumber
                                id={'tool-' + pair.block + '-' + field.path}
                                value={
                                    Object.hasOwn(drafts, field.path)
                                        ? drafts[field.path]!
                                        : typeof effective[field.path] === 'number'
                                          ? (effective[field.path] as number)
                                          : null
                                }
                                onValueChange={next => setDrafts(current => ({...current, [field.path]: next}))}
                                onValueCommitted={next => commit(field.path, next)}
                                pending={Object.hasOwn(drafts, field.path)}
                                refused={problem?.path === field.path}
                                invalid={problem?.path === field.path}
                                disabled={locked}
                                {...toolLimits(field)}
                                step={field.type === 'integer' ? 1 : undefined}
                                unit={weaponUnitText(field.unit)}
                                format={{useGrouping: false, maximumSignificantDigits: 21}}
                                data={{'data-vanilla-value': String(defaults[field.path] ?? '')}}
                            />
                        </span>
                    )) as [React.ReactNode, React.ReactNode]
                }
            </PairCells>
        </FieldRow>
    );
}

/** WeaponFieldApplier 直接设置绝对值，不以原版值换算；已实现的字段无需等参照值就能填写。为什么不能改、原版读数都在 ⓘ 里。 */
function ToolRow({
    block,
    field,
    original,
    value,
    disabled,
    onCommit
}: {
    block: string;
    field: WeaponToolField;
    original: VanillaFieldValue | undefined;
    value: number | string | undefined;
    disabled: boolean;
    onCommit: (value: number | string | undefined) => void;
}) {
    const definition = weaponField('weapon.' + block + '.' + field.path);
    const unavailable = !toolFieldWritable(block, field.path)
        ? t('workshop.tool.notAvailable')
        : original?.status === 'not-applicable'
          ? t('workshop.tool.notApplicable')
          : undefined;
    const locked = disabled || !!unavailable;
    const fieldKey = `tool:${block}:${field.path}`,
        label = toolLabel(block, field.path);
    const base = typeof original?.value === 'number' || typeof original?.value === 'string' ? original.value : undefined;
    const reading = vanillaReadingText(original);
    const pending = original?.value === undefined && !reading;
    const readingHelp = equipmentReadingHelp(original, read =>
        field.type === 'color'
            ? (colorText(read) ?? vanillaValueText(read))
            : typeof read === 'number'
              ? String(toolFieldShown(field, read))
              : vanillaValueText(read)
    );
    const help = helpBody({
        lead: [
            chargeEndpoint(block, field.path)
                ? t('workshop.tool.chargeEndpointHelp')
                : mineDamage(block, field.path)
                  ? t('workshop.tool.mineDamageHelp')
                  : (distinctFieldHelp(label, weaponFieldHelp(definition)) ?? ''),
            field.shared ? t('workshop.tool.sharedScope') : '',
            unavailable ?? '',
            ...(readingHelp.lead ?? [])
        ],
        tables: readingHelp.tables,
        details: readingHelp.details
    });
    const shownBase = base === undefined ? undefined : toolFieldShown(field, base);
    const readingKind = equipmentReadingKind(original);
    const originalText = field.type === 'color' ? colorText(original?.value) : isFiniteNumber(shownBase) ? String(shownBase) : undefined;
    const row: Omit<FieldRowProps, 'children'> = {
        wrapper: editorField(fieldKey),
        label,
        help,
        changed: value !== undefined,
        className: '[&_[data-slot=property-row-label]>label]:whitespace-normal',
        original: readingKind === 'sourceVanilla' ? (originalText ?? equipmentText('sourceUnknown')) : equipmentText(readingKind),
        restoreLabel: t('workshop.diff.resetField', {field: label}),
        restoreDisabled: locked,
        onRestore: () => onCommit(undefined)
    };
    if (pending && unavailable)
        return (
            <FieldRow {...row}>
                <PropertyText className="text-fg-3">—</PropertyText>
            </FieldRow>
        );
    if (field.type === 'color')
        return (
            <FieldRow {...row} width="wide">
                <ToolColor label={label} original={original?.value} value={value as string | undefined} disabled={locked} onCommit={onCommit} />
            </FieldRow>
        );
    // 扫描张角这类字段按度数显示与填写，工程里存的是原生值（toolFieldShown / toolFieldStored 换算）。
    const stored = value as number | undefined,
        current = stored ?? (base as number | undefined);
    const hint = stored === undefined ? undefined : weaponToolValueHint(field, stored, label);
    return (
        <CommitNumberRow
            row={row}
            value={current === undefined ? undefined : Number(toolFieldShown(field, current))}
            onCommit={next => {
                const native = next === undefined ? undefined : Number(toolFieldStored(field, next));
                onCommit(native === base ? undefined : native);
            }}
            validate={next =>
                field.coneAngle && !(next >= 0 && next <= 360)
                    ? t('workshop.tool.coneAngleRange', {label})
                    : weaponToolValueProblem(field, toolFieldStored(field, next), label)
            }
            hint={hint ? {text: hint, tone: 'info', data: {'data-tool-hint': field.path}} : undefined}
            disabled={locked}
            {...toolLimits(field)}
            integer={field.type === 'integer'}
            unit={weaponUnitText(field.unit)}
            vanillaValue={String(base ?? '')}
        />
    );
}

/** 原版颜色（RGBA 浮点或一条渐变）写成读者看得懂的 `#RRGGBB`，渐变写起止两色；不是颜色时是 undefined。 */
export const colorText = (input: unknown) => {
    const gradient = isRecord(input) ? (input as {start: unknown; end: unknown}) : undefined;
    const start = rgbaOf(gradient?.start ?? input);
    return start
        ? hex6(start) +
              (start[3] < 1 ? ' · ' + Math.round(start[3] * 100) + '%' : '') +
              (gradient ? ' → ' + (rgbaOf(gradient.end) ? hex6(rgbaOf(gradient.end)!) : '') : '')
        : undefined;
};

/** 工具颜色存进工程的样子：模组接受的 `#RRGGBBAA`；和原版（渐变取起点）一样就是 undefined。 */
export function toolColorStored(original: unknown, hex: string, alpha: number): string | undefined {
    const gradient = isRecord(original) ? (original as {start: unknown}) : undefined;
    const base = rgbaOf(gradient?.start ?? original),
        encode = (color: string, value: number) => color.toUpperCase() + channel(value);
    const next = encode(hex, alpha);
    return base && next === encode(hex6(base), base[3]) ? undefined : next;
}
/** 工具颜色：原版是 RGBA 浮点（有的是一条渐变），作者改色后存成模组接受的 `#RRGGBBAA`；改回原色就去掉这一项。 */
function ToolColor({
    label,
    original,
    value,
    disabled,
    onCommit
}: {
    label: string;
    original: unknown;
    value: string | undefined;
    disabled: boolean;
    onCommit: (value: string | undefined) => void;
}) {
    const gradient = isRecord(original) ? (original as {start: unknown; end: unknown}) : undefined;
    const originalColor = rgbaOf(gradient?.start ?? original),
        base = originalColor ?? [1, 1, 1, 1],
        current = (value ? rgbaOf(value) : null) ?? base;
    const end = gradient ? rgbaOf(gradient.end) : null;
    const preview = value === undefined && end ? `linear-gradient(90deg, ${css(base)}, ${css(end)})` : undefined;
    const commit = (hex: string, alpha = current[3]) => onCommit(toolColorStored(original, hex, alpha));
    return <ColorControl label={label} value={hex6(current)} alpha={current[3]} preview={preview} disabled={disabled} onCommit={commit} />;
}
