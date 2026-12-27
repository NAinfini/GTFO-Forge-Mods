/** Rundown「玩家基础数值」页：原版 PlayerDataBlock 的玩法字段。游戏只有一份玩家数值，装了这个包就对整个 Rundown 的
 *  每一关生效，所以它在 Rundown 页而不在某一关里。整页是「全部参数」的样子（FieldBrowser 连成一列滚动）：左栏分组，
 *  右边分组卡片三列排；没改过的输入框预填原版值，改过的项标琥珀点；顶上搜索和「只看改动」。只有改过的值写进文档
 *  （数字回车或失焦时写，开关选完就写），清空或「恢复原版」就删掉它。 */
import {useEffect, useState} from 'react';
import {RotateCcw} from 'lucide-react';
import {t} from '../../../shared/i18n/i18n.ts';
import {Input} from '../../../shared/ui/input.tsx';
import {Button} from '../../../shared/ui/button.tsx';
import {FieldRow} from '../../../shared/editor/field-control.tsx';
import {notify} from '../../../shared/ui/toast.tsx';
import {FieldBrowser, type FieldBrowserField, type FieldBrowserGroup} from '../../../shared/editor/dialog-layouts.tsx';
import {usualRange, usualRangeHint} from '../../../forge/usual-range.ts';
import {MapSelectField as SelectField} from '../inspector/map-select-field.tsx';
import {loadVanillaPlayerBlock} from '../../../forge/map/editor-game-data.ts';
import {mapControlHelp, mapControlText} from '../../../forge/map/map-fields.ts';
import type {MapRundown} from '../../../forge/map/map-document.ts';
import {Switch} from '../../../shared/ui/switch.tsx';
import {
    rundownPlayerFields,
    rundownNativePlayerFields,
    nextRundownPlayerValues,
    vanillaPlayerValue,
    type RundownNativePlayerField,
    type RundownPlayerUnit,
    type RundownPlayerValues
} from '../../../forge/map/rundown-player.ts';
import type {MapState} from '../state/map-state.ts';
import {errorMessage} from '../../../forge/json.ts';

const tp = (key: string, params?: Record<string, unknown>) => t('map.player.' + key, params as never);

/** 页面上的一项：投影里有入口的字段。 */
interface PlayerEntry {
    field: RundownNativePlayerField;
    group: string;
    tier: 'basic' | 'advanced';
    unit?: RundownPlayerUnit;
    label: string;
    help?: string;
}
/** 「体力」一组有 20 项：体力随速度变化的那 12 项单独成一组「体力与速度」，其余是恢复与上限。 */
const staminaSpeed = /^Stamina(High|Low|Enable|MoveSpeed|MeleeSpeed|StrafeSpeed)/;
const groupOrder = ['health', 'fall', 'movement', 'view', 'items', 'noAir', 'ammo', 'stamina', 'staminaSpeed', 'staminaCost'] as const;
/** 投影里只把名字换个说法写成「玩家基础数值：xxx」的帮助没有信息量，不进 info 图标。 */
const placeholderHelp = /^(玩家基础数值：|Player base stats: )/;
/** 三项开局弹药是全 Rundown 的基数：每一关实际开局带多少，再乘那一关「开局与补给」里的倍率。 */
const ammoBase = new Set(['AmmoStandardInitial', 'AmmoSpecialInitial', 'AmmoClassInitial']);
const groupHue: Readonly<Record<string, FieldBrowserGroup['hue']>> = {
    health: 'ok',
    fall: 'enemy',
    movement: 'map',
    view: 'behavior',
    items: 'audio',
    noAir: 'model',
    ammo: 'weapon',
    stamina: 'guide',
    staminaSpeed: 'mechanism',
    staminaCost: 'room'
};

function playerEntries(): PlayerEntry[] {
    const visible = new Map(rundownPlayerFields().map(field => [field.path, field]));
    return rundownNativePlayerFields.map(field => {
        const shown = visible.get(field.path);
        if (!shown) throw Error('Player field has no editor entry: ' + field.path);
        const help = mapControlHelp('player.' + shown.path);
        return {
            field,
            group: shown.group === 'stamina' && staminaSpeed.test(shown.path) ? 'staminaSpeed' : shown.group,
            tier: shown.tier,
            unit: shown.unit,
            label: mapControlText('player.' + shown.path),
            ...(placeholderHelp.test(help) ? {} : {help})
        };
    });
}
/** 页签上「改了 N 项」的 N。 */
export const changedPlayerCount = (rundown: MapRundown) => Object.keys(rundown.player ?? {}).length;

/** 原版玩家块：从地图原生数据里读，失败时页面照样能编辑，只是输入框里没有原版值的提示。 */
export function useVanillaPlayer(signal: AbortSignal): Record<string, unknown> | null {
    const [block, setBlock] = useState<Record<string, unknown> | null>(null);
    useEffect(() => {
        void loadVanillaPlayerBlock(signal)
            .then(block => {
                if (!signal.aborted) setBlock(block);
            })
            .catch(error => {
                if (!signal.aborted) notify(errorMessage(error), {id: 'vanilla-player-block'});
            });
    }, [signal]);
    return block;
}

/** 页面上的一次输入：空串删掉（回到原版），不合法的点名字段拒绝。 */
function nextPlayerValues(
    current: RundownPlayerValues | undefined,
    entry: PlayerEntry,
    raw: string,
    vanilla: Record<string, unknown> | null
): RundownPlayerValues | undefined {
    const text = raw.trim();
    const value = !text ? null : entry.field.kind === 'boolean' ? (text === 'true' ? true : text === 'false' ? false : undefined) : Number(text);
    if (value === undefined) throw Error(tp('invalid', {field: entry.label}));
    try {
        return nextRundownPlayerValues(current, entry.field, value, vanilla);
    } catch {
        throw Error(tp('invalid', {field: entry.label}));
    }
}
/** 数字输入：打字只改草稿，回车或失焦写入；Esc 放弃。清空后的灰字提示是原版值。 */
function NumberInput({
    value,
    placeholder,
    label,
    integer,
    onCommit
}: {
    value: string;
    placeholder: string;
    label: string;
    integer: boolean;
    onCommit: (text: string) => boolean;
}) {
    const [draft, setDraft] = useState(value);
    useEffect(() => setDraft(value), [value]);
    const commit = () => {
        if (draft.trim() === value) return;
        if (!onCommit(draft)) setDraft(value);
    };
    return (
        <Input
            inline
            type="number"
            inputMode="decimal"
            step={integer ? 1 : 'any'}
            className="tabular-nums"
            aria-label={label}
            placeholder={placeholder}
            value={draft}
            onChange={event => setDraft(event.target.value)}
            onBlur={commit}
            onKeyDown={event => {
                if (event.key === 'Enter') {
                    event.preventDefault();
                    commit();
                }
                if (event.key === 'Escape') setDraft(value);
            }}
        />
    );
}

export function RundownPlayerPage({state, rundown}: {state: MapState; rundown: MapRundown}) {
    const vanilla = useVanillaPlayer(state.signal);
    const all = playerEntries();
    const stored = rundown.player ?? {};
    // 基本层只有新手一眼会用的几项；已经改过高级项的 Rundown 打开时直接展开高级层，避免改动被藏起来。
    const [advanced, setAdvanced] = useState(() => all.some(entry => entry.tier === 'advanced' && stored[entry.field.path] !== undefined));
    const entries = all.filter(entry => advanced || entry.tier === 'basic');
    const write = (entry: PlayerEntry, raw: string): boolean => {
        try {
            const values = nextPlayerValues(rundown.player, entry, raw, vanilla);
            return state.setRundownField(draft => {
                if (values) draft.player = values;
                else delete draft.player;
            });
        } catch (failure) {
            notify(errorMessage(failure), {id: 'map-rundown-player-error', type: 'error'});
            return false;
        }
    };
    const changed = Object.keys(stored).length;
    const groups: FieldBrowserGroup[] = groupOrder
        .filter(id => entries.some(entry => entry.group === id))
        .map(id => ({id, label: tp('group.' + id), hue: groupHue[id]}));
    const fields: FieldBrowserField[] = entries.map(entry => {
        const {field} = entry,
            original = vanillaPlayerValue(vanilla, field.path),
            value = stored[field.path];
        const edited = value !== undefined;
        const originalText = original === undefined ? undefined : typeof original === 'boolean' ? tp(original ? 'on' : 'off') : String(original);
        const label = field.kind === 'boolean' || !entry.unit ? entry.label : tp('withUnit', {label: entry.label, unit: tp('unit.' + entry.unit)});
        // 超出原版常见范围只提示：值照样写进玩家数值块，只有原生类型存不下才拒绝。
        const hint = field.kind !== 'boolean' && typeof value === 'number' ? usualRangeHint(undefined, usualRange(field), value) : undefined;
        return {
            id: field.path,
            group: entry.group,
            label,
            keywords: field.path,
            flagged: edited,
            render: () => (
                <FieldRow
                    wrapper={{'data-player-field': field.path, 'data-player-edited': edited ? 'true' : undefined}}
                    label={label}
                    help={ammoBase.has(field.path) ? tp('ammoBaseHelp') : entry.help}
                    changed={edited}
                    original={originalText}
                    onRestore={() => write(entry, '')}
                    restoreLabel={tp('reset', {value: originalText === undefined ? tp('vanillaUnknown') : tp('vanilla', {value: originalText})})}
                    notes={[hint && {text: hint, data: {'data-player-hint': field.path}}]}
                >
                    {field.kind === 'boolean' ? (
                        <SelectField
                            inline
                            label={label}
                            value={edited ? String(value) : ''}
                            onValueChange={next => write(entry, next)}
                            items={[
                                {value: '', label: originalText === undefined ? tp('vanillaUnknown') : tp('vanilla', {value: originalText})},
                                {value: 'true', label: tp('on')},
                                {value: 'false', label: tp('off')}
                            ]}
                        />
                    ) : (
                        <NumberInput
                            value={edited ? String(value) : (originalText ?? '')}
                            placeholder={originalText ?? ''}
                            label={label}
                            integer={field.kind === 'integer'}
                            onCommit={text => write(entry, text)}
                        />
                    )}
                </FieldRow>
            )
        };
    });
    // 分组只用一条细顶线和小色点区分，不铺整条色带；格子放宽到标签和输入框能排在一行。
    return (
        <div
            className="flex h-full min-h-[560px] flex-col overflow-hidden rounded-overlay border border-line bg-panel [&_[data-field-group]]:border-t [&_[data-field-group]]:border-t-line-strong [&_[data-field-group]>div]:grid-cols-[repeat(auto-fill,minmax(320px,1fr))] [&_[data-slot=field-group-header]]:bg-transparent"
            data-player-page=""
        >
            <header className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-line px-5 pt-4 pb-3">
                <h2 className="m-0 text-section text-fg-1">{tp('title')}</h2>
            </header>
            <FieldBrowser
                layout="scroll"
                markFlaggedGroups
                groups={groups}
                fields={fields}
                flaggedLabel={tp('onlyChanged')}
                toolbarEnd={
                    <>
                        <label className="flex items-center gap-2 text-ui-sm text-fg-2">
                            <Switch size="sm" checked={advanced} onCheckedChange={setAdvanced} aria-label={tp('advanced')} data-player-advanced="" />
                            {tp('advanced')}
                        </label>
                        <span data-player-changed="">{tp('changedCount', {count: changed})}</span>
                        <Button
                            size="sm"
                            variant="ghost"
                            disabled={!changed}
                            data-player-restore-all=""
                            onClick={() =>
                                state.setRundownField(draft => {
                                    delete draft.player;
                                })
                            }
                        >
                            <RotateCcw />
                            {tp('restoreAll')}
                        </Button>
                    </>
                }
            />
        </div>
    );
}
