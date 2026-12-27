// 敌人工坊的检查器：不分页签。内容由「模式 × 选中」决定——数值、攻击、外观三个模式各画一份，选中的东西
// （整只、部位、采集肢体、一条攻击、附加物）在切模式时保留。抬头是选中的东西，整只时名字直接在抬头里改。
import {EnemySoundTable} from './enemy-sound-table.tsx';
import {EnemyActionTable} from './enemy-action-table.tsx';
import * as React from 'react';
import type {ReactNode} from 'react';
import {Bone, Copy, Crosshair, Link2, RotateCcw, Skull, Trash2, Undo2} from 'lucide-react';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField, type SelectedObject} from '../../shared/editor/inspector.tsx';
import type {MenuAction} from '../../shared/ui/menu.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {PanelBody, PanelSection} from '../../shared/ui/panel-section.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {editedCount, type EnemyPartId, type EnemyRemovablePart} from '../../forge/enemy/enemy-editor-model.ts';
import {type EnemyEdit, type EnemySelected} from './enemy-editing.ts';
import type {EnemyGroup} from '../../forge/enemy/enemy-groups.ts';
import {partName} from './enemy-field-rows.tsx';
import {CombatRow, limbFieldRows, partFacts, partFieldRows, partTypeText, PartTypeIcon} from './enemy-parts.tsx';
import {prototypeName} from './enemy-choice-labels.ts';
import {AbilityIcon, AbilityInspector, abilityName} from './enemy-abilities.tsx';
import {AppearancePanelBody} from './enemy-appearance-panel.tsx';
import {AttachmentAppearance, AttachmentIcon, AttachmentInspector, attachmentName, hitText} from './enemy-model-attachments.tsx';
import {behaviorName, compositionActions, removalActions} from './enemy-composition.tsx';
import {PAGE_LAYOUT, type LayoutSection} from './enemy-page-layout.ts';
import {leftoverSection, SectionStack} from './enemy-sections.tsx';
import {enemyMode, type EnemyMode} from './enemy-modes.ts';
import {EnemySourceRow} from './enemy-rebase.tsx';

/** 选中 id 的种类、名字与图标：抬头与外壳的 `describe` 共用。 */
export function describeEnemyObject(work: EnemyEdit, object: EnemySelected): SelectedObject {
    switch (object.kind) {
        case 'part': {
            const facts = partFacts(work, object.part);
            return {
                type: t('enemy.selectedPart'),
                icon: facts.typeKnown && facts.type !== 'normal' ? <PartTypeIcon type={facts.type} /> : <Bone />,
                name: partName(object.part),
                facts: facts.typeKnown ? [partTypeText(facts.type)] : undefined
            };
        }
        case 'limb':
            return {type: t('enemy.selectedPart'), icon: <Bone />, name: t('enemy.nativeLimb.name', {number: object.id})};
        case 'attack':
            return {
                type: t('enemy.composition.attack'),
                icon: <AbilityIcon type={object.ability.AbilityType} prefab={object.ability.AbilityPrefab} />,
                name: abilityName(work, object.ability),
                facts: object.ability.Enabled ? undefined : [t('enemy.composition.disabled')]
            };
        case 'attachment':
            return {
                type: t('enemy.composition.attachment'),
                icon: <AttachmentIcon row={object.row} />,
                name: attachmentName(object.row),
                facts: [hitText(object.row)]
            };
        case 'behavior':
            return {type: t('enemy.composition.behavior'), icon: <Link2 />, name: behaviorName(work, object.id)};
        default:
            return {type: t('enemy.headerType'), icon: <Skull />, name: work.draft.name};
    }
}

/** 抬头：整只时名字可直接改；「⋯」是复制为新敌人、恢复原版、居中，附加物与攻击再加「移除」。 */
export function enemyHeader(work: EnemyEdit, copy: () => void, resetAll: () => void): SelectedObject {
    const id = work.context.selection.at(-1) ?? null,
        object = work.selected(),
        own = describeEnemyObject(work, object);
    const changed = editedCount(work.draft);
    const menu: MenuAction[] = [
        {id: 'copy', label: t('enemy.menu.copyAsNew'), icon: <Copy />, data: {'data-action': 'copy-as-new'}, run: copy},
        {
            id: 'frame',
            label: t('enemy.frameModel'),
            icon: <Crosshair />,
            run: () => (object.kind === 'attachment' ? work.ui.flyTo(object.row.id) : work.ui.frame())
        }
    ];
    if (object.kind === 'part') {
        const edited = partFacts(work, object.part).edited;
        menu.push(...removalActions(work, [object.part]).filter(action => !action.disabled));
        menu.push({
            id: 'reset-part',
            label: t('enemy.resetPart'),
            icon: <RotateCcw />,
            danger: true,
            ...(edited ? {} : {disabled: true, reason: t('enemy.reasonUnchanged')}),
            run: () => work.resetPart(object.part)
        });
    } else
        menu.push({
            id: 'reset',
            label: t('enemy.resetAll'),
            icon: <RotateCcw />,
            danger: true,
            ...(changed ? {} : {disabled: true, reason: t('enemy.reasonUnchanged')}),
            run: resetAll
        });
    if (object.kind === 'attachment' || object.kind === 'attack') menu.push(...compositionActions(work, id).filter(action => action.id === 'remove'));
    if (object.kind === 'body' || object.kind === 'group') {
        const prototype = work.currentPrototype();
        return {
            ...own,
            rename: {
                value: work.draft.name,
                label: t('enemy.nameLabel'),
                required: true,
                field: 'name',
                data: {'data-action': 'rename'},
                onValueChange: next => work.rename(next),
                onCommit: () => work.commitName(prototypeName(prototype))
            },
            menu
        };
    }
    return {...own, menu};
}

// ---- 数值 ----

interface SectionGroup {
    id: EnemyGroup;
    title: string;
    sections: readonly LayoutSection[];
}
/** 侦测攻击自己的节：在那一条攻击里改，不在整只的「感知」里重复。 */
const DETECTION_SECTIONS = new Set(['tentacles', 'feeler', 'scoutScream']);
const FLIGHT_SECTIONS = new Set(['flightCombat', 'boss']);

function withLeftover(work: EnemyEdit, group: EnemyGroup, sections: readonly LayoutSection[]): readonly LayoutSection[] {
    const leftover = leftoverSection(work, group, PAGE_LAYOUT[group] ?? []);
    return leftover ? [...sections, leftover] : sections;
}

function enemyFlies(work: EnemyEdit): boolean {
    const flyer = work.parameter('behavior.IsFlyer');
    return !!flyer && (Object.hasOwn(work.draft.values, flyer.id) ? work.draft.values[flyer.id] : flyer.value) === true;
}

function statsGroups(work: EnemyEdit): SectionGroup[] {
    const flying = enemyFlies(work);
    const pick = (group: EnemyGroup, keep: (section: LayoutSection) => boolean = () => true) =>
        withLeftover(work, group, (PAGE_LAYOUT[group] ?? []).filter(keep));
    return [
        {id: 'durability', title: t('enemy.content.health'), sections: pick('durability')},
        {id: 'size', title: t('enemy.panel.size'), sections: pick('size')},
        {id: 'movement', title: t('enemy.panel.movement'), sections: pick('movement', section => flying || !FLIGHT_SECTIONS.has(section.id))},
        {id: 'senses', title: t('enemy.panel.senses'), sections: pick('senses', section => !DETECTION_SECTIONS.has(section.id))},
        {id: 'wake', title: t('enemy.panel.wake'), sections: pick('wake')},
        {id: 'sound', title: t('enemy.panel.sound'), sections: pick('sound')},
        {id: 'action', title: t('enemy.panel.action'), sections: []},
        {id: 'spawn', title: t('enemy.panel.spawn'), sections: pick('spawn')}
    ];
}

function attackGroups(work: EnemyEdit): SectionGroup[] {
    const own = new Set(['birthing', 'fogSphere']);
    return [
        {
            id: 'attack',
            title: t('enemy.panel.attack'),
            sections: withLeftover(
                work,
                'attack',
                (PAGE_LAYOUT.attack ?? []).filter(section => !own.has(section.id))
            )
        }
    ];
}

/** 节索引：一排节名，点一下滚到那一节；节多于 4 个才出现。 */
function SectionIndex({items, root}: {items: readonly {id: string; title: string}[]; root: React.RefObject<HTMLDivElement | null>}) {
    if (items.length <= 4) return null;
    return (
        <nav aria-label={t('enemy.sectionIndex')} className="-mx-1 flex min-w-0 flex-wrap gap-0.5" data-enemy-section-index="">
            {items.map(item => (
                <button
                    key={item.id}
                    type="button"
                    className="h-6 rounded-control px-1 text-label text-fg-3 outline-none hover:bg-hover hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:outline-accent"
                    onClick={() => root.current?.querySelector(`[data-enemy-index-target="${item.id}"]`)?.scrollIntoView({block: 'start', behavior: 'smooth'})}
                >
                    {item.title}
                </button>
            ))}
        </nav>
    );
}

/** 一组：组名是一行小标题，下面是它的各节。 */
function GroupView({work, group, first, extra}: {work: EnemyEdit; group: SectionGroup; first?: ReactNode; extra?: ReactNode}) {
    return (
        <div className="grid min-w-0 gap-3 scroll-mt-2" data-enemy-index-target={group.id} data-enemy-group={group.id}>
            <h2 className="m-0 border-b border-line pb-1 text-label font-semibold uppercase tracking-wide text-fg-3">{group.title}</h2>
            {first}
            <SectionStack work={work} sections={group.sections} />
            {extra}
        </div>
    );
}

function WholeStats({work, behaviors}: {work: EnemyEdit; behaviors: () => ReactNode}) {
    const root = React.useRef<HTMLDivElement>(null),
        groups = statsGroups(work);
    const behaviorTitle = t('enemy.composition.behaviors');
    return (
        <div ref={root} className="grid min-w-0 gap-5" data-enemy-selected="body" data-enemy-mode="stats">
            <EnemySourceRow work={work} />
            <SectionIndex root={root} items={[...groups.map(group => ({id: group.id, title: group.title})), {id: 'behaviors', title: behaviorTitle}]} />
            {groups.map(group => (
                <GroupView
                    key={group.id}
                    work={work}
                    group={group}
                    first={
                        group.id === 'sound' ? (
                            <EnemySoundTable work={work} flying={enemyFlies(work)} />
                        ) : group.id === 'action' ? (
                            <EnemyActionTable work={work} />
                        ) : undefined
                    }
                    extra={
                        group.id === 'durability' ? (
                            <PanelSection>
                                <CombatRow work={work} />
                            </PanelSection>
                        ) : undefined
                    }
                />
            ))}
            <div className="grid min-w-0 gap-3 scroll-mt-2" data-enemy-index-target="behaviors">
                <h2 className="m-0 border-b border-line pb-1 text-label font-semibold uppercase tracking-wide text-fg-3">{behaviorTitle}</h2>
                {behaviors()}
            </div>
        </div>
    );
}

/** 删除或恢复选中的原版部位：一个按钮，说明放在信息图标里。 */
function PartRemoval({work, part}: {work: EnemyEdit; part: EnemyPartId}) {
    const removed = work.isRemoved(part),
        label = t(removed ? 'enemy.removedParts.restore' : 'enemy.removedParts.remove');
    return (
        <PropertyRow label={partName(part)} help={t('enemy.removedParts.help')} {...editorField('removed.' + part)}>
            <Button
                variant={removed ? 'outline' : 'destructive'}
                size="sm"
                data-action={removed ? 'restore-part' : 'remove-part'}
                onClick={() => {
                    if (removed) work.restorePart(part as EnemyRemovablePart);
                    else work.removePart(part as EnemyRemovablePart);
                    work.context.seal();
                }}
            >
                {removed ? <Undo2 /> : <Trash2 />}
                {label}
            </Button>
        </PropertyRow>
    );
}

function PartStats({work, object}: {work: EnemyEdit; object: Extract<EnemySelected, {kind: 'part' | 'limb'}>}) {
    if (object.kind === 'part' && work.isRemoved(object.part))
        return (
            <PanelBody data-enemy-part={object.part} data-enemy-removed="" data-enemy-mode="stats">
                <PanelSection>
                    <PartRemoval work={work} part={object.part} />
                </PanelSection>
            </PanelBody>
        );
    const rows = object.kind === 'part' ? partFieldRows(work, object.part) : limbFieldRows(work, object.id);
    // 类型放最上面：选部位最常见的就是改它是不是弱点。
    const ordered = [...rows.filter(row => row.key === 'type'), ...rows.filter(row => row.key !== 'type')];
    return (
        <PanelBody data-enemy-part={object.kind === 'part' ? object.part : 'limb:' + object.id} data-enemy-mode="stats">
            <PanelSection data-enemy-content="part-values">
                {ordered.map(row => (
                    <React.Fragment key={row.key}>{row.render()}</React.Fragment>
                ))}
            </PanelSection>
            {object.kind === 'part' && work.removable(object.part) && (
                <PanelSection>
                    <PartRemoval work={work} part={object.part} />
                </PanelSection>
            )}
        </PanelBody>
    );
}

// ---- 攻击 ----

function WholeAttack({work}: {work: EnemyEdit}) {
    return (
        <div className="grid min-w-0 gap-5" data-enemy-selected="body" data-enemy-mode="attack">
            {attackGroups(work).map(group => (
                <div key={group.id} className="grid min-w-0 gap-3">
                    <SectionStack work={work} sections={group.sections} />
                </div>
            ))}
        </div>
    );
}

// ---- 外观 ----

function AttachmentLook({work, row}: {work: EnemyEdit; row: Extract<EnemySelected, {kind: 'attachment'}>['row']}) {
    return (
        <div className="grid min-w-0 gap-5" data-enemy-selected="attachment" data-enemy-mode="appearance">
            <AttachmentAppearance work={work} row={row} />
            <AttachmentInspector work={work} row={row} />
        </div>
    );
}

/** 选中的东西在这个模式里没有可改的内容时的一句话。 */
function Nothing({text}: {text: string}) {
    return (
        <p className={cn('m-0 py-2 text-ui-sm text-fg-3')} data-enemy-mode-empty="">
            {text}
        </p>
    );
}

/** 检查器的内容：模式 × 选中。`behaviors` 画挂在这只敌人身上的行为（外壳给的上下文与检查回调在编辑器里）。 */
export function EnemyInspector({work, behaviors}: {work: EnemyEdit; behaviors: () => ReactNode}) {
    const mode: EnemyMode = enemyMode(work.context.mode),
        object = work.selected();
    if (object.kind === 'behavior') return behaviors();
    if (mode === 'stats') {
        if (object.kind === 'part' || object.kind === 'limb') return <PartStats work={work} object={object} />;
        if (object.kind === 'attachment') return <AttachmentInspector work={work} row={object.row} />;
        if (object.kind === 'attack') return <AbilityInspector work={work} />;
        return <WholeStats work={work} behaviors={behaviors} />;
    }
    if (mode === 'attack') {
        if (object.kind === 'attack') return <AbilityInspector work={work} />;
        if (object.kind === 'body' || object.kind === 'group') return <WholeAttack work={work} />;
        return <Nothing text={t('enemy.mode.noAttackHere')} />;
    }
    if (object.kind === 'attachment') return <AttachmentLook work={work} row={object.row} />;
    if (object.kind === 'attack') return <Nothing text={t('enemy.mode.noLookHere')} />;
    return <AppearancePanelBody work={work} />;
}
