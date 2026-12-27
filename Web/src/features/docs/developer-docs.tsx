import {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {Link} from '@tanstack/react-router';
import {
    Activity,
    ArrowRight,
    Blocks,
    Box,
    ChevronDown,
    CircleCheck,
    CircleDashed,
    Clock3,
    CodeXml,
    Copy,
    Cpu,
    Download,
    Gamepad2,
    GitBranch,
    Globe,
    Layers,
    Network,
    Rocket,
    Upload,
    Wrench,
    type LucideIcon
} from 'lucide-react';
import {Button, buttonVariants} from '../../shared/ui/button.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {ListRow} from '../../shared/ui/list-row.tsx';
import {ScrollArea} from '../../shared/ui/scroll-area.tsx';
import {useReadingPage} from '../../shared/ui/reading-section.ts';
import {Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow} from '../../shared/ui/table.tsx';
import {cn} from '../../shared/lib/utils.ts';
import {getLanguage, onLanguageChange, t} from '../../shared/i18n/i18n.ts';
import {compileForgeEnginePlan} from '../../forge/runtime-compiler.ts';
import {forgeEngineIdentity} from '../../forge/forge-release.ts';
import {moduleGraph, moduleOptions, nativeExample, registrationSource, compileSource, configurationSource} from './developer-docs-examples.ts';
import {LibraryManifests} from './developer-docs-libraries.tsx';
import './developer-docs.css';
import {notify} from '../../shared/ui/toast.tsx';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import {toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';
import {IconTile, ToneBadge} from '../../shared/visual/pieces.tsx';
import type {Tone} from '../../shared/visual/tone.ts';
import {contentLooks} from '../../shared/visual/kinds.ts';

const sections = ['start', 'architecture', 'first-module', 'author-graph', 'native-example', 'lifecycle', 'resources', 'libraries', 'publishing'] as const;
type SectionId = (typeof sections)[number];
const tocGroups = [
    {id: 'start', sections: ['start', 'architecture', 'first-module']},
    {id: 'build', sections: ['author-graph', 'native-example']},
    {id: 'operate', sections: ['lifecycle', 'resources', 'libraries', 'publishing']}
] as const satisfies readonly {id: string; sections: readonly SectionId[]}[];
// One icon and colour per section, shared by the rail and the heading (DESIGN.md「含义色与图标」): the colour says what the
// section is about — cards are mechanism green, graphs behaviour violet, the native example targets an enemy, resources are
// models, publishing is the community, and the troubleshooting table is a warning.
const sectionLooks: Record<SectionId, {icon: LucideIcon}> = {
    start: {icon: Rocket},
    architecture: {icon: Network},
    'first-module': {icon: Blocks},
    'author-graph': {icon: GitBranch},
    'native-example': {icon: CodeXml},
    lifecycle: {icon: Activity},
    resources: {icon: Box},
    libraries: {icon: Layers},
    publishing: {icon: Upload}
};
const fileUrl = (text: string) => 'data:text/plain;charset=utf-8,' + encodeURIComponent(text);
// A section key is the section id: the route hash, the DOM id and the dictionary
// entry can never drift into three different spellings.
const sectionTitle = (id: SectionId) => t('developerDocs.section.' + id);
// Reading plus doing time for each section, shown under its heading.
const sectionMinutes: Record<SectionId, number> = {
    start: 3,
    architecture: 4,
    'first-module': 15,
    'author-graph': 10,
    'native-example': 3,
    lifecycle: 5,
    resources: 6,
    libraries: 4,
    publishing: 3
};
const statuses = [
    ['implemented', 'implemented'],
    ['implementation-only', 'implementationOnly'],
    ['game-verified', 'gameVerified'],
    ['planned', 'planned']
] as const;
// 能力状态的徽章：实机验证过是绿，已实现是信息青，只有实现代码是提醒黄，计划中中性。
const statusLooks: Record<(typeof statuses)[number][0], {icon: LucideIcon; tone: Tone}> = {
    implemented: {icon: CircleCheck, tone: 'info'},
    'implementation-only': {icon: Wrench, tone: 'warn'},
    'game-verified': {icon: Gamepad2, tone: 'ok'},
    planned: {icon: CircleDashed, tone: 'neutral'}
};
// 架构四块各一个图标：运行时、领域、网站、资源。
const architectureRows = [
    {term: 'Runtime', body: 'developerDocs.architecture.runtime', icon: Cpu},
    {term: 'developerDocs.architecture.domains', body: 'developerDocs.architecture.domainsBody', icon: Layers},
    {term: 'developerDocs.architecture.website', body: 'developerDocs.architecture.websiteBody', icon: Globe},
    {term: 'Resource / Part / Slot', body: 'developerDocs.architecture.resource', icon: Box}
] as const satisfies readonly {term: string; body: string; icon: LucideIcon}[];

// The reading column's own rhythm. Prose is measured in characters, not in panels, so these are the
// only places the document departs from the control scale.
const paragraph = 'm-0 mb-5 max-w-[70ch] leading-[1.75]';
const bullets = 'm-0 mt-5 mb-6 max-w-[70ch] list-disc space-y-3 pl-6 marker:font-semibold marker:text-fg-3';
const numbers = 'm-0 mt-5 mb-6 max-w-[70ch] list-decimal space-y-3 pl-6 marker:font-semibold marker:text-fg-3';
const steps = 'm-0 mt-5 mb-6 max-w-[70ch] list-decimal space-y-6 pl-7 marker:font-semibold marker:tabular-nums marker:text-fg-1';
const textLink = 'text-accent-ink underline-offset-4 hover:decoration-2';
const downloads = 'm-0 mb-5 flex flex-wrap gap-x-6 gap-y-2 text-ui';

/** One step of the walkthrough: the sequence is the marker, the detail steps back under it. */
function Step({title, children, start}: {title: string; children: React.ReactNode; start?: number}) {
    return (
        <ol className={steps} start={start}>
            <li>
                <strong className="mb-2 block text-section text-fg-1">{title}</strong>
                <p className="m-0 text-fg-2">{children}</p>
            </li>
        </ol>
    );
}

function CodeBlock({title, filename, code}: {title: string; filename: string; code: string}) {
    const mounted = useRef(true);
    useEffect(() => {
        mounted.current = true;
        return () => {
            mounted.current = false;
        };
    }, []);
    async function copy() {
        try {
            await navigator.clipboard.writeText(code);
            if (mounted.current) notify(t('developerDocs.code.copied'), {type: 'success', id: 'developer-copy-success'});
        } catch {
            if (mounted.current) notify(t('developerDocs.code.clipboardDenied'), {id: 'developer-copy-error'});
        }
    }
    return (
        <figure className="developer-code">
            <figcaption>
                <span>{title}</span>
                <div className="flex items-center gap-1">
                    <Button variant="ghost" size="sm" onClick={() => void copy()} aria-label={t('developerDocs.code.copyLabel') + title}>
                        <Copy />
                        {t('developerDocs.code.copy')}
                    </Button>
                    <a
                        href={fileUrl(code)}
                        download={filename}
                        data-slot="button"
                        className={buttonVariants({variant: 'ghost', size: 'sm', className: 'no-underline'})}
                    >
                        <Download />
                        {t('developerDocs.code.download')}
                    </a>
                </div>
            </figcaption>
            <pre tabIndex={0} aria-label={title}>
                <code>{code}</code>
            </pre>
        </figure>
    );
}

export default function DeveloperDocs() {
    useSyncExternalStore(onLanguageChange, getLanguage, getLanguage);
    const [amount, setAmount] = useState('5'),
        [plan, setPlan] = useState(''),
        [error, setError] = useState('');
    const [tocOpen, setTocOpen] = useState(false);
    const {twoColumn, pane, current, reveal} = useReadingPage(sections, 'docs-');

    useAssistantPage({
        page: 'docs',
        summary: async () => '[Open page]\nDeveloper docs' + (current ? ', section ' + current + ' on screen' : '') + '.\n\n[Request]',
        data: () => ({sections: sections.map(id => ({id, title: sectionTitle(id)})), current}),
        run: async ({name, input}) => {
            const line = t('assistant.page.' + name.replace('_', '.'));
            if (name === 'docs_sections') return toolDone({current, sections: sections.map(id => ({id, title: sectionTitle(id)}))}, line);
            const id = sections.find(section => section === (input.section ?? current));
            if (!id) return toolRefused('NOT_FOUND', 'No such section; the ids are ' + sections.join(', '), line);
            if (name === 'docs_go') {
                reveal(id);
                return toolDone({shown: id}, line);
            }
            if (name === 'docs_read') {
                const text = (document.getElementById('docs-' + id)?.innerText ?? '').replace(/\n{3,}/g, '\n\n').trim();
                const offset = typeof input.offset === 'number' ? input.offset : 0,
                    limit = typeof input.limit === 'number' ? input.limit : 4000;
                return toolDone({section: id, title: sectionTitle(id), length: text.length, text: text.slice(offset, offset + limit)}, line);
            }
            return toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, line);
        }
    });

    function generatePlan() {
        try {
            if (!amount.trim()) throw new Error(t('developerDocs.plan.amountRequired'));
            const graph = JSON.parse(nativeExample.graph);
            // 数量是这张卡片的类型化输入字面量，不是结构性参数：写进 inputs 才会被编译成步骤参数。
            graph.nodes.find((node: {id: string}) => node.id === 'HealExplicitRecipient').inputs.amount = Number(amount);
            const result = compileForgeEnginePlan(graph, JSON.parse(nativeExample.manifest), JSON.parse(nativeExample.options));
            setPlan(result.semanticJson);
            setError('');
            notify(t('developerDocs.native.success'), {type: 'success', id: 'developer-plan-success'});
        } catch (cause) {
            const message = cause instanceof Error ? cause.message : t('developerDocs.plan.invalid');
            setPlan('');
            setError(message);
            notify(message, {id: 'developer-plan-error'});
        }
    }
    const heading = (id: SectionId) => (
        <>
            <h2 className="m-0 mb-5 flex items-center gap-3 text-title text-balance text-fg-1">
                <IconTile icon={sectionLooks[id].icon} tone="neutral" size="lg" />
                <Link
                    to="/docs"
                    hash={id}
                    activeOptions={{exact: true, includeHash: true}}
                    className="inline-block border-b-2 border-line pb-2 text-inherit no-underline hover:border-accent-line hover:text-accent-ink aria-[current=page]:border-accent aria-[current=page]:text-accent-ink"
                >
                    {sectionTitle(id)}
                </Link>
            </h2>
            <p className="-mt-3 mb-5 flex flex-wrap gap-x-4 gap-y-1 text-ui text-fg-3">
                <span>{t('developerDocs.goal.' + id)}</span>
                <span className="inline-flex items-center gap-1 tabular-nums text-fg-3">
                    <Clock3 aria-hidden="true" className="size-3.5" />
                    {t('developerDocs.goal.minutes', {count: sectionMinutes[id]})}
                </span>
            </p>
        </>
    );
    const section = (id: SectionId, children: React.ReactNode) => (
        <section
            id={'docs-' + id}
            tabIndex={-1}
            className="mt-9 scroll-mt-6 border-t border-line pt-9 outline-none first-of-type:mt-0 first-of-type:border-t-0 max-[1050px]:mt-7 max-[1050px]:pt-7"
        >
            {heading(id)}
            {children}
        </section>
    );
    const note = (text: string) => <InlineNotice tone="info" className="mb-5" title={text} />;
    // The rail deliberately does not set aria-current. TanStack Router stamps
    // `aria-current="page"` on the link whose hash matches and spreads it after the
    // component's props, so a value set here would be discarded — and two entries
    // would claim to be current once the reader scrolled away from the linked
    // section. The router therefore owns that attribute and it means "the section
    // the URL addresses"; the reading position is the rail's `aria-selected`.
    const toc = (
        <nav
            aria-label={t('developerDocs.toc.label')}
            className="flex min-h-0 shrink-0 flex-col max-[1050px]:w-full max-[1050px]:border-b max-[1050px]:border-line max-[1050px]:pt-4 min-[1051px]:w-[clamp(200px,20vw,264px)] min-[1051px]:border-r min-[1051px]:border-line min-[1051px]:py-9 min-[1051px]:pr-6"
        >
            {twoColumn ? (
                <strong className="mb-4 border-b border-line px-3 pb-3 text-section text-fg-1">{t('developerDocs.toc.label')}</strong>
            ) : (
                <button
                    type="button"
                    aria-expanded={tocOpen}
                    aria-controls="developer-toc-links"
                    onClick={() => setTocOpen(!tocOpen)}
                    className="flex min-h-touch w-full items-center justify-between gap-4 border-0 border-b border-line bg-transparent px-0.5 text-left text-ui text-fg-2 outline-none hover:text-fg-1 focus-visible:outline-2 focus-visible:outline-solid focus-visible:-outline-offset-2 focus-visible:outline-accent"
                >
                    <span className="flex min-w-0 items-baseline gap-2">
                        {t('developerDocs.toc.toggle')}
                        {current && <strong className="min-w-0 truncate font-semibold text-fg-1">{sectionTitle(current)}</strong>}
                    </span>
                    <ChevronDown
                        aria-hidden="true"
                        className={cn('size-4 shrink-0 transition-transform duration-(--ui-dur-fast) ease-standard', tocOpen && 'rotate-180')}
                    />
                </button>
            )}
            {(twoColumn || tocOpen) && (
                <ScrollArea id="developer-toc-links" className="min-h-0 flex-1 max-[1050px]:max-h-[45vh]" viewportClassName="pb-4">
                    {tocGroups.map(group => (
                        <div key={group.id} data-toc-group={group.id} className="mt-5 border-t border-line pt-4 first:mt-0 first:border-t-0 first:pt-0">
                            <span className="mb-2 flex items-center gap-2 pr-3 text-label text-fg-1">
                                <span aria-hidden="true" className="h-[13px] w-0.5 shrink-0 rounded-key bg-line-strong" />
                                {t('developerDocs.tocGroup.' + group.id)}
                            </span>
                            <div className="grid gap-0.5">
                                {group.sections.map(id => {
                                    const {icon: Icon} = sectionLooks[id];
                                    return (
                                        <ListRow
                                            key={id}
                                            title={sectionTitle(id)}
                                            icon={<Icon />}
                                            selected={current === id}
                                            render={
                                                <Link
                                                    to="/docs"
                                                    hash={id}
                                                    activeOptions={{exact: true, includeHash: true}}
                                                    className="no-underline"
                                                    onClick={() => {
                                                        setTocOpen(false);
                                                        requestAnimationFrame(() => reveal(id));
                                                    }}
                                                />
                                            }
                                        />
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                    <Link
                        to="/logic"
                        className={cn('mt-7 flex min-h-control items-center border-t border-line px-3 pt-4 no-underline pointer-coarse:min-h-touch', textLink)}
                    >
                        {t('developerDocs.toc.catalogLink')}
                    </Link>
                </ScrollArea>
            )}
        </nav>
    );
    return (
        <main
            data-developer-docs="ready"
            className="mx-auto flex h-full min-h-0 w-full max-w-[1560px] justify-center gap-[clamp(24px,3vw,40px)] px-[clamp(20px,3vw,40px)] max-[1050px]:flex-col max-[1050px]:gap-0 max-[1050px]:px-5 max-[600px]:px-4"
        >
            {toc}
            <ScrollArea viewportRef={pane} className="min-h-0 min-w-0 flex-1" viewportClassName="[scrollbar-gutter:stable]">
                <article className="mx-auto w-full max-w-[96ch] py-9 text-doc wrap-anywhere text-fg-1 max-[1050px]:pt-5 max-[1050px]:pb-8">
                    <header className="border-b border-line pb-8">
                        <div className="mb-5 flex flex-wrap items-center gap-3">
                            <IconTile icon={contentLooks.guide.icon} tone="neutral" size="xl" />
                            <ToneBadge tone="neutral" icon={Clock3}>
                                {t('developerDocs.goal.minutes', {count: Object.values(sectionMinutes).reduce((sum, value) => sum + value, 0)})}
                            </ToneBadge>
                        </div>
                        <h2 className="m-0 mb-4 max-w-[24ch] text-display text-balance tracking-[-.035em] text-fg-1">{t('developerDocs.intro.title')}</h2>
                        <p className="m-0 max-w-[62ch] text-section font-normal leading-[1.72] text-fg-2">{t('developerDocs.intro.body')}</p>
                    </header>

                    {section(
                        'start',
                        <>
                            <p className={paragraph}>{t('developerDocs.start.body')}</p>
                            <Table containerProps={{className: 'my-6 rounded-control border border-line bg-panel'}}>
                                <TableCaption>{t('developerDocs.start.statusCaption')}</TableCaption>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-[30%] min-w-[150px]">{t('developerDocs.start.statusColumn')}</TableHead>
                                        <TableHead>{t('developerDocs.start.meaningColumn')}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    {statuses.map(([code, key]) => (
                                        <TableRow key={code}>
                                            <TableCell className="py-3 align-top">
                                                <ToneBadge tone={statusLooks[code].tone} icon={statusLooks[code].icon}>
                                                    {t('developerDocs.status.' + key)}
                                                </ToneBadge>
                                                <br />
                                                <code className="mt-1 inline-block">{code}</code>
                                            </TableCell>
                                            <TableCell className="py-3 align-top text-fg-2">{t('developerDocs.start.' + key)}</TableCell>
                                        </TableRow>
                                    ))}
                                </TableBody>
                            </Table>
                            <p className={paragraph}>{t('developerDocs.start.pageCommands')}</p>
                            {note(t('developerDocs.start.privacy'))}
                        </>
                    )}

                    {section(
                        'architecture',
                        <>
                            <p className={paragraph}>{t('developerDocs.architecture.body')}</p>
                            <dl className="m-0 my-6 grid grid-cols-[minmax(140px,196px)_minmax(0,1fr)] gap-x-7 max-[1400px]:grid-cols-[minmax(120px,164px)_minmax(0,1fr)] max-[1400px]:gap-x-5 max-[600px]:grid-cols-1">
                                {architectureRows.map(row => (
                                    <div key={row.term} className="contents">
                                        <dt className="flex items-start gap-2.5 border-t border-line py-4 font-semibold text-fg-1">
                                            <IconTile icon={row.icon} tone="neutral" size="sm" />
                                            {row.term.startsWith('developerDocs.') ? t(row.term) : row.term}
                                        </dt>
                                        <dd className="m-0 border-t border-line py-4 leading-[1.7] text-fg-2 max-[600px]:border-t-0 max-[600px]:pt-0">
                                            {t(row.body)}
                                        </dd>
                                    </div>
                                ))}
                            </dl>
                        </>
                    )}

                    {section(
                        'first-module',
                        <>
                            <p className={paragraph}>{t('developerDocs.firstModule.body')}</p>
                            <Step title={t('developerDocs.firstModule.step1')}>{t('developerDocs.firstModule.step1Body')}</Step>
                            <p className={paragraph}>{t('developerDocs.firstModule.versions')}</p>
                            <Step start={2} title={t('developerDocs.firstModule.step2')}>
                                {t('developerDocs.firstModule.step2Body')}
                            </Step>
                            <CodeBlock title={t('developerDocs.firstModule.wiring')} filename="ExampleModule.cs" code={registrationSource} />
                            {note(t('developerDocs.firstModule.publish'))}
                        </>
                    )}

                    {section(
                        'author-graph',
                        <>
                            <Step start={3} title={t('developerDocs.graph.step3')}>
                                {t('developerDocs.graph.step3Body')}
                            </Step>
                            <CodeBlock title="hello.graph.json" filename="hello.graph.json" code={JSON.stringify(moduleGraph, null, 2)} />
                            <p className={downloads}>
                                <a href={fileUrl(JSON.stringify(moduleOptions, null, 2))} download="hello.options.json" className={textLink}>
                                    {t('developerDocs.graph.options')}
                                </a>
                            </p>
                            <Step start={4} title={t('developerDocs.graph.step4')}>
                                {t('developerDocs.graph.step4Body')}
                            </Step>
                            <CodeBlock title={t('developerDocs.graph.compilerEntry')} filename="compile-example.ts" code={compileSource} />
                            {note(t('developerDocs.graph.abi'))}
                            <Step start={5} title={t('developerDocs.graph.step5')}>
                                {t('developerDocs.graph.step5Body')}
                            </Step>
                            <CodeBlock title={t('developerDocs.graph.profile')} filename="NAinfini.ForgeEngine.cfg" code={configurationSource} />
                        </>
                    )}

                    {section(
                        'native-example',
                        <>
                            <p className={paragraph}>{t('developerDocs.native.body')}</p>
                            <p className={paragraph}>{t('developerDocs.native.binding')}</p>
                            <form
                                className="my-6 border-y border-line py-6"
                                onSubmit={event => {
                                    event.preventDefault();
                                    generatePlan();
                                }}
                            >
                                <label htmlFor="docs-heal-amount" className="mb-2 block text-label text-fg-3">
                                    {t('developerDocs.native.amount')}
                                </label>
                                <div className="flex flex-wrap gap-2 max-[600px]:flex-col">
                                    <Input
                                        id="docs-heal-amount"
                                        className="w-48 max-[600px]:w-full"
                                        type="number"
                                        min="0.000001"
                                        max="1000000"
                                        step="any"
                                        required
                                        aria-invalid={error ? true : undefined}
                                        value={amount}
                                        onChange={event => {
                                            setAmount(event.target.value);
                                            setPlan('');
                                            setError('');
                                        }}
                                    />
                                    <Button type="submit">{t('developerDocs.native.submit')}</Button>
                                </div>
                                <p className="m-0 mt-3 max-w-[70ch] text-ui-sm leading-relaxed text-fg-2">{t('developerDocs.native.note')}</p>
                            </form>
                            {/* The compiler's own refusal is the reader's only explanation of why no plan appeared. */}
                            {error && <InlineNotice tone="danger" className="mb-5" title={error} />}
                            {plan && <CodeBlock title="enemy-heal.plan.forge" filename="enemy-heal.plan.forge" code={plan} />}
                            <p className={downloads}>
                                <a href={fileUrl(nativeExample.graph)} download="enemy-heal.graph.json" className={textLink}>
                                    {t('developerDocs.native.downloadGraph')}
                                </a>
                                <a href={fileUrl(nativeExample.manifest)} download="runtime-manifest.json" className={textLink}>
                                    {t('developerDocs.native.downloadSnapshot')}
                                </a>
                            </p>
                        </>
                    )}

                    {section(
                        'lifecycle',
                        <>
                            <p className={paragraph}>{t('developerDocs.lifecycle.body')}</p>
                            <Table containerProps={{className: 'my-6 rounded-control border border-line bg-panel'}}>
                                <TableCaption>{t('developerDocs.lifecycle.caption')}</TableCaption>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-[30%] min-w-[150px]">{t('developerDocs.lifecycle.symptom')}</TableHead>
                                        <TableHead>{t('developerDocs.lifecycle.recovery')}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    <TableRow>
                                        <TableCell className="py-3 align-top">
                                            <code>runtime-version</code>
                                        </TableCell>
                                        <TableCell className="py-3 align-top text-fg-2">{t('developerDocs.lifecycle.runtimeVersion')}</TableCell>
                                    </TableRow>
                                    <TableRow>
                                        <TableCell className="py-3 align-top">
                                            <code>permission-lock</code>
                                        </TableCell>
                                        <TableCell className="py-3 align-top text-fg-2">{t('developerDocs.lifecycle.permissionLock')}</TableCell>
                                    </TableRow>
                                    <TableRow>
                                        <TableCell className="py-3 align-top">{t('developerDocs.lifecycle.staleRecipient')}</TableCell>
                                        <TableCell className="py-3 align-top text-fg-2">{t('developerDocs.lifecycle.staleRecipientBody')}</TableCell>
                                    </TableRow>
                                    <TableRow>
                                        <TableCell className="py-3 align-top">
                                            <code>no-consumer</code>
                                        </TableCell>
                                        <TableCell className="py-3 align-top text-fg-2">{t('developerDocs.lifecycle.noConsumer')}</TableCell>
                                    </TableRow>
                                    <TableRow>
                                        <TableCell className="py-3 align-top">{t('developerDocs.lifecycle.budget')}</TableCell>
                                        <TableCell className="py-3 align-top text-fg-2">{t('developerDocs.lifecycle.budgetBody')}</TableCell>
                                    </TableRow>
                                    <TableRow>
                                        <TableCell className="py-3 align-top">{t('developerDocs.lifecycle.requested')}</TableCell>
                                        <TableCell className="py-3 align-top text-fg-2">{t('developerDocs.lifecycle.requestedBody')}</TableCell>
                                    </TableRow>
                                </TableBody>
                            </Table>
                            {note(t('developerDocs.lifecycle.diagnostics'))}
                        </>
                    )}

                    {section(
                        'resources',
                        <>
                            <p className={paragraph}>{t('developerDocs.resources.body')}</p>
                            <p className={paragraph}>{t('developerDocs.resources.adapters')}</p>
                            <ul className={bullets}>
                                <li>{t('developerDocs.resources.lock')}</li>
                                <li>{t('developerDocs.resources.preview')}</li>
                                <li>{t('developerDocs.resources.dependencies')}</li>
                                <li>{t('developerDocs.resources.capabilities')}</li>
                            </ul>
                            <Table containerProps={{className: 'my-6 rounded-control border border-line bg-panel'}}>
                                <TableCaption>{t('developerDocs.resources.caption')}</TableCaption>
                                <TableHeader>
                                    <TableRow>
                                        <TableHead className="w-[30%] min-w-[150px]">{t('developerDocs.resources.entryColumn')}</TableHead>
                                        <TableHead>{t('developerDocs.resources.responsibilityColumn')}</TableHead>
                                    </TableRow>
                                </TableHeader>
                                <TableBody>
                                    <TableRow>
                                        <TableCell className="py-3 align-top">
                                            <code>ForgeContentCatalog</code>
                                            <br />
                                            <code>.getResourceDefinition</code>
                                            <br />
                                            <code>.resolveResourceComposition</code>
                                            <br />
                                            <code>.resolveResourceUsage</code>
                                        </TableCell>
                                        <TableCell className="py-3 align-top text-fg-2">{t('developerDocs.resources.definitions')}</TableCell>
                                    </TableRow>
                                </TableBody>
                            </Table>
                            {note(t('developerDocs.resources.exports'))}
                            <p className={paragraph}>
                                <Link to="/logic" className={textLink}>
                                    {t('developerDocs.resources.library')}
                                </Link>
                                {t('developerDocs.resources.libraryNote')}
                            </p>
                        </>
                    )}

                    {section('libraries', <LibraryManifests />)}

                    {section(
                        'publishing',
                        <>
                            <p className={paragraph}>{t('developerDocs.publishing.body')}</p>
                            <ol className={numbers}>
                                <li>{t('developerDocs.publishing.signIn')}</li>
                                <li>{t('developerDocs.publishing.checks')}</li>
                                <li>{t('developerDocs.publishing.references')}</li>
                                <li>{t('developerDocs.publishing.withdrawal')}</li>
                            </ol>
                            {note(t('developerDocs.publishing.json'))}
                            <Button nativeButton={false} variant="outline" className="mt-2 no-underline" render={<Link to="/community" />}>
                                {t('developerDocs.publishing.openCommunity')}
                                <ArrowRight aria-hidden="true" />
                            </Button>
                        </>
                    )}

                    <footer className="mt-10 flex flex-wrap items-center justify-center gap-x-[clamp(16px,3vw,32px)] gap-y-2 border-t border-line pt-5 text-label tabular-nums text-fg-3">
                        <span>SDK 1.0.0</span>
                        <span>Runtime {forgeEngineIdentity.version}</span>
                        <span className="text-info-ink">{t('developerDocs.intro.version')}</span>
                    </footer>
                </article>
            </ScrollArea>
        </main>
    );
}
