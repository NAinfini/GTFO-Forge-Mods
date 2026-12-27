import {useEffect, useId, useState} from 'react';
import {DialogShellBody, openDialogShell} from './dialog-shell.tsx';
import {Button} from '../ui/button.tsx';
import {Checkbox} from '../ui/checkbox.tsx';
import {InlineNotice} from '../ui/inline-notice.tsx';
import {Input} from '../ui/input.tsx';
import {RadioGroup, RadioGroupItem} from '../ui/radio-group.tsx';
import {t} from '../i18n/i18n.ts';
import {notifyPublishWarnings} from '../ui/publish-warnings.ts';
import {useLanguage} from '../i18n/use-language.ts';
import {readResourceRights, resourceRightsLimits, type ResourceRights} from '../../forge/resource-rights.ts';
import {
    newPublishReceipts,
    publishWorkResources,
    statedRights,
    workResources,
    workResourcesKey,
    type PublishReceipts,
    type WorkResource
} from '../storage/work-resources.ts';
import {errorMessage} from '../../forge/json.ts';

// 「公开到社区」的同一份表单（合同 §3.2「公开到社区」）：权利声明、同意再分发，作品另列它引用的本机资源。
// 工坊导出弹窗、社区作品库、地图发布与单件资源公开都用这一份。

const text = (key: string, params?: Record<string, unknown>) => t('community.publishConsent.' + key, params);

interface RightsInput {
    statement: '' | ResourceRights['statement'];
    originalAuthor: string;
    permissionSource: string;
}
const emptyRights = (): RightsInput => ({statement: '', originalAuthor: '', permissionSource: ''});
const rightsInput = (rights: ResourceRights | undefined): RightsInput =>
    rights?.statement === 'permission' ? {...rights} : rights ? {...emptyRights(), statement: rights.statement} : emptyRights();
const readInput = (input: RightsInput) =>
    readResourceRights(
        input.statement === 'permission'
            ? {statement: 'permission', originalAuthor: input.originalAuthor.trim(), permissionSource: input.permissionSource.trim()}
            : {statement: input.statement}
    );

/** 一次公开的草稿：发布函数读它；`locked` 是导入时已声明、不能改选的权利（geomorph 转换）。 */
export interface ConsentDraft {
    rights: RightsInput;
    agreed: boolean;
    locked?: ResourceRights;
    /** 作品引用的单件资源；单件资源公开时没有。 */
    resources: WorkResource[] | null;
    /** 某件资源另填的来源，没填的沿用作品那份。 */
    overrides: Record<string, RightsInput>;
    receipts: PublishReceipts;
}
export const newConsentDraft = (options: {defaults?: ResourceRights; locked?: ResourceRights} = {}): ConsentDraft => ({
    rights: rightsInput(options.locked ?? options.defaults),
    agreed: false,
    ...(options.locked ? {locked: options.locked} : {}),
    resources: null,
    overrides: {},
    receipts: newPublishReceipts()
});

/** 提交前读出声明与同意；缺一项就用玩家看得懂的一句话拒绝。 */
export function consentOf(draft: ConsentDraft): {rights: ResourceRights; agreeRedistribution: true} {
    const rights = draft.locked ?? readInput(draft.rights);
    if (!rights) throw Error(text('rightsRequired'));
    if (!draft.agreed) throw Error(text('agreeRequired'));
    return {rights, agreeRedistribution: true};
}
/** 每件资源公开时用的权利：另填了就用另填的，否则用作品那份。 */
function rightsFor(draft: ConsentDraft, rights: ResourceRights) {
    return (id: string) => {
        const own = draft.overrides[id];
        if (!own) return rights;
        const read = readInput(own);
        if (!read) throw Error(text('rightsRequired'));
        return read;
    };
}
/** 先公开作品引用的本机资源，再返回要提交的作品与声明。 */
export async function publishConsentWork<T>(
    draft: ConsentDraft,
    project: T,
    csrf: string,
    signal?: AbortSignal
): Promise<{project: T; consent: {rights: ResourceRights; agreeRedistribution: true}; completed: string[]; rights: Map<string, ResourceRights>}> {
    const stated = statedRights(project);
    if (stated) draft.locked = stated;
    const consent = consentOf(draft);
    if (draft.resources && workResourcesKey(draft.resources) !== workResourcesKey(await workResources(project, signal))) throw Error(text('changed'));
    const published = await publishWorkResources(project, rightsFor(draft, consent.rights), csrf, signal, draft.receipts);
    notifyPublishWarnings(published.warnings);
    return {project: published.project, consent, completed: published.completed, rights: published.rights};
}

function RightsFields({value, onChange, disabled}: {value: RightsInput; onChange: (next: RightsInput) => void; disabled?: boolean}) {
    const id = useId();
    return (
        <div className="grid gap-2">
            <RadioGroup
                value={value.statement}
                disabled={disabled}
                onValueChange={next => onChange({...value, statement: next as RightsInput['statement']})}
                aria-label={text('rightsQuestion')}
            >
                {(['original-author', 'permission'] as const).map(option => (
                    <label key={option} className="flex items-start gap-2 text-ui-sm text-fg-2">
                        <RadioGroupItem value={option} data-publish-rights={option} className="mt-0.5" />
                        <span>{text('rights.' + option)}</span>
                    </label>
                ))}
            </RadioGroup>
            {value.statement === 'permission' && (
                <div className="grid gap-2 pl-6">
                    <label className="grid gap-1 text-ui-sm text-fg-2" htmlFor={id + 'author'}>
                        {text('originalAuthor')}
                        <Input
                            id={id + 'author'}
                            data-publish-original-author=""
                            value={value.originalAuthor}
                            maxLength={resourceRightsLimits.originalAuthor}
                            disabled={disabled}
                            onChange={event => onChange({...value, originalAuthor: event.currentTarget.value})}
                        />
                    </label>
                    <label className="grid gap-1 text-ui-sm text-fg-2" htmlFor={id + 'source'}>
                        {text('permissionSource')}
                        <Input
                            id={id + 'source'}
                            data-publish-permission-source=""
                            value={value.permissionSource}
                            maxLength={resourceRightsLimits.permissionSource}
                            placeholder={text('permissionSourcePlaceholder')}
                            disabled={disabled}
                            onChange={event => onChange({...value, permissionSource: event.currentTarget.value})}
                        />
                    </label>
                    <p className="m-0 text-ui-sm text-fg-3">{text('permissionNote')}</p>
                </div>
            )}
        </div>
    );
}

const lockedText = (rights: ResourceRights) =>
    rights.statement === 'permission'
        ? text('lockedPermission', {author: rights.originalAuthor, source: rights.permissionSource})
        : text('rights.original-author');

/** 权利声明、同意再分发，以及（传了作品时）作品引用的本机资源清单。改动直接写进 `draft`。 */
export function PublishConsentFields({draft, project}: {draft: ConsentDraft; project?: unknown}) {
    useLanguage();
    const [, redraw] = useState(0),
        refresh = () => redraw(value => value + 1);
    const [failure, setFailure] = useState<string | null>(null);
    useEffect(() => {
        if (project === undefined) return;
        const controller = new AbortController(),
            stated = statedRights(project);
        draft.resources = null;
        setFailure(null);
        // 转换出的房间上传前已声明权利，这里只显示。
        if (stated) draft.locked = stated;
        else delete draft.locked;
        refresh();
        workResources(project, controller.signal).then(
            rows => {
                if (!controller.signal.aborted) {
                    draft.resources = rows;
                    refresh();
                }
            },
            error => {
                if (!controller.signal.aborted) setFailure(errorMessage(error));
            }
        );
        return () => controller.abort();
    }, [draft, project]); // eslint-disable-line react-hooks/exhaustive-deps
    const rows = draft.resources ?? [],
        local = rows.filter(row => row.state === 'local'),
        missing = rows.filter(row => row.state === 'missing');
    const publicCount = rows.filter(row => row.state === 'public').length,
        gone = rows.filter(row => row.state === 'gone').length;
    return (
        <section className="grid gap-3" data-publish-consent="" aria-label={text('title')}>
            {project !== undefined && (
                <div className="grid gap-2" data-publish-resources="">
                    {failure && <InlineNotice tone="danger" title={failure} />}
                    {!failure && draft.resources === null && <p className="m-0 text-ui-sm text-fg-3">{text('checking')}</p>}
                    {missing.length > 0 && (
                        <InlineNotice tone="danger" data-publish-missing="" title={text('missing', {names: missing.map(row => row.name).join('、')})} />
                    )}
                    {local.length > 0 && (
                        <>
                            <p className="m-0 font-medium text-fg-1">{text('localHeading')}</p>
                            <ul className="m-0 grid list-none gap-1 p-0">
                                {local.map(row => {
                                    const own = draft.overrides[row.id];
                                    return (
                                        <li key={row.id} data-publish-resource={row.kind} className="grid gap-1 text-ui-sm text-fg-2">
                                            <span className="flex flex-wrap items-center gap-2">
                                                <span className="[overflow-wrap:anywhere]">
                                                    {text('kind.' + row.kind)} · {row.name}
                                                    {row.locations.length ? ' · ' + text('usedIn', {places: row.locations.join('、')}) : ''}
                                                </span>
                                                {!draft.locked && !row.locked && (
                                                    <Button
                                                        variant="link"
                                                        size="sm"
                                                        className="h-auto p-0"
                                                        onClick={() => {
                                                            if (own) delete draft.overrides[row.id];
                                                            else draft.overrides[row.id] = rightsInput(row.stored);
                                                            refresh();
                                                        }}
                                                    >
                                                        {own ? text('sameAsWork') : text('otherSource')}
                                                    </Button>
                                                )}
                                            </span>
                                            {own && (
                                                <div className="pl-3">
                                                    <RightsFields
                                                        value={own}
                                                        onChange={next => {
                                                            draft.overrides[row.id] = next;
                                                            refresh();
                                                        }}
                                                    />
                                                </div>
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        </>
                    )}
                    {publicCount > 0 && <p className="m-0 text-ui-sm text-fg-3">{text('publicCount', {count: publicCount})}</p>}
                    {gone > 0 && <p className="m-0 text-ui-sm text-fg-3">{text('goneCount', {count: gone})}</p>}
                </div>
            )}
            <fieldset className="m-0 grid gap-2 border-0 p-0">
                <legend className="mb-1 text-ui-sm font-medium text-fg-2">{text('rightsQuestion')}</legend>
                {draft.locked ? (
                    <p className="m-0 text-ui-sm text-fg-2" data-publish-rights-locked="">
                        {lockedText(draft.locked)}
                    </p>
                ) : (
                    <RightsFields
                        value={draft.rights}
                        onChange={next => {
                            draft.rights = next;
                            refresh();
                        }}
                    />
                )}
            </fieldset>
            <label className="flex items-start gap-2 text-ui-sm text-fg-2">
                <Checkbox
                    data-publish-agree=""
                    checked={draft.agreed}
                    onCheckedChange={checked => {
                        draft.agreed = checked === true;
                        refresh();
                    }}
                    aria-label={text('agree')}
                />
                <span>{text('agree')}</span>
            </label>
        </section>
    );
}

/** 单独公开一件资源（「我的声音」、动作选择器、「我的模型」）：同一份表单，返回声明；取消时返回 null。 */
export function showResourcePublishDialog(signal: AbortSignal, {name, stored}: {name: string; stored?: ResourceRights}): Promise<ResourceRights | null> {
    return openDialogShell<ResourceRights>(signal, finish => <ResourcePublish name={name} stored={stored} finish={finish} />, {size: 'md'});
}
function ResourcePublish({name, stored, finish}: {name: string; stored?: ResourceRights; finish: (rights: ResourceRights | null) => void}) {
    useLanguage();
    const [draft] = useState(() => newConsentDraft({...(stored ? {defaults: stored} : {})})),
        [failure, setFailure] = useState<string | null>(null);
    return (
        <DialogShellBody
            title={text('resourceTitle', {name})}
            bodyClassName="grid content-start gap-3"
            primary={{
                label: text('publish'),
                onClick: () => {
                    try {
                        finish(consentOf(draft).rights);
                    } catch (error) {
                        setFailure(errorMessage(error));
                    }
                },
                data: {'data-publish-confirm': ''}
            }}
        >
            <PublishConsentFields draft={draft} />
            {failure && <InlineNotice tone="danger" title={failure} />}
        </DialogShellBody>
    );
}
