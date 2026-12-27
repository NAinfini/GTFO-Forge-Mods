// 外观页上的头顶标记与追踪器两节，都直接画在右栏里，不再开弹窗。
// 头顶标记：图标形状（五个图形按钮）、颜色、大小、睡着时能不能标记，和闪烁；和原版一样，只有图标本身，没有文字、血量条、距离。
// 追踪器上的点：每个状态一个色块（不改就是原版：醒着红点、睡着灰点），所有设了颜色的状态共用一个「点大小」。
import {RotateCcw} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {ColorField} from '../../shared/ui/color-field.tsx';
import {NumberField} from '../../shared/ui/number-field.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {enemyField, enemyFieldHelp, enemyFieldText, enemyOptionText} from '../../forge/enemy/enemy-fields.ts';
import {enemyForgeDefault, enemyForgeFields, enemyForgeGroupEdited, type EnemyForgeField} from '../../forge/enemy/enemy-forge-fields.ts';
import type {EnemyEdit} from './enemy-editing.ts';
import {fieldHelp, forgeFieldShown, forgeState} from './enemy-field-rows.tsx';
import {toHex} from '../../forge/lib/color-value.ts';
import {MARKER_LAYOUT} from './enemy-page-layout.ts';
import {forgeFieldByKey, SectionView, sectionRows} from './enemy-sections.tsx';

const MARKER = 'forge.eec.Model.Marker.',
    SCANNER = 'forge.eec.Model.Scanner.';
const NUMBER_FORMAT: Intl.NumberFormatOptions = {maximumFractionDigits: 3, useGrouping: false};
const validColor = (value: number[]) => value.length >= 3 && value.every(Number.isFinite);

/** 五个图标形状：原版是空心三角，其余是实心的。画在 24×24 的格子里，和游戏里生成的形状同一份几何。 */
function IconShape({shape, color}: {shape: string; color: string}) {
    const fill = shape === 'vanilla' ? 'none' : color,
        stroke = {stroke: color, strokeWidth: 2.4, strokeLinejoin: 'round' as const};
    return (
        <svg viewBox="0 0 24 24" aria-hidden="true" className="size-5">
            {shape === 'circle' ? (
                <circle cx="12" cy="12" r="8" fill={fill} {...stroke} />
            ) : shape === 'square' ? (
                <rect x="4.5" y="4.5" width="15" height="15" rx="1" fill={fill} {...stroke} />
            ) : shape === 'diamond' ? (
                <path d="M12 3 21 12 12 21 3 12Z" fill={fill} {...stroke} />
            ) : (
                <path d="M12 4.5 20.5 19.5H3.5Z" fill={fill} {...stroke} />
            )}
        </svg>
    );
}

/** 图标形状：一排图形按钮，用现在的标记颜色着色；选「原版」就是不改。 */
function MarkerIconRow({work}: {work: EnemyEdit}) {
    const field = forgeFieldByKey(MARKER + 'Icon');
    if (!field || !forgeFieldShown(work, field)) return null;
    const definition = enemyField(`enemy.${field.block}.${field.path}`),
        label = enemyFieldText(definition);
    const state = forgeState(work, field),
        colorState = forgeState(work, forgeFieldByKey(MARKER + 'MarkerColor')!);
    const current = typeof state.value === 'string' ? state.value : (enemyForgeDefault(field) as string),
        color = toHex((colorState.display.value as number[] | undefined) ?? [0.904, 0.207, 0.126]);
    return (
        <div
            data-marker-icon-row=""
            {...editorField(`forge:${field.block}:${field.path}`)}
            data-forge-field={field.path}
            data-field-ids={definition.id}
            className="min-w-0 rounded-control"
        >
            <PropertyRow
                label={label}
                help={enemyFieldHelp(definition) || undefined}
                width="wide"
                changed={state.value !== undefined}
                restoreLabel={t('enemy.restoreField', {field: label})}
                onRestore={() => state.set(undefined)}
            >
                <div role="radiogroup" aria-label={label} className="flex min-w-0 flex-wrap justify-end gap-1">
                    {(field.editor.options ?? []).map(option => {
                        const on = option.value === current,
                            name = enemyOptionText(option);
                        return (
                            <button
                                key={option.value}
                                type="button"
                                role="radio"
                                aria-checked={on}
                                aria-label={name}
                                title={name}
                                data-marker-icon={option.value}
                                onClick={() => state.set(option.value)}
                                className={cn(
                                    'grid size-8 place-items-center rounded-control border bg-raised outline-none hover:bg-hover focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent pointer-coarse:size-touch',
                                    on ? 'border-accent bg-accent-soft' : 'border-line'
                                )}
                            >
                                <IconShape shape={option.value} color={color} />
                            </button>
                        );
                    })}
                </div>
            </PropertyRow>
        </div>
    );
}

/** 头顶标记：图标形状、颜色、大小、睡着时能不能标记；闪烁是下面单独一节。 */
export function MarkerSection({work}: {work: EnemyEdit}) {
    const edited = enemyForgeGroupEdited(work.draft.forgeFields, ['marker']),
        title = t('enemy.section.marker');
    const rows = sectionRows(work, MARKER_LAYOUT[0]!);
    return (
        <>
            <PanelSection
                title={title}
                help={t('enemy.marker.help.icon')}
                data-enemy-content="marker"
                data-enemy-section="marker"
                actions={
                    edited ? (
                        <IconButton
                            variant="destructive-ghost"
                            size="icon-xs"
                            label={t('enemy.restoreField', {field: title})}
                            icon={<RotateCcw />}
                            data-action="marker-reset"
                            onClick={() =>
                                work.setForgeFields(
                                    enemyForgeFields()
                                        .filter(field => field.group === 'marker')
                                        .map(field => ({block: field.block, path: field.path, value: undefined}))
                                )
                            }
                        />
                    ) : undefined
                }
            >
                <div className="grid min-w-0 gap-0.5">
                    <MarkerIconRow work={work} />
                    {rows}
                </div>
            </PanelSection>
            <SectionView work={work} section={MARKER_LAYOUT[1]!} />
        </>
    );
}

const SCANNER_STATES = ['Default', 'Wakeup', 'Detection', 'Heartbeat', 'ScoutPatrol', 'ScoutFeeler'] as const;
const TENTACLE_STATES: ReadonlySet<string> = new Set(['ScoutPatrol', 'ScoutFeeler']);

/** 追踪器上的点：每个状态一个色块；没设就画原版的颜色。所有设了颜色的状态共用一个大小（大小跟颜色一起写进去）。 */
export function TrackerSection({work}: {work: EnemyEdit}) {
    const rows = SCANNER_STATES.flatMap(state => {
        const color = forgeFieldByKey(`${SCANNER}Internal_${state}Color`),
            size = forgeFieldByKey(`${SCANNER}Internal_${state}Size`);
        if (!color || !size || !forgeFieldShown(work, color)) return [];
        const colorState = forgeState(work, color);
        // 没有侦测触手的敌人用不上这两个状态；已经写过的值仍然留着，免得悄悄丢掉。
        if (TENTACLE_STATES.has(state) && !work.scoutTentacles() && colorState.value === undefined) return [];
        return [{state, color, size, colorState, sizeState: forgeState(work, size)}];
    });
    if (!rows.length) return null;
    const title = t('enemy.forgeFields.group.scanner'),
        colored = rows.filter(row => row.colorState.value !== undefined);
    const sizeLabel = t('enemy.tracker.size'),
        editedAny = enemyForgeGroupEdited(work.draft.forgeFields, ['scanner']);
    const shownSize =
        colored.map(row => row.sizeState.value).find((value): value is number => typeof value === 'number') ??
        (typeof colored[0]?.sizeState.display.value === 'number' ? colored[0].sizeState.display.value : null);
    const sizeEdited = rows.some(row => row.sizeState.value !== undefined);
    const writeSize = (next: number | null) => {
        if (next === null || !Number.isFinite(next) || next < 0) return;
        work.setForgeFields(colored.map(row => ({block: row.size.block, path: row.size.path, value: next})));
    };
    const restoreSize = () => work.setForgeFields(rows.map(row => ({block: row.size.block, path: row.size.path, value: undefined})));
    const fields: EnemyForgeField[] = rows.flatMap(row => [row.color, row.size]);
    return (
        <PanelSection
            title={title}
            help={fieldHelp(
                [t('enemy.tracker.help')],
                rows.map(row => ({label: t('enemy.scannerState.' + row.state), original: row.colorState.original, color: true}))
            )}
            data-enemy-content="tracker"
            data-appearance-scope="scanner"
            actions={
                editedAny ? (
                    <IconButton
                        variant="destructive-ghost"
                        size="icon-xs"
                        label={t('enemy.restoreField', {field: title})}
                        icon={<RotateCcw />}
                        data-action="tracker-reset"
                        onClick={() => work.setForgeFields(fields.map(field => ({block: field.block, path: field.path, value: undefined})))}
                    />
                ) : undefined
            }
        >
            <div className="grid min-w-0 grid-cols-2 gap-x-2 gap-y-1.5" data-scanner-swatches="">
                {rows.map(({state, color, colorState}) => {
                    const name = t('enemy.scannerState.' + state),
                        edited = colorState.value !== undefined;
                    const shown = (colorState.value ?? colorState.fallback ?? enemyForgeDefault(color)) as number[] | undefined;
                    return (
                        <div
                            key={state}
                            data-scanner-state={state}
                            {...editorField(`forge:${color.block}:${color.path}`)}
                            data-forge-field={color.path}
                            data-changed={edited || undefined}
                            className="grid min-w-0 gap-0.5 rounded-control"
                        >
                            <span className="flex min-w-0 items-center justify-between gap-1 text-label text-fg-3">
                                <span className={cn('truncate', edited && 'text-accent-soft-ink')} title={name}>
                                    {name}
                                </span>
                                {/* 恢复图标的位置一直留着，改色前后名字不挪。 */}
                                <span className="flex size-control-xs shrink-0 items-center justify-center">
                                    {edited && (
                                        <IconButton
                                            variant="ghost"
                                            size="icon-xs"
                                            label={t('enemy.restoreField', {field: name})}
                                            icon={<RotateCcw />}
                                            onClick={() => colorState.set(undefined)}
                                        />
                                    )}
                                </span>
                            </span>
                            <ColorField
                                label={t('enemy.tracker.stateColor', {state: name})}
                                value={shown ? [...shown] : undefined}
                                edited={edited}
                                hdr={false}
                                valid={validColor}
                                onCommit={colorState.set}
                            />
                        </div>
                    );
                })}
            </div>
            <div className="mt-1.5" data-scanner-size="" {...editorField('forge:scanner-size')}>
                <PropertyRow
                    label={sizeLabel}
                    help={t('enemy.tracker.sizeHelp')}
                    changed={sizeEdited}
                    restoreLabel={t('enemy.restoreField', {field: sizeLabel})}
                    onRestore={restoreSize}
                >
                    <span className="grid min-w-0" title={colored.length ? undefined : t('enemy.tracker.sizeDisabled')}>
                        <NumberField
                            inline
                            value={shownSize}
                            disabled={!colored.length}
                            min={0}
                            step={0.1}
                            smallStep={0.01}
                            largeStep={1}
                            format={NUMBER_FORMAT}
                            aria-label={sizeLabel}
                            onValueChange={writeSize}
                        />
                    </span>
                </PropertyRow>
            </div>
        </PanelSection>
    );
}
