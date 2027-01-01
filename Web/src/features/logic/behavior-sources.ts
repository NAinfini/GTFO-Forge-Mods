/** 往一个对象上挂行为时，页面命令比 `behaviorForHost`（behavior-source.ts）多的两件事：把模板要填的值一并填好，
 *  以及列出能挂的模板与自己的行为（附要填的值和挂不上的原因）。 */
import {readGraphDocument, writeBehaviorInputValue, behaviorInputTargetValue, type GraphDocument} from '../../forge/graph-document.ts';
import {preloadDataResources} from '../../forge/lib/data-resource.ts';
import {CommandFailure} from '../../forge/lib/page-commands.ts';
import {errorMessage} from '../../forge/json.ts';
import type {JsonValue} from '../../forge/contracts.ts';
import {behaviorDisplayName} from '../../forge/behavior-name.ts';
import {documentSentence} from '../../forge/behavior-summary.ts';
import {matcher, page} from '../../shared/editor/assistant/assistant-lists.ts';
import {behaviorForHost, savedBehaviors, type BehaviorSource as BehaviorSourceKind} from './behavior-source.ts';
import {behaviorHostTarget, behaviorTargetProblem, templateChoice, type BehaviorTarget} from './behavior-fit.ts';
import {instantiateForgeTemplate} from '../../forge/template-library.ts';
import {behaviorInputLabel, pickableTemplates} from './template-catalog.ts';
import {targetFacts} from './commands/behavior-fields.ts';
import {withArrangedCards} from './logic-arrange.ts';

const loadTemplates = () => preloadDataResources(['data/authoring/templates.json']);
export interface BehaviorSource {
    from: BehaviorSourceKind;
    id?: string;
    values?: Record<string, string>;
}
/** 命令里一个值的文字按 JSON 读；读不成的就是文字本身。 */
export const valueOfText = (text: string): JsonValue => {
    try {
        return JSON.parse(text) as JsonValue;
    } catch {
        return text;
    }
};
/** Fills the values of a template copy as the template picker's fields do; a value still missing is refused by name. */
function filled(source: GraphDocument, values: Record<string, string>, path = 'values'): GraphDocument {
    const document = structuredClone(source),
        inputs = document.inputs ?? [];
    for (const [id, text] of Object.entries(values)) {
        const input = inputs.find(row => row.id === id);
        if (!input) throw new CommandFailure('NOT_FOUND', `No value ${id}; it takes ${inputs.map(row => row.id).join(', ') || 'none'}`, path);
        try {
            for (const target of input.targets) writeBehaviorInputValue(document, target, valueOfText(text));
        } catch (error) {
            throw new CommandFailure('BAD_ARGS', id + ': ' + errorMessage(error), path);
        }
    }
    const missing = inputs.filter(input => behaviorInputTargetValue(document, input.targets[0]!) === undefined);
    if (missing.length)
        throw new CommandFailure('BAD_ARGS', 'Still needs values: ' + missing.map(row => `${row.id} (${behaviorInputLabel(row)})`).join(', '), path);
    return document;
}
/** The behavior to hang on this object, ready to attach, with a template's values filled in; refused with the reason when it does not fit there. */
export async function behaviorToMount(target: BehaviorTarget, source: BehaviorSource, signal: AbortSignal, list: string): Promise<GraphDocument> {
    if (source.values && source.from !== 'template') throw new CommandFailure('BAD_ARGS', 'values are for a template only', 'values');
    if (source.from === 'template') await loadTemplates();
    const document = await behaviorForHost(target, source.from, source.id, list, signal);
    return source.from === 'template' ? withArrangedCards(readGraphDocument(filled(document, source.values ?? {}))) : document;
}
/** An attached behavior, or one edited inside a level, only takes a template that runs there; one on its own takes any. */
const hostTarget = (document: GraphDocument) => behaviorHostTarget(document, document.layout.host?.ref ?? 'the level');
const placed = (document: GraphDocument, inLevel: boolean) => inLevel || !!document.layout.host;
/** The template that takes the place of this behavior's cards, filled in and locked to the same object. */
export async function templateCopyFor(document: GraphDocument, inLevel: boolean, id: string, values: Record<string, string>): Promise<GraphDocument> {
    await loadTemplates();
    const template = pickableTemplates().find(row => row.id === id);
    if (!template) throw new CommandFailure('NOT_FOUND', `There is no template ${id}. behavior_templates lists them.`, 'template');
    const choice = placed(document, inLevel) ? templateChoice(template, hostTarget(document)) : null;
    if (choice?.problem) throw new CommandFailure('INVALID', choice.problem, 'template');
    return withArrangedCards(readGraphDocument(filled(choice?.document ?? instantiateForgeTemplate(template, crypto.randomUUID()), values)));
}
/** The templates behavior.useTemplate takes for this behavior. */
export async function templatesFor(document: GraphDocument, inLevel: boolean, query: {query?: string; offset?: number; limit?: number}, signal: AbortSignal) {
    const rows = await mountableBehaviors(hostTarget(document), {from: 'template', ...query}, signal);
    return placed(document, inLevel)
        ? rows
        : {...rows, items: rows.items.map(({fits: _fits, why: _why, ...row}: {fits: boolean; why?: string; id: string}) => row)};
}
/** What can be hung on this object: official templates with the values they take, and the author's saved behaviors; each says why when it does not fit. */
export async function mountableBehaviors(
    target: BehaviorTarget,
    {from, query = '', offset = 0, limit = 20}: {from: 'template' | 'saved'; query?: string; offset?: number; limit?: number},
    signal: AbortSignal
) {
    const matches = matcher(query);
    if (from === 'template') await loadTemplates();
    const rows =
        from === 'template'
            ? pickableTemplates().flatMap(template => {
                  const choice = templateChoice(template, target);
                  if (!matches(choice.name, choice.description, template.id)) return [];
                  const values = (choice.document?.inputs ?? []).map(input => {
                      const value = behaviorInputTargetValue(choice.document!, input.targets[0]!);
                      return {
                          id: input.id,
                          name: behaviorInputLabel(input),
                          ...targetFacts(choice.document!, input.targets[0]!),
                          ...(value === undefined ? {needed: true} : {value})
                      };
                  });
                  return [
                      {
                          id: template.id,
                          name: choice.name,
                          description: choice.description,
                          fits: !choice.problem,
                          ...(choice.problem ? {why: choice.problem} : {}),
                          ...(values.length ? {values} : {})
                      }
                  ];
              })
            : (await savedBehaviors(signal)).flatMap(row => {
                  const name = row.document ? behaviorDisplayName(row.document) : row.name;
                  if (!matches(name)) return [];
                  const why = row.document ? behaviorTargetProblem(row.document, target) : 'It cannot be read';
                  return [
                      {
                          id: row.key,
                          name,
                          ...(row.document ? {description: documentSentence(row.document)} : {}),
                          fits: !why,
                          ...(why ? {why} : {})
                      }
                  ];
              });
    const sorted = [...rows].sort((a, b) => Number(b.fits) - Number(a.fits));
    return page(sorted, {offset, limit});
}
