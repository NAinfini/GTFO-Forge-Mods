import {useMemo, useRef, useState} from 'react';
import {LocateFixed} from 'lucide-react';
import {behaviorDocument, inspectBehavior} from '../../forge/behavior-library.ts';
import {behaviorHostMisfit, behaviorHostMisfitParams, behaviorHostMisfitText, type EquipmentHostKind, type GraphDocument} from '../../forge/graph-document.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {logicErrorMessage, logicErrorTarget, type LogicErrorTarget} from '../logic/logic-errors.ts';
import type {EquipmentProject} from '../../forge/equipment/workshop-data.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {notify} from '../../shared/ui/toast.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {equipmentText} from './equipment-copy.ts';
import {showTemplatePicker} from '../glance/behavior-pickers.tsx';
import {LibraryBehaviorPanel} from '../glance/library-behavior-panel.tsx';
import type {TriggerHost} from './hosted-triggers.tsx';
import type {EquipmentCommandEnv} from './commands/equipment-command-context.ts';
import {runEquipmentCommand} from './equipment-command-run.ts';
import {errorMessage} from '../../forge/json.ts';

/** 原版各段上的那几份行为由左侧栏的流程各段打开；这里只列作者另加的行为。 */
function additionalBehaviors(library: EquipmentProject['behaviors']) {
    if (!library) return library;
    const hooked = new Set(library.definitions.filter(row => row.document.nativeHook).map(row => row.document.id));
    return {
        ...library,
        definitions: library.definitions.filter(row => !hooked.has(row.document.id)),
        references: library.references.filter(row => !hooked.has(row.behavior))
    };
}

/** 「触发」模式的检查器：另加的行为与没做完的地方。社区里的行为经挑选弹窗复制进这件作品。 */
export function WorkshopBehaviors<D extends EquipmentProject>({
    context,
    env,
    host,
    signal,
    effectTemplateEntry = false
}: {
    context: EditorContext<D>;
    env: EquipmentCommandEnv;
    host: TriggerHost<D>;
    signal: AbortSignal;
    effectTemplateEntry?: boolean;
}) {
    const latest = useRef(context);
    latest.current = context;
    const state = context.document,
        lock = host.request(state),
        domain = host.domain(state),
        [busy, setBusy] = useState(false);
    const active = () => !signal.aborted && latest.current.document === state;
    const additions = useMemo(() => additionalBehaviors(state.behaviors), [state.behaviors]);
    const attach = (document: GraphDocument, id?: string) => {
        const referenceId = id ?? state.behaviors?.references.find(row => row.behavior === document.id)?.id ?? crypto.randomUUID();
        const misfit = behaviorHostMisfit(document, {kind: domain});
        if (misfit && misfit.code !== 'no-action') throw Error(behaviorHostMisfitText(behaviorHostMisfitParams(misfit, document, state.name)));
        if (active()) runEquipmentCommand(context, env, 'equipment.attachBehaviorDocument', {document, mount: referenceId});
        return referenceId;
    };
    const remove = (id: string) => {
        runEquipmentCommand(context, env, 'equipment.removeBehaviors', {mounts: [id]});
    };
    const template = () => {
        if (busy || !active() || !lock) return;
        setBusy(true);
        void (async () => {
            const document = await showTemplatePicker({target: {host: {kind: domain}, name: state.name, lock}, signal});
            if (document && active()) attach(document);
        })()
            .catch(error => notify(errorMessage(error), {id: 'workshop-effect-template'}))
            .finally(() => {
                if (!signal.aborted) setBusy(false);
            });
    };
    return (
        <div className="grid min-w-0 gap-2" data-hosted-triggers="" {...editorField('behaviors')}>
            {lock ? (
                <>
                    {effectTemplateEntry && (
                        <Button size="sm" className="justify-self-start" disabled={busy} onClick={template} data-effect-template="">
                            {equipmentText('addEffectTemplate')}
                        </Button>
                    )}
                    <LibraryBehaviorPanel
                        host={{request: lock, mount: {kind: domain}, name: state.name}}
                        library={additions}
                        identity={state}
                        signal={signal}
                        disabled={busy}
                        attach={attach}
                        remove={remove}
                        open={context.openBehavior}
                    />
                    <BehaviorIssueButtons context={context} domain={domain} />
                </>
            ) : (
                <p className="m-0 text-ui-sm text-fg-3">{host.missing}</p>
            )}
        </div>
    );
}

// 行为覆盖层（hostedBehaviorOverlay）认的打开目标：挂载记录 id，或带上出问题那张卡的 `cardcheck:` 目标。
const cardTarget = (reference: string, target?: LogicErrorTarget) => (target ? 'cardcheck:' + JSON.stringify({reference, target}) : reference);

/** 挂着的行为里每一处没做完的地方一行：点它直接打开那份行为并定位到出问题的那张卡。名字跟着武器现在的名字。 */
function BehaviorIssueButtons<D extends EquipmentProject>({context, domain}: {context: EditorContext<D>; domain: EquipmentHostKind | 'enemy'}) {
    const library = context.document.behaviors,
        hostName = context.document.name;
    const rows = useMemo(
        () =>
            (library?.references ?? []).flatMap(reference => {
                const document = behaviorDocument(library, reference.id);
                if (!document) return [];
                return inspectBehavior(document, domain, {complete: true}).issues.map((failure, index) => ({
                    key: reference.id + ':' + index,
                    reference: reference.id,
                    index,
                    document,
                    failure
                }));
            }),
        [library, domain]
    );
    if (!rows.length) return null;
    return (
        <ul className="m-0 grid list-none gap-0.5 p-0" data-behavior-issues={rows.length}>
            {rows.map(row => (
                <li key={row.key}>
                    <Button
                        variant="ghost"
                        className="h-auto min-h-row w-full justify-start whitespace-normal py-1.5 text-left text-danger-ink"
                        data-hosted-behavior-problem={row.reference}
                        {...editorField('behavior:' + row.reference + ':' + row.index)}
                        onClick={() => context.openBehavior(cardTarget(row.reference, logicErrorTarget(row.failure.issue, row.document)))}
                    >
                        <LocateFixed className="shrink-0" />
                        <span>
                            {t('workshop.triggers.unfinished', {
                                name: behaviorDisplayName(row.document, undefined, hostName),
                                detail: logicErrorMessage(row.failure.issue ?? Error(row.failure.detail), row.document)
                            })}
                        </span>
                    </Button>
                </li>
            ))}
        </ul>
    );
}
