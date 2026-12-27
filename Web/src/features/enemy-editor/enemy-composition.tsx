// 敌人工坊的对象菜单（画布右键与长按、检查器抬头「⋯」共用一份定义），以及挂附加物、替换模型的选择框。
import {useState} from 'react';
import {Copy, Crosshair, PackagePlus, Power, Repeat2, Swords, Trash2, Undo2, Workflow} from 'lucide-react';
import type {EnemyModelAttachment} from '../../forge/model-assembly.ts';
import type {EnemyPartId, EnemyPartType, EnemyRemovablePart} from '../../forge/enemy/enemy-editor-model.ts';
import {nativeLimbValue} from '../../forge/enemy/enemy-native-limbs.ts';
import {behaviorDocument} from '../../forge/behavior-library.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {MenuActionItems, PointMenu} from '../../shared/ui/menu.tsx';
import type {MenuAction} from '../../shared/ui/menu.tsx';
import {showUndoToast} from '../../shared/ui/toast.tsx';
import {ModelSourcePicker} from '../../shared/editor/model-source-picker.tsx';
import {abilityName, draftAbilities} from './enemy-abilities.tsx';
import {ENEMY_DIALOGS, limbSelection, type EnemyEdit} from './enemy-editing.ts';
import {partName} from './enemy-field-rows.tsx';
import {attachmentName} from './enemy-model-attachments.tsx';
import {limbPartType, partFacts, partLimbType, PART_TYPES, partTypeText, PartTypeIcon} from './enemy-parts.tsx';

const unavailable = (reason: string, detail: string) => ({disabled: true, reason, reasonDetail: detail});
/** 行为的名字：自己的行为用它的显示名，引用的社区行为写「引用的行为」。 */
export function behaviorName(work: EnemyEdit, id: string): string {
    const document = behaviorDocument(work.draft.behaviors, id);
    return document ? behaviorDisplayName(document, undefined, work.draft.name) : t('common.kind.behavior');
}
const undoToast = (work: EnemyEdit, message: string) => showUndoToast({message, undoLabel: t('common.action.undo'), onUndo: work.ui.undo});

/** 部位或原版肢体能不能挂附加物：模型里找不到骨骼的不行，并说明为什么。 */
export function attachBlocker(work: EnemyEdit, part: string | null): {reason: string; detail: string} | null {
    if (part === null) return null;
    if (work.isRemoved(part)) return {reason: t('enemy.removedParts.reason.removed'), detail: t('enemy.removedParts.reason.removedDetail')};
    if (!work.partHost(part)) return {reason: t('enemy.composition.reason.noHost'), detail: t('enemy.composition.reason.noHostDetail')};
    return null;
}

function bodyActions(work: EnemyEdit): MenuAction[] {
    return [
        {id: 'add-attack', label: t('enemy.composition.addAttack'), icon: <Swords />, run: () => work.ui.openDialog(ENEMY_DIALOGS.addAttack)},
        {id: 'attach', label: t('enemy.composition.attach'), icon: <PackagePlus />, run: () => work.ui.openDialog(ENEMY_DIALOGS.attach, undefined, [''])}
    ];
}

/** 删除或恢复原版部位：能删的删，已删的恢复；只选了机身这类不能删的部位时，删除灰着并说明原因。 */
export function removalActions(work: EnemyEdit, parts: readonly EnemyPartId[]): MenuAction[] {
    const restorable = parts.filter((part): part is EnemyRemovablePart => work.isRemoved(part)),
        removable = parts.filter((part): part is EnemyRemovablePart => work.removable(part) && !work.isRemoved(part));
    const names = (rows: readonly EnemyPartId[]) => rows.map(part => partName(part)).join(t('enemy.listSeparator'));
    const actions: MenuAction[] = [];
    if (removable.length)
        actions.push({
            id: 'remove-part',
            label: t('enemy.removedParts.remove'),
            icon: <Trash2 />,
            danger: true,
            run: () => {
                for (const part of removable) work.removePart(part);
                work.context.seal();
                undoToast(work, t('enemy.removedParts.removed', {name: names(removable)}));
            }
        });
    else if (!restorable.length)
        actions.push({
            id: 'remove-part',
            label: t('enemy.removedParts.remove'),
            icon: <Trash2 />,
            danger: true,
            ...unavailable(t('enemy.removedParts.reason.body'), t('enemy.removedParts.reason.bodyDetail')),
            run: () => {}
        });
    if (restorable.length)
        actions.push({
            id: 'restore-part',
            label: t('enemy.removedParts.restore'),
            icon: <Undo2 />,
            run: () => {
                for (const part of restorable) work.restorePart(part);
                work.context.seal();
                undoToast(work, t('enemy.removedParts.restored', {name: names(restorable)}));
            }
        });
    return actions;
}

function partActions(work: EnemyEdit, parts: readonly EnemyPartId[]): MenuAction[] {
    const single = parts.length === 1 ? parts[0]! : null;
    const facts = parts.map(part => partFacts(work, part)),
        unknown = facts.some(fact => !fact.typeKnown),
        gone = parts.some(part => work.isRemoved(part));
    return [
        ...removalActions(work, parts),
        attachAction(work, single),

        ...PART_TYPES().map(
            (type): MenuAction => ({
                id: 'type:' + type,
                label: t('enemy.composition.setType', {type: partTypeText(type)}),
                icon: <PartTypeIcon type={type} />,
                ...(gone
                    ? unavailable(t('enemy.removedParts.reason.removed'), t('enemy.removedParts.reason.removedDetail'))
                    : unknown
                      ? unavailable(t('enemy.composition.reason.pending'), t('enemy.composition.reason.pendingDetail'))
                      : facts.every(fact => fact.type === type)
                        ? unavailable(t('enemy.composition.reason.current'), t('enemy.composition.reason.currentDetail', {type: partTypeText(type)}))
                        : {}),
                run: () => {
                    for (const part of parts) work.applyPartType(part, type);
                    work.context.seal();
                }
            })
        )
    ];
}

function attachAction(work: EnemyEdit, single: string | null): MenuAction {
    const blocker = single ? attachBlocker(work, single) : null;
    return {
        id: 'attach',
        label: t('enemy.composition.attach'),
        icon: <PackagePlus />,
        ...(!single
            ? unavailable(t('enemy.composition.reason.single'), t('enemy.composition.reason.singleDetail'))
            : blocker
              ? unavailable(blocker.reason, blocker.detail)
              : {}),
        run: () => work.ui.openDialog(ENEMY_DIALOGS.attach, undefined, [single!])
    };
}

function limbActions(work: EnemyEdit, ids: readonly number[]): MenuAction[] {
    const types = ids.map(id => {
        const limb = work.limbs().find(row => row.id === id);
        return limb ? limbPartType(nativeLimbValue(work.draft, limb).type) : null;
    });
    const single = ids.length === 1 ? limbSelection(ids[0]!) : null;
    return [attachAction(work, single), ...limbTypeActions(work, ids, types)];
}
function limbTypeActions(work: EnemyEdit, ids: readonly number[], types: readonly (EnemyPartType | null)[]): MenuAction[] {
    return PART_TYPES().map(
        (type: EnemyPartType): MenuAction => ({
            id: 'type:' + type,
            label: t('enemy.composition.setType', {type: partTypeText(type)}),
            icon: <PartTypeIcon type={type} />,
            ...(types.every(value => value === type)
                ? unavailable(t('enemy.composition.reason.current'), t('enemy.composition.reason.currentDetail', {type: partTypeText(type)}))
                : {}),
            run: () => {
                for (const id of ids) work.applyNativeLimb(id, 'type', partLimbType(type));
                work.context.seal();
            }
        })
    );
}

function attachmentActions(work: EnemyEdit, rows: readonly EnemyModelAttachment[]): MenuAction[] {
    const ids = rows.map(row => row.id),
        single = rows.length === 1 ? rows[0]! : null;
    const names = rows.map(attachmentName).join(t('enemy.listSeparator'));
    return [
        {
            id: 'fly-to',
            label: t('enemy.composition.flyTo'),
            icon: <Crosshair />,
            ...(single ? {} : unavailable(t('enemy.composition.reason.single'), t('enemy.composition.reason.singleDetail'))),
            run: () => {
                work.ui.flyTo(single!.id);
                work.context.reveal('viewport');
            }
        },
        {id: 'duplicate', label: t('enemy.composition.duplicate'), icon: <Copy />, run: () => work.duplicateAttachments(ids)},
        {id: 'replace', label: t('enemy.composition.replace'), icon: <Repeat2 />, run: () => work.ui.openDialog(ENEMY_DIALOGS.replace, undefined, ids)},
        {
            id: 'remove',
            label: t('enemy.composition.remove'),
            icon: <Trash2 />,
            danger: true,
            run: () => {
                work.removeAttachments(ids);
                undoToast(work, t('enemy.composition.removed', {name: names}));
            }
        }
    ];
}

function attackActions(work: EnemyEdit, indices: readonly number[]): MenuAction[] {
    const rows = draftAbilities(work.draft, work.currentPrototype()),
        on = indices.every(index => rows[index]?.Enabled);
    const names = indices
        .map(index => (rows[index] ? abilityName(work, rows[index]!) : ''))
        .filter(Boolean)
        .join(t('enemy.listSeparator'));
    return [
        {
            id: 'toggle',
            label: t(on ? 'enemy.composition.disable' : 'enemy.composition.enable'),
            icon: <Power />,
            run: () => work.setAbilitiesEnabled(indices, !on)
        },
        {
            id: 'remove',
            label: t('enemy.composition.remove'),
            icon: <Trash2 />,
            danger: true,
            run: () => {
                if (work.removeAbilities(indices)) undoToast(work, t('enemy.composition.removed', {name: names}));
            }
        }
    ];
}

function behaviorActions(work: EnemyEdit, ids: readonly string[]): MenuAction[] {
    const single = ids.length === 1 ? ids[0]! : null,
        names = ids.map(id => behaviorName(work, id)).join(t('enemy.listSeparator'));
    const openable = !!single && !!behaviorDocument(work.draft.behaviors, single);
    return [
        {
            id: 'open',
            label: t('enemy.composition.open'),
            icon: <Workflow />,
            ...(!single
                ? unavailable(t('enemy.composition.reason.single'), t('enemy.composition.reason.singleDetail'))
                : openable
                  ? {}
                  : unavailable(t('enemy.composition.reason.locked'), t('enemy.composition.reason.lockedDetail'))),
            run: () => work.context.openBehavior(single!)
        },
        {
            id: 'remove',
            label: t('enemy.composition.removeBehavior'),
            icon: <Trash2 />,
            danger: true,
            run: () => {
                work.removeBehaviors(ids);
                undoToast(work, t('enemy.composition.removed', {name: names}));
            }
        }
    ];
}

/** 一个对象（选中 id；null 是整只，也是画布空白处）的菜单。点在选中的对象上时作用于整个选中里同一种的那几个。 */
export function compositionActions(work: EnemyEdit, id: string | null): MenuAction[] {
    const own = work.objectOf(id);
    if (!own) return [];
    const targets = work.menuTargets(id);
    switch (own.kind) {
        case 'body':
        case 'group':
            return bodyActions(work);
        case 'part':
            return partActions(
                work,
                targets.flatMap(row => (row.kind === 'part' ? [row.part] : []))
            );
        case 'limb':
            return limbActions(
                work,
                targets.flatMap(row => (row.kind === 'limb' ? [row.id] : []))
            );
        case 'attachment':
            return attachmentActions(
                work,
                targets.flatMap(row => (row.kind === 'attachment' ? [row.row] : []))
            );
        case 'attack':
            return attackActions(
                work,
                targets.flatMap(row => (row.kind === 'attack' ? [row.index] : []))
            );
        case 'behavior':
            return behaviorActions(
                work,
                targets.flatMap(row => (row.kind === 'behavior' ? [row.id] : []))
            );
    }
}

/** 在一个屏幕点上打开对象菜单（画布右键与长按）。`target` 是选中 id，null 是整只或画布空白处。 */
export interface CompositionMenuRequest {
    target: string | null;
    point: {x: number; y: number};
}
export function CompositionPointMenu({work, request, onClose}: {work: EnemyEdit; request: CompositionMenuRequest | null; onClose: () => void}) {
    const actions = request ? compositionActions(work, request.target) : [];
    return (
        <PointMenu
            open={!!request && actions.length > 0}
            point={request?.point ?? null}
            onOpenChange={open => {
                if (!open) onClose();
            }}
        >
            <MenuActionItems actions={actions} />
        </PointMenu>
    );
}

/** 编辑器里常驻的两个模型选择框：挂附加物（挂到 targets[0] 那个部位，空串是整只）与替换附加物的模型。 */
export function CompositionDialogs({work}: {work: EnemyEdit}) {
    const dialog = work.ui.dialog,
        close = () => work.ui.openDialog(null),
        targets = dialog?.targets ?? [];
    const attachOpen = dialog?.id === ENEMY_DIALOGS.attach,
        openPart = attachOpen ? targets[0] || null : null;
    // 选中模型后对话框开始关闭，targets 已清空；标题沿用打开时的部位，免得关闭动画里跳成「整只」。
    const [shownPart, setShownPart] = useState<string | null>(null);
    if (attachOpen && shownPart !== openPart) setShownPart(openPart);
    const attachPart = attachOpen ? openPart : shownPart;
    const report = (run: () => void | Promise<void>) => {
        try {
            void Promise.resolve(run()).catch(work.ui.report);
        } catch (error) {
            work.ui.report(error);
        }
    };
    return (
        <>
            <ModelSourcePicker
                open={dialog?.id === ENEMY_DIALOGS.attach}
                onOpenChange={open => {
                    if (!open) close();
                }}
                title={t('enemy.composition.attachTitle', {part: work.hostLabel(attachPart)})}
                onChoose={source => report(() => work.addAttachment(attachPart, source))}
            />
            <ModelSourcePicker
                open={dialog?.id === ENEMY_DIALOGS.replace}
                onOpenChange={open => {
                    if (!open) close();
                }}
                title={t('enemy.composition.replaceTitle')}
                onChoose={source => report(() => work.replaceAttachments(targets, source))}
            />
        </>
    );
}
