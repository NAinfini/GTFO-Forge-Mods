import {z} from 'zod';
import type {CommandScope} from '../api-contract.ts';
import type {CommandRegistry, ParamSchema} from '../lib/page-commands.ts';
import type {AssistantManifest, AssistantToolDef} from './assistant-manifests.ts';

/** What a workshop declares for `window.forge.help` (`*-assistant-tools.ts`): which registry commands it lists and which read-only tools the page
 *  answers itself. The generated manifest is built from this and the command registry only. */
export interface AssistantReadTool {
    name: string;
    description: string;
    params: ParamSchema;
    /** It saves files on this computer: in the local workshop it takes `path` too, never opens a system window, and its answer names the files (`saved`). */
    saves?: true;
}
const savePath = z
    .string()
    .describe(
        'Local workshop only: where to save, a full path such as C:/Exports/level.zip, or an existing folder (the file keeps its own name). Left out: the exports folder of the workshop. A file already there is not replaced (in the exports folder it is). The answer lists the full paths as saved'
    )
    .optional();
export interface AssistantToolSpec {
    workshop: CommandScope;
    /** The registry, loaded when the manifest is generated (kept lazy so pages that import only the names do not pull it in). A page that is
     *  not an editor has no document, so no registry: all its tools are page tools. */
    registry?: () => Promise<CommandRegistry<any, any>>; // eslint-disable-line @typescript-eslint/no-explicit-any
    /** Registry command ids `help()` lists. */
    commands: readonly string[];
    /** Parameters `help()` never shows (the workshop fixes them, e.g. the open level). They must be optional. */
    hide?: readonly string[];
    reads: readonly AssistantReadTool[];
    /** Page tools that do something without changing a work (a download to this computer, a calculator's inputs). */
    actions?: readonly AssistantReadTool[];
    /** A page that is not an editor but shows something in 3D: it takes the view tools too. */
    view?: true;
}

/** Tool names may not contain a dot: `room.add` is `room_add`. Command ids have exactly one dot and no underscore before it. */
export const toolName = (command: string) => command.replace('.', '_');
export const commandOfTool = (name: string) => name.replace('_', '.');

interface JsonSchema {
    type?: string;
    description?: string;
    properties?: Record<string, JsonSchema>;
    required?: string[];
    items?: JsonSchema;
    additionalProperties?: JsonSchema | false;
    [keyword: string]: unknown;
}
/** `z.number().int()` carries the safe-integer range, which is not a range of the parameter. */
const bound = (node: JsonSchema, keyword: string): number | undefined => {
    const value = node[keyword] as number | undefined;
    delete node[keyword];
    return value === undefined || Math.abs(value) === Number.MAX_SAFE_INTEGER ? undefined : value;
};
/** The parameters as the JSON Schema of a tool. Ranges and lengths go into the description: strict schemas cannot carry them, and the
 *  registry checks them anyway. A free-form JSON value (no type) is never listed. */
function toolSchema(params: ParamSchema, hide: readonly string[]): JsonSchema {
    const schema = z.toJSONSchema(params) as JsonSchema;
    delete schema.$schema;
    for (const key of hide) {
        if (schema.required?.includes(key)) throw Error('A hidden parameter must be optional: ' + key);
        delete schema.properties?.[key];
    }
    const visit = (node: JsonSchema) => {
        if (Array.isArray(node.anyOf)) return (node.anyOf as JsonSchema[]).forEach(visit);
        if (!node.type) throw Error('A free-form JSON parameter cannot be listed: ' + node.description);
        let range = '';
        if (node.type === 'number' || node.type === 'integer') {
            const min = bound(node, 'minimum'),
                max = bound(node, 'maximum');
            if (min !== undefined || max !== undefined) range = ` (${min ?? '…'} to ${max ?? '…'})`;
        } else if (node.type === 'array') {
            const min = bound(node, 'minItems'),
                max = bound(node, 'maxItems');
            if (min !== undefined || max !== undefined) range = ` (${min ?? 0} to ${max ?? '…'} items)`;
        }
        delete node.propertyNames;
        if (node.properties) node.required ??= [];
        if (range) node.description = (node.description ?? '') + range;
        for (const child of [node.items, node.additionalProperties, ...Object.values(node.properties ?? {})]) if (child) visit(child);
    };
    visit(schema);
    return schema;
}
const readToolDef = (read: AssistantReadTool, hide: readonly string[] = []): AssistantToolDef => ({
    name: read.name,
    description: read.description,
    input_schema: toolSchema(read.saves ? (read.params as z.ZodObject).extend({path: savePath}) : read.params, hide)
});
/** The site tools go last in every manifest, so a request keeps them whichever workshop is open. */
export interface SiteToolSpec {
    tools: readonly AssistantReadTool[];
}
/** The manifest of a page with no work open: the site tools only. */
export const buildSiteManifest = (site: SiteToolSpec): AssistantManifest => ({
    tools: site.tools.map(tool => readToolDef(tool))
});

/** The manifest of a workshop. Throws when a listed command is missing from the registry or carries free-form JSON. */
export async function buildManifest(spec: AssistantToolSpec, site: SiteToolSpec): Promise<AssistantManifest> {
    if (!spec.registry && spec.commands.length) throw Error(spec.workshop + ' offers commands but has no registry');
    const registry = spec.registry ? await spec.registry() : null,
        hide = spec.hide ?? [];
    const command = (id: string) => {
        if (!/^[a-z][A-Za-z]*\.[a-z][A-Za-z]*$/.test(id)) throw Error('Command id ' + id + ' cannot become a tool name');
        const found = registry?.commands.get(id);
        if (!found) throw Error('Unknown command ' + id);
        if (found.workshop !== spec.workshop) throw Error('Command ' + id + ' belongs to ' + found.workshop);
        return found;
    };
    const tools: AssistantToolDef[] = [];
    for (const id of spec.commands) {
        const found = command(id);
        tools.push({name: toolName(id), description: found.summary, input_schema: toolSchema(found.params, hide)});
    }
    for (const read of [...spec.reads, ...(spec.actions ?? [])]) {
        if (!/^[a-z]+_[A-Za-z_]+$/.test(read.name) || tools.some(tool => tool.name === read.name)) throw Error('Invalid read tool name ' + read.name);
        tools.push(readToolDef(read, hide));
    }
    for (const read of site.tools) if (tools.some(tool => tool.name === read.name)) throw Error('A workshop tool takes the site tool name ' + read.name);
    // Command descriptions name other commands as `room.add`; forge.run and help() name them `room_add`.
    const ids = [...(registry?.commands.keys() ?? [])].sort((left, right) => right.length - left.length);
    const pattern = ids.length ? new RegExp('\\b(?:' + ids.map(id => id.replace('.', '\\.')).join('|') + ')\\b', 'g') : null;
    const rename = (value: unknown): unknown =>
        typeof value === 'string'
            ? pattern
                ? value.replace(pattern, toolName)
                : value
            : Array.isArray(value)
              ? value.map(rename)
              : value && typeof value === 'object'
                ? Object.fromEntries(Object.entries(value).map(([key, child]) => [key, rename(child)]))
                : value;
    return {
        tools: [
            ...tools.map(tool => ({
                ...tool,
                description: rename(tool.description) as string,
                input_schema: rename(tool.input_schema) as Record<string, unknown>
            })),
            ...site.tools.map(tool => readToolDef(tool))
        ]
    };
}
