import {lazy, Suspense, type ReactNode} from 'react';
import type {BehaviorHost} from '../../shared/editor/behavior-overlay.tsx';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {hostedBehaviorKey} from '../../shared/editor/assistant/open-behavior.ts';
import type {GraphDocument} from '../../forge/graph-document.ts';
import type {BehaviorOverlaySource} from './behavior-overlay-editor.tsx';
import {BehaviorHostNameContext, behaviorHostRecordMatches} from './behavior-fit.ts';
import {LogicLoading} from './logic-loading.tsx';
import {bindOverlayVariable, writeOverlayBehavior} from './commands/behavior-overlay-write.ts';
const BehaviorOverlayEditor = lazy(() => import('./behavior-overlay-view.tsx').then(module => ({default: module.BehaviorOverlayEditor})));

/** 给编辑器定义的 `behaviorHost`：`behaviorHost:useMemo(()=>behaviorOverlayHost(source),[])`。`tools` 是宿主放进覆盖层工具条的按钮（地图的「连接」）。 */
export function behaviorOverlayHost<D>(
    source: BehaviorOverlaySource<D>,
    exportOwnerKey?: string,
    tools?: (context: EditorContext<D>) => ReactNode
): BehaviorHost<D, EditorContext<D>> {
    return {
        hostName: source.hostName,
        render: (target, context) => {
            const behavior = source.read(context.document, target),
                host = behavior?.layout.host;
            const live = host && behaviorHostRecordMatches(host, context.document) ? {host, name: source.hostName(context.document, target)} : null;
            // Page commands edit the overlay's behavior as the behavior workshop does; every write lands in the host work (its one save).
            const hosted: EditorContext<GraphDocument> | null = behavior && {
                ...context,
                document: behavior,
                latest: () => source.read(context.latest(), target) ?? behavior,
                edit: (change, options) =>
                    context.edit(document => {
                        const current = source.read(document, target);
                        return current ? source.write(document, target, change(current)) : document;
                    }, options),
                selection: [],
                select: () => {}
            };
            return (
                <BehaviorHostNameContext.Provider value={live}>
                    <Suspense fallback={<LogicLoading shape="card" />}>
                        <BehaviorOverlayEditor
                            key={JSON.stringify([exportOwnerKey, target])}
                            tier={context.tier}
                            exportOwnerKey={exportOwnerKey}
                            behavior={behavior}
                            level={source.level?.(context.document, target) ?? null}
                            weapon={source.weapon?.(context.document, target) ?? null}
                            initialTarget={source.initialTarget?.(target, context.document)}
                            tools={tools?.(context)}
                            assistant={hosted && {key: hostedBehaviorKey(behavior!.id), context: hosted}}
                            onBindVariable={source.bindVariable ? (node, choice) => bindOverlayVariable(context, source, target, node, choice) : undefined}
                            onChange={(next, merge) => writeOverlayBehavior(context, source, target, next, merge)}
                            onSeal={context.seal}
                        />
                    </Suspense>
                </BehaviorHostNameContext.Provider>
            );
        }
    };
}
