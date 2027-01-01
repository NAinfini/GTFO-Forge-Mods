import type {ComposedModel, ComposedModelPart, ModelPartAppearance, ModelSurfaceLook} from '../../forge/composed-model.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {Button} from '../../shared/ui/button.tsx';
import {PanelSection} from '../../shared/ui/panel-section.tsx';
import {ModelLookFields} from '../../shared/editor/model-appearance-fields.tsx';
import {runModelCommand} from './model-command-run.ts';
import type {ModelCommandEnv} from './commands/model-command-context.ts';
import {jsonEqual} from '../../forge/json.ts';

type Context = EditorContext<ComposedModel>;
const FIELDS = ['tint', 'glow', 'invisible'] as const;

/** 一件原版零件的材质槽数（选中对象的材质列表）；整件根与其他来源没有可单独设的槽。 */
const slotCount = (part: ComposedModelPart) => (part.source.kind === 'native' ? part.source.selection?.materialSlots.length : undefined);

/** 面板写回的外观与原来的差别，换成工坊命令：每个变了的范围（整件或一个槽）一次还原加一次设置。 */
function lookSteps(before: ModelPartAppearance | undefined, after: ModelPartAppearance | undefined) {
    const steps: {slot?: number; reset: string[]; set: Record<string, unknown>}[] = [];
    const compare = (a: ModelSurfaceLook | undefined, b: ModelSurfaceLook | undefined, slot?: number) => {
        const reset: string[] = [],
            set: Record<string, unknown> = {};
        for (const field of FIELDS) {
            if (jsonEqual(a?.[field], b?.[field])) continue;
            if (b?.[field] === undefined) {
                reset.push(field);
                continue;
            }
            if (field === 'glow') {
                set.glow = b.glow!.color;
                set.glowBrightness = b.glow!.brightness;
            } else set[field] = b[field];
        }
        if (reset.length || Object.keys(set).length) steps.push({...(slot !== undefined ? {slot} : {}), reset, set});
    };
    compare(before, after);
    const indices = new Set([...(before?.slots ?? []), ...(after?.slots ?? [])].map(row => row.index));
    for (const index of [...indices].sort((a, b) => a - b))
        compare(
            before?.slots?.find(row => row.index === index),
            after?.slots?.find(row => row.index === index),
            index
        );
    return steps;
}

/**
 * 「表面」：共用外观面板（颜色、发光、隐形，单选一件原版零件时可按材质槽改），选中的零件一起改。
 * 节标题旁的「全部还原」一次还原整件与各槽的三项。
 */
export function ModelPartLook({context, env, parts}: {context: Context; env: ModelCommandEnv; parts: readonly ComposedModelPart[]}) {
    const ids = parts.map(part => part.id),
        primary = parts.at(-1)!;
    const run = (steps: ReturnType<typeof lookSteps>) => {
        for (const step of steps) {
            const slot = step.slot !== undefined ? {slot: step.slot} : {};
            if (step.reset.length) runModelCommand(context, env, 'model.resetLook', {parts: ids, fields: step.reset, ...slot});
            if (Object.keys(step.set).length) runModelCommand(context, env, 'model.setLook', {parts: ids, ...step.set, ...slot});
        }
        context.seal();
    };
    const changed = parts.some(part => part.appearance !== undefined);
    const restore = (field: string) => t('modelWorkshop.restoreLook', {field});
    return (
        <PanelSection
            title={t('modelWorkshop.surface')}
            count={parts.length > 1 ? parts.length : undefined}
            data-model-surface=""
            actions={
                changed ? (
                    <Button
                        size="xs"
                        variant="ghost"
                        data-model-surface-reset=""
                        onClick={() => {
                            runModelCommand(context, env, 'model.resetLook', {parts: ids, fields: [...FIELDS], everySlot: true});
                            context.seal();
                        }}
                    >
                        {t('modelWorkshop.restoreAll')}
                    </Button>
                ) : undefined
            }
        >
            <ModelLookFields
                key={primary.id}
                look={primary.appearance}
                restoreLabel={restore}
                slots={parts.length === 1 ? slotCount(primary) : undefined}
                onChange={next => run(lookSteps(primary.appearance, next))}
            />
        </PanelSection>
    );
}
