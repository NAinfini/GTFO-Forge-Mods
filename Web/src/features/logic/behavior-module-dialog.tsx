import {useEffect, useState, type KeyboardEvent} from 'react';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {logicDialogCap} from './logic-structured-fields.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {PanelBody, PanelSection} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import type {GraphPort} from '../../forge/contracts.ts';
import {behaviorModuleText as moduleText} from './behavior-module-copy.ts';
import type {BehaviorModulePortRow, BehaviorModulePortTexts} from '../../forge/behavior-module.ts';
import {logicText as text} from './logic-copy.ts';
import {nodeTerm} from '../../forge/logic-node-copy.ts';
import {PortMark} from './logic-canvas.tsx';

/** Where a port of the selection sits, as the author reads it: the card's shown name and the port's localized label. */
interface ModulePortSource {
    card: string;
    port: string;
}

/** One port as a row of the port table: where it comes from (type mark, card › port), then its name and its description. */
export function ModulePortRow({
    portKey,
    type,
    path,
    name,
    label,
    where,
    disabled = false,
    onName,
    onLabel,
    onCommit,
    data
}: {
    portKey: string;
    type: string;
    path: string;
    name: string;
    label: string;
    where: string;
    disabled?: boolean;
    onName: (value: string) => void;
    onLabel: (value: string) => void;
    /** 给了就在离开输入框或按 Enter 时写回（检查器里的端口表）；不给时由弹窗的「保存」一起提交。 */
    onCommit?: () => void;
    data?: Record<`data-${string}`, string>;
}) {
    const keys = (event: KeyboardEvent<HTMLInputElement>) => {
        if (onCommit && event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur();
    };
    return (
        <div
            className="grid min-w-0 items-center gap-x-2 gap-y-1 py-1 sm:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1.2fr)]"
            data-module-port={portKey}
            {...data}
        >
            <span className="flex min-w-0 items-center gap-1.5 text-ui-sm text-fg-2" title={nodeTerm('type', type) + ' · ' + path}>
                <span className="inline-flex size-3 shrink-0 [&_.logic-port-mark]:static!">
                    <PortMark port={{type} as GraphPort} connected />
                </span>
                <span className="min-w-0 truncate">{path}</span>
            </span>
            <Input
                data-behavior-module-port-name={portKey}
                aria-label={where + ' · ' + moduleText('portName')}
                placeholder={moduleText('portName')}
                value={name}
                maxLength={80}
                disabled={disabled}
                onChange={event => onName(event.target.value)}
                onBlur={onCommit}
                onKeyDown={keys}
            />
            <Input
                data-behavior-module-port-label={portKey}
                aria-label={where + ' · ' + moduleText('portLabel')}
                placeholder={text('optional')}
                value={label}
                maxLength={280}
                disabled={disabled}
                onChange={event => onLabel(event.target.value)}
                onBlur={onCommit}
                onKeyDown={keys}
            />
        </div>
    );
}

/** Save as module: the module name, then one row per port the selection opens, inputs and outputs apart.
 *  A name starts as the port's own label; names and descriptions are display text only, the interface comes from the selection.
 *  It creates something, so it is the one kind of edit dialog that keeps 「取消 · 保存」. */
export function BehaviorModuleSaveDialog({
    rows,
    name,
    source,
    signal,
    onClose,
    onConfirm
}: {
    rows: readonly BehaviorModulePortRow[];
    name: string;
    source: (row: BehaviorModulePortRow) => ModulePortSource;
    signal?: AbortSignal;
    onClose: () => void;
    onConfirm: (texts: BehaviorModulePortTexts, name: string) => void;
}) {
    const [drafts, setDrafts] = useState(() =>
        rows.map(row => {
            const at = source(row);
            return {...row, ...at, name: row.name || at.port};
        })
    );
    const [moduleName, setModuleName] = useState('');
    useEffect(() => {
        if (!signal) return;
        signal.addEventListener('abort', onClose, {once: true});
        return () => signal.removeEventListener('abort', onClose);
    }, [signal, onClose]);
    const change = (key: string, field: 'name' | 'label', value: string) =>
        setDrafts(current => current.map(row => (row.key === key ? {...row, [field]: value} : row)));
    function submit() {
        onConfirm(Object.fromEntries(drafts.map(row => [row.key, {name: row.name.trim(), label: row.label.trim()}])), moduleName.trim());
        onClose();
    }
    return (
        <DialogShell
            open
            onOpenChange={open => {
                if (!open) onClose();
            }}
            size="lg"
            className={logicDialogCap}
            title={moduleText('saveTitle')}
            primary={{label: moduleText('confirm'), onClick: submit, data: {'data-behavior-module-ports-confirm': ''}}}
        >
            <div
                data-behavior-module-ports=""
                onKeyDown={event => {
                    if (event.key === 'Enter' && !event.nativeEvent.isComposing && event.target instanceof HTMLInputElement) {
                        event.preventDefault();
                        submit();
                    }
                }}
            >
                <PanelBody>
                    <PanelSection>
                        <PropertyRow label={moduleText('nameLabel')}>
                            <Input
                                inline
                                data-behavior-module-name
                                value={moduleName}
                                placeholder={name}
                                onChange={event => setModuleName(event.target.value)}
                            />
                        </PropertyRow>
                    </PanelSection>
                    {(['inputs', 'outputs'] as const).map(side => {
                        const shown = drafts.filter(row => row.side === side);
                        return (
                            shown.length > 0 && (
                                <PanelSection key={side} title={text(side)} count={shown.length} help={moduleText('portsHint')} data-module-dialog-side={side}>
                                    {shown.map(row => {
                                        const path = row.card + ' › ' + row.port;
                                        return (
                                            <ModulePortRow
                                                key={row.key}
                                                portKey={row.key}
                                                type={row.type}
                                                path={path}
                                                name={row.name}
                                                label={row.label}
                                                where={text(side) + ' · ' + path}
                                                data={{'data-module-dialog-port': row.key}}
                                                onName={value => change(row.key, 'name', value)}
                                                onLabel={value => change(row.key, 'label', value)}
                                            />
                                        );
                                    })}
                                </PanelSection>
                            )
                        );
                    })}
                </PanelBody>
            </div>
        </DialogShell>
    );
}
