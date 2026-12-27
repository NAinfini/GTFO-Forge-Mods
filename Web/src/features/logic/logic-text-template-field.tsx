import {graphEnumSets, type GraphResourceKind} from '../../forge/generated/wire.ts';
import {useContext} from 'react';
import {Braces} from 'lucide-react';
import type {ForgeGraphNode, JsonValue} from '../../forge/contracts.ts';
import {enumMemberName, nodeOptionLabel} from '../../forge/logic-node-copy.ts';
import {isTextResource, readTextResource, singleTextResource, type TextLanguage, type TextResourceContract, textLanguageOf} from '../../forge/text-resource.ts';
import {readyLanguage, t} from '../../shared/i18n/i18n.ts';
import {useLanguage} from '../../shared/i18n/use-language.ts';
import {IconButton} from '../../shared/ui/button.tsx';
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
    type MenuAction
} from '../../shared/ui/menu.tsx';
import {HostLevelContext} from './logic-address-field.tsx';
import {FieldRow} from './logic-structured-fields.tsx';
import {LogicTextField} from './logic-text-field.tsx';
import {loadResourceKind} from './resource-data.ts';
import {resourceEntryLabel, showResourcePickerDialog} from './resource-picker-dialog.tsx';
import type {LogicWorkspaceState} from './logic-workspace.tsx';

export const textTemplateCapability = 'forge.modifier.value.text';
const slotCount = 8;
/** Option sets a player can read on a sign: door, scan and objective states and the like. */
const optionSets = [
    'door_query_state',
    'door_state',
    'recipient_life_state',
    'scan_state',
    'objective_status',
    'enemy_group_state',
    'container_state',
    'player_movement_state',
    'objective_change',
    'charge_phase',
    'aim_phase'
] as const;
const resourceKinds: readonly GraphResourceKind[] = ['enemy', 'item', 'weapon', 'tool'];

type Insert = {type: 'number' | 'string' | 'boolean'; spec?: (locale: string) => string} | {type: 'enum'; set: string} | {resource: GraphResourceKind};
/** The site language whose words fill a template column. */
const columnLocale = (language: TextLanguage) => (language === 'Chinese_Simplified' || language === 'Chinese_Traditional' ? 'zh' : 'en');
/** A name written into a template keeps its braces literal and cannot split an option list. */
const literal = (name: string) => name.replaceAll('{', '{{').replaceAll('}', '}}');
const optionName = (name: string) => literal(name).replaceAll('|', '/');

/** The template of the text card: the author writes the sentence in each language and inserts values from the menu
 *  beside it. Each insert takes the next free numbered slot, sets what kind of value that slot holds, and writes the
 *  slot with its per-language wording (on/off words, option names) into every language; a game-content name is
 *  written in directly. */
export function TextTemplateField({
    ws,
    node,
    label,
    help,
    menu: actions
}: {
    ws: LogicWorkspaceState;
    node: ForgeGraphNode;
    label: string;
    help?: string;
    menu?: MenuAction[];
}) {
    const locale = useLanguage(),
        project = useContext(HostLevelContext),
        own: TextLanguage = textLanguageOf(locale);
    const value = node.inputs?.template,
        text = isTextResource(value) ? readTextResource(value) : singleTextResource('', own);
    const wired = new Set(ws.document.graph.edges.filter(edge => edge.to.node === node.id).map(edge => edge.to.port));
    const freeSlot = () => {
        for (let slot = 1; slot <= slotCount; slot++) {
            const used = Object.values(text.texts).some(copy => copy !== undefined && new RegExp(`\\{${slot}[:}]`).test(copy.replaceAll('{{', '')));
            if (!used && !wired.has('value_' + slot)) return slot;
        }
        return null;
    };
    const write = (next: TextResourceContract, parameters: Record<string, JsonValue> = {}) =>
        ws.update(
            document => {
                const row = document.graph.nodes.find(item => item.id === node.id);
                if (!row) return;
                row.inputs = {...row.inputs, template: next as unknown as JsonValue};
                row.parameters = {...row.parameters, ...parameters};
            },
            'input:' + node.id + ':template'
        );
    const append = (piece: (language: TextLanguage) => string) => ({
        ...text,
        texts: Object.fromEntries(Object.entries(text.texts).map(([language, copy]) => [language, (copy ?? '') + piece(language as TextLanguage)]))
    });
    const insert = (choice: Insert) =>
        void (async () => {
            await Promise.all(['zh', 'en'].map(code => readyLanguage(code)));
            if ('resource' in choice) {
                const picked = await showResourcePickerDialog({kind: choice.resource, name: label, signal: new AbortController().signal, project});
                if (!picked) return;
                const entry = (await loadResourceKind(choice.resource, {level: project}))?.entries.find(row => row.id === picked.id);
                if (!entry) return;
                write(append(language => literal(resourceEntryLabel(entry, choice.resource, columnLocale(language)))));
                return;
            }
            const slot = freeSlot();
            if (slot === null) {
                ws.onError(new Error(t('logic.textTemplate.full')));
                return;
            }
            if (choice.type === 'enum') {
                const members = (graphEnumSets as Record<string, readonly string[]>)[choice.set] ?? [];
                write(
                    append(language => `{${slot}:${members.map(member => optionName(enumMemberName(choice.set, member, columnLocale(language)))).join('|')}}`),
                    {['type_' + slot]: 'enum', ['set_' + slot]: choice.set}
                );
                return;
            }
            write(
                append(language => (choice.spec ? `{${slot}:${choice.spec(columnLocale(language))}}` : `{${slot}}`)),
                {['type_' + slot]: choice.type}
            );
        })().catch(ws.onError);
    const item = (key: string, choice: Insert) => (
        <DropdownMenuItem key={key} data-text-template-insert={key} onClick={() => insert(choice)}>
            {t('logic.textTemplate.' + key)}
        </DropdownMenuItem>
    );
    const menu = (
        <DropdownMenu>
            <DropdownMenuTrigger
                render={
                    <IconButton
                        label={t('logic.textTemplate.insert')}
                        icon={<Braces aria-hidden="true" className="size-4" />}
                        disabled={ws.disabled}
                        size="icon-sm"
                        data-text-template-menu=""
                    />
                }
            />
            <DropdownMenuContent align="end">
                {item('number', {type: 'number'})}
                {item('decimal', {type: 'number', spec: () => '0.0'})}
                {item('percent', {type: 'number', spec: () => '0%'})}
                {item('text', {type: 'string'})}
                {item('flagWords', {type: 'boolean', spec: code => t('logic.textTemplate.flagOn', {}, code) + '|' + t('logic.textTemplate.flagOff', {}, code)})}
                {item('flagNumber', {type: 'boolean'})}
                <DropdownMenuSeparator />
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger>{t('logic.textTemplate.option')}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                        {optionSets.map(set => (
                            <DropdownMenuItem key={set} data-text-template-option={set} onClick={() => insert({type: 'enum', set})}>
                                {nodeOptionLabel({id: 'enum_set'}, set)}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuSubContent>
                </DropdownMenuSub>
                <DropdownMenuSub>
                    <DropdownMenuSubTrigger>{t('logic.textTemplate.resource')}</DropdownMenuSubTrigger>
                    <DropdownMenuSubContent>
                        {resourceKinds.map(kind => (
                            <DropdownMenuItem key={kind} data-text-template-resource={kind} onClick={() => insert({resource: kind})}>
                                {t('logic.resourceKind.' + kind)}
                            </DropdownMenuItem>
                        ))}
                    </DropdownMenuSubContent>
                </DropdownMenuSub>
            </DropdownMenuContent>
        </DropdownMenu>
    );
    return (
        <FieldRow
            label={label}
            help={help}
            menu={actions}
            below={<LogicTextField disabled={ws.disabled} label={label} value={text} onChange={next => write(next)} />}
        >
            {menu}
        </FieldRow>
    );
}
