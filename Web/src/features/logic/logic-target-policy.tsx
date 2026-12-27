import {useState, type ReactNode} from 'react';
import type {JsonValue} from '../../forge/contracts.ts';
import {graphEnumSets} from '../../forge/generated/wire.ts';
import type {RecipientPolicy} from '../../forge/target-contracts.ts';
import {validateRecipientPolicy} from '../../forge/target-schema.ts';
import {logicText as text} from './logic-copy.ts';
import {t} from '../../shared/i18n/i18n.ts';
import {cn} from '../../shared/lib/utils.ts';
import {DialogShell} from '../../shared/editor/dialog-shell.tsx';
import type {MenuAction} from '../../shared/ui/menu.tsx';
import {Button} from '../../shared/ui/button.tsx';
import {Input, Textarea} from '../../shared/ui/input.tsx';
import {NumberField} from '../../shared/ui/number-field.tsx';
import {PanelBody, PanelSection, PanelWarning, SummaryRow} from '../../shared/ui/panel-section.tsx';
import {PropertyRow} from '../../shared/ui/property-row.tsx';
import {SelectField} from '../../shared/ui/select.tsx';
import {MultiChoiceField, RowMenu, logicDialogCap, useInDialog} from './logic-structured-fields.tsx';
import {formatVersion} from '../../forge/forge-version.ts';

// 目标筛选（相对谁判断关系、种类、关系、生命状态、标签、顺序与数量）：侧栏里一行摘要「敌对 · 存活 · 由近到远」，
// 改在弹窗里，即改即生效；已经在弹窗里（模板、挂载的值）就地展开，不叠第二层。

interface PolicyProps {
    value: JsonValue | undefined;
    label: string;
    /** 弹窗标题的「对象 · 」那一半，例如卡片名。 */
    title: string;
    help?: string;
    menu?: readonly MenuAction[];
    disabled: boolean;
    onChange: (value: JsonValue) => void;
    onError: (error: unknown) => void;
}

const readPolicy = (value: JsonValue | undefined): RecipientPolicy | undefined => {
    try {
        return validateRecipientPolicy(value);
    } catch {
        return undefined;
    }
};
const starter: RecipientPolicy = {
    schemaVersion: formatVersion,
    anchor: 'owner',
    kinds: 'any',
    relations: ['hostile'],
    lifeStates: ['alive'],
    requireTags: [],
    excludeTags: [],
    sort: 'stable-id',
    maxTargets: 256
};

/** 一句话说出筛的是谁：关系、生命状态、顺序，限了数量再加上数量。 */
function policySummary(policy: RecipientPolicy): string {
    return [
        policy.relations.map(relation => t('logic.relation.' + relation)).join(t('glance.listSeparator')),
        policy.lifeStates.map(state => t('logic.life.' + state)).join(t('glance.listSeparator')),
        ...(policy.kinds === 'any'
            ? []
            : [
                  policy.kinds.length === 1 && ['player', 'enemy'].includes(policy.kinds[0])
                      ? t('logic.kindFilter.' + policy.kinds[0])
                      : t('logic.kindFilter.custom')
              ]),
        ...(policy.sort === 'stable-id' ? [] : [t('logic.sort.' + policy.sort)]),
        ...(policy.maxTargets < 256 ? [t('logic.policyAtMost', {count: policy.maxTargets})] : [])
    ].join(' · ');
}

export function LogicTargetPolicy({value, label, title, help, menu, disabled, onChange, onError}: PolicyProps) {
    const [open, setOpen] = useState(false),
        inDialog = useInDialog();
    const policy = readPolicy(value);
    const editor = <PolicyEditor value={value} policy={policy} disabled={disabled} onChange={onChange} onError={onError} />;
    if (inDialog)
        return (
            <PanelSection title={label} help={help} data-target-policy="">
                {editor}
            </PanelSection>
        );
    return (
        <div className="flex min-w-0 items-center gap-0.5" data-target-policy="">
            <SummaryRow
                className={cn('w-auto flex-1', menu?.length && 'mr-0')}
                label={label}
                value={policy ? policySummary(policy) : text('policyUnset')}
                tone={policy ? 'default' : 'warn'}
                onClick={() => setOpen(true)}
            />
            {menu && menu.length > 0 && <RowMenu actions={menu} label={t('editorShell.moreActions')} />}
            <DialogShell open={open} onOpenChange={setOpen} size="md" className={logicDialogCap} title={title + ' · ' + label}>
                {editor}
            </DialogShell>
        </div>
    );
}

function PolicyEditor({
    value,
    policy,
    disabled,
    onChange,
    onError
}: {
    value: JsonValue | undefined;
    policy: RecipientPolicy | undefined;
    disabled: boolean;
    onChange: (value: JsonValue) => void;
    onError: (error: unknown) => void;
}) {
    const write = (next: RecipientPolicy) => {
        try {
            onChange(JSON.parse(JSON.stringify(validateRecipientPolicy(next))));
            return true;
        } catch (error) {
            onError(error);
            return false;
        }
    };
    if (!policy)
        return (
            <div className="grid gap-2">
                <PanelWarning>{text('policyStart')}</PanelWarning>
                <Button className="w-fit" size="sm" variant="outline" disabled={disabled} onClick={() => write(starter)}>
                    {text('policyCreate')}
                </Button>
                {value !== undefined && (
                    <Textarea
                        className="font-mono"
                        aria-label={text('technical')}
                        key={JSON.stringify(value)}
                        disabled={disabled}
                        defaultValue={JSON.stringify(value, null, 2)}
                        onBlur={event => {
                            try {
                                write(JSON.parse(event.currentTarget.value));
                            } catch (error) {
                                onError(error);
                            }
                        }}
                    />
                )}
            </div>
        );
    const current = policy,
        patch = (changes: Partial<RecipientPolicy>) => write({...current, ...changes});
    const kind = current.kinds === 'any' ? 'any' : current.kinds.length === 1 && ['player', 'enemy'].includes(current.kinds[0]) ? current.kinds[0] : 'custom';
    const tags = (key: 'kinds' | 'requireTags' | 'excludeTags'): ReactNode => (
        <Input
            inline
            className="font-mono"
            key={JSON.stringify(current[key])}
            disabled={disabled}
            defaultValue={listText(current[key])}
            onBlur={event => {
                const list = [
                    ...new Set(
                        event.target.value
                            .split(',')
                            .map(entry => entry.trim())
                            .filter(Boolean)
                    )
                ];
                if (!patch(key === 'kinds' ? {kinds: list.length ? list : 'any'} : {[key]: list})) event.currentTarget.value = listText(current[key]);
            }}
            onKeyDown={event => {
                if (event.key === 'Enter') event.currentTarget.blur();
            }}
        />
    );
    return (
        <PanelBody>
            <PanelSection>
                <PropertyRow label={text('policyAnchor')}>
                    <SelectField
                        inline
                        label={text('policyAnchor')}
                        disabled={disabled}
                        value={current.anchor}
                        onValueChange={anchor => patch({anchor: anchor as RecipientPolicy['anchor']})}
                        items={graphEnumSets.recipient_anchor.map(entry => ({value: entry, label: t('logic.anchor.' + entry)}))}
                    />
                </PropertyRow>
                <PropertyRow label={text('policyKinds')}>
                    <SelectField
                        inline
                        label={text('policyKinds')}
                        disabled={disabled}
                        value={kind}
                        onValueChange={next => {
                            if (next !== 'custom') patch({kinds: next === 'any' ? 'any' : [next]});
                        }}
                        items={['any', 'player', 'enemy', ...(kind === 'custom' ? ['custom'] : [])].map(entry => ({
                            value: entry,
                            label: t('logic.kindFilter.' + entry)
                        }))}
                    />
                </PropertyRow>
                <PropertyRow label={text('policyRelations')}>
                    <MultiChoiceField
                        members={graphEnumSets.recipient_relation}
                        required
                        disabled={disabled}
                        value={[...current.relations]}
                        memberLabel={relation => t('logic.relation.' + relation)}
                        onChange={next => {
                            if (Array.isArray(next) && next.length) patch({relations: next as RecipientPolicy['relations']});
                        }}
                    />
                </PropertyRow>
                <PropertyRow label={text('policyLife')}>
                    <MultiChoiceField
                        members={graphEnumSets.recipient_life_state}
                        required
                        disabled={disabled}
                        value={[...current.lifeStates]}
                        memberLabel={state => t('logic.life.' + state)}
                        onChange={next => {
                            if (Array.isArray(next) && next.length) patch({lifeStates: next as RecipientPolicy['lifeStates']});
                        }}
                    />
                </PropertyRow>
                <PropertyRow label={text('policySort')}>
                    <SelectField
                        inline
                        label={text('policySort')}
                        disabled={disabled}
                        value={current.sort}
                        onValueChange={sort => patch({sort: sort as RecipientPolicy['sort']})}
                        items={graphEnumSets.recipient_sort.map(entry => ({value: entry, label: t('logic.sort.' + entry)}))}
                    />
                </PropertyRow>
                <PropertyRow label={text('policyLimit')} help={text('policyLimitHelp')}>
                    <NumberField
                        inline
                        min={1}
                        max={256}
                        step={1}
                        format={{maximumFractionDigits: 0}}
                        disabled={disabled}
                        value={current.maxTargets}
                        onValueChange={next => {
                            if (next !== null) patch({maxTargets: next});
                        }}
                    />
                </PropertyRow>
            </PanelSection>
            <PanelSection
                title={text('policyTags')}
                collapsible
                defaultOpen={kind === 'custom' || current.requireTags.length > 0 || current.excludeTags.length > 0}
            >
                <PropertyRow label={t('logic.policyField.kinds')}>{tags('kinds')}</PropertyRow>
                <PropertyRow label={t('logic.policyField.requireTags')}>{tags('requireTags')}</PropertyRow>
                <PropertyRow label={t('logic.policyField.excludeTags')}>{tags('excludeTags')}</PropertyRow>
            </PanelSection>
        </PanelBody>
    );
}
function listText(value: 'any' | readonly string[]) {
    return value === 'any' ? '' : value.join(', ');
}
