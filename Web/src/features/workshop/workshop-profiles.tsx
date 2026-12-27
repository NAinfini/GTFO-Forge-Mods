/** 「射击预设」：一把枪的具名数值预设（射击间隔、散布、霰弹锥角与四项后坐力）。一张表：每行一份预设，第一行固定是这把枪的原版值，
 *  列是名字和八个数。只按原生类型（Single / Int32）拒绝存不下的数，超出原版常见范围只提示、照常写入。
 *  没有预设时「数值」页上是一行带「新建预设」的提示，这张表只在已有预设时打开；导出时每份预设成为一个运行资源，行为里的「武器属性档案」卡按名字选用（forge/weapon/weapon-property-profiles.ts）。 */
import * as React from 'react';
import {RotateCcw, Trash2} from 'lucide-react';
import {IconButton} from '../../shared/ui/button.tsx';
import {FieldHelp} from '../../shared/ui/field-help.tsx';
import {PanelWarning} from '../../shared/ui/panel-section.tsx';
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from '../../shared/ui/table.tsx';
import {t} from '../../shared/i18n/i18n.ts';
import {editorField} from '../../shared/editor/inspector.tsx';
import {weaponField, weaponFieldHelp, weaponUnitText} from '../../forge/equipment/weapon-fields.ts';
import {
    createWeaponProfile,
    weaponProfileCurrentValues,
    weaponProfileFieldInteger,
    weaponProfileFieldKeys,
    weaponProfileFieldLabel,
    weaponProfileGroups,
    weaponProfileValueHint,
    weaponProfileVanillaValues
} from '../../forge/equipment/weapon-profiles.ts';
import {
    weaponPropertyProfileLimit,
    weaponPropertyProfileNameLength,
    weaponPropertyProfileValueValid,
    type WeaponPropertyProfile,
    type WeaponPropertyProfileField
} from '../../forge/weapon/weapon-property-profiles.ts';
import type {WorkshopCatalog, WorkshopState, WorkshopTemplate} from './workshop-types.ts';
import {CommitText, StatNumber, useCommitNumber} from './workshop-number.tsx';
import {formatNumber} from '../../shared/i18n/format.ts';

const FORMAT: Intl.NumberFormatOptions = {useGrouping: false, maximumSignificantDigits: 9};
const shown = (value: number | undefined) => (value === undefined ? '—' : formatNumber(value, FORMAT));
const columns = weaponProfileGroups.flatMap(group => group.fields);

type Props = {catalog: WorkshopCatalog; template: WorkshopTemplate; state: WorkshopState; disabled: boolean; onChange: (next: WorkshopState) => void};

/** 写回预设列表：空表不留在作品里。 */
export const withProfiles = (state: WorkshopState, profiles: WeaponPropertyProfile[]): WorkshopState => {
    const {propertyProfiles: _removed, ...rest} = state;
    return profiles.length ? {...rest, propertyProfiles: profiles} : rest;
};

/** 弹窗标题栏上的「＋」：照这把枪现在的数新加一份。 */
export function addWeaponProfile(catalog: WorkshopCatalog, template: WorkshopTemplate, state: WorkshopState): WorkshopState {
    const profiles = state.propertyProfiles ?? [];
    if (profiles.length >= weaponPropertyProfileLimit) return state;
    return withProfiles(state, [
        ...profiles,
        createWeaponProfile(profiles, weaponProfileCurrentValues(catalog, template, state), weaponProfileVanillaValues(catalog, template))
    ]);
}
export const weaponProfilesFull = (state: WorkshopState) => (state.propertyProfiles?.length ?? 0) >= weaponPropertyProfileLimit;

export function WorkshopProfiles({catalog, template, state, disabled, onChange}: Props) {
    const profiles = state.propertyProfiles ?? [];
    const vanilla = React.useMemo(() => weaponProfileVanillaValues(catalog, template), [catalog, template]);
    const [drafts, setDrafts] = React.useState<Record<string, string | undefined>>({});
    const report = React.useCallback(
        (cell: string, problem: string | undefined) => setDrafts(current => (current[cell] === problem ? current : {...current, [cell]: problem})),
        []
    );
    const update = (id: string, change: (profile: WeaponPropertyProfile) => WeaponPropertyProfile) =>
        onChange(
            withProfiles(
                state,
                profiles.map(profile => (profile.id === id ? change(profile) : profile))
            )
        );
    const remove = (id: string) =>
        onChange(
            withProfiles(
                state,
                profiles.filter(profile => profile.id !== id)
            )
        );
    const hints = [
        ...new Set(
            profiles.flatMap(profile =>
                columns.flatMap(field => {
                    const hint = weaponProfileValueHint(catalog, profile, field, profile.values[field]);
                    return hint ? [profile.name + ' · ' + hint] : [];
                })
            )
        )
    ];
    const problems = [...new Set(Object.values(drafts).filter((problem): problem is string => !!problem))];
    return (
        <div className="grid min-w-0 gap-2" data-workshop-profiles={profiles.length} {...editorField('profiles')}>
            <Table className="workshop-profiles-table min-w-[56rem] table-fixed" containerProps={{className: 'overflow-x-auto'}}>
                <caption className="sr-only">{t('workshop.profiles.title')}</caption>
                <colgroup>
                    <col className="w-44" />
                    {columns.map(field => (
                        <col key={field} />
                    ))}
                    <col className="w-9" />
                </colgroup>
                <TableHeader>
                    <TableRow className="hover:bg-transparent">
                        <TableHead className="pl-0">
                            <span className="flex items-center gap-0.5">
                                {t('workshop.profiles.name')}
                                <FieldHelp text={t('workshop.profiles.nameHelp')} />
                            </span>
                        </TableHead>
                        {columns.map(field => {
                            const label = weaponProfileFieldLabel(field);
                            return (
                                <TableHead key={field} className="h-auto py-2 align-bottom">
                                    <span className="flex min-w-0 items-end gap-0.5">
                                        <span className="line-clamp-2 min-w-0 whitespace-normal break-words text-ui-sm leading-tight" title={label}>
                                            {label}
                                        </span>
                                        <FieldHelp text={weaponFieldHelp(weaponField('weapon.' + field))} />
                                    </span>
                                </TableHead>
                            );
                        })}
                        <TableHead>
                            <span className="sr-only">{t('workshop.profiles.remove', {name: ''})}</span>
                        </TableHead>
                    </TableRow>
                </TableHeader>
                <TableBody>
                    <TableRow data-profile-vanilla-row="" className="hover:bg-transparent">
                        <TableHead scope="row" className="pl-0 text-ui-sm font-normal text-fg-3">
                            {t('workshop.profiles.vanillaRow')}
                        </TableHead>
                        {columns.map(field => (
                            <TableCell key={field} data-profile-vanilla={field} className="font-mono text-ui-sm text-fg-3 tabular-nums">
                                {shown(vanilla[field])}
                            </TableCell>
                        ))}
                        <TableCell />
                    </TableRow>
                    {profiles.map(profile => (
                        <ProfileRow
                            key={profile.id}
                            profile={profile}
                            profiles={profiles}
                            vanilla={vanilla}
                            disabled={disabled}
                            onReport={report}
                            onChange={change => update(profile.id, change)}
                            onRemove={() => remove(profile.id)}
                        />
                    ))}
                </TableBody>
            </Table>
            {weaponProfilesFull(state) && <PanelWarning>{t('workshop.profiles.full', {count: weaponPropertyProfileLimit})}</PanelWarning>}
            {problems.map(problem => (
                <PanelWarning key={problem} tone="danger">
                    {problem}
                </PanelWarning>
            ))}
            {hints.map(hint => (
                <PanelWarning key={hint} tone="info" data-profile-hint="">
                    {hint}
                </PanelWarning>
            ))}
        </div>
    );
}

/** 一份预设一行：名字、八格数（改过的格子悬停可恢复成原版值）、删除。 */
function ProfileRow({
    profile,
    profiles,
    vanilla,
    disabled,
    onReport,
    onChange,
    onRemove
}: {
    profile: WeaponPropertyProfile;
    profiles: readonly WeaponPropertyProfile[];
    vanilla: Partial<Record<WeaponPropertyProfileField, number>>;
    disabled: boolean;
    onReport: (cell: string, problem: string | undefined) => void;
    onChange: (change: (profile: WeaponPropertyProfile) => WeaponPropertyProfile) => void;
    onRemove: () => void;
}) {
    const taken = new Set(profiles.filter(row => row.id !== profile.id).map(row => row.name));
    const nameProblem = (draft: string) => !draft.trim() || draft.trim().length > weaponPropertyProfileNameLength || taken.has(draft.trim());
    const setValue = (field: WeaponPropertyProfileField, value: number) => onChange(current => ({...current, values: {...current.values, [field]: value}}));
    React.useEffect(
        () => () => {
            for (const field of columns) onReport(profile.id + ':' + field, undefined);
        },
        [profile.id, onReport]
    );
    return (
        <TableRow data-profile={profile.id} className="hover:bg-transparent">
            <TableCell className="pl-0">
                <CommitText
                    value={profile.name}
                    disabled={disabled}
                    maxLength={weaponPropertyProfileNameLength}
                    invalid={nameProblem}
                    aria-label={t('workshop.profiles.name')}
                    onCommit={name => onChange(current => ({...current, name: name.trim()}))}
                />
            </TableCell>
            {columns.map(field => (
                <TableCell key={field} className="align-top">
                    <ProfileCell
                        profile={profile.id}
                        field={field}
                        value={profile.values[field]}
                        base={vanilla[field]}
                        disabled={disabled}
                        onCommit={value => setValue(field, value)}
                        onProblem={onReport}
                    />
                </TableCell>
            ))}
            <TableCell className="pr-0 align-top">
                <IconButton
                    variant="destructive-ghost"
                    size="icon-sm"
                    label={t('workshop.profiles.remove', {name: profile.name})}
                    icon={<Trash2 />}
                    disabled={disabled}
                    onClick={onRemove}
                    data-action="remove-profile"
                />
            </TableCell>
        </TableRow>
    );
}

/** 一格预设数值：失焦或回车提交；清空回到原版值；原生类型存不下的数留在草稿里、标红并写在表下。 */
function ProfileCell({
    profile,
    field,
    value,
    base,
    disabled,
    onCommit,
    onProblem
}: {
    profile: string;
    field: WeaponPropertyProfileField;
    value: number;
    base: number | undefined;
    disabled: boolean;
    onCommit: (value: number) => void;
    onProblem: (cell: string, problem: string | undefined) => void;
}) {
    const label = weaponProfileFieldLabel(field),
        integer = weaponProfileFieldInteger(field),
        changed = base !== undefined && value !== base;
    const input = useCommitNumber(
        value,
        next => {
            const committed = next ?? base;
            if (committed !== undefined) onCommit(committed);
        },
        next =>
            next === undefined
                ? base === undefined
                    ? t('workshop.profiles.problem.empty', {field: label})
                    : undefined
                : weaponPropertyProfileValueValid(field, next)
                  ? undefined
                  : t('workshop.validation.number', {label, kind: t(integer ? 'workshop.validation.integer' : 'workshop.validation.numeric')})
    );
    React.useEffect(() => onProblem(profile + ':' + field, input.problem), [profile, field, input.problem, onProblem]);
    return (
        <span className="group/cell flex min-w-0 items-center gap-0.5" data-profile-row={field} data-changed={changed || undefined} title={input.problem}>
            {changed && <span aria-hidden="true" className="size-1.5 shrink-0 rounded-full bg-accent" />}
            <span className="min-w-0 flex-1">
                <StatNumber
                    id={'profile-' + profile + '-' + weaponProfileFieldKeys[field]}
                    aria-label={label}
                    value={input.value}
                    onValueChange={input.onValueChange}
                    onValueCommitted={input.onValueCommitted}
                    pending={input.pending}
                    refused={input.refused}
                    invalid={!!input.problem}
                    disabled={disabled}
                    step={integer ? 1 : undefined}
                    unit={weaponUnitText(weaponField('weapon.' + field).unit)}
                    format={FORMAT}
                    data={{'data-profile-field': field}}
                />
            </span>
            {changed && base !== undefined && (
                <IconButton
                    variant="destructive-ghost"
                    size="icon-xs"
                    className="opacity-0 group-hover/cell:opacity-100 group-focus-within/cell:opacity-100 pointer-coarse:opacity-100"
                    label={t('workshop.diff.resetField', {field: label})}
                    icon={<RotateCcw />}
                    disabled={disabled}
                    onClick={() => onCommit(base)}
                />
            )}
        </span>
    );
}
