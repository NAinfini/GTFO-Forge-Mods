import {useEffect, useRef, useState} from 'react';
import {useQuery} from '@tanstack/react-query';
import {getLanguage, t} from '../../../shared/i18n/i18n.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {InlineNotice} from '../../../shared/ui/inline-notice.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {selectGuideTerminalSession, type GuideTerminalFile, type GuideTerminalSession} from '../../../forge/level-guide/guide-terminal.ts';
import {runTerminal, terminalCompletions, type TerminalContext, type TerminalResult} from './terminal-engine.ts';
import {terminalQuery, terminalSessionsQuery} from './terminal-data.ts';
import './terminal.css';

function zoneLabel(zone: string | null, zoneNumber: number | null) {
    if (!zone) return '';
    const [, dimension, layer] = zone.split('/');
    if (zoneNumber === null && dimension !== '22') return '';
    const name = dimension === '22' ? t('guideTerminal.arena') : `ZONE_${zoneNumber}`;
    const task = t('guideTerminal.layer.' + (['main', 'secondary', 'third'][Number(layer)] ?? 'main'));
    return `${name} · ${task}${dimension !== '0' && dimension !== '22' ? ' · ' + t('guideTerminal.dimension', {number: dimension}) : ''}`;
}

function Screen({
    file,
    level,
    session,
    zoneAddress,
    generationId
}: {
    file: GuideTerminalFile;
    level: string;
    session: GuideTerminalSession | null;
    zoneAddress?: string;
    generationId?: string;
}) {
    const language = getLanguage() === 'zh' ? 'zh' : 'en';
    const terminals = session?.terminals ?? [];
    const candidates = zoneAddress === undefined ? terminals : terminals.filter(terminal => terminal.zone === zoneAddress);
    const start =
        candidates.find(terminal => terminal.passwordProtected === false && terminal.logs.some(log => log.visible === true && !!log.body?.[language])) ??
        candidates.find(terminal => terminal.passwordProtected === false) ??
        candidates[0];
    const [terminalKey, setTerminalKey] = useState(start?.key ?? '');
    const [entries, setEntries] = useState<{input: string; result: TerminalResult}[]>([]);
    const [input, setInput] = useState(''),
        [history, setHistory] = useState<string[]>([]),
        [cursor, setCursor] = useState<number | null>(null);
    const draft = useRef(''),
        field = useRef<HTMLInputElement>(null),
        screen = useRef<HTMLDivElement>(null);
    const context: TerminalContext = {level, session, terminalKey, generationId, language};
    const completions = terminalCompletions(input, context);
    const completion = useRef<{values: string[]; index: number} | null>(null);
    const fill = (value: string) => {
        setInput(value);
        setCursor(null);
        completion.current = null;
        field.current?.focus();
    };
    useEffect(() => {
        screen.current?.scrollTo({top: screen.current.scrollHeight});
    }, [entries]);
    const terminal = terminals.find(terminal => terminal.key === terminalKey);
    const localLogs = terminal?.logs.filter(log => log.visible === true) ?? [];
    const exampleItem = terminal?.facts.items.find(item => item.showInFloorInventory === true);
    const run = (value: string) => {
        if (!value.trim()) return;
        setEntries(entries => [...entries, {input: value, result: runTerminal(value, file, context)}]);
        setHistory(history => [...history, value]);
        setInput('');
        setCursor(null);
        draft.current = '';
        completion.current = null;
    };
    const keyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing) return;
        if (event.key !== 'Tab') completion.current = null;
        if (event.key === 'ArrowUp' && history.length) {
            event.preventDefault();
            if (cursor === null) draft.current = input;
            const next = cursor === null ? history.length - 1 : Math.max(0, cursor - 1);
            setCursor(next);
            setInput(history[next]!);
        } else if (event.key === 'ArrowDown' && cursor !== null) {
            event.preventDefault();
            const next = cursor + 1;
            if (next >= history.length) {
                setCursor(null);
                setInput(draft.current);
            } else {
                setCursor(next);
                setInput(history[next]!);
            }
        } else if (event.key === 'Tab' && input && (completion.current || completions.length)) {
            const values = completion.current?.values ?? completions;
            if (values.length === 1 && input === values[0]) {
                completion.current = null;
                return;
            }
            event.preventDefault();
            const next = completion.current
                ? (completion.current.index + (event.shiftKey ? -1 : 1) + values.length) % values.length
                : event.shiftKey
                  ? values.length - 1
                  : 0;
            completion.current = {values, index: next};
            setInput(values[next]!);
            setCursor(null);
        } else if (event.key === 'Escape') field.current?.blur();
    };
    return (
        <>
            <p className="m-0 text-ui leading-[1.65] text-fg-2">{t('guideTerminal.intro', {level})}</p>
            {session ? (
                <p className="m-0 text-ui-sm text-fg-3">
                    {t('guideTerminal.snapshot', {build: session.gameRevision, date: new Date(session.capturedAtUtc).toISOString()})}
                </p>
            ) : (
                <InlineNotice tone="info" title={t('guideTerminal.sessionMissing')} />
            )}
            {!!terminals.length && (
                <SelectField
                    className="max-w-full"
                    label={t('guideTerminal.terminal')}
                    value={terminalKey}
                    items={terminals.map(terminal => ({
                        value: terminal.key,
                        label: [terminal.key, zoneLabel(terminal.zone, terminal.zoneNumber)].filter(Boolean).join(' · ')
                    }))}
                    onValueChange={value => {
                        setTerminalKey(value);
                        setEntries([]);
                        setInput('');
                        setHistory([]);
                        setCursor(null);
                        draft.current = '';
                        completion.current = null;
                    }}
                />
            )}
            {session && !terminals.length && <InlineNotice tone="info" title={t('guideTerminal.noTerminal')} />}
            {session && terminals.length > 0 && zoneAddress !== undefined && !candidates.length && (
                <InlineNotice tone="info" title={t('guideTerminal.zoneTerminalMissing')} />
            )}
            {terminal?.passwordProtected !== false && terminal && (
                <InlineNotice tone="info" title={t(terminal.passwordProtected ? 'guideTerminal.terminalLocked' : 'guideTerminal.terminalAccessUnknown')} />
            )}
            <div className="guide-terminal-screen">
                <div
                    ref={screen}
                    role="log"
                    aria-live="polite"
                    aria-relevant="additions"
                    aria-label={t('guideTerminal.screen')}
                    tabIndex={0}
                    className="guide-terminal-output"
                >
                    {terminal?.passwordProtected === false && <p>{file.text.WelcomeTo_X[language].replace('{0}', terminal.key)}</p>}
                    {file.text.HelpCommandsAndESCIntro[language].split('\n').map((line, index) => (
                        <p key={'intro' + index}>{line}</p>
                    ))}
                    {entries.map((entry, index) => (
                        <div key={index} className="guide-terminal-entry">
                            <p className="guide-terminal-echo">&gt; {entry.input}</p>
                            <div data-terminal-native-output>
                                {entry.result.output.map((line, row) => (
                                    <p key={row}>{line || '\u00a0'}</p>
                                ))}
                            </div>
                            {entry.result.notice && (
                                <aside className="guide-terminal-note" aria-label={t('guideTerminal.guideNote')}>
                                    <p className="font-semibold">{t('guideTerminal.guideNote')}</p>
                                    <p>{t('guideTerminal.' + entry.result.notice)}</p>
                                    {!!entry.result.facts?.length && (
                                        <>
                                            <p>{t(entry.result.factsKind === 'logs' ? 'guideTerminal.logFacts' : 'guideTerminal.itemFacts')}</p>
                                            <ul>
                                                {entry.result.facts.map((fact, index) => {
                                                    const location = entry.result.factsKind === 'items' ? zoneLabel(fact.zoneId, fact.zoneNumber) : '';
                                                    return (
                                                        <li key={index}>
                                                            {fact.name}
                                                            {location ? ' — ' + location : ''}
                                                        </li>
                                                    );
                                                })}
                                            </ul>
                                        </>
                                    )}
                                </aside>
                            )}
                        </div>
                    ))}
                </div>
                <form
                    onSubmit={event => {
                        event.preventDefault();
                        run(input);
                    }}
                    className="guide-terminal-prompt"
                >
                    <span aria-hidden="true">&gt;</span>
                    <input
                        ref={field}
                        aria-label={t('guideTerminal.input')}
                        placeholder={t('guideTerminal.placeholder')}
                        value={input}
                        onChange={event => {
                            setInput(event.target.value);
                            setCursor(null);
                            completion.current = null;
                        }}
                        onKeyDown={keyDown}
                        autoCapitalize="none"
                        autoCorrect="off"
                        autoComplete="off"
                        spellCheck={false}
                        enterKeyHint="send"
                    />
                    <Button type="submit" size="sm" variant="secondary" disabled={!input.trim()}>
                        {t('guideTerminal.run')}
                    </Button>
                </form>
            </div>
            {input && completions.length > 0 && (
                <div className="guide-terminal-hints" role="group" aria-label={t('guideTerminal.completion')}>
                    {completions.slice(0, 8).map(value => (
                        <button key={value} type="button" onClick={() => fill(value)}>
                            {value}
                        </button>
                    ))}
                    {completions.length > 8 && (
                        <p className="m-0 w-full text-ui-sm text-fg-3">{t('guideTerminal.completionMore', {count: completions.length - 8})}</p>
                    )}
                </div>
            )}
            {!!history.length && (
                <div className="guide-terminal-history">
                    <span>{t('guideTerminal.previousCommands')}</span>
                    <SelectField
                        className="w-full min-w-0"
                        label={t('guideTerminal.selectHistory')}
                        value=""
                        items={[
                            {value: '', label: t('guideTerminal.selectHistory'), disabled: true},
                            ...history.map((value, index) => ({value: String(index), label: value}))
                        ]}
                        onValueChange={value => {
                            const previous = history[Number(value)];
                            if (previous !== undefined) fill(previous);
                        }}
                    />
                </div>
            )}
            <div className="guide-terminal-hints" role="group" aria-label={t('guideTerminal.hints')}>
                {[
                    'HELP',
                    'COMMANDS',
                    'LIST -A',
                    ...(exampleItem
                        ? [
                              'LIST ' + exampleItem.key,
                              ...(exampleItem.zoneNumber === null ? [] : ['LIST ' + exampleItem.key + ' E_' + exampleItem.zoneNumber]),
                              'QUERY ' + exampleItem.key,
                              'PING ' + exampleItem.key
                          ]
                        : []),
                    'LOGS',
                    ...localLogs.map(log => 'READ ' + log.name)
                ].map(command => (
                    <button key={command} type="button" onClick={() => fill(command)}>
                        {command}
                    </button>
                ))}
            </div>
            <p className="m-0 text-ui-sm text-fg-3">{t('guideTerminal.history')}</p>
        </>
    );
}

export function GuideTerminal({level, zoneAddress, generationId}: {level: string; zoneAddress?: string; generationId?: string}) {
    const file = useQuery(terminalQuery),
        sessions = useQuery(terminalSessionsQuery(level));
    const mismatch = !!file.data && !!sessions.data && file.data.gameRevision !== sessions.data.gameRevision;
    const failed = file.isError || sessions.isError || mismatch;
    const session = sessions.data ? selectGuideTerminalSession(sessions.data, level, generationId) : null;
    return (
        <section className="guide-terminal" data-guide-terminal={level} aria-label={t('guideTerminal.title')}>
            <h3 className="m-0 text-heading text-fg-1">{t('guideTerminal.title')}</h3>
            {failed ? (
                <InlineNotice
                    tone="danger"
                    title={t(mismatch ? 'guideTerminal.versionMismatch' : 'guideTerminal.loadFailed')}
                    action={
                        <Button
                            size="sm"
                            onClick={() => {
                                void file.refetch();
                                void sessions.refetch();
                            }}
                        >
                            {t('guideTerminal.retry')}
                        </Button>
                    }
                />
            ) : file.data && sessions.isSuccess ? (
                <Screen
                    key={level + '/' + zoneAddress + '/' + generationId + '/' + session?.generationId + '/' + session?.sources.landingSha256}
                    file={file.data}
                    level={level}
                    session={session}
                    zoneAddress={zoneAddress}
                    generationId={generationId}
                />
            ) : (
                <LoadingCard label={t('guideTerminal.loading')} />
            )}
        </section>
    );
}
