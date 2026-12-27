import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {ArrowLeft, ArrowRight, BookOpen, CopyPlus, Focus} from 'lucide-react';
import {graphDocumentRegistry, type GraphDocument} from '../../../forge/graph-document.ts';
import {nodeCopy} from '../../../forge/logic-node-copy.ts';
import {getLanguage, onLanguageChange, t} from '../../../shared/i18n/i18n.ts';
import {onWorkshopSaved} from '../../../shared/lib/workshop-change.ts';
import {Button} from '../../../shared/ui/button.tsx';
import {LoadingCard} from '../../../shared/ui/loading-state.tsx';
import {SearchInput} from '../../../shared/ui/search-input.tsx';
import {SelectField} from '../../../shared/ui/select.tsx';
import {PanelWarning} from '../../../shared/ui/panel-section.tsx';
import {authoredResourceKind, registerLevelResourceScopes, releaseLevelResourceScopes, savedLevelsOf} from '../resource-data.ts';
import type {LevelResourceSource} from '../level-resource-scopes.ts';
import {SimpleTooltip} from '../../../shared/ui/tooltip.tsx';
import {chooseForgeTemplate} from '../template-picker.tsx';
import {behaviorTutorials, editorTutorials, findBehaviorTutorial} from './tutorial-catalog.ts';
import {localText} from '../../../shared/i18n/local-text.ts';
import {defaultLanguage} from '../../../shared/i18n/languages.ts';
import {loadTutorialTexts, tutorialText, tutorialTextsLoaded} from './tutorial-texts.ts';

export interface TutorialBrowserProps {
    tutorialId?: string;
    onSelectTutorial?: (id: string | null) => void;
    onCreate: (document: GraphDocument, tutorialId: string, signal: AbortSignal) => void | Promise<void>;
    signal: AbortSignal;
    onError: (error: unknown) => void;
    exampleTutorialId?: string;
    document?: GraphDocument;
    nodeNames?: ReadonlyMap<string, string>;
    onFocusNodes?: (ids: readonly string[]) => void;
}
const categoryKeys = {basic: 'logic.tutorialBasic', official: 'logic.tutorialOfficial', mechanism: 'logic.tutorialMechanism'} as const;

/** Lessons and editable works share a panel, but the lesson choice never becomes saved graph data. The lesson texts load first. */
export function TutorialBrowser(props: TutorialBrowserProps) {
    const [ready, setReady] = useState(tutorialTextsLoaded());
    const [failed, setFailed] = useState(false);
    useEffect(() => {
        if (ready) return;
        let live = true;
        loadTutorialTexts().then(
            () => {
                if (live) setReady(true);
            },
            error => {
                if (live) {
                    setFailed(true);
                    props.onError(error);
                }
            }
        );
        return () => {
            live = false;
        };
    }, [ready]);
    return ready ? <TutorialBrowserContent {...props} /> : failed ? null : <LoadingCard label={t('logic.resourceLoading')} />;
}
function TutorialBrowserContent({
    tutorialId,
    onSelectTutorial,
    onCreate,
    signal,
    onError,
    exampleTutorialId,
    document,
    nodeNames,
    onFocusNodes
}: TutorialBrowserProps) {
    const language = useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const [localId, setLocalId] = useState<string | undefined>(tutorialId),
        [query, setQuery] = useState('');
    const [busy, setBusy] = useState(false);
    const operation = useRef<AbortController | null>(null),
        creating = useRef(false),
        heading = useRef<HTMLHeadingElement | null>(null);
    const [levelRows, setLevelRows] = useState<{article: string; rows?: LevelResourceSource[]; failed?: boolean} | null>(null);
    const [selectedLevel, setSelectedLevel] = useState(''),
        [levelAttempt, setLevelAttempt] = useState(0);
    const id = onSelectTutorial ? tutorialId : localId,
        article = findBehaviorTutorial(id),
        pick = (value: Parameters<typeof tutorialText>[0]) => tutorialText(value, language);
    const reading = editorTutorials.find(row => row.id === id);
    const select = (next: string | null) => {
        if (onSelectTutorial) onSelectTutorial(next);
        else setLocalId(next ?? undefined);
    };
    const needsLevel = !!article?.example.parameters.some(({targets: [target]}) => {
        const node = article.example.document.graph.nodes.find(row => row.id === target.node);
        return target.kind === 'input' && authoredResourceKind(node?.capabilityId, target.name, 'area_field') === 'area_field';
    });
    const rowsForArticle = levelRows?.article === article?.id ? levelRows : null;
    const source = selectedLevel !== '' ? rowsForArticle?.rows?.[Number(selectedLevel)] : undefined;
    useEffect(() => {
        setSelectedLevel('');
        setLevelRows(null);
        if (!needsLevel || !article) return;
        let live = true,
            revision = 0;
        const refresh = () => {
            // Saving the new behavior emits this same event. Do not cancel its own creation.
            if (creating.current) return;
            operation.current?.abort();
            setSelectedLevel('');
            setLevelRows(null);
            const request = ++revision;
            void savedLevelsOf(null, {strict: true}).then(
                rows => {
                    if (live && request === revision) setLevelRows({article: article.id, rows});
                },
                () => {
                    if (live && request === revision) setLevelRows({article: article.id, failed: true});
                }
            );
        };
        refresh();
        const stop = onWorkshopSaved(refresh);
        return () => {
            live = false;
            stop();
        };
    }, [article?.id, needsLevel, levelAttempt]);
    useEffect(() => {
        if (article || reading) heading.current?.focus();
    }, [article?.id, reading?.id]);
    // Closing the panel, selecting another lesson or leaving the editor closes the chooser too.
    // A late result from an interrupted selection may not create a work in the new location.
    useEffect(() => {
        const abort = () => operation.current?.abort();
        signal.addEventListener('abort', abort, {once: true});
        return () => {
            signal.removeEventListener('abort', abort);
            abort();
        };
    }, [signal, id]);
    async function openExample(example = article) {
        if (!example || operation.current || signal.aborted || (needsLevel && !source)) return;
        const controller = new AbortController();
        operation.current = controller;
        setBusy(true);
        const levelOwner = {};
        try {
            if (source) registerLevelResourceScopes(source.rundown, levelOwner);
            const document = await chooseForgeTemplate(example.example, {signal: controller.signal, project: source?.level.project});
            if (document && !controller.signal.aborted && !signal.aborted) {
                creating.current = true;
                await onCreate(document, example.id, controller.signal);
            }
        } catch (error) {
            if (!controller.signal.aborted && !signal.aborted) onError(error);
        } finally {
            creating.current = false;
            if (source) releaseLevelResourceScopes(levelOwner);
            if (operation.current === controller) {
                operation.current = null;
                if (!signal.aborted) setBusy(false);
            }
        }
    }
    if (reading)
        return (
            <article className="grid min-w-0 gap-4 [overflow-wrap:anywhere]" data-tutorial-article={reading.id}>
                <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => select(null)} data-tutorial-back="">
                    <ArrowLeft aria-hidden="true" />
                    {t('logic.tutorialBack')}
                </Button>
                <h3 ref={heading} tabIndex={-1} className="m-0 text-section font-semibold text-fg-1 outline-none">
                    {localText(reading.title)}
                </h3>
                <p className="m-0 text-ui-sm leading-relaxed text-fg-2">{localText(reading.summary)}</p>
                <SimpleTooltip label={busy ? t('logic.tutorialOpening') : undefined}>
                    <Button
                        size="sm"
                        className="justify-self-start"
                        disabled={busy}
                        data-editor-example={reading.id}
                        onClick={() => void openExample(findBehaviorTutorial('basic-start-message'))}
                    >
                        <CopyPlus />
                        {t('logic.tutorialEditableExample')}
                    </Button>
                </SimpleTooltip>
                {'steps' in reading && (
                    <ol className="m-0 grid list-decimal gap-4 pl-5 marker:text-fg-3">
                        {reading.steps.map((step, index) => (
                            <li key={index} className="pl-0.5">
                                <h4 className="m-0 text-ui font-semibold text-fg-1">{localText(step.title)}</h4>
                                <p className="mb-0 mt-1 text-ui-sm leading-relaxed text-fg-2">{localText(step.body)}</p>
                            </li>
                        ))}
                    </ol>
                )}
                {reading.id === 'editor-start' && (
                    <>
                        <p className="m-0 text-ui-sm leading-relaxed text-fg-2">{t('logic.guideIntro')}</p>
                        <section>
                            <h4 className="mb-2 text-ui-sm font-semibold text-fg-1">{t('logic.readCards')}</h4>
                            <dl className="m-0 grid gap-2.5">
                                {(['trigger', 'selector', 'condition', 'modifier', 'control', 'action'] as const).map(kind => (
                                    <div key={kind}>
                                        <dt className="text-ui-sm font-semibold">{t('logic.' + kind)}</dt>
                                        <dd className="mb-0 ml-0 mt-0.5 text-ui-sm leading-relaxed text-fg-2">{t('logic.kind.' + kind)}</dd>
                                    </div>
                                ))}
                            </dl>
                        </section>
                    </>
                )}
                {reading.id === 'editor-connect' && (
                    <section className="grid gap-2">
                        <h4 className="m-0 text-ui-sm font-semibold text-fg-1">{t('logic.connectionKinds')}</h4>
                        <p className="m-0 flex items-baseline gap-2.5 text-ui-sm leading-relaxed text-fg-2">
                            <i className="size-2.5 shrink-0 rounded-full bg-port-idle" />
                            {t('logic.dataWire')}
                        </p>
                        <p className="m-0 flex items-baseline gap-2.5 text-ui-sm leading-relaxed text-fg-2">
                            <i className="size-2.5 shrink-0 bg-port-exec [clip-path:polygon(10%_0,100%_50%,10%_100%)]" />
                            {t('logic.flowWire')}
                        </p>
                    </section>
                )}
            </article>
        );
    if (article) {
        const fromExample = exampleTutorialId === article.id || (document?.nameSource?.kind === 'template' && document.nameSource.id === article.example.id);
        const registry = graphDocumentRegistry(article.example.document);
        const nodes = article.example.document.graph.nodes.map(node => {
            const capability = registry.getCapability(node.capabilityId);
            const exists = !!document?.graph.nodes.some(row => row.id === node.id && row.capabilityId === node.capabilityId);
            return {
                id: node.id,
                name:
                    fromExample && exists
                        ? (nodeNames?.get(node.id) ?? (capability ? nodeCopy(capability).name : t('logic.unknownCard')))
                        : capability
                          ? nodeCopy(capability).name
                          : t('logic.unknownCard'),
                exists
            };
        });
        const canFocus = (ids: readonly string[]) =>
            !!onFocusNodes && fromExample && ids.length > 0 && ids.every(id => nodes.some(node => node.id === id && node.exists));
        const focus = (ids: readonly string[]) => {
            if (canFocus(ids)) onFocusNodes?.(ids);
        };
        const focusReason = (ids: readonly string[]) =>
            fromExample && ids.some(id => !nodes.some(node => node.id === id && node.exists))
                ? t('logic.tutorialCardMissing')
                : t('logic.tutorialOpenToLocate');
        const openReason = busy ? t('logic.tutorialOpening') : needsLevel && !source ? t('logic.tutorialChooseLevel') : undefined;
        return (
            <article className="grid min-w-0 gap-4 [overflow-wrap:anywhere]" data-tutorial-article={article.id}>
                <Button size="sm" variant="ghost" className="justify-self-start" onClick={() => select(null)} data-tutorial-back="">
                    <ArrowLeft aria-hidden="true" />
                    {t('logic.tutorialBack')}
                </Button>
                <header className="grid gap-1.5">
                    <h3 ref={heading} tabIndex={-1} className="m-0 text-section font-semibold text-fg-1 outline-none">
                        {pick(article.title)}
                    </h3>
                    <p className="m-0 text-ui-sm leading-relaxed text-fg-2">{pick(article.summary)}</p>
                </header>
                {article.requirements && (
                    <section className="grid gap-1 rounded-control border border-line bg-panel p-2.5">
                        <h4 className="m-0 text-ui-sm font-semibold text-fg-1">{t('logic.tutorialRequirements')}</h4>
                        <p className="m-0 whitespace-pre-line text-ui-sm leading-relaxed text-fg-2">{pick(article.requirements)}</p>
                    </section>
                )}
                {needsLevel && (
                    <section className="grid gap-2 rounded-control border border-line bg-panel p-2.5" data-tutorial-level="">
                        <h4 className="m-0 text-ui-sm font-semibold text-fg-1">{t('logic.tutorialLevel')}</h4>
                        <p className="m-0 text-ui-sm leading-relaxed text-fg-2">{t('logic.tutorialLevelHelp')}</p>
                        {rowsForArticle?.failed ? (
                            <PanelWarning action={{label: t('logic.resourceRetry'), onClick: () => setLevelAttempt(value => value + 1)}}>
                                {t('logic.tutorialLevelLoadFailed')}
                            </PanelWarning>
                        ) : !rowsForArticle?.rows ? (
                            <LoadingCard label={t('logic.resourceLoading')} className="min-h-0 py-2" />
                        ) : rowsForArticle.rows.length ? (
                            <SelectField
                                searchable
                                label={t('logic.tutorialLevel')}
                                value={selectedLevel}
                                onValueChange={setSelectedLevel}
                                disabled={busy}
                                items={[
                                    {value: '', label: t('logic.tutorialChooseLevel')},
                                    ...rowsForArticle.rows.map((row, index) => ({
                                        value: String(index),
                                        label: row.rundown.name + ' · ' + row.level.project.name
                                    }))
                                ]}
                            />
                        ) : (
                            <p role="status" className="m-0 text-ui-sm text-fg-2">
                                {t('logic.tutorialNoLevels')}
                            </p>
                        )}
                        <a
                            href="/map"
                            target="_blank"
                            rel="noopener noreferrer"
                            className="justify-self-start text-ui-sm text-accent-ink underline underline-offset-4"
                        >
                            {t('logic.tutorialOpenMap')}
                        </a>
                    </section>
                )}
                <div className="grid gap-1.5">
                    <SimpleTooltip label={openReason ?? t('logic.tutorialNewCopy')}>
                        <span className="justify-self-start" tabIndex={openReason ? 0 : undefined}>
                            <Button size="sm" onClick={() => void openExample()} disabled={!!openReason} data-tutorial-open={article.id}>
                                <CopyPlus aria-hidden="true" />
                                {t(busy ? 'logic.tutorialOpening' : 'logic.tutorialOpen')}
                            </Button>
                        </span>
                    </SimpleTooltip>
                    <p className="m-0 text-ui-sm leading-relaxed text-fg-3">{t('logic.tutorialNewCopy')}</p>
                    {!fromExample && <p className="m-0 text-ui-sm leading-relaxed text-fg-3">{t('logic.tutorialOpenToLocate')}</p>}
                </div>
                <ol className="m-0 grid list-decimal gap-4 pl-5 marker:font-mono marker:text-fg-3" data-tutorial-steps="">
                    {article.steps.map((step, index) => (
                        <li key={index} className="pl-0.5" data-tutorial-step={index + 1}>
                            <h4 className="m-0 text-ui font-semibold text-fg-1">{pick(step.title)}</h4>
                            <p className="mb-0 mt-1 whitespace-pre-line text-ui-sm leading-relaxed text-fg-2">{pick(step.body)}</p>
                            {!!step.nodeIds?.length && (
                                <div className="mt-2 grid gap-1" data-tutorial-show-step={index + 1}>
                                    <p className="m-0 text-label text-fg-3">{t('logic.tutorialStepCards')}</p>
                                    <div className="flex flex-wrap gap-1">
                                        {step.nodeIds.map(id => {
                                            const node = nodes.find(row => row.id === id);
                                            return (
                                                node && (
                                                    <SimpleTooltip key={id} label={canFocus([id]) ? node.name : focusReason([id])}>
                                                        <span className="max-w-full" tabIndex={canFocus([id]) ? undefined : 0}>
                                                            <Button
                                                                size="xs"
                                                                variant="outline"
                                                                className="max-w-full whitespace-normal text-left"
                                                                disabled={!canFocus([id])}
                                                                onClick={() => focus([id])}
                                                            >
                                                                <Focus aria-hidden="true" />
                                                                {node.name}
                                                            </Button>
                                                        </span>
                                                    </SimpleTooltip>
                                                )
                                            );
                                        })}
                                    </div>
                                </div>
                            )}
                        </li>
                    ))}
                </ol>
                <details className="border-t border-hairline pt-3" data-tutorial-cards="">
                    <summary className="cursor-pointer text-ui-sm font-semibold text-fg-1">{t('logic.tutorialCanvasCards')}</summary>
                    <div className="mt-2 grid gap-2">
                        <ul className="m-0 grid list-none gap-1 p-0">
                            {nodes.map(node => (
                                <li key={node.id}>
                                    <SimpleTooltip label={canFocus([node.id]) ? node.name : focusReason([node.id])}>
                                        <span className="inline-block max-w-full" tabIndex={canFocus([node.id]) ? undefined : 0}>
                                            <Button
                                                size="xs"
                                                variant="ghost"
                                                className="max-w-full justify-start whitespace-normal text-left"
                                                disabled={!canFocus([node.id])}
                                                onClick={() => focus([node.id])}
                                                data-tutorial-show-node={node.id}
                                            >
                                                <Focus aria-hidden="true" />
                                                {node.name}
                                            </Button>
                                        </span>
                                    </SimpleTooltip>
                                    {fromExample && !node.exists && <p className="m-0 text-ui-sm text-fg-3">{t('logic.tutorialCardMissing')}</p>}
                                </li>
                            ))}
                        </ul>
                    </div>
                </details>
                {article.gameCheck && (
                    <section className="grid gap-1 border-t border-hairline pt-3">
                        <h4 className="m-0 text-ui-sm font-semibold text-fg-1">{t('logic.tutorialGameCheck')}</h4>
                        <p className="m-0 whitespace-pre-line text-ui-sm leading-relaxed text-fg-2">{pick(article.gameCheck)}</p>
                    </section>
                )}
                <p className="m-0 text-ui-sm leading-relaxed text-fg-3">{t('logic.tutorialSaveExport')}</p>
            </article>
        );
    }
    const needle = query.trim().normalize('NFKC').toLocaleLowerCase();
    const matches = (values: string[]) => !needle || values.some(value => value.normalize('NFKC').toLocaleLowerCase().includes(needle));
    const groups = (['basic', 'official', 'mechanism'] as const)
        .map(category => ({
            id: category,
            title: t(categoryKeys[category]),
            rows: [
                ...(category === 'basic'
                    ? editorTutorials.map(row => ({
                          id: row.id,
                          title: localText(row.title),
                          summary: localText(row.summary),
                          terms: [row.title, row.summary].flatMap(text => [localText(text), localText(text, defaultLanguage)])
                      }))
                    : []),
                ...behaviorTutorials()
                    .filter(row => row.category === category)
                    .map(row => ({
                        id: row.id,
                        title: pick(row.title),
                        summary: pick(row.summary),
                        terms: [...Object.values(row.title), ...Object.values(row.summary)]
                    }))
            ]
        }))
        .map(group => ({...group, rows: group.rows.filter(row => matches(row.terms))}))
        .filter(group => group.rows.length);
    const count = groups.reduce((sum, group) => sum + group.rows.length, 0);
    return (
        <section className="grid min-w-0 gap-3" data-tutorial-catalog="">
            <header className="grid gap-1.5">
                <h3 className="m-0 flex items-center gap-2 text-ui font-semibold text-fg-1">
                    <BookOpen className="size-4" aria-hidden="true" />
                    {t('logic.tutorialTitle')}
                </h3>
                <p className="m-0 text-ui-sm leading-relaxed text-fg-2">{t('logic.tutorialIntro')}</p>
            </header>
            <SearchInput
                value={query}
                onValueChange={setQuery}
                label={t('logic.tutorialSearch')}
                clearLabel={t('logicShell.clearSearch')}
                placeholder={t('logic.tutorialSearch')}
                data-tutorial-search=""
            />
            <p role="status" className="m-0 text-ui-sm text-fg-3">
                {t('logic.tutorialCount', {count})}
            </p>
            {groups.map(group => (
                <section key={group.id} className="grid gap-2 border-t border-line pt-4" data-tutorial-group={group.id}>
                    <h4 className="m-0 text-ui-sm font-semibold text-fg-1">{group.title}</h4>
                    <ul className="m-0 grid list-none gap-1 p-0">
                        {group.rows.map(row => (
                            <li key={row.id}>
                                <button
                                    type="button"
                                    onClick={() => select(row.id)}
                                    data-tutorial-choice={row.id}
                                    className="group grid w-full cursor-pointer gap-1 rounded-control border border-transparent bg-transparent px-2 py-2 text-left hover:border-line hover:bg-hover focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
                                >
                                    <span className="flex items-start justify-between gap-2 text-ui font-medium text-fg-1">
                                        {row.title}
                                        <ArrowRight className="mt-0.5 size-3.5 shrink-0 text-fg-3" aria-hidden="true" />
                                    </span>
                                    <span className="text-ui-sm leading-relaxed text-fg-2">{row.summary}</span>
                                </button>
                            </li>
                        ))}
                    </ul>
                </section>
            ))}
            {!count && <p className="m-0 text-ui-sm text-fg-2">{t('logic.tutorialNoResults')}</p>}
        </section>
    );
}
