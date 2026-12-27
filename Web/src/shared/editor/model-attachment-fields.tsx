import {useEffect, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {degreesFromQuaternion, quaternionFromDegrees} from '../../forge/rotation.ts';
import type {ResourceTransform} from '../../forge/resource-contracts.ts';
import {t} from '../i18n/i18n.ts';
import {Input} from '../ui/input.tsx';
import {Button} from '../ui/button.tsx';
import {DialogShell} from './dialog-shell.tsx';
import {XYZField, type XYZValue} from '../ui/number-field.tsx';
import {PanelWarning} from '../ui/panel-section.tsx';
import {PropertyRow} from '../ui/property-row.tsx';
import {SearchInput} from '../ui/search-input.tsx';
import {SelectField} from '../ui/select.tsx';
import {notify} from '../ui/toast.tsx';
import {editorField} from './inspector.tsx';
import {Tree} from '../ui/tree.tsx';
import {loadModelHierarchy, nativeChildIndexMax, type ModelHierarchyNode, type ModelPreviewFile} from '../render/model-attachment/model-hierarchy.ts';
import {errorMessage} from '../../forge/json.ts';

const angles = degreesFromQuaternion,
    quaternion = quaternionFromDegrees;

function parseRigidIndices(value: string, pathLength: number): number[] | undefined | null {
    if (!value.trim()) return undefined;
    const rows = value.split(',').map(item => Number(item.trim()));
    return rows.length === pathLength && rows.every(item => Number.isSafeInteger(item) && item >= 0 && item <= nativeChildIndexMax) ? rows : null;
}

/** 七位有效数字：键入的数读回来还是原样，不被取整改写。 */
const attachmentPoseFormat: Intl.NumberFormatOptions = {maximumSignificantDigits: 7, useGrouping: false};

/** q 与 -q 是同一个朝向。 */
const sameRotation = (a: ResourceTransform['rotation'], b: ResourceTransform['rotation']) =>
    Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]) > 1 - 1e-9;

/**
 * 模型附件的位置、旋转、大小：三行直接在右栏里，数值框可以拖标签、点步进、按方向键微调，预览立即跟着变；
 * 各编辑器的预览里还可以用手柄直接拖。旋转按度显示，作者输入的角度原样留着（四元数反推的欧拉角在 Y 超过 ±90° 时会换成另一组等价角度）。
 */
export function AttachmentTransformFields({
    transform,
    disabled,
    onChange,
    deferred,
    onCommit
}: {
    transform: ResourceTransform;
    disabled?: boolean;
    onChange: (value: ResourceTransform) => void;
    deferred?: boolean;
    onCommit?: () => void;
}) {
    const [typed, setTyped] = useState<XYZValue | null>(null);
    const rotation = typed && sameRotation(quaternion(typed), transform.rotation) ? typed : angles(transform.rotation);
    const write = (key: 'position' | 'scale', value: XYZValue) => {
        if (key === 'scale' && value.some(axis => axis === 0)) {
            notify(t('workshop.modelAttachment.scaleZero'), {id: 'model-attachment-scale'});
            return;
        }
        onChange({...transform, [key]: value});
    };
    return (
        <div data-attachment-pose="" className="grid min-w-0 gap-0.5">
            <PropertyRow label={t('workshop.modelAttachment.position')} width="wide">
                <XYZField
                    inline
                    disabled={disabled}
                    value={[...transform.position]}
                    step={0.01}
                    format={attachmentPoseFormat}
                    deferred={deferred}
                    onCommit={onCommit}
                    onValueChange={value => write('position', value)}
                />
            </PropertyRow>
            <PropertyRow label={t('workshop.modelAttachment.rotation')} width="wide">
                <XYZField
                    inline
                    disabled={disabled}
                    value={rotation}
                    step={1}
                    format={attachmentPoseFormat}
                    deferred={deferred}
                    onCommit={onCommit}
                    onValueChange={value => {
                        setTyped(value);
                        onChange({...transform, rotation: quaternion(value)});
                    }}
                />
            </PropertyRow>
            <PropertyRow label={t('workshop.modelAttachment.scale')} width="wide">
                <XYZField
                    inline
                    disabled={disabled}
                    value={[...transform.scale]}
                    step={0.01}
                    format={attachmentPoseFormat}
                    deferred={deferred}
                    onCommit={onCommit}
                    onValueChange={value => write('scale', value)}
                />
            </PropertyRow>
        </div>
    );
}

/** 这个模型顶替宿主的哪个原版部件：各工坊给自己的部件（值是 MODEL_REPLACEABLE_PARTS 里的 id），null 是不顶替。 */
export function ReplacesField({
    value,
    parts,
    fieldId,
    onChange
}: {
    value: string | undefined;
    parts: readonly {value: string; label: string}[];
    fieldId?: string;
    onChange: (part: string | null) => void;
}) {
    const label = t('workshop.modelAttachment.replaces');
    return (
        <PropertyRow label={label} help={t('workshop.modelAttachment.replacesHelp')} {...(fieldId ? editorField(fieldId) : {})}>
            <SelectField
                inline
                label={label}
                value={value ?? ''}
                items={[{value: '', label: t('workshop.modelAttachment.replacesNone')}, ...parts]}
                onValueChange={next => onChange(next || null)}
            />
        </PropertyRow>
    );
}

export function RigidHostPathFields({
    path,
    indices,
    model,
    disabled,
    onChange
}: {
    path: readonly string[];
    indices?: readonly number[];
    model?: ModelPreviewFile | null;
    disabled?: boolean;
    onChange: (path: string[], indices?: number[]) => void;
}) {
    const [pathText, setPathText] = useState(path.join('/')),
        [indexText, setIndexText] = useState(indices?.join(', ') ?? ''),
        [invalid, setInvalid] = useState(false),
        [picking, setPicking] = useState(false),
        [query, setQuery] = useState('');
    useEffect(() => {
        setPathText(path.join('/'));
        setIndexText(indices?.join(', ') ?? '');
        setInvalid(false);
    }, [path, indices]);
    const hierarchy = useQuery({
        queryKey: ['model-editor', 'host-hierarchy', model?.file, model?.revision],
        enabled: picking && !!model,
        queryFn: ({signal}) => loadModelHierarchy(model!, signal),
        staleTime: Infinity,
        retry: false
    });
    const nodes = new Map<string, ModelHierarchyNode>();
    const key = (node: ModelHierarchyNode) => node.indices.join('.');
    const walk = (children: ModelHierarchyNode[]) =>
        children.forEach(node => {
            nodes.set(key(node), node);
            walk(node.children);
        });
    walk(hierarchy.data ?? []);
    const commitPath = () => {
        const next = pathText
                .split('/')
                .map(item => item.trim())
                .filter(Boolean),
            kept = indices?.length === next.length ? [...indices] : undefined;
        onChange(next, kept);
        if (!kept) setIndexText('');
    };
    const commitIndices = () => {
        const next = parseRigidIndices(indexText, path.length);
        setInvalid(next === null);
        if (next !== null) onChange([...path], next);
    };
    return (
        <div className="grid min-w-0 gap-2">
            <PropertyRow label={t('workshop.modelAttachment.hostPath')} help={t('workshop.modelAttachment.hostPickerHelp')} width="wide">
                <Button variant="outline" disabled={disabled || !model} onClick={() => setPicking(true)} className="min-w-0 justify-start">
                    <span className="truncate">{path.length ? path.at(-1) : t('workshop.modelAttachment.hostRoot')}</span>
                </Button>
            </PropertyRow>
            {!model && <p className="m-0 text-ui-sm text-fg-3">{t('workshop.modelAttachment.hostPickerNoModel')}</p>}
            <details className="min-w-0 text-ui-sm text-fg-2">
                <summary className="cursor-pointer">{t('workshop.modelAttachment.advancedHost')}</summary>
                <div className="mt-2 grid min-w-0 gap-1">
                    <PropertyRow label={t('workshop.modelAttachment.hostPath')} help={t('workshop.modelAttachment.hostPathHelp')} width="wide">
                        <Input
                            value={pathText}
                            disabled={disabled}
                            placeholder={t('workshop.modelAttachment.hostRoot')}
                            aria-label={t('workshop.modelAttachment.hostPath')}
                            onChange={event => setPathText(event.currentTarget.value)}
                            onBlur={commitPath}
                            onKeyDown={event => {
                                if (event.key === 'Enter') event.currentTarget.blur();
                            }}
                        />
                    </PropertyRow>
                    <PropertyRow label={t('workshop.modelAttachment.hostIndices')} help={t('workshop.modelAttachment.hostIndicesHelp')} width="wide">
                        <Input
                            value={indexText}
                            disabled={disabled || !path.length}
                            placeholder={path.length ? t('workshop.modelAttachment.hostIndicesPlaceholder') : '—'}
                            aria-invalid={invalid || undefined}
                            aria-label={t('workshop.modelAttachment.hostIndices')}
                            onChange={event => {
                                setIndexText(event.currentTarget.value);
                                setInvalid(false);
                            }}
                            onBlur={commitIndices}
                            onKeyDown={event => {
                                if (event.key === 'Enter') event.currentTarget.blur();
                            }}
                        />
                    </PropertyRow>
                    {invalid && <PanelWarning>{t('workshop.modelAttachment.hostIndicesInvalid', {count: path.length})}</PanelWarning>}
                </div>
            </details>
            <DialogShell
                open={picking}
                onOpenChange={setPicking}
                title={t('workshop.modelAttachment.chooseHost')}
                description={t('workshop.modelAttachment.hostPickerHelp')}
                size="md"
            >
                <div className="grid min-w-0 gap-3">
                    <Button
                        variant="outline"
                        onClick={() => {
                            onChange([]);
                            setPicking(false);
                        }}
                    >
                        {t('workshop.modelAttachment.useHostRoot')}
                    </Button>
                    <SearchInput
                        value={query}
                        onValueChange={setQuery}
                        label={t('workshop.modelAttachment.searchHost')}
                        clearLabel={t('workshop.modelAttachment.clearHostSearch')}
                    />
                    {hierarchy.isPending ? (
                        <p role="status" className="m-0 text-ui-sm text-fg-3">
                            {t('workshop.modelAttachment.loadingHost')}
                        </p>
                    ) : hierarchy.error ? (
                        <PanelWarning>{errorMessage(hierarchy.error)}</PanelWarning>
                    ) : hierarchy.data?.length ? (
                        <div className="h-72 min-w-0">
                            <Tree
                                data={hierarchy.data}
                                getId={key}
                                getLabel={node => node.name}
                                getChildren={node => (node.children.length ? node.children : null)}
                                label={t('workshop.modelAttachment.chooseHost')}
                                height={288}
                                searchTerm={query.trim()}
                                openByDefault={false}
                                onSelect={id => {
                                    if (!id) return;
                                    const node = nodes.get(id);
                                    if (node) {
                                        onChange(node.path.split('/'), node.indices);
                                        setPicking(false);
                                    }
                                }}
                            />
                        </div>
                    ) : (
                        <p className="m-0 text-ui-sm text-fg-3">{t('workshop.modelAttachment.hostPickerUnavailable')}</p>
                    )}
                </div>
            </DialogShell>
        </div>
    );
}
