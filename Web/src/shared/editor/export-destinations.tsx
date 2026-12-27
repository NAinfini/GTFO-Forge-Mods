import * as React from 'react';
import {Field, FieldControl, FieldError, FieldLabel} from '../ui/field.tsx';
import {Input, Textarea} from '../ui/input.tsx';
import {Button} from '../ui/button.tsx';
import {LoadingCard} from '../ui/loading-state.tsx';
import {onSessionChange} from '../lib/session.ts';
import {t, languages, hasMessage} from '../i18n/i18n.ts';
import {drawPackageIcon} from '../render/map-logo.ts';
import {contentPackZipBytes} from '../../shared/lib/content-pack-zip.ts';
import {contentPackZipFilename} from '../../forge/content-pack-transport.ts';
import {fetchCommunityAccount} from '../api/published-projects.ts';
import type {LibraryProject} from '../storage/project-library.ts';
import type {CommunityPublication} from '../api/community-publish.ts';
import {publishCommunityProject} from '../api/community-publish.ts';
import {notifyPublishWarnings} from '../ui/publish-warnings.ts';
import {PublishConsentFields, consentOf, publishConsentWork} from './publish-consent.tsx';
import {errorMessage} from '../../forge/json.ts';
import {authoringProjectId} from '../../forge/authoring-project-id.ts';
import {
    createPackDraft,
    preparePackDraft,
    recordPackExport,
    savePackDraft,
    packValidity,
    publicationPackKey,
    writePackTeam,
    type PackDraft,
    type PackIdentity
} from './content-pack-draft.ts';
import {exportInstallSection, noteExportContentIds, noteExportDependencies, noteExportPackageInstallation, notePublished} from './export-receipt.ts';
import type {ProjectKind, SessionUser} from '../../forge/api-contract.ts';
import {contentPackDependencies} from '../../forge/content-pack-dependencies.ts';
import type {ContentPackOutput} from '../../forge/content-pack.ts';
import type {ContentPackDomain} from '../../forge/content-identity.ts';
import {readPackIdentity} from '../storage/content-pack-identities.ts';

// 导出确认最后一步里两个要填东西的去处（FORGE-FRAMEWORK §4.5 W2）：内容包的身份与发布到社区的标题、说明。
// 它们接在选中的那一行下面（export-stepper 的 `details`），不再另开弹窗。填的值记在编辑器持有的草稿里，
// 这一步的主按钮按下时 `run` 读草稿；填得不对就抛出，原因写在这一步里。装备工坊与敌人工坊共用。

import {downloadPackZip} from './export-file.ts';

/** 作品的默认图标：按作品种类着色和配符号，再写上作品名。 */
export async function workIcon(title: string, kind: ProjectKind): Promise<Uint8Array> {
    const canvas = document.createElement('canvas');
    drawPackageIcon(canvas, title, kind);
    const png = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
    if (!png) throw Error(t('workshop.pack.iconFailed'));
    return new Uint8Array(await png.arrayBuffer());
}

// ---- 内容包 ----

/** 已经被拿去导出或发布过的草稿：之后它的字段即使没碰过，不合格也要标出来。 */
const submittedPacks = new WeakSet<PackDraft>();

/** 导出和社区发布共同使用作者填写的包身份。 */
type PackBuilder = (identity: PackIdentity, signal: AbortSignal) => Promise<ContentPackOutput>;
export function PackFields({
    draft,
    itemName,
    domain,
    build,
    onChange,
    requiredDependencies
}: {
    draft: PackDraft;
    itemName: string;
    domain: ContentPackDomain | 'rundown' | 'level';
    build?: PackBuilder;
    onChange?: (draft: PackDraft) => void;
    requiredDependencies?: readonly string[];
}) {
    const [value, setValue] = React.useState<PackDraft>(() => {
        if (domain === 'rundown' || domain === 'level') {
            draft.entry = 'rundown';
            return {...preparePackDraft(draft, itemName, 'rundown')};
        }
        return {...preparePackDraft(draft, itemName, domain)};
    });
    const set = (field: 'team' | 'name' | 'displayName' | 'entry' | 'version' | 'description', next: string) => {
        draft[field] = next;
        savePackDraft(draft);
        setValue({...draft});
        onChange?.(draft);
    };
    const valid = packValidity(value),
        all = Object.values(valid).every(Boolean);
    // 打开时不标红：一格只有在作者改过或离开过它、或者这份身份已被拿去导出/发布之后，才显示它不合格。
    const [touched, setTouched] = React.useState<ReadonlySet<string>>(() => new Set());
    const touch = (field: string) => setTouched(current => (current.has(field) ? current : new Set([...current, field])));
    const wrong = (field: keyof typeof valid) => !valid[field] && (touched.has(field) || submittedPacks.has(draft));
    const reference = all ? `${value.team}-${value.name}/${value.entry}` : '';
    const ownerKinds =
        domain === 'weapon' ? ['gear-block'] : domain === 'enemy' ? ['enemy-type'] : ['room', 'rundown', 'level'].includes(domain) ? ['level'] : [];
    const baseline = contentPackDependencies({files: {}, dependencies: [], providerIds: [], attachmentKinds: []}, ownerKinds);
    const [required, setRequired] = React.useState<{dependencies: readonly string[]; error?: string}>({dependencies: baseline});
    React.useEffect(() => {
        if (!build || !all) return;
        const controller = new AbortController();
        const icon = new Uint8Array(24);
        icon.set([137, 80, 78, 71, 13, 10, 26, 10]);
        new DataView(icon.buffer).setUint32(16, 256);
        new DataView(icon.buffer).setUint32(20, 256);
        void build({...draft, extraDependencies: [], icon}, controller.signal).then(
            pack => {
                if (!controller.signal.aborted) setRequired({dependencies: pack.dependencies});
            },
            error => {
                if (!controller.signal.aborted) setRequired({dependencies: baseline, error: errorMessage(error)});
            }
        );
        return () => controller.abort();
    }, [build, all, value.team, value.name, value.entry, value.version]);
    const row = (field: 'team' | 'name' | 'displayName' | 'entry' | 'version', label: string, help: string) => (
        <Field name={field} invalid={wrong(field)}>
            <FieldLabel required help={help}>
                {label}
            </FieldLabel>
            <FieldControl
                render={
                    <Input
                        data-content-pack-field={field === 'displayName' ? 'name' : field === 'name' ? 'technicalName' : field}
                        maxLength={field === 'displayName' ? 120 : field === 'entry' ? 64 : field === 'version' ? undefined : 128}
                        value={value[field] ?? ''}
                        placeholder={field === 'team' ? 'MyTeam' : field === 'name' ? 'MyPack' : field === 'version' ? '1.0.0' : undefined}
                        onBlur={() => touch(field)}
                        onChange={event => {
                            touch(field);
                            set(field, event.currentTarget.value);
                        }}
                    />
                }
            />
            {wrong(field) && <FieldError match>{t('editorShell.packError.' + field)}</FieldError>}
        </Field>
    );
    return (
        <div className="grid gap-3" data-content-pack={domain}>
            {row('team', t('workshop.pack.team'), t('editorShell.packHelp.team'))}
            {row('name', t('workshop.pack.technicalName'), t('editorShell.packHelp.name'))}
            {row('displayName', t('workshop.pack.name'), t('workshop.pack.nameHelp'))}
            <Field name="description" invalid={wrong('description')}>
                <FieldLabel>{t('workshop.pack.description')}</FieldLabel>
                <FieldControl
                    render={
                        <Textarea
                            data-content-pack-field="description"
                            maxLength={250}
                            value={value.description ?? ''}
                            onBlur={() => touch('description')}
                            onChange={event => {
                                touch('description');
                                set('description', event.currentTarget.value);
                            }}
                        />
                    }
                />
            </Field>
            {row('version', t('workshop.pack.version'), t('editorShell.packHelp.version'))}
            <section data-content-pack-required="" className="grid gap-1">
                <p className="m-0 font-medium">{t('workshop.pack.requiredDependencies')}</p>
                <ul className="m-0 pl-5">
                    {(requiredDependencies ?? required.dependencies).map(pin => (
                        <li key={pin}>{pin}</li>
                    ))}
                </ul>
                {required.error && <p role="alert">{t('workshop.pack.dependenciesFailed', {reason: required.error})}</p>}
            </section>
            <Field name="extraDependencies" invalid={wrong('extraDependencies')}>
                <FieldLabel help={t('workshop.pack.extraDependenciesHelp')}>{t('workshop.pack.extraDependencies')}</FieldLabel>
                <FieldControl
                    render={
                        <Textarea
                            data-content-pack-field="extraDependencies"
                            value={(value.extraDependencies ?? []).join('\n')}
                            onBlur={() => touch('extraDependencies')}
                            onChange={event => {
                                touch('extraDependencies');
                                draft.extraDependencies = event.currentTarget.value.split('\n').filter(pin => pin.length > 0);
                                savePackDraft(draft);
                                setValue({...draft});
                                onChange?.(draft);
                            }}
                        />
                    }
                />
            </Field>
            {/* 「读不到或存不下」只在真的出了存储问题时说：读取失败，或各格都合格、写入却失败。各格还没填完时身份本来就不写入，
            那时 `saved` 也是 false，但原因写在不合格的那一格下面，不是存储坏了。 */}
            {value.saved === false && (value.identityReadError || all) && (
                <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                    {t('workshop.pack.identityNotSaved')}
                </p>
            )}
            {domain !== 'rundown' && domain !== 'level' && (
                <details className="text-ui-sm">
                    <summary className="cursor-pointer text-fg-3">{t('workshop.pack.advanced')}</summary>
                    <div className="grid gap-3 pt-3">
                        {row('entry', t('workshop.pack.entry'), t('workshop.pack.entryHelp'))}
                        {all && (
                            <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1" data-content-pack-reference={reference}>
                                <dt className="text-fg-3">{t('workshop.pack.reference')}</dt>
                                <dd className="m-0 font-mono break-all text-fg-1">{reference}</dd>
                            </dl>
                        )}
                    </div>
                </details>
            )}
        </div>
    );
}

/** 身份被拿去用之前的检查：存储读不出来就说存储；没填完就说哪一格不对（并让字段标红），而不是笼统说「存不下」。 */
export function assertPackFilled(draft: PackDraft) {
    submittedPacks.add(draft);
    if (draft.identityReadError) throw Error(t('workshop.pack.identityNotSaved'));
    const valid = packValidity(draft);
    const bad = (Object.keys(valid) as (keyof ReturnType<typeof packValidity>)[]).find(field => !valid[field]);
    if (bad) throw Error(t('workshop.pack.invalid', {field: t('workshop.pack.' + (bad === 'displayName' ? 'name' : bad === 'name' ? 'technicalName' : bad))}));
}

/** 按草稿里的身份打出内容包并下载；身份不合格就说哪一格不对。`kind` 决定默认图标的种类。 */
export async function exportPack(
    draft: PackDraft,
    itemName: string,
    kind: ProjectKind,
    build: (identity: PackIdentity) => Promise<ContentPackOutput>
): Promise<void> {
    assertPackFilled(draft);
    if (draft.storageKey && draft.saved !== true) throw Error(t('workshop.pack.identityNotSaved'));
    const {team, name, entry, version, displayName, description, extraDependencies} = draft;
    const pack = await build({
        team,
        name,
        entry,
        version,
        displayName,
        description,
        extraDependencies,
        icon: await workIcon(draft.displayName ?? itemName, kind)
    });
    noteExportDependencies(pack.dependencies);
    noteExportContentIds(pack.contentIds);
    // The builder may have finished in an earlier UI language. Match the generated README against
    // already-loaded catalog headings; do not translate or re-extract it when the UI language changes.
    const headings = languages
        .filter(language => hasMessage('contentPack.readme.installHeading', language.code))
        .map(language => t('contentPack.readme.installHeading', {}, language.code));
    noteExportPackageInstallation({kind: 'manager-package', document: 'README.md', instructions: exportInstallSection(pack.files['README.md'], headings)});
    writePackTeam(draft.team);
    await downloadPackZip(await contentPackZipBytes(pack), contentPackZipFilename(pack));
    recordPackExport(draft, version);
}

// ---- 发布到社区 ----

import {type CommunityDraft} from './community-draft.ts';

/** 社区一行下面：标题、说明与自动匹配的发布版本；账号读取失败可在原处重试，保留作者输入。 */
export function CommunityFields({
    draft,
    item,
    packDraft,
    build,
    onPackChange
}: {
    draft: CommunityDraft;
    item: () => LibraryProject;
    packDraft?: PackDraft;
    build?: PackBuilder;
    onPackChange?: (draft: PackDraft) => void;
}) {
    draft.build = build;
    const source = item(),
        documentId = authoringProjectId(source.kind, source.project);
    const domain = source.kind === 'behavior-module' ? 'behavior' : source.kind;
    // 包身份只在打开时准备一次（会写本机存储）；渲染时只把标题和简介跟着包走。
    const [pack] = React.useState(() => {
        const opened = packDraft ?? (['weapon', 'enemy', 'behavior'].includes(domain) ? createPackDraft(publicationPackKey(source)) : null);
        if (opened) preparePackDraft(opened, source.name, domain as ContentPackDomain);
        return opened;
    });
    if (pack) {
        draft.pack = pack;
        draft.title = pack.displayName ?? '';
        draft.description = pack.description ?? '';
    }
    const clearAccount = () => {
        draft.limit = null;
        draft.owner = null;
        draft.replacesId = '';
    };
    if (!draft.titleInitialized) {
        if (!draft.title) draft.title = source.name;
        draft.titleInitialized = true;
    }
    const [value, setValue] = React.useState(() => {
        clearAccount();
        return {...draft};
    });
    const [state, setState] = React.useState<{status: 'loading' | 'ready' | 'failed'; error?: string}>({status: 'loading'});
    const [revision, retry] = React.useReducer((value: number) => value + 1, 0);
    React.useEffect(() => {
        const controller = new AbortController();
        clearAccount();
        setValue({...draft});
        setState({status: 'loading'});
        const identityOf = (user: SessionUser) => JSON.stringify([user.id, user.accessVersion]);
        let identity: string | undefined, observedIdentity: string | null | undefined;
        const refresh = () => {
            controller.abort();
            clearAccount();
            setState({status: 'loading'});
            retry();
        };
        const unsubscribe = onSessionChange(account => {
            if (controller.signal.aborted) return;
            observedIdentity = account ? identityOf(account.user) : null;
            if (identity !== undefined && observedIdentity !== identity) refresh();
        });
        void (async () => {
            try {
                const {projectSession, publishedCopies} = await import('../storage/project-library.ts');
                const account = await projectSession();
                controller.signal.throwIfAborted();
                identity = identityOf(account.user);
                if (observedIdentity !== undefined && observedIdentity !== identity) {
                    refresh();
                    return;
                }
                const data = await fetchCommunityAccount(controller.signal);
                controller.signal.throwIfAborted();
                const replacesId = publishedCopies(source, data.shares)[0]?.id ?? '';
                draft.limit = data.limits.jsonBytes;
                draft.owner = account.user.id;
                draft.replacesId = replacesId;
                setValue(current => ({...current, replacesId: draft.replacesId}));
                setState({status: 'ready'});
            } catch (error) {
                if (!controller.signal.aborted) setState({status: 'failed', error: errorMessage(error)});
            }
        })();
        // Do not clear on unmount: the export step hides these fields while its publisher reads the draft.
        return () => {
            controller.abort();
            unsubscribe();
        };
    }, [draft, source.kind, source.id, source.sourceDocumentId, documentId, revision]); // eslint-disable-line react-hooks/exhaustive-deps
    const set = (field: 'title' | 'description', next: string) => {
        draft[field] = next;
        setValue(current => ({...current, [field]: next}));
    };
    return (
        <div className="grid gap-3" data-community-publish="" aria-busy={state.status === 'loading'}>
            {pack && (
                <PackFields
                    draft={pack}
                    itemName={source.name}
                    domain={domain as ContentPackDomain}
                    build={build}
                    onChange={value => {
                        draft.title = value.displayName ?? '';
                        draft.description = value.description ?? '';
                        onPackChange?.(value);
                    }}
                />
            )}
            {state.status === 'loading' && <LoadingCard label={t('editorShell.working')} className="min-h-0 py-2" />}
            {state.status === 'failed' && (
                <>
                    <p role="alert" className="m-0 text-ui-sm text-danger-ink">
                        {state.error}
                    </p>
                    <Button
                        variant="outline"
                        className="justify-self-start"
                        data-action="retry-community-account"
                        onClick={() => {
                            setState({status: 'loading'});
                            retry();
                        }}
                    >
                        {t('common.action.retry')}
                    </Button>
                </>
            )}
            {!pack && (
                <>
                    <Field name="title" invalid={!value.title.trim()}>
                        <FieldLabel required>{t('workshop.publish.title')}</FieldLabel>
                        <FieldControl render={<Input value={value.title} onChange={event => set('title', event.currentTarget.value)} />} />
                    </Field>
                    <Field name="description">
                        <FieldLabel>{t('workshop.publish.description')}</FieldLabel>
                        <FieldControl
                            render={
                                <Textarea
                                    className="min-h-20"
                                    value={value.description}
                                    maxLength={2000}
                                    onChange={event => set('description', event.currentTarget.value)}
                                />
                            }
                        />
                    </Field>
                </>
            )}
            <PublishConsentFields draft={draft.consent} project={source.project} />
            {state.status === 'ready' && value.replacesId && <p className="m-0 text-ui-sm text-warn">{t('community.publish.update')}</p>}
        </div>
    );
}

/** The project hub uses the same identity fields as each editor's export confirmation. */
export function PublicationPackFields({item, build}: {item: LibraryProject; build?: PackBuilder}) {
    const domain = item.kind === 'behavior-module' ? 'behavior' : item.kind;
    const [draft] = React.useState(() => createPackDraft(publicationPackKey(item)));
    return ['weapon', 'enemy', 'behavior'].includes(domain) ? (
        <PackFields draft={draft} itemName={item.name} domain={domain as ContentPackDomain} build={build} />
    ) : null;
}

/** 发到社区：大小不超上限、标题不空，然后提交。 */
export async function publishToCommunity(draft: CommunityDraft, item: LibraryProject, signal?: AbortSignal): Promise<CommunityPublication> {
    const title = draft.title.trim();
    if (!title) throw Error(t('workshop.publish.titleMissing'));
    if (draft.limit == null) throw Error(t('workshop.publish.notReady'));
    if (new TextEncoder().encode(JSON.stringify(item.project)).length > draft.limit)
        throw Error(t('workshop.publish.tooLarge', {size: Math.round(draft.limit / 1048576)}));
    consentOf(draft.consent);
    if (draft.pack) assertPackFilled(draft.pack);
    const saved = draft.pack?.storageKey ? readPackIdentity(draft.pack.storageKey) : undefined;
    if (draft.pack && saved?.status !== 'found') throw Error(t('workshop.pack.identityNotSaved'));
    // 社区里存的导出包与「下载内容包」是同一个导出器按同一份包身份打出来的 zip。
    let archive: Uint8Array | undefined;
    if (saved?.status === 'found' && draft.build) {
        const pack = await draft.build(
            {...saved.identity, icon: await workIcon(saved.identity.displayName, item.kind)},
            signal ?? new AbortController().signal
        );
        archive = await contentPackZipBytes(pack);
        // 发布时网站发正式号；作品记下，之后离线导出也用这些号。
        noteExportContentIds(pack.contentIds);
    }
    // 作品引用的本机资源先一起公开，作品只带引用。
    const {projectSession} = await import('../storage/project-library.ts'),
        account = await projectSession();
    const {project, consent} = await publishConsentWork(draft.consent, item.project, account.csrf, signal);
    const result = await publishCommunityProject(
        {
            item: {...item, project, owner: draft.owner ?? item.owner},
            title,
            description: draft.description,
            replaces: draft.replacesId || undefined,
            ...(saved?.status === 'found' ? {packageIdentity: saved.identity} : {}),
            ...(archive ? {archive} : {}),
            consent
        },
        signal
    );
    draft.replacesId = result.source.id;
    notePublished({id: result.source.id, kind: item.kind});
    notifyPublishWarnings(result.warnings);
    return result;
}
