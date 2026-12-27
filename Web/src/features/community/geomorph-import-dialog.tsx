import {useRef, useState} from 'react';
import {DialogShellBody, openDialogShell, type DialogAction} from '../../shared/editor/dialog-shell.tsx';
import {Checkbox} from '../../shared/ui/checkbox.tsx';
import {InlineNotice} from '../../shared/ui/inline-notice.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {Input} from '../../shared/ui/input.tsx';
import {RadioGroup, RadioGroupItem} from '../../shared/ui/radio-group.tsx';
import {ApiError, requestJson} from '../../shared/api/api.ts';
import {errorBody} from '../../shared/api/response-error.ts';
import {apiPath} from '../../forge/api-contract.ts';
import {importGlbModel, importModelErrorText} from '../model-workshop/model-import.ts';
import {ImportedModelError} from '../../forge/imported-model-format.ts';
import {failureText} from '../../shared/api/community-resources.ts';
import {isRecord} from '../../forge/json.ts';
import {base64ToBytes} from '../../forge/base64.ts';
import type {CommunityModelOrigin} from '../../forge/community-model.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {geomorphRoomDocument, type GeomorphImportPlan} from '../../forge/room/geomorph-import.ts';
import type {ResourceRights} from '../../forge/resource-rights.ts';
import {emptyRoomArchive, makeRoomRecord} from '../../forge/room/room-library-model.ts';
import {loadRoomComponentCatalog} from '../../forge/room/room-component-catalog.ts';
import {workStorage} from '../../shared/host-ports.ts';

const text = (key: string, params?: Record<string, unknown>) => t('community.geomorph.' + key, params);
const list = (names: readonly string[]) => names.join(text('separator'));
type Converted = GeomorphImportPlan & {modelFiles: {id: string; revision: string; glb: string; origin: CommunityModelOrigin}[]};
const refusals = ['no-asset-bundle', 'foreign-script', 'unreadable', 'no-room'];
/** The terms version the confirmation page states (Server/publication/geomorph-import.cts `Consent`). */
const termsVersion = 1;

/** 导入一个别人发布的 geomorph 包：先在这里确认权利和条款，再上传；服务器按单个房间块转换，转换完就删掉原包，结果存进「我的房间」和「我的模型」。
 *  返回保存了几间房间；取消时返回 null。 */
export function showGeomorphImportDialog(signal: AbortSignal, csrf: string): Promise<number | null> {
    return openDialogShell<number>(signal, (finish, lifetime) => <GeomorphImport finish={finish} csrf={csrf} signal={lifetime} />, {size: 'lg'});
}

/** 上传包和确认内容：确认放在请求头里，服务器在读包之前先核对。 */
async function convert(file: File, consent: {rights: ResourceRights; models: boolean}, csrf: string, signal: AbortSignal): Promise<Converted> {
    const header = btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify({terms: termsVersion, ...consent}))))
        .replaceAll('+', '-')
        .replaceAll('/', '_')
        .replace(/=+$/, '');
    try {
        const body = await requestJson(apiPath('community/geomorph-imports'), {
            method: 'POST',
            headers: {'Content-Type': 'application/zip', 'X-Geomorph-Consent': header, 'X-CSRF-Token': csrf},
            body: file,
            signal
        });
        if (!isRecord(body) || !Array.isArray(body.rooms) || !Array.isArray(body.modelFiles)) throw Error(text('failed'));
        return body as unknown as Converted;
    } catch (error) {
        if (error instanceof ApiError && error.code === 'GEOMORPH_REFUSED') {
            const report = await errorBody(error.response);
            const refusal = isRecord(report) && isRecord(report.error) ? report.error : {};
            // 服务器的 detail 是包内部的英文路径和脚本名，不是给作者看的：只显示按原因写好的说明。
            const reason = typeof refusal.reason === 'string' && refusals.includes(refusal.reason) ? refusal.reason : 'unreadable';
            throw Error(text('refused.' + reason));
        }
        throw error;
    }
}

/** 把转换结果存进本机：模型各自存成「我的模型」里的一件（本机转换一次，编号随之换成本机的；服务器签发的来源记录随模型一起存，以后上传时带回），房间按这些编号写成「我的房间」。 */
async function keep(plan: Converted, rights: ResourceRights, signal: AbortSignal): Promise<number> {
    // 房间记录要按零件目录核对：社区页本身不预载它。
    await loadRoomComponentCatalog(signal);
    const local = new Map<string, {id: string; revision: string}>();
    for (const file of plan.modelFiles) {
        const name = plan.models.find(model => model.id === file.id)?.name ?? 'model';
        const work = await importGlbModel(new File([base64ToBytes(file.glb)], name + '.glb', {type: 'model/gltf-binary'}), file.origin);
        const part = work.parts[0]?.source;
        if (part?.kind !== 'imported') throw Error(text('failed'));
        local.set(file.id, {id: part.reference.id, revision: part.reference.revision});
    }
    const store = await workStorage().rooms.open();
    try {
        for (const planned of plan.rooms) {
            const room = structuredClone(planned);
            for (const model of room.models) Object.assign(model, local.get(model.id) ?? {});
            const record = await makeRoomRecord(await geomorphRoomDocument(room, room.name, local.size > 0 && room.models.length > 0, rights));
            await store.import({...emptyRoomArchive(), rooms: [record], heads: [structuredClone(record.reference)]});
        }
    } finally {
        store.close();
    }
    return plan.rooms.length;
}

function GeomorphImport({finish, csrf, signal}: {finish: (count: number | null) => void; csrf: string; signal: AbortSignal}) {
    useLanguage();
    const [result, setResult] = useState<Converted | null>(null),
        [fileName, setFileName] = useState('');
    const [busy, setBusy] = useState(false),
        [failure, setFailure] = useState<string | null>(null);
    const [termsAgreed, setTermsAgreed] = useState(false),
        [modelsAgreed, setModelsAgreed] = useState(false),
        [statement, setStatement] = useState<ResourceRights['statement'] | ''>('');
    const [author, setAuthor] = useState(''),
        [source, setSource] = useState('');
    const input = useRef<HTMLInputElement>(null);
    const rights: ResourceRights | null =
        statement === 'original-author'
            ? {statement}
            : statement === 'permission' && author.trim() && source.trim()
              ? {statement, originalAuthor: author.trim(), permissionSource: source.trim()}
              : null;
    const fail = (error: unknown) => {
        console.error('Geomorph import failed:', error);
        setFailure(error instanceof ImportedModelError ? importModelErrorText(error) : failureText(error));
    };
    async function upload(file: File) {
        if (!rights) return;
        setBusy(true);
        setFailure(null);
        setFileName(file.name);
        try {
            const converted = await convert(file, {rights, models: modelsAgreed}, csrf, signal);
            await keep(converted, rights, signal);
            setResult(converted);
        } catch (error) {
            if (!signal.aborted) fail(error);
        } finally {
            setBusy(false);
        }
    }
    const notes = result?.notes;
    const primary: DialogAction = result
        ? {label: text('done'), onClick: () => finish(result.rooms.length), data: {'data-geomorph-done': ''}}
        : {
              label: busy ? text('converting') : text('upload'),
              disabled: !rights || !termsAgreed || busy,
              disabledReason: text(rights ? 'termsFirst' : 'rightsFirst'),
              onClick: () => input.current?.click(),
              data: {'data-geomorph-pick': ''}
          };
    return (
        <DialogShellBody
            title={text('title')}
            primary={primary}
            note={fileName ? <span className="truncate">{fileName}</span> : undefined}
            bodyClassName="grid content-start gap-4"
        >
            {!result && (
                <div className="grid gap-3" data-geomorph-panel="confirm">
                    <fieldset className="m-0 grid gap-2 border-0 p-0">
                        <legend className="mb-1 text-ui-sm font-medium text-fg-2">{text('rightsQuestion')}</legend>
                        <RadioGroup
                            value={statement}
                            onValueChange={value => setStatement(value as ResourceRights['statement'])}
                            aria-label={text('rightsQuestion')}
                        >
                            {(['original-author', 'permission'] as const).map(option => (
                                <label key={option} className="flex items-start gap-2 text-ui-sm text-fg-2">
                                    <RadioGroupItem value={option} data-geomorph-rights={option} className="mt-0.5" />
                                    <span>{text('rights.' + option)}</span>
                                </label>
                            ))}
                        </RadioGroup>
                    </fieldset>
                    {statement === 'permission' && (
                        <div className="grid gap-2">
                            <label className="grid gap-1 text-ui-sm text-fg-2">
                                {text('originalAuthor')}
                                <Input data-geomorph-author value={author} onChange={event => setAuthor(event.currentTarget.value)} />
                            </label>
                            <label className="grid gap-1 text-ui-sm text-fg-2">
                                {text('permissionSource')}
                                <Input
                                    data-geomorph-source
                                    value={source}
                                    maxLength={500}
                                    placeholder={text('permissionSourcePlaceholder')}
                                    onChange={event => setSource(event.currentTarget.value)}
                                />
                            </label>
                        </div>
                    )}
                    <label className="flex items-start gap-2 text-ui-sm text-fg-2">
                        <Checkbox data-geomorph-models-agree checked={modelsAgreed} onCheckedChange={setModelsAgreed} aria-label={text('modelsAgree')} />
                        <span>{text('modelsAgree')}</span>
                        <FieldHelp text={text('modelsHelp')} />
                    </label>
                    <label className="flex items-start gap-2 text-ui-sm text-fg-2">
                        <Checkbox data-geomorph-terms checked={termsAgreed} onCheckedChange={setTermsAgreed} aria-label={text('terms')} />
                        <span>{text('terms')}</span>
                    </label>
                    <input
                        ref={input}
                        type="file"
                        accept=".zip,application/zip"
                        data-geomorph-file
                        hidden
                        onChange={event => {
                            const picked = event.target.files?.[0];
                            event.target.value = '';
                            if (picked) void upload(picked);
                        }}
                    />
                </div>
            )}
            {result && (
                <div className="grid min-w-0 gap-3" data-geomorph-panel="report">
                    <div data-geomorph-summary="" className="grid gap-1 rounded-control border border-line bg-raised px-3 py-2 text-ui-sm">
                        <strong className="text-fg-1">
                            {result.package.name} {result.package.version}
                        </strong>
                        <span className="text-fg-2">{text('saved', {rooms: result.rooms.length, models: result.modelFiles.length})}</span>
                    </div>
                    <ul className="m-0 grid min-w-0 list-none gap-2 p-0">
                        {result.rooms.map(room => (
                            <li
                                key={room.tile}
                                data-geomorph-room={room.tile}
                                className="grid min-w-0 gap-1 rounded-control border border-line px-3 py-2 text-ui-sm"
                            >
                                <div className="flex items-center gap-2">
                                    <span className="min-w-0 flex-1 truncate font-medium text-fg-1">{room.name}</span>
                                    <span className="shrink-0 text-fg-3" data-geomorph-placed="">
                                        {text('placed', {placed: room.placed, total: room.total})}
                                    </span>
                                </div>
                                {room.drops.length === 0 ? (
                                    <span className="text-fg-3">{text('nothingDropped')}</span>
                                ) : (
                                    <ul className="m-0 grid min-w-0 list-none gap-1 p-0 text-fg-2">
                                        {room.drops.map(drop => (
                                            <li key={drop.kind} data-geomorph-drop={drop.kind} className="min-w-0">
                                                <span className="font-medium text-fg-1">{text('drop.' + drop.kind)}</span> · {drop.count}
                                                <span className="block truncate text-fg-3" title={drop.names.join('\n')}>
                                                    {list(drop.names.slice(0, 6))}
                                                    {drop.names.length > 6 ? ' …' : ''}
                                                </span>
                                            </li>
                                        ))}
                                    </ul>
                                )}
                            </li>
                        ))}
                    </ul>
                    {notes && (notes.dlls.length > 0 || notes.otherPrefabs.length > 0 || notes.rejected.length > 0) && (
                        <ul className="m-0 grid list-none gap-1 p-0 text-ui-sm text-fg-2" data-geomorph-notes="">
                            {notes.dlls.length > 0 && <li data-geomorph-note="dll">{text('dlls', {names: list(notes.dlls)})}</li>}
                            {notes.rejected.length > 0 && (
                                <li data-geomorph-note="rejected">
                                    {text('rejectedTiles', {
                                        names: list(notes.rejected.map(row => row.name + (row.code === 'foreign-script' ? ' (' + row.detail + ')' : '')))
                                    })}
                                </li>
                            )}
                            {notes.otherPrefabs.length > 0 && <li data-geomorph-note="other">{text('otherPrefabs', {names: list(notes.otherPrefabs)})}</li>}
                        </ul>
                    )}
                    <span className="text-ui-sm text-fg-3">{text('removeHint')}</span>
                </div>
            )}
            {failure && <InlineNotice tone="danger" title={text('failed')} description={failure} />}
        </DialogShellBody>
    );
}
