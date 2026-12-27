/** 「普通门」弹窗：远征平衡里作者真正看得出效果的那几项——门有多结实、门上不上锁、门一开始开不开、泡沫封门。
 *
 *  每个区域能捡到几次医疗、弹药、工具弹药、消毒，只在区域里设置（区域总表与区域设置），这里不再有第二个入口；
 *  敌人总量、区域覆盖倍率、物资三项、资源包大小这些看不出效果或查不清的项也不露出，导出沿用原版值。
 *  每项一句话说明，并写原版默认值；改过的项带琥珀点，可以单项或整体恢复原版。 */
import type {ReactNode} from 'react';
import {Button} from '../../../shared/ui/button.tsx';
import {FieldRow} from '../../../shared/editor/field-control.tsx';
import {editorField} from '../../../shared/editor/inspector.tsx';
import {FieldBrowser, type FieldBrowserField, type FieldBrowserGroup} from '../../../shared/editor/dialog-layouts.tsx';
import {t} from '../../../shared/i18n/i18n.ts';
import {blockFor} from '../../../forge/map/map-native-lookup.ts';
import {nativeNumber, nativeObject} from '../../../forge/map/map-native-values.ts';
import type {NativeEditingDocument, NativeGameData} from '../../../forge/map/map-native-types.ts';
import type {JsonValue} from '../../../forge/contracts.ts';
import {boundId} from '../review/map-balance.ts';
import {CellNumber} from '../inspector/map-fields.tsx';
import {NativeAuthoring} from '../inspector/map-native-editor.tsx';
import type {NativeMutate} from '../inspector/map-native-editor-model.ts';
import type {MapState} from '../state/map-state.ts';
import {editExpeditionBalance, expeditionBalanceValue} from './map-balance-draft.ts';

const tb = (key: string, params?: Record<string, unknown>) => t('mapLevel.doorBalance.' + key, params as never);

type GroupId = 'health' | 'locks' | 'start' | 'foam';
interface BalanceField {
    field: string;
    group: GroupId;
    /** 作者看到的是 0–100 的百分比，存的是 0–1。 */
    percent?: boolean;
}
const fields: readonly BalanceField[] = [
    {field: 'WeakDoor4x4Health', group: 'health'},
    {field: 'WeakDoor8x4Health', group: 'health'},
    {field: 'WeakDoorLockHealth', group: 'health'},
    {field: 'WeakDoorChanceLockWeightNoLock', group: 'locks'},
    {field: 'WeakDoorChanceLockWeightMeleeLock', group: 'locks'},
    {field: 'WeakDoorChanceLockWeightHackableLock', group: 'locks'},
    {field: 'WeakDoorUnlockedChanceForOpen', group: 'start', percent: true},
    {field: 'WeakDoorOpenChanceForWallRemoverUsed', group: 'start', percent: true},
    {field: 'GlueVolumeToDoorHealthConversion', group: 'foam'},
    {field: 'GlueVolumeForDoorGlueMaxState', group: 'foam'}
];
const groupIds: readonly GroupId[] = ['health', 'locks', 'start', 'foam'];
const groupHue: Record<GroupId, FieldBrowserGroup['hue']> = {health: 'enemy', locks: 'mechanism', start: 'room', foam: 'map'};

/** 这一关引用的远征平衡块的 id：跟平衡分析读同一个绑定。 */
const expeditionBalanceId = (game: NativeEditingDocument): number | undefined =>
    boundId(game, 'ExpeditionBalance', nativeObject(game.level.Expedition)?.ExpeditionBalance);

const shownValue = (raw: number, percent?: boolean) => (percent ? Number((raw * 100).toFixed(4)) : raw);
const percentText = (share: number) => Number((share * 100).toFixed(0)) + '%';

function ExpeditionBalanceSection({
    project,
    game,
    data,
    mutate
}: {
    project: NonNullable<MapState['doc']['project']>;
    game: NativeEditingDocument;
    data: NativeGameData;
    mutate: NativeMutate;
}) {
    const balanceId =
        expeditionBalanceId(game) ?? nativeNumber(nativeObject(project.native?.source?.Expedition as JsonValue | undefined)?.ExpeditionBalance) ?? 1;
    const block = blockFor(game, data, 'ExpeditionBalance', balanceId),
        vanilla = data.ExpeditionBalance?.Blocks.find(row => row.persistentID === balanceId) ?? data.ExpeditionBalance?.Blocks[0];
    const current = (field: string) => expeditionBalanceValue(block, field) ?? 0,
        original = (field: string) => expeditionBalanceValue(vanilla, field) ?? 0;
    const write = (changes: Map<string, number>) => mutate(draft => editExpeditionBalance(draft, data, balanceId, changes));
    const changed = fields.filter(row => current(row.field) !== original(row.field));
    const weights = ['WeakDoorChanceLockWeightNoLock', 'WeakDoorChanceLockWeightMeleeLock', 'WeakDoorChanceLockWeightHackableLock'] as const;
    const weightSum = weights.reduce((sum, field) => sum + current(field), 0);
    const lockShare = (field: (typeof weights)[number]) => (weightSum > 0 ? current(field) / weightSum : 0);
    const rows: FieldBrowserField[] = fields.map(row => ({
        id: row.field,
        group: row.group,
        label: tb('field.' + row.field),
        keywords: tb('note.' + row.field),
        flagged: changed.some(entry => entry.field === row.field),
        render: () => {
            const raw = current(row.field),
                base = original(row.field),
                isChanged = raw !== base;
            const label = tb('field.' + row.field),
                unit = row.percent ? '%' : '';
            return (
                <FieldRow
                    wrapper={{...editorField('balance.' + row.field), 'data-balance-field': row.field}}
                    label={label}
                    help={tb('note.' + row.field) + ' ' + tb('vanillaValue', {value: shownValue(base, row.percent) + unit})}
                    changed={isChanged}
                    original={shownValue(base, row.percent) + unit}
                    onRestore={() => write(new Map([[row.field, base]]))}
                >
                    <CellNumber
                        label={label}
                        value={shownValue(raw, row.percent)}
                        min={0}
                        max={row.percent ? 100 : undefined}
                        step={row.percent ? 5 : 'any'}
                        onCommit={next => write(new Map([[row.field, row.percent ? Number((next / 100).toFixed(6)) : next]]))}
                    />
                </FieldRow>
            );
        }
    }));
    const groups: FieldBrowserGroup[] = groupIds.map(id => ({id, label: tb('group.' + id), hue: groupHue[id], help: tb('groupHelp.' + id)}));
    if (!block)
        return (
            <p role="alert" className="m-0 p-4 text-ui-sm text-danger-ink">
                {t('mapLevel.expeditionBalanceMissing')}
            </p>
        );
    const summary: ReactNode[] = [
        <span key="door">{tb('summary.door', {small: current('WeakDoor4x4Health'), large: current('WeakDoor8x4Health')})}</span>,
        <span key="locks">
            {tb('summary.locks', {
                none: percentText(lockShare(weights[0])),
                melee: percentText(lockShare(weights[1])),
                hack: percentText(lockShare(weights[2]))
            })}
        </span>
    ];
    return (
        <FieldBrowser
            groups={groups}
            fields={rows}
            flaggedLabel={tb('changedOnly')}
            layout="scroll"
            markFlaggedGroups
            summary={<>{summary}</>}
            toolbarEnd={
                <>
                    <span>{tb('changedCount', {count: changed.length})}</span>
                    <Button
                        size="sm"
                        variant="ghost"
                        disabled={!changed.length}
                        onClick={() => write(new Map(changed.map(row => [row.field, original(row.field)])))}
                    >
                        {tb('restoreAll')}
                    </Button>
                </>
            }
        />
    );
}

/** 「普通门」宽弹窗的正文；外壳（行、弹窗）由面板的 `LevelDialogRow` 给。 */
export function ExpeditionBalancePanel({store}: {store: MapState}) {
    return (
        <NativeAuthoring store={store}>
            {({project, game, data, mutate}) => <ExpeditionBalanceSection project={project} game={game} data={data} mutate={mutate} />}
        </NativeAuthoring>
    );
}
