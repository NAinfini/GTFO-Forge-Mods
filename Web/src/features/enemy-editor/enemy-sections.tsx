// 按排法画出检查器里的各节：每节一个共享面板小节，节里一项一行（成对的数一行两格）。字段这只敌人没有、
// 或前提（某种攻击方式、侦测触手）不成立时那一行不出现；一节里一行都没有时整节不出现。
import {Fragment, type ComponentProps, type ReactNode} from 'react';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {enemyForgeFields, type EnemyForgeField} from '../../forge/enemy/enemy-forge-fields.ts';
import {enemyFieldText, nativeEnemyField, nativeEnemyFields} from '../../forge/enemy/enemy-fields.ts';
import {ENEMY_MATERIAL_ID, type ProfileParameter} from '../../forge/enemy/enemy-editor-model.ts';
import {ABILITIES_ID, CUSTOMIZATION_ID, TENTACLE_IDS, sourceEnemyId} from '../../forge/enemy/enemy-authoring-fields.ts';
import {vanillaEnemyField, vanillaTerminalText} from '../../forge/vanilla-values.ts';
import type {EnemyEdit} from './enemy-editing.ts';
import {soundField, type EnemyGroup} from '../../forge/enemy/enemy-groups.ts';
import {ForgeCellsRow, forgeCellsSplit, ForgeRow, forgeFieldShown, forgeState, NativePairRow, ParameterRow, PendingValue} from './enemy-field-rows.tsx';
import {layoutFields, type LayoutEntry, type LayoutSection} from './enemy-page-layout.ts';

/** Forge 块字段按「块.路径」找。 */
export const forgeFieldByKey = (key: string): EnemyForgeField | undefined => enemyForgeFields().find(field => field.block + '.' + field.path === key);
const forgeKey = (field: Pick<EnemyForgeField, 'block' | 'path'>) => field.block + '.' + field.path;

/** 这只敌人有、能改（或只读给看）的原生字段。 */
export function nativeParameter(work: EnemyEdit, id: string): ProfileParameter | undefined {
    const definition = nativeEnemyField(id);
    if (!definition || !(work.editableIds().has(id) || !definition.editor.writable)) return undefined;
    return work.currentPrototype().parameters.find(row => row.id === id);
}
/** A terminal native field can have no editable parameter, but still needs its explicit result. */
function terminalNative(work: EnemyEdit, id: string) {
    const definition = nativeEnemyField(id);
    if (!definition) return undefined;
    const original = vanillaEnemyField(sourceEnemyId(work.currentPrototype(), work.draft.sourceVariant), definition.id);
    return vanillaTerminalText(original) ? {definition, original} : undefined;
}

/** 一个字段这时要不要画。 */
function fieldShown(work: EnemyEdit, key: string): boolean {
    if (key.startsWith('forge.')) {
        const field = forgeFieldByKey(key);
        return !!field && forgeFieldShown(work, field);
    }
    return !!nativeParameter(work, key) || !!terminalNative(work, key);
}

/** 一项排法画成的行；字段都不在时为 null。宽弹窗里一格就是一项。 */
export function entryRows(work: EnemyEdit, entry: LayoutEntry): ReactNode {
    if (typeof entry === 'string') {
        if (!fieldShown(work, entry)) return null;
        if (entry.startsWith('forge.')) return <ForgeRow key={entry} work={work} field={forgeFieldByKey(entry)!} />;
        const parameter = nativeParameter(work, entry);
        if (parameter) return <ParameterRow key={entry} work={work} parameter={parameter} />;
        const terminal = terminalNative(work, entry)!;
        return (
            <div key={entry} {...editorField('parameter:' + entry)} data-parameter={entry} data-field-ids={terminal.definition.id}>
                <PropertyRow label={enemyFieldText(terminal.definition)}>
                    <PendingValue original={terminal.original} />
                </PropertyRow>
            </div>
        );
    }
    if ('forge' in entry)
        return fieldShown(work, entry.forge) ? (
            <ForgeRow key={entry.forge} work={work} field={forgeFieldByKey(entry.forge)!} label={t('enemy.' + entry.label)} />
        ) : null;
    const shown = entry.pair.filter(key => fieldShown(work, key));
    if (!shown.length) return null;
    const single = (key: string) => entryRows(work, key);
    if (shown.length === 1) return single(shown[0]!);
    if (!entry.pair[0].startsWith('forge.') && entry.pair.some(key => !nativeParameter(work, key)))
        return <Fragment key={entry.pair.join(' ')}>{shown.map(single)}</Fragment>;
    const label = t('enemy.' + entry.label),
        cells = [t('enemy.' + entry.cells[0]), t('enemy.' + entry.cells[1])] as const;
    if (entry.pair[0].startsWith('forge.')) {
        const fields = entry.pair.map(key => forgeFieldByKey(key)!) as [EnemyForgeField, EnemyForgeField];
        // 只在控制器身份对不上时拆行；单格改动不改变表格结构。
        if (forgeCellsSplit(fields.map(field => forgeState(work, field)))) return <Fragment key={entry.pair.join(' ')}>{entry.pair.map(single)}</Fragment>;
        return (
            <ForgeCellsRow
                key={entry.pair.join(' ')}
                work={work}
                fields={fields}
                label={label}
                cells={cells}
                separator={entry.separator}
                className={entry.indent ? 'pl-3' : undefined}
            />
        );
    }
    const parameters = entry.pair.map(id => nativeParameter(work, id)!) as [ProfileParameter, ProfileParameter];
    return <NativePairRow key={entry.pair.join(' ')} work={work} parameters={parameters} label={label} cells={cells} separator={entry.separator} />;
}

/** 一节里现在要画的行。 */
export const sectionRows = (work: EnemyEdit, section: LayoutSection): ReactNode[] =>
    section.entries.map(entry => entryRows(work, entry)).filter(row => row != null);

/** 一节：节名、ⓘ 说明与行；`children` 放在行后面。一行都没有时不画。 */
export function SectionView({
    work,
    section,
    children,
    ...props
}: {work: EnemyEdit; section: LayoutSection; children?: ReactNode} & Omit<ComponentProps<typeof PanelSection>, 'title' | 'help' | 'children'>) {
    const rows = sectionRows(work, section);
    if (!rows.length && children == null) return null;
    return (
        <PanelSection
            title={section.title ? t('enemy.section.' + section.title) : undefined}
            help={section.help ? t('enemy.' + section.help) : undefined}
            data-enemy-section={section.id}
            {...props}
        >
            {rows}
            {children}
        </PanelSection>
    );
}

/** 一页的各节：基本项直接摆出来；高级节与「其他」合在一个默认收起的「高级」里，里面仍按节分小标题。 */
export function SectionStack({work, sections}: {work: EnemyEdit; sections: readonly LayoutSection[]}) {
    const isAdvanced = (section: LayoutSection) => !!section.advanced || section.id === 'other';
    const advanced = sections.filter(section => isAdvanced(section) && sectionRows(work, section).length);
    return (
        <>
            {sections
                .filter(section => !isAdvanced(section))
                .map(section => (
                    <SectionView key={section.id} work={work} section={section} />
                ))}
            {advanced.length > 0 && (
                <PanelSection title={t('enemy.section.advanced')} collapsible data-enemy-section="advanced">
                    {advanced.map(section => (
                        <SectionView key={section.id} work={work} section={section} className="mt-2 border-l border-line pl-2.5" />
                    ))}
                </PanelSection>
            )}
        </>
    );
}

/** 一页里排法没提到的字段：落进最后的「其他」，保证每个字段都有编辑入口。 */
export function leftoverSection(work: EnemyEdit, group: EnemyGroup, layout: readonly LayoutSection[]): LayoutSection | null {
    const used = new Set(layout.flatMap(section => section.entries.flatMap(layoutFields)));
    const placedElsewhere = (id: string) =>
        soundField(id) || id === ABILITIES_ID || id === CUSTOMIZATION_ID || id === ENEMY_MATERIAL_ID || TENTACLE_IDS.includes(id);
    const entries = [
        ...nativeEnemyFields()
            .filter(
                field =>
                    field.editor.group === group && field.editor.writable && !used.has(field.editor.parameterId!) && !placedElsewhere(field.editor.parameterId!)
            )
            .map(field => field.editor.parameterId!),
        ...enemyForgeFields()
            .filter(field => field.editor.group === group && !used.has(forgeKey(field)) && !LEFT_PANEL_OWN_GROUPS.has(field.group))
            .map(forgeKey)
    ];
    return entries.length ? {id: 'other', title: 'other', entries} : null;
}
/** 外观页整组自己摆的 Forge 组（发光、追踪器），不进「其他」。 */
const LEFT_PANEL_OWN_GROUPS: ReadonlySet<EnemyForgeField['group']> = new Set(['glow', 'scanner']);
