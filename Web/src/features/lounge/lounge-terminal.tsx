import {useEffect, useRef, useState, type KeyboardEvent} from 'react';
import {
    loungeParticipantId,
    loungeRoomRules,
    isLoungeGuestAuthor,
    type LoungePingMarker,
    type LoungePost,
    type LoungePresenceMember,
    type LoungeResourceContainer,
    type LoungeTerminalOutput,
    type LoungeZone
} from '../../forge/api-contract.ts';
import {cn} from '../../shared/lib/utils.ts';
import {loungeFailure} from './lounge-api.ts';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import {copyRoomCode, lt, usePresenceView, zoneName} from './use-lounge.ts';

/** A command a row can run for the reader; `label` is what the history echoes instead of an id. */
export interface TerminalAction {
    command: string;
    label: string;
    hint?: string;
}
export interface TerminalRow {
    key: string;
    tone: 'plain' | 'ok' | 'warn';
    title: string;
    tag?: string;
    details: string[];
    run?: TerminalAction;
    query?: TerminalAction;
    ping?: TerminalAction;
    copy?: string;
}
/** `more` is the command that loads the next page of a listing, or null at its end. */
export interface TerminalView {
    rows: TerminalRow[];
    more: string | null;
}
interface TerminalContext {
    now: number;
    describeTarget?: (participantId: string) => string | null;
}

/** Minutes and seconds left until a server deadline. */
export const mmss = (ms: number) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};
const memberName = (member: LoungePresenceMember) => (member.kind === 'guest' ? lt('online.guest', {number: member.guestNumber}) : member.name);
const resourceName = (container: LoungeResourceContainer, number?: number) =>
    number ? lt('terminal.resourceN', {zone: zoneName(container.roomId), number}) : lt('terminal.resource', {zone: zoneName(container.roomId)});
/** Help lines that carry a placeholder are syntax, not something to press. */
const runnable = (command: string) => !/[<>]/.test(command);

function actions(target: string, name: string, withQuery: boolean, hint?: string) {
    return {
        ...(withQuery ? {query: {command: 'QUERY ' + target, label: 'QUERY ' + name, hint}} : {}),
        ping: {command: 'PING ' + target, label: 'PING ' + name, hint}
    };
}
function userRow(member: LoungePresenceMember, withQuery: boolean): TerminalRow {
    const id = loungeParticipantId(member),
        name = memberName(member);
    const details = [lt('actor.where', {zone: zoneName(member.zone)})];
    if (member.guideLevel) details.push(lt('actor.reading', {level: member.guideLevel}));
    return {key: 'user:' + id, tone: 'plain', title: name, details, ...actions(id, name, withQuery, zoneName(member.zone))};
}
function gameRow(post: LoungePost, ctx: TerminalContext, withQuery: boolean): TerminalRow {
    const author = isLoungeGuestAuthor(post.author) ? lt('online.guest', {number: post.author.guestNumber}) : post.author.name;
    const details = [
        lt('board.by', {name: author}),
        lt('board.count', {current: post.current, capacity: post.capacity}),
        lt('board.left', {time: mmss(post.expires - ctx.now)}),
        lt('terminal.roomCode', {code: post.roomCode})
    ];
    if (post.gameMode === 'modded') details.push(lt('terminal.mods', {mods: post.mods.map(mod => `${mod.name} ${mod.version}`).join(', ')}));
    if (post.status !== 'open') details.push(lt('board.status.' + post.status));
    // A post has no place in the lounge, so it can be queried but not marked.
    const target = 'post:' + post.id;
    return {
        key: target,
        tone: 'plain',
        title: post.level,
        tag: lt('board.kind.' + post.gameMode),
        details,
        copy: post.roomCode,
        ...(withQuery
            ? {
                  query: {
                      command: 'QUERY ' + target,
                      label: 'QUERY ' + post.level,
                      hint: author + ' · ' + lt('board.count', {current: post.current, capacity: post.capacity})
                  }
              }
            : {})
    };
}
function resourceRow(container: LoungeResourceContainer, ctx: TerminalContext, withQuery: boolean, number?: number): TerminalRow {
    const name = resourceName(container, number),
        details = [lt('actor.where', {zone: zoneName(container.roomId)}), lt('terminal.stock', {food: container.stock.food, drink: container.stock.drink})];
    if (container.refillAt !== null) details.push(lt('terminal.refill', {time: mmss(container.refillAt - ctx.now)}));
    if (container.relockAt !== null) details.push(lt('box.relock', {time: mmss(container.relockAt - ctx.now)}));
    const target = 'container:' + container.id;
    return {
        key: target,
        tone: container.locked ? 'warn' : 'ok',
        title: name,
        tag: lt(container.locked ? 'terminal.locked' : 'terminal.unlocked'),
        details,
        ...actions(target, name, withQuery)
    };
}
function targetName(targetId: string, roomId: LoungeZone, ctx: TerminalContext) {
    const named = ctx.describeTarget?.(targetId);
    if (named) return named;
    const guest = /^guest:(\d+)$/.exec(targetId);
    if (guest) return lt('online.guest', {number: Number(guest[1])});
    if (targetId.startsWith('container:')) return lt('terminal.resource', {zone: zoneName(roomId)});
    if (targetId.startsWith('post:')) return lt('terminal.postTarget');
    return lt('terminal.someone');
}
function pingRow(marker: LoungePingMarker, ctx: TerminalContext): TerminalRow {
    return {
        key: 'ping:' + marker.id,
        tone: 'ok',
        title: lt('terminal.pinged', {target: targetName(marker.targetId, marker.roomId, ctx)}),
        details: [lt('actor.where', {zone: zoneName(marker.roomId)})]
    };
}
const note = (key: string): TerminalRow => ({key: 'note:' + key, tone: 'plain', title: lt(key), details: []});

/** Turns one server answer into the rows the terminal prints. Pure: no JSX, no clock, so it can be tested alone. */
function terminalView(output: LoungeTerminalOutput, ctx: TerminalContext): TerminalView {
    switch (output.kind) {
        case 'help':
            return {
                rows: [
                    ...output.commands.map((command, index) => ({
                        key: 'help:' + index,
                        tone: 'plain' as const,
                        title: command.startsWith('QUERY ')
                            ? lt('terminal.syntax.query')
                            : command.startsWith('PING ')
                              ? lt('terminal.syntax.ping')
                              : command.startsWith('LIST GAMES BEFORE ')
                                ? lt('terminal.syntax.gamesBefore')
                                : command.startsWith('When names match, ')
                                  ? lt('terminal.syntax.scoped')
                                  : command,
                        details: [],
                        ...(runnable(command) ? {run: {command, label: command}} : {})
                    })),
                    note('terminal.keys')
                ],
                more: null
            };
        case 'users':
            return {rows: output.users.length ? output.users.map(member => userRow(member, true)) : [note('terminal.noUsers')], more: null};
        case 'games':
            return {
                rows: output.games.length ? output.games.map(post => gameRow(post, ctx, true)) : [note('terminal.noGames')],
                more: output.next ? 'LIST GAMES BEFORE ' + output.next : null
            };
        case 'resources': {
            const perZone = new Map<LoungeZone, number>(),
                seen = new Map<LoungeZone, number>();
            for (const container of output.resources) perZone.set(container.roomId, (perZone.get(container.roomId) ?? 0) + 1);
            return {
                rows: output.resources.length
                    ? output.resources.map(container => {
                          const number = (seen.get(container.roomId) ?? 0) + 1;
                          seen.set(container.roomId, number);
                          return resourceRow(container, ctx, true, (perZone.get(container.roomId) ?? 0) > 1 ? number : undefined);
                      })
                    : [note('terminal.noResources')],
                more: null
            };
        }
        case 'user':
            return {rows: [userRow(output.user, false)], more: null};
        case 'game':
            return {rows: [gameRow(output.game, ctx, false)], more: null};
        case 'resource':
            return {rows: [resourceRow(output.resource, ctx, false)], more: null};
        case 'ping':
            return {rows: [pingRow(output.marker, ctx)], more: null};
    }
}

interface Entry {
    id: number;
    echo: string;
    state: 'pending' | 'done' | 'error';
    view?: TerminalView;
    error?: string;
}
const MAX_ENTRIES = 60;
const quick = [
    ['help', 'HELP'],
    ['users', 'LIST USERS'],
    ['games', 'LIST GAMES'],
    ['resources', 'LIST RESOURCES']
] as const;
const accent = 'text-stage-ink-2';
const keyClass =
    'inline-flex min-h-6 items-center rounded-key border border-stage-ink-2/40 bg-transparent px-2 font-mono text-ui-sm text-stage-ink-2 outline-none hover:bg-stage-ink-2/15 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-accent disabled:pointer-events-none disabled:opacity-40 pointer-coarse:min-h-11';

/**
 * The terminal at the Terminal Room desk: a dark monospace console that answers HELP, LIST USERS / GAMES /
 * RESOURCES, QUERY and PING. Every listed row carries its own query and mark buttons, so nobody has to type an
 * id. `run` sends one command through the page's presence lease and rejects with a coded error; the history
 * lives here, so it survives closing and reopening.
 */
export function TerminalDialog({
    open,
    onClose,
    run,
    describeTarget
}: {
    open: boolean;
    onClose: () => void;
    run: (command: string) => Promise<LoungeTerminalOutput>;
    describeTarget?: (participantId: string) => string | null;
}) {
    const presence = usePresenceView();
    const [entries, setEntries] = useState<Entry[]>([]);
    const [text, setText] = useState('');
    const [busy, setBusy] = useState(false);
    const working = useRef(false),
        seq = useRef(0),
        history = useRef<TerminalAction[]>([]),
        cursor = useRef(0),
        draft = useRef('');
    const [chosen, setChosen] = useState<TerminalAction | null>(null);
    const cycle = useRef<{prefix: string; index: number; label: string} | null>(null);
    const inputRef = useRef<HTMLInputElement | null>(null),
        logRef = useRef<HTMLDivElement | null>(null);
    const toEnd = () => {
        const log = logRef.current;
        if (log) log.scrollTop = log.scrollHeight;
    };
    useEffect(toEnd, [entries]);
    useEffect(() => {
        if (!open) return;
        const id = window.setTimeout(() => {
            inputRef.current?.focus();
            toEnd();
        }, 50);
        return () => window.clearTimeout(id);
    }, [open]);

    const options: TerminalAction[] = quick.map(([, command]) => ({command, label: command}));
    options.push({command: 'PING ', label: 'PING '}, {command: 'QUERY ', label: 'QUERY '});
    const ctx: TerminalContext = {now: Date.now(), describeTarget};
    for (const member of presence.snapshot?.members ?? []) {
        const row = userRow(member, true);
        options.push(row.query!, row.ping!);
    }
    const boxes = Object.values(presence.rooms ?? {}).flatMap(room => room.containers),
        counts = new Map<LoungeZone, number>(),
        seen = new Map<LoungeZone, number>();
    for (const box of boxes) counts.set(box.roomId, (counts.get(box.roomId) ?? 0) + 1);
    for (const box of boxes) {
        const number = (seen.get(box.roomId) ?? 0) + 1;
        seen.set(box.roomId, number);
        const row = resourceRow(box, ctx, true, (counts.get(box.roomId) ?? 0) > 1 ? number : undefined);
        options.push(row.query!, row.ping!);
    }
    for (const entry of entries) for (const row of entry.view?.rows ?? []) if (row.key.startsWith('post:') && row.query) options.push(row.query);
    const completions = [...new Map(options.map(option => [option.command, option])).values()];
    const candidates = (prefix: string) => completions.filter(option => option.label.toLocaleUpperCase().startsWith(prefix.toLocaleUpperCase()));
    const edit = (value: string) => {
        setText(value);
        setChosen(null);
        cycle.current = null;
    };
    const choose = (option: TerminalAction) => {
        setText(option.label);
        setChosen(option);
        inputRef.current?.focus();
    };
    const exec = async (command: string, label?: string) => {
        const sent = command.trim();
        if (!sent || working.current) return;
        working.current = true;
        setBusy(true);
        // Recall the exact command with its readable label, including an explicitly selected target.
        const recalled = label ?? sent;
        if (history.current[history.current.length - 1]?.command !== sent)
            history.current = [...history.current, {command: sent, label: recalled}].slice(-MAX_ENTRIES);
        cursor.current = history.current.length;
        draft.current = '';
        const id = ++seq.current,
            patch = (next: Partial<Entry>) => setEntries(list => list.map(entry => (entry.id === id ? {...entry, ...next} : entry)));
        setEntries(list => [...list, {id, echo: label ?? sent, state: 'pending' as const}].slice(-MAX_ENTRIES));
        try {
            const output = await run(sent);
            patch({state: 'done', view: terminalView(output, {now: Date.now(), describeTarget})});
        } catch (error) {
            patch({state: 'error', error: loungeFailure(error)});
        } finally {
            working.current = false;
            setBusy(false);
        }
    };
    const submit = () => {
        // A command typed while the previous one is still answering stays in the line until it can run.
        if (working.current) return;
        const sent = text.trim(),
            matches = completions.filter(option => option.label === sent);
        const option = chosen?.label === text ? chosen : matches.length === 1 ? matches[0] : null;
        edit('');
        void exec(option?.command ?? sent, option?.label);
    };
    const keys = (event: KeyboardEvent<HTMLInputElement>) => {
        const list = history.current;
        if (event.key === 'Tab' && text.trim()) {
            const prior = cycle.current,
                prefix = prior?.label === text ? prior.prefix : text,
                matches = candidates(prefix);
            if (!matches.length) return;
            event.preventDefault();
            const index =
                ((prior?.label === text ? prior.index + (event.shiftKey ? -1 : 1) : event.shiftKey ? matches.length - 1 : 0) + matches.length) % matches.length;
            const option = matches[index];
            cycle.current = {prefix, index, label: option.label};
            choose(option);
        } else if (event.key === 'ArrowUp' && list.length) {
            event.preventDefault();
            if (cursor.current >= list.length) draft.current = text;
            cursor.current = Math.max(0, cursor.current - 1);
            cycle.current = null;
            choose(list[cursor.current]);
        } else if (event.key === 'ArrowDown' && cursor.current < list.length) {
            event.preventDefault();
            cursor.current += 1;
            if (cursor.current >= list.length) edit(draft.current);
            else {
                cycle.current = null;
                choose(list[cursor.current]);
            }
        }
    };

    return (
        <DialogShell
            open={open}
            onOpenChange={next => {
                if (!next) onClose();
            }}
            title={lt('terminal.title')}
            size="lg"
            bodyClassName="flex flex-col overflow-hidden"
        >
            <div
                className={cn(
                    'flex min-h-48 flex-1 flex-col overflow-hidden rounded-control border border-stage-ink-2/25 bg-stage-3d font-mono text-ui-sm shadow-e3',
                    accent
                )}
            >
                <div
                    ref={logRef}
                    role="log"
                    aria-live="polite"
                    aria-label={lt('terminal.log')}
                    tabIndex={0}
                    className="grid min-h-0 flex-1 content-start gap-3 overflow-y-auto overscroll-contain p-3 outline-none"
                >
                    {entries.map(entry => (
                        <section key={entry.id} className="grid gap-1.5">
                            <p className="m-0 break-all font-semibold">
                                <span aria-hidden="true">{'> '}</span>
                                {entry.echo}
                            </p>
                            {entry.state === 'pending' && <p className="m-0 text-stage-ink-2/70">{lt('terminal.working')}</p>}
                            {entry.state === 'error' && (
                                <p className="m-0 text-danger" role="alert">
                                    {entry.error}
                                </p>
                            )}
                            {entry.view && (
                                <ul className="m-0 grid list-none gap-2 p-0">
                                    {entry.view.rows.map(row => (
                                        <li key={row.key} className="grid gap-0.5 border-l border-stage-ink-2/30 pl-2">
                                            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                                <span className="font-semibold break-all">{row.title}</span>
                                                {row.tag && (
                                                    <span
                                                        className={cn(
                                                            'rounded-key border border-current px-1 text-label',
                                                            row.tone === 'ok' && 'text-ok',
                                                            row.tone === 'warn' && 'text-warn'
                                                        )}
                                                    >
                                                        {row.tag}
                                                    </span>
                                                )}
                                                <span className="ml-auto flex flex-wrap gap-1">
                                                    {row.run && (
                                                        <button
                                                            type="button"
                                                            className={keyClass}
                                                            disabled={busy}
                                                            onClick={() => void exec(row.run!.command, row.run!.label)}
                                                        >
                                                            {lt('terminal.run')}
                                                        </button>
                                                    )}
                                                    {row.query && (
                                                        <button
                                                            type="button"
                                                            className={keyClass}
                                                            disabled={busy}
                                                            aria-label={lt('terminal.queryFor', {name: row.title})}
                                                            onClick={() => void exec(row.query!.command, row.query!.label)}
                                                        >
                                                            {lt('terminal.query')}
                                                        </button>
                                                    )}
                                                    {row.ping && (
                                                        <button
                                                            type="button"
                                                            className={keyClass}
                                                            disabled={busy}
                                                            aria-label={lt('terminal.pingFor', {name: row.title})}
                                                            onClick={() => void exec(row.ping!.command, row.ping!.label)}
                                                        >
                                                            {lt('terminal.ping')}
                                                        </button>
                                                    )}
                                                    {row.copy && (
                                                        <button type="button" className={keyClass} onClick={() => void copyRoomCode(row.copy!)}>
                                                            {lt('board.copy')}
                                                        </button>
                                                    )}
                                                </span>
                                            </div>
                                            {row.details.map((detail, index) => (
                                                <p key={index} className="m-0 break-words text-stage-ink-2/70">
                                                    {detail}
                                                </p>
                                            ))}
                                        </li>
                                    ))}
                                </ul>
                            )}
                            {entry.view?.more && (
                                <button
                                    type="button"
                                    className={cn(keyClass, 'justify-self-start')}
                                    disabled={busy}
                                    onClick={() => void exec(entry.view!.more!, 'LIST GAMES')}
                                >
                                    {lt('terminal.more')}
                                </button>
                            )}
                        </section>
                    ))}
                </div>
                {text.trim() && (
                    <div
                        className="flex max-h-24 shrink-0 flex-wrap gap-1 overflow-y-auto border-t border-stage-ink-2/25 px-3 py-2"
                        role="group"
                        aria-label={lt('terminal.completion')}
                    >
                        {candidates(text)
                            .slice(0, 8)
                            .map(option => (
                                <button
                                    key={option.command}
                                    type="button"
                                    className={cn(keyClass, 'flex-wrap gap-x-2 text-left aria-pressed:bg-stage-ink-2/15')}
                                    disabled={busy}
                                    aria-pressed={chosen?.command === option.command}
                                    onClick={() => {
                                        cycle.current = null;
                                        choose(option);
                                    }}
                                >
                                    <span>{option.label}</span>
                                    {option.hint && <span className="text-stage-ink-2/70">{option.hint}</span>}
                                </button>
                            ))}
                    </div>
                )}
                <form
                    className="flex shrink-0 items-center gap-2 border-t border-stage-ink-2/25 px-3 py-2"
                    onSubmit={event => {
                        event.preventDefault();
                        submit();
                    }}
                >
                    <span aria-hidden="true" className="font-semibold">
                        {'>'}
                    </span>
                    <input
                        ref={inputRef}
                        value={text}
                        maxLength={loungeRoomRules.terminalCommandLength}
                        spellCheck={false}
                        autoComplete="off"
                        autoCapitalize="characters"
                        enterKeyHint="go"
                        aria-label={lt('terminal.input')}
                        placeholder={lt('terminal.placeholder')}
                        onChange={event => edit(event.target.value)}
                        onKeyDown={keys}
                        className="min-w-0 flex-1 border-0 bg-transparent font-mono text-ui text-stage-ink-2 caret-accent outline-none placeholder:text-stage-ink-2/45"
                    />
                </form>
                <div
                    className="flex shrink-0 flex-wrap items-center gap-1.5 border-t border-stage-ink-2/25 px-3 py-2"
                    role="group"
                    aria-label={lt('terminal.quick')}
                >
                    {quick.map(([key, command]) => (
                        <button key={key} type="button" className={keyClass} title={command} disabled={busy} onClick={() => void exec(command)}>
                            {lt('terminal.cmd.' + key)}
                        </button>
                    ))}
                </div>
            </div>
        </DialogShell>
    );
}
