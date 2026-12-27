/**
 * 自己带行为库的宿主（敌人变体等）的「触发」面板：挂载记录就是宿主文档自己的 `behaviors`。
 *
 * 行是宿主行为库里挂着的每份行为，点开在宿主页的行为覆盖层里直接改宿主里那一份（`open`，FORGE-FRAMEWORK §4.5 W3）；
 * 「+」三项：新建（锁定到宿主）、从官方模板新建、挂上已有的行为。新建和模板挂上后直接打开覆盖层。写进宿主文档由各
 * 编辑器交进来的 `attach` / `remove` 走它们自己的撤销路径；能不能挂只问 `behaviorHostMisfit`。
 */
import {useEffect, useRef} from 'react';
import {behaviorDocument, type BehaviorLibrary} from '../../forge/behavior-library.ts';
import {behaviorHostMisfit, behaviorHostMisfitParams, behaviorHostMisfitText, type BehaviorMountHost, type GraphDocument} from '../../forge/graph-document.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {notify} from '../../shared/ui/toast.tsx';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {hostedDocument} from '../logic/logic-host.ts';
import type {LogicHostRequest} from '../../forge/graph-host-lock.ts';
import {BehaviorAddButton, BehaviorRowList, type BehaviorPanelRow} from './behavior-panel.tsx';
import {showBehaviorPicker, showTemplatePicker} from './behavior-pickers.tsx';
import {documentSentence} from '../../forge/behavior-summary.ts';
import {errorMessage} from '../../forge/json.ts';

interface LibraryBehaviorHost {
    request: LogicHostRequest;
    mount: BehaviorMountHost;
    name: string;
}
interface LibraryBehaviorPanelProps {
    host: LibraryBehaviorHost;
    library: BehaviorLibrary | null | undefined;
    disabled?: boolean;
    signal: AbortSignal;
    /** 写进宿主行为库，返回挂载记录的 id（覆盖层按它打开）。 */
    attach: (document: GraphDocument, referenceId?: string) => string | Promise<string>;
    /** The current host snapshot; any competing edit invalidates an open asynchronous picker. */
    identity?: unknown;
    remove: (referenceId: string) => void | Promise<void>;
    /** 在宿主页的行为覆盖层里打开这条挂载记录（编辑器定义的 `openBehavior`）。 */
    open: (referenceId: string) => void;
}

const report = (error: unknown) => notify(errorMessage(error), {id: 'behavior-panel-error'});

export function LibraryBehaviorPanel({host, library, disabled, signal, attach, identity = library, remove, open}: LibraryBehaviorPanelProps) {
    const name = host.name;
    const latest = useRef({library, host, identity, disabled});
    latest.current = {library, host, identity, disabled};
    const pickers = useRef(new Set<AbortController>());
    useEffect(() => {
        const cancel = () => {
            for (const controller of pickers.current) controller.abort();
            pickers.current.clear();
        };
        signal.addEventListener('abort', cancel, {once: true});
        if (signal.aborted) cancel();
        return () => {
            signal.removeEventListener('abort', cancel);
            cancel();
        };
    }, [identity, library, host.request.kind, host.request.ref, disabled, signal]);
    const current = () =>
        !signal.aborted &&
        !latest.current.disabled &&
        latest.current.identity === identity &&
        latest.current.library === library &&
        latest.current.host.request.kind === host.request.kind &&
        latest.current.host.request.ref === host.request.ref;
    async function withPicker<T>(operation: (signal: AbortSignal) => Promise<T>): Promise<T | null> {
        if (!current()) return null;
        const controller = new AbortController();
        pickers.current.add(controller);
        try {
            const value = await operation(controller.signal);
            return current() && !controller.signal.aborted ? value : null;
        } finally {
            pickers.current.delete(controller);
            controller.abort();
        }
    }
    const run = (operation: () => unknown) => {
        void (async () => operation())().catch(report);
    };
    const problem = (document: GraphDocument) => {
        const misfit = behaviorHostMisfit(document, host.mount);
        return misfit ? behaviorHostMisfitText(behaviorHostMisfitParams(misfit, document, name)) : undefined;
    };
    const rows: BehaviorPanelRow[] = (library?.references ?? []).map(reference => {
        const document = behaviorDocument(library ?? undefined, reference.id);
        return {
            key: reference.id,
            name: document ? behaviorDisplayName(document, undefined, name) : reference.behavior,
            summary: document ? documentSentence(document) : '',
            problem: document ? problem(document) : undefined,
            open: document ? () => open(reference.id) : undefined,
            remove: () => run(() => remove(reference.id))
        };
    });
    const target = {host: host.mount, name, lock: host.request};
    const actions = {
        create: () => run(async () => open(await attach(hostedDocument(host.request, crypto.randomUUID())))),
        template: () =>
            run(async () => {
                const document = await withPicker(signal => showTemplatePicker({target, signal}));
                if (document && current()) open(await attach(document));
            }),
        pick: () =>
            run(async () => {
                const attached = new Set(library?.definitions.map(row => row.document.id) ?? []);
                const picked = await withPicker(signal => showBehaviorPicker({target, signal, attached}));
                if (!current()) return;
                if (!picked || picked.kind !== 'document') return;
                await attach(picked.document);
            })
    };
    return (
        <section className="grid gap-2" data-behavior-panel={host.request.kind}>
            <div className="flex items-center gap-1.5">
                <h3 className="m-0 flex-1 text-label text-fg-2">{t('common.trigger')}</h3>
                <BehaviorAddButton host={name} disabled={disabled} actions={actions} />
            </div>
            <BehaviorRowList rows={rows} disabled={disabled} />
        </section>
    );
}
