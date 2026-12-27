import * as React from 'react';
import {useQuery, useQueryClient} from '@tanstack/react-query';
import {Plus, Trash2} from 'lucide-react';
import {Button, IconButton} from '../../shared/ui/button.tsx';
import {LoadingCard} from '../../shared/ui/loading-state.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {SearchInput} from '../../shared/ui/search-input.tsx';
import {Tree} from '../../shared/ui/tree.tsx';
import {Switch} from '../../shared/ui/switch.tsx';
import {XYZField, type XYZValue} from '../../shared/ui/number-field.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {DialogList} from '../../shared/editor/dialog-layouts.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {ImageHoverCard} from '../../shared/ui/hover-card.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {weaponFields, weaponField, weaponFieldText, weaponFieldHelp} from '../../forge/equipment/weapon-fields.ts';
import {
    gearPartMaximumMagnitude,
    gearPartTransformFor,
    normalizeGearPartChildPath,
    normalizedEulerDegrees,
    readGearPartTransform,
    withGearPartTransform,
    type GearPartTransformRead,
    type GearPartChildRead
} from '../../forge/equipment/gear-part-transforms.ts';
import type {WorkshopCatalog, WorkshopPart, WorkshopSlot, WorkshopState} from './workshop-types.ts';
import {loadModelHierarchy, type ModelHierarchyNode} from '../../shared/render/model-attachment/model-hierarchy.ts';

export const slotLabel = (slot: WorkshopSlot) => t(`workshop.slot.${slot.key}`);
/** Parts a slot can show: only rows with a model the preview can load. */
export const visualParts = (catalog: WorkshopCatalog, slot: WorkshopSlot) =>
    catalog.parts.filter(part => part.slot === slot.key && part.model && part.available !== false);
export const partFor = (catalog: WorkshopCatalog, key: unknown) => catalog.parts.find(part => part.key === key);
export const partDisplayName = (part: WorkshopPart) =>
    part.slot === 'mag' ? t('equipmentAuthoring.magazineLook', {caliber: part.name.match(/^Mag\s+(\S+)/)?.[1] ?? '', id: part.id}) : part.name;
/** A small thumbnail is too small to compare barrels, so the thumbnail (not the text beside it) opens the
 *  shared image magnifier, beside the list row so it never covers the rows above or below. */
export function PartHoverPreview({
    part,
    row,
    children
}: {
    part: WorkshopPart | undefined;
    row: React.RefObject<Element | null>;
    children: React.ReactElement<{id?: string}>;
}) {
    if (!part?.thumbnail) return children;
    const title = partDisplayName(part);
    return (
        <ImageHoverCard src={part.thumbnail} title={title} secondary={part.name === title ? undefined : part.name} side="right" anchor={row}>
            {children}
        </ImageHoverCard>
    );
}
/** A part name shows its full text as a native tip only while it is cut off. */
export const titleWhenClipped = (text: string) => (event: React.PointerEvent<HTMLElement>) => {
    const element = event.currentTarget;
    element.title = element.scrollWidth > element.clientWidth ? text : '';
};

export function slotChanged(state: WorkshopState, original: WorkshopState, slot: WorkshopSlot) {
    return (state.parts[slot.key] ?? null) !== (original.parts[slot.key] ?? null) || !!gearPartTransformFor(state, slot.component);
}

type PoseKey = 'localPosition' | 'localEulerAngles' | 'localScale';
let loadedPoseVectors: {key: PoseKey; field: ReturnType<typeof weaponFields>[number]; step: number}[] | undefined;
const poseVectors = () =>
    (loadedPoseVectors ??= weaponFields()
        .filter(field => field.editor.axis)
        .map(field => ({
            key: field.editor.stateKey as PoseKey,
            field,
            step: field.editor.axis!.step
        })));
let loadedPoseDefaults: Record<PoseKey, XYZValue> | undefined;
export const poseDefaults = () =>
    (loadedPoseDefaults ??= Object.fromEntries(poseVectors().map(vector => [vector.key, vector.field.default])) as Record<PoseKey, XYZValue>);
const sameVector = (a: readonly number[], b: readonly number[]) => a.every((value, index) => value === b[index]);
export const POSE_FORMAT: Intl.NumberFormatOptions = {maximumFractionDigits: 3, useGrouping: false};

/**
 * 位置、旋转、缩放里的一行：属性栏里直接三格 X / Y / Z，拖轴字母或打字都立刻改，画布上的零件实时跟着动。
 * 改过的行写出原版值，悬停可单独恢复。部位、新加部件、子物体和消耗品的整体姿态共用。
 */
export function PoseRow({
    id,
    label,
    help,
    value,
    step,
    changed,
    original,
    restoreLabel,
    disabled,
    restoreDisabled = disabled,
    degrees = false,
    onChange,
    onRestore
}: {
    id: string;
    label: string;
    help?: string;
    value: XYZValue;
    step: number;
    changed: boolean;
    original: string;
    restoreLabel: string;
    disabled: boolean;
    restoreDisabled?: boolean;
    degrees?: boolean;
    onChange: (next: XYZValue) => void;
    onRestore: () => void;
}) {
    return (
        <PropertyRow
            data-pose={id}
            label={label}
            help={help}
            width="wide"
            changed={changed}
            original={original}
            restoreLabel={restoreLabel}
            restoreDisabled={restoreDisabled}
            onRestore={onRestore}
        >
            <XYZField
                inline
                value={value}
                min={-gearPartMaximumMagnitude}
                max={gearPartMaximumMagnitude}
                step={step}
                format={POSE_FORMAT}
                disabled={disabled}
                axisLabels={[t('workshop.transform.x'), t('workshop.transform.y'), t('workshop.transform.z')]}
                onValueChange={next => onChange((degrees ? next.map(normalizedEulerDegrees) : next) as XYZValue)}
            />
        </PropertyRow>
    );
}

/** 位置、旋转、缩放三行：照模板的字段表排；改过的行写出原版值、悬停可单独恢复。 */
export function PoseRows({
    value,
    disabled,
    original,
    restoreLabel,
    onChange,
    defaults = poseDefaults()
}: {
    value: (key: PoseKey) => XYZValue;
    disabled: boolean;
    original: (key: PoseKey) => string;
    restoreLabel: (field: string) => string;
    onChange: (key: PoseKey, next: XYZValue | null) => void;
    defaults?: Record<PoseKey, XYZValue>;
}) {
    return (
        <>
            {poseVectors().map(vector => {
                const current = value(vector.key),
                    label = weaponFieldText(vector.field);
                return (
                    <PoseRow
                        key={vector.key}
                        id={vector.key}
                        label={label}
                        help={weaponFieldHelp(vector.field)}
                        value={current}
                        step={vector.step}
                        degrees={vector.key === 'localEulerAngles'}
                        changed={!sameVector(current, defaults[vector.key])}
                        original={original(vector.key)}
                        restoreLabel={restoreLabel(label)}
                        disabled={disabled || !vector.field.editor.writable}
                        onChange={next => onChange(vector.key, next)}
                        onRestore={() => onChange(vector.key, null)}
                    />
                );
            })}
        </>
    );
}
/**
 * 原有部位的「位置与朝向」：显示开关、三行姿态，下面是子物体。
 * 第一次改动才给这一槽写下姿态，恢复到原版就把它整个删掉 —— 不留一份和原版一样的姿态在工程里。
 * `onChange` 的第二个参数是撤销合并键：连着拖、连着敲的数并成一笔，加减子物体不合并。
 */
export function PoseFields({
    state,
    slot,
    onChange,
    disabled
}: {
    state: WorkshopState;
    slot: WorkshopSlot;
    onChange: (next: WorkshopState, merge?: string) => void;
    disabled: boolean;
}) {
    const enabledField = weaponField('weapon.forge.gearPartCustomization.Transform.Enabled');
    const transform = gearPartTransformFor(state, slot.component);
    const edit = (mutate: (transform: GearPartTransformRead) => void) => {
        const {transform: next} = readGearPartTransform(gearPartTransformFor(state, slot.component) ?? {}, String(slot.component));
        mutate(next);
        onChange(withGearPartTransform(state, slot.component, next), 'pose:' + slot.key);
    };
    const enabledLabel = weaponFieldText(enabledField),
        shown = transform ? transform.enabled !== false : true;
    return (
        <>
            <PanelSection title={t('workshop.transform.title')} help={t('workshop.transform.help')} id={'transform-' + slot.key}>
                <PropertyRow
                    label={enabledLabel}
                    help={weaponFieldHelp(enabledField)}
                    changed={!shown}
                    original={t('workshop.diff.on')}
                    restoreLabel={t('workshop.transform.resetField', {field: enabledLabel})}
                    onRestore={() =>
                        edit(next => {
                            next.enabled = true;
                        })
                    }
                >
                    <Switch
                        inline
                        checked={shown}
                        disabled={disabled || !enabledField.editor.writable}
                        onCheckedChange={checked =>
                            edit(next => {
                                next.enabled = checked;
                            })
                        }
                    />
                </PropertyRow>
                <PoseRows
                    disabled={disabled}
                    value={key => (transform?.[key] ?? poseDefaults()[key]) as XYZValue}
                    original={key => poseDefaults()[key].join(' / ')}
                    restoreLabel={field => t('workshop.transform.resetField', {field})}
                    onChange={(key, next) =>
                        edit(pose => {
                            pose[key] = next ?? ([...poseDefaults()[key]] as XYZValue);
                        })
                    }
                />
            </PanelSection>
            <ChildrenEditor state={state} slot={slot} disabled={disabled} onChange={onChange} />
        </>
    );
}

/**
 * 部位的「子物体」：从零件自己的模型里挑要单独摆的子物体（路径相对零件根），已挑的列在下面，选中一个就在属性栏里改它的显示与姿态。
 * 零件模型的层级只在挑选或已有调整时才读取，平时选中部位不加载。
 */
function ChildrenEditor({
    state,
    slot,
    disabled,
    onChange
}: {
    state: WorkshopState;
    slot: WorkshopSlot;
    disabled: boolean;
    onChange: (next: WorkshopState, merge?: string) => void;
}) {
    const childrenField = weaponField('weapon.forge.gearPartCustomization.Transform.Children'),
        childField = weaponField('weapon.forge.gearPartCustomization.Transform.ChildName');
    const locked = disabled || !childrenField.editor.writable || !childField.editor.writable;
    // The editor is mounted under the page's already-loaded, immutable catalog query.
    const catalog = useQueryClient().getQueryData<WorkshopCatalog>(['workshop', 'catalog']);
    const part = catalog ? partFor(catalog, state.parts[slot.key]) : undefined;
    const model = part?.model;
    const [picking, setPicking] = React.useState(false),
        [path, setPath] = React.useState(''),
        [query, setQuery] = React.useState(''),
        [selected, setSelected] = React.useState<string | null>(null);
    React.useEffect(() => {
        setPicking(false);
        setPath('');
        setQuery('');
        setSelected(null);
    }, [slot.key, state.parts[slot.key]]);
    const transform = gearPartTransformFor(state, slot.component);
    const edit = (mutate: (transform: GearPartTransformRead) => void, merge?: string) => {
        const {transform: next} = readGearPartTransform(gearPartTransformFor(state, slot.component) ?? {}, String(slot.component));
        mutate(next);
        onChange(withGearPartTransform(state, slot.component, next), merge);
    };
    const overrides: {child: GearPartChildRead; path: string; location: number[]}[] = [];
    const walkOverrides = (children: GearPartChildRead[], parent: string, location: number[]) =>
        children.forEach((child, index) => {
            const path = parent ? parent + '/' + child.path : child.path,
                at = [...location, index];
            overrides.push({child, path, location: at});
            walkOverrides(child.children ?? [], path, at);
        });
    walkOverrides(transform?.children ?? [], '', []);
    const hierarchy = useQuery({
        queryKey: ['workshop', 'part-children', model?.file, model?.revision],
        enabled: !!model && (picking || overrides.length > 0),
        queryFn: ({signal}) => loadModelHierarchy(model!, signal),
        staleTime: Infinity,
        retry: false
    });
    const nodes = React.useMemo(() => {
        const found = new Map<string, ModelHierarchyNode>();
        const walk = (children: ModelHierarchyNode[]) => {
            for (const node of children) {
                found.set(node.path, node);
                walk(node.children);
            }
        };
        walk(hierarchy.data ?? []);
        return found;
    }, [hierarchy.data]);
    const addChild = (childPath: string | null) => {
        if (!childPath) return;
        setPath('');
        setSelected(childPath);
        if (!overrides.some(item => item.path === childPath))
            edit(next => {
                next.children = [...(next.children ?? []), {path: childPath}];
            });
    };
    const editChild = (location: number[], mutate: ((child: GearPartChildRead) => void) | null, merge?: string) =>
        edit(next => {
            let parent: GearPartTransformRead = next;
            for (const index of location.slice(0, -1)) {
                const child = parent.children?.[index];
                if (!child) return;
                parent = child;
            }
            const index = location.at(-1)!,
                child = parent.children?.[index];
            if (!child) return;
            if (mutate) mutate(child);
            else {
                parent.children!.splice(index, 1);
                if (!parent.children!.length) delete parent.children;
            }
        }, merge);
    const loading = !!model && (picking || overrides.length > 0) && hierarchy.isPending;
    const available = !!hierarchy.data?.length;
    const reason = !part
        ? t('workshop.transform.childNoPart')
        : !model
          ? t('workshop.transform.childNoModel', {part: part.name})
          : hierarchy.error instanceof Error
            ? hierarchy.error.message
            : t('workshop.transform.childNoHierarchy', {part: part.name});
    const current = overrides.find(item => item.path === selected),
        source = selected ? nodes.get(selected) : undefined;
    const defaults = source?.pose ?? poseDefaults();
    const shown = source?.enabled ?? true;
    const childMerge = (childPath: string) => 'pose:' + slot.key + ':' + childPath;
    return (
        <PanelSection
            title={weaponFieldText(childrenField)}
            count={overrides.length || undefined}
            id={'children-' + slot.key}
            data-pose-children-editor={slot.key}
            help={part ? t('workshop.transform.childChoose', {part: part.name}) : undefined}
            actions={
                <IconButton
                    size="icon-xs"
                    variant="ghost"
                    icon={<Plus />}
                    label={t('workshop.transform.childAdd')}
                    aria-expanded={picking}
                    data-pose-child-toggle=""
                    disabled={locked}
                    onClick={() => setPicking(open => !open)}
                />
            }
        >
            {picking &&
                (loading ? (
                    <LoadingCard label={t('workshop.transform.childLoading')} className="min-h-0 py-2" />
                ) : available ? (
                    <div className="grid min-w-0 gap-2 pb-1">
                        <SearchInput
                            value={query}
                            onValueChange={setQuery}
                            label={t('workshop.transform.childSearch')}
                            placeholder={t('workshop.transform.childSearch')}
                            clearLabel={t('workshop.parts.clearSearch')}
                        />
                        {query.trim() && !Array.from(nodes.values()).some(node => node.name.toLowerCase().includes(query.trim().toLowerCase())) && (
                            <p role="status" className="m-0 text-ui-sm text-fg-2">
                                {t('workshop.transform.childNoMatches')}
                            </p>
                        )}
                        <div className="h-52 min-w-0" data-pose-child-tree="">
                            <Tree
                                data={hierarchy.data!}
                                getId={node => node.path}
                                getLabel={node => node.name}
                                getChildren={node => (node.children.length ? node.children : null)}
                                getMeta={node => (overrides.some(item => item.path === node.path) ? t('workshop.transform.childOverridden') : undefined)}
                                label={t('workshop.transform.children')}
                                height={208}
                                searchTerm={query.trim()}
                                openByDefault={false}
                                selection={selected ?? undefined}
                                onSelect={setSelected}
                            />
                        </div>
                        <Button
                            data-pose-child-add=""
                            variant="outline"
                            disabled={locked || !source || !!current}
                            onClick={() => addChild(source?.path ?? null)}
                        >
                            <Plus />
                            {current ? t('workshop.transform.childOverridden') : t('workshop.transform.childAdd')}
                        </Button>
                    </div>
                ) : (
                    <div className="grid min-w-0 gap-2 pb-1">
                        <p role="status" className="m-0 text-ui-sm text-fg-2" data-pose-child-unavailable="">
                            {reason}
                        </p>
                        <form
                            className="grid gap-1"
                            onSubmit={event => {
                                event.preventDefault();
                                addChild(normalizeGearPartChildPath(path));
                            }}
                        >
                            <span className="flex items-center gap-1 text-ui-sm text-fg-2">
                                {t('workshop.transform.childManual')}
                                <FieldHelp text={t('workshop.transform.childManualHelp')} />
                            </span>
                            <span className="flex items-center gap-1.5">
                                <Input
                                    value={path}
                                    maxLength={240}
                                    autoComplete="off"
                                    disabled={locked}
                                    aria-invalid={path.trim() && !normalizeGearPartChildPath(path) ? true : undefined}
                                    className="min-w-0 flex-1 font-mono"
                                    placeholder={t('workshop.transform.childPath')}
                                    aria-label={weaponFieldText(childField)}
                                    onChange={event => setPath(event.target.value)}
                                />
                                <IconButton
                                    type="submit"
                                    variant="outline"
                                    label={t('workshop.transform.childAdd')}
                                    icon={<Plus />}
                                    disabled={locked || !normalizeGearPartChildPath(path)}
                                />
                            </span>
                        </form>
                    </div>
                ))}
            {!!overrides.length && (
                <DialogList>
                    {overrides.map(item => (
                        <div key={item.location.join('.')} data-pose-child={item.path} className="flex min-w-0 items-start gap-1">
                            <Button
                                variant="ghost"
                                aria-pressed={selected === item.path}
                                className="h-auto! min-h-row min-w-0 flex-1 items-start! justify-start! whitespace-normal py-1.5 text-left"
                                onClick={() => setSelected(item.path)}
                            >
                                <span className="grid min-w-0 gap-1">
                                    <span className="break-all font-mono text-ui-sm">{item.path}</span>
                                    {!nodes.has(item.path) && !loading && (
                                        <span className={available ? 'text-danger-ink' : 'text-fg-2'} data-pose-child-missing="">
                                            {available ? t('workshop.transform.childMissing') : t('workshop.transform.childUnverified')}
                                        </span>
                                    )}
                                </span>
                            </Button>
                            <IconButton
                                variant="destructive-ghost"
                                size="icon-sm"
                                icon={<Trash2 />}
                                disabled={locked}
                                label={t('workshop.transform.childRemove') + ': ' + item.path}
                                onClick={() => editChild(item.location, null)}
                            />
                        </div>
                    ))}
                </DialogList>
            )}
            {!overrides.length && !picking && <p className="m-0 py-1 text-ui text-fg-3">{t('workshop.extra.none')}</p>}
            {current && (
                <div className="grid min-w-0 gap-0.5 pt-1" data-pose-child-fields={current.path} role="group" aria-label={current.path}>
                    <p className="m-0 break-all font-mono text-ui-sm text-fg-1">{current.path}</p>
                    <PropertyRow
                        label={t('workshop.transform.visible')}
                        changed={current.child.enabled !== undefined}
                        original={source ? t(shown ? 'workshop.diff.on' : 'workshop.diff.off') : t('workshop.transform.childOriginalUnknown')}
                        restoreLabel={t('workshop.transform.resetField', {field: t('workshop.transform.visible')})}
                        restoreDisabled={locked}
                        onRestore={() =>
                            editChild(current.location, child => {
                                delete child.enabled;
                            })
                        }
                    >
                        <Switch
                            inline
                            checked={current.child.enabled ?? shown}
                            disabled={locked}
                            onCheckedChange={checked =>
                                editChild(current.location, child => {
                                    child.enabled = checked;
                                })
                            }
                        />
                    </PropertyRow>
                    <PoseRows
                        defaults={defaults}
                        disabled={locked}
                        value={key => (current.child[key] ?? defaults[key]) as XYZValue}
                        original={key => (source ? defaults[key].join(' / ') : t('workshop.transform.childOriginalUnknown'))}
                        restoreLabel={field => t('workshop.transform.resetField', {field})}
                        onChange={(key, value) =>
                            editChild(
                                current.location,
                                child => {
                                    if (value) child[key] = value;
                                    else delete child[key];
                                },
                                childMerge(current.path)
                            )
                        }
                    />
                </div>
            )}
        </PanelSection>
    );
}
