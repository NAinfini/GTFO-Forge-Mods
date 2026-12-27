import type {CapabilityGraphContract, JsonValue} from './contracts.ts';
import {requireRuntime} from './runtime-fields.ts';

/** The control vocabulary. Contract §3.2 I-PLAN: successors, data dependencies, branches, order, bounded
 *  loops, Delay, timed repetition, cancellation and the action group (Join, time limit, retry, the cap on
 *  groups running at once and the cancel scope) share one execution semantics; a control outside this list
 *  is refused by name. */
export const forgeControlKindIds = {
    branch: 'forge.control.flow.branch',
    enum_switch: 'forge.control.flow.enum_switch',
    sequence: 'forge.control.flow.sequence',
    delay: 'forge.control.flow.delay',
    repeat: 'forge.control.flow.repeat',
    for_each: 'forge.control.flow.for_each',
    cancel: 'forge.control.flow.cancel',
    restart: 'forge.control.flow.restart',
    present: 'forge.control.flow.present',
    ramp: 'forge.control.flow.ramp',
    wait_event: 'forge.control.flow.wait_event',
    group: 'forge.control.flow.group'
} as const;
type ForgeControlKind = keyof typeof forgeControlKindIds;

/** The when-present step of rule 142.3: one optional value, and the two ways out. */
const forgeWhenPresentId = forgeControlKindIds.present;
export function isWhenPresentNode(capabilityId: string): boolean {
    return capabilityId === forgeWhenPresentId;
}
/** The exit whose steps may treat the tested value as present. `missing` is the other half and
 *  carries no value at all — there is nothing there to carry. The entry region reaches the step's
 *  own inputs, so a value the step is about to test may itself be a possibly missing one. */
export const forgePresentExit = 'present';
/** The value the step tested, republished so the `present` region reads it as a present value: the
 *  one port a repaired connection carries the value through (rule 142.3 and 142.7). */
export const forgePresentCarried = 'value';

/**
 * The region one when-present exit does not leave: the steps a guarded value may be read in.
 *
 * Rule 142.3 with ruling 158.2: a step may treat the tested value as present only when *every* path
 * from an entry reaches it through that `present` exit. Reaching the exit is not enough — two paths
 * that meet again after the guard have a way in that never tested the value, and the value read
 * there may be absent, so the step that stands after the merge is outside the region. It is the exit
 * *edge* that is dominated, not its target: a target another path also enters may be run without the
 * test, which is why entering it is not the same as the guard having proved anything.
 *
 * An evaluated card — `pure` or `query` — has no execution edge of its own: it is computed when a
 * step reads it, within that step's activation (I-PLAN). So it belongs to one exit's region when it
 * has at least one reader and every reader, directly or through further evaluated cards, is in that
 * same region; then it can only ever be computed where the tested value is there. A card read both
 * inside and outside stays outside.
 *
 * Each when-present step has its own region, keyed by that step: a region proves only the value its
 * own step tested (`presentGuardedRead`). A step whose `present` exit is not wired has none.
 *
 * `steps` is one entrypoint's steps, `gates` maps each when-present step to the step its `present`
 * exit drives, `execution` is the entrypoint's execution successor edges (`[from, to]`), `reads` its
 * data edges (`[source, reader]`) and `evaluated` the cards among `steps` computed on demand. Steps
 * with no incoming edge inside `steps` are the walk's roots — the entry trigger is not one of them,
 * so a caller passes the steps an execution walk starts from. `RuntimePlan.PresentRegions` states the
 * same rule on the mod side.
 */
export type PresentRegions = ReadonlyMap<string, ReadonlySet<string>>;
export function presentRegions(
    steps: readonly string[],
    gates: ReadonlyMap<string, string>,
    execution: readonly (readonly [string, string])[],
    reads: readonly (readonly [string, string])[],
    evaluated: ReadonlySet<string>
): PresentRegions {
    const targets = new Map<string, string[]>();
    const incoming = new Map<string, number>(steps.map(step => [step, 0]));
    for (const [from, to] of execution) {
        targets.set(from, [...(targets.get(from) ?? []), to]);
        incoming.set(to, (incoming.get(to) ?? 0) + 1);
    }
    const readers = new Map<string, string[]>();
    for (const [from, to] of reads) if (evaluated.has(from)) readers.set(from, [...(readers.get(from) ?? []), to]);
    const reachable = (skip?: readonly [string, string]): Set<string> => {
        const found = new Set<string>(),
            work = steps.filter(step => (incoming.get(step) ?? 0) === 0);
        let skipped = false;
        for (const id of work) found.add(id);
        while (work.length) {
            const id = work.pop()!;
            for (const next of targets.get(id) ?? []) {
                // Skip the present edge once; a missing edge with identical endpoints still reaches it.
                if (skip && !skipped && id === skip[0] && next === skip[1]) {
                    skipped = true;
                    continue;
                }
                if (!found.has(next)) {
                    found.add(next);
                    work.push(next);
                }
            }
        }
        return found;
    };
    const everything = reachable(),
        regions = new Map<string, Set<string>>();
    for (const gate of gates) {
        const without = reachable([gate[0], gate[1]]);
        const inside = new Set([...everything].filter(id => !without.has(id)));
        for (let grew = true; grew; ) {
            grew = false;
            for (const [id, readBy] of readers)
                if (!inside.has(id) && readBy.every(reader => inside.has(reader))) {
                    inside.add(id);
                    grew = true;
                }
        }
        regions.set(gate[0], inside);
    }
    return regions;
}

/**
 * The one value a region treats as there (rule 142.3): the `value` a when-present step forwards,
 * read by a card inside that same step's region. Any other possibly missing source — an optional
 * event output, a nullable output of another card, or another when-present step's value — is not
 * proved by the region it is read in and keeps the port rule's refusal. `RuntimePlan` exempts
 * exactly this read and refuses every other read of a when-present step by `present-branch`.
 */
export function presentGuardedRead(regions: PresentRegions, from: {node: string; port: string}, reader: string): boolean {
    return from.port === forgePresentCarried && regions.get(from.node)?.has(reader) === true;
}

const controlKindsByCapability = new Map<string, ForgeControlKind>(Object.entries(forgeControlKindIds).map(([kind, id]) => [id, kind as ForgeControlKind]));
export function forgeControlKind(capabilityId: string): ForgeControlKind | undefined {
    return controlKindsByCapability.get(capabilityId);
}

/** The declared output shape a control must have before it lowers. An id outside the first-step
 *  vocabulary is refused by id (`control-unsupported`); a vocabulary member whose contract declares
 *  another port shape is a contract defect (`control-shape`). Every execution output of a control is
 *  an ordinary forward successor in the step's own declaration order: `next` continues the walk,
 *  `pulse`/`body` name the step the next activation starts from, and the kernel owns the return.
 *  Nothing is reordered and no region or `iterations` field exists. */
export function controlShape(capabilityId: string, contract: CapabilityGraphContract, nodeId: string): ForgeControlKind {
    const kind = forgeControlKind(capabilityId);
    requireRuntime(kind !== undefined, `control-unsupported: Runtime control is not supported: ${nodeId} (${capabilityId})`);
    const executionInputs = contract.inputs.filter(port => port.type === 'execution');
    const executionOutputs = contract.outputs.filter(port => port.type === 'execution');
    requireRuntime(
        executionInputs.length === 1 && !executionInputs[0].optional,
        `control-shape: Runtime control requires one required execution input: ${nodeId}`
    );
    requireRuntime(kind !== 'sequence' || executionOutputs.length >= 1, `control-shape: Runtime sequence requires at least one execution output: ${nodeId}`);
    requireRuntime(kind !== 'branch' || executionOutputs.length === 2, `control-shape: Runtime branch requires exactly two execution outputs: ${nodeId}`);
    // A sequence is a fan-out of exits, not a named one: its execution outputs are `step_1..step_n`
    // in declaration order, which is the order the walk enters them and the order the plan's
    // `successors` writes. Every other control names its single continuation `next`, with its
    // repetition output (`pulse`/`body`) declared beside it — the kernel, not the plan, decides when
    // that region is re-entered.
    requireRuntime(
        kind !== 'sequence' || executionOutputs.every((port, index) => port.id === `step_${index + 1}`),
        `control-shape: Runtime sequence exits must be step_1..step_n in declaration order: ${nodeId}`
    );
    // RuntimePlan.ExitsMatch and RuntimeKernel.AdvanceCore use the enum's declaration order:
    // case_1..case_N, then otherwise. An unwired exit still occupies its null successor slot.
    if (kind === 'enum_switch') {
        requireRuntime(
            executionOutputs.length >= 3 &&
                executionOutputs.at(-1)?.id === 'otherwise' &&
                executionOutputs.slice(0, -1).every((port, index) => port.id === `case_${index + 1}`),
            `control-shape: Runtime enum_switch exits must be case_1..case_N followed by otherwise, without missing or duplicate cases: ${nodeId}`
        );
        const value = contract.inputs.find(port => port.id === 'value');
        requireRuntime(
            value?.type === 'enum' && value.cardinality !== 'many',
            `control-shape: Runtime enum_switch requires one enum value input: ${nodeId}.value`
        );
    }
    // The when-present step is a branch on "is this value there": its two exits are its whole shape,
    // and it forwards the value it tested so the region can use it (rule 142.3). It has no `next`
    // because both ways out are exits an author wires, so the generic `next` rule does not apply.
    requireRuntime(
        kind !== 'present' || executionOutputs.map(port => port.id).join(',') === `${forgePresentExit},missing`,
        `control-shape: Runtime present control exits must be '${forgePresentExit},missing' in declaration order: ${nodeId}`
    );
    if (kind === 'present') {
        const value = contract.inputs.find(port => port.id === 'value');
        requireRuntime(
            value && value.type !== 'execution' && value.optional === true && value.nullable === true,
            `control-shape: Runtime present control requires one optional nullable value input: ${nodeId}`
        );
        const forwarded = contract.outputs.find(port => port.id === forgePresentCarried);
        requireRuntime(
            forwarded && forwarded.type === value.type && forwarded.nullable === true,
            `control-shape: Runtime present control must forward the value it tested: ${nodeId}`
        );
    }
    if (kind === 'wait_event' || kind === 'ramp') {
        const exits = kind === 'wait_event' ? ['received', 'timeout'] : ['next'];
        requireRuntime(
            executionOutputs.map(port => port.id).join(',') === exits.join(','),
            `control-shape: Runtime ${kind} exits must be ${exits.join(', ')} in declaration order: ${nodeId}`
        );
        const inputs =
            kind === 'wait_event'
                ? []
                : [
                      ['from', 'number'],
                      ['to', 'number'],
                      ['duration', 'integer'],
                      ['exponent', 'number'],
                      ['release_duration', 'integer'],
                      ['release_delay', 'integer']
                  ];
        const outputs =
            kind === 'wait_event'
                ? [
                      ['message', 'string'],
                      ['payload', 'number']
                  ]
                : [
                      ['value', 'number'],
                      ['handle', 'handle']
                  ];
        for (const [ports, expected] of [
            [contract.inputs, inputs],
            [contract.outputs, outputs]
        ] as const)
            for (const [id, type] of expected) {
                const port = ports.find(row => row.id === id);
                requireRuntime(
                    port?.type === type &&
                        port.cardinality !== 'many' &&
                        port.unit === (type === 'integer' ? 'tick' : undefined) &&
                        port.handleKind === (type === 'handle' ? 'effect' : undefined) &&
                        port.lifetime === (type === 'handle' ? 'entity_life' : undefined),
                    `control-shape: Runtime ${kind} has an incompatible ${id} port: ${nodeId}`
                );
            }
    }
    // The action group's exits are its whole shape, in the order the kernel reads them by position.
    requireRuntime(
        kind !== 'group' || executionOutputs.map(port => port.id).join(',') === forgeGroupExits.join(','),
        `control-shape: Runtime group exits must be ${forgeGroupExits.join(', ')} in declaration order: ${nodeId}`
    );
    if (kind === 'group') {
        const handle = contract.outputs.find(port => port.id === 'group');
        requireRuntime(
            handle?.type === 'handle' && handle.handleKind === 'timer' && handle.lifetime === 'encounter',
            `control-shape: Runtime group must publish a timer handle: ${nodeId}.group`
        );
    }
    requireRuntime(
        kind === 'branch' ||
            kind === 'enum_switch' ||
            kind === 'sequence' ||
            kind === 'present' ||
            kind === 'wait_event' ||
            kind === 'group' ||
            executionOutputs.some(port => port.id === 'next'),
        `control-shape: Runtime ${kind} control requires a 'next' execution output: ${nodeId}`
    );
    for (const port of executionOutputs) requireRuntime(port.optional !== true, `control-shape: Runtime control exit cannot be optional: ${nodeId}.${port.id}`);
    // `cancel` and `restart` act on a task handle, and only a timed control produces one: the handle
    // has to be written by an earlier step in the same entrypoint, so the plan never carries a handle
    // literal. Both name the same input (`task`), so the check is one rule for the two rows.
    if (kind === 'cancel' || kind === 'restart') {
        const task = contract.inputs.find(port => port.id === 'task');
        requireRuntime(task?.type === 'handle' && task.handleKind === 'timer', `control-shape: Runtime ${kind} requires a timer task input: ${nodeId}`);
    }
    return kind;
}

/** The action group's execution outputs, in declaration order: `body` opens the lines, then the four ways out. */
export const forgeGroupExits = ['body', 'done', 'failed', 'timed_out', 'full'] as const;
/** The largest counted repetition one activation may run; the runtime owns the budget it spends. */
const forgeControlIterationLimit = 1024;
/** The group's counts and the least and the most value each may hold. A written value is used as written or refused
 *  (`group-input`), never clamped. `attempts` walks the body once per attempt, so it has the ceiling a counted loop has
 *  (`RuntimeKernel.Groups`); the others are bounded only by the integer itself. */
const forgeGroupCounts: readonly (readonly [string, number, number])[] = [
    ['time_limit', 1, Number.MAX_SAFE_INTEGER],
    ['attempts', 1, forgeControlIterationLimit],
    ['retry_delay', 0, Number.MAX_SAFE_INTEGER],
    ['max_active', 1, Number.MAX_SAFE_INTEGER]
];

/** The binding a wait names for a custom message. Every other event a wait may name is a trigger binding its provider declared
 *  waitable (`ForgeRegistry.waitableBindings`, `RuntimeRegistry.IsWaitable` in ForgeEngine); any other name is refused here,
 *  before the plan reaches the game (`wait-event-unsupported` there). */
export const forgeMessageWait = 'forge.contract.variables.binding.message_received';
/** Whether a step fills one of its own inputs, by a wire or a literal. */
type ControlFilled = (port: string) => boolean;

/** The counted values a stateful control carries, checked against the ceiling the kernel applies to
 *  that count. The catalog bound is the authoring bound and is checked first.
 *
 *  `for_each.budget` and `repeat.count` are both validated by the kernel against the same
 *  per-activation ceiling (`iteration-budget`). A `repeat` that has an interval is a pulse series,
 *  and its `count` is optional there: an author who leaves it empty asks for the series rule 142.6
 *  describes — "until cancelled or the scope ends" — which is the unbounded continuation the kernel's
 *  own scheduler runs (ruling 160.2, the `TotalPulses == null` job). A count the author did write
 *  is still held to that ceiling, and a series declares at least one pulse. */
export function requireControlBounds(
    kind: ForgeControlKind,
    contract: CapabilityGraphContract,
    parameters: Record<string, JsonValue>,
    inputs: Record<string, JsonValue>,
    nodeId: string,
    filled: ControlFilled,
    waitable: readonly string[]
): void {
    if (kind === 'wait_event') {
        requireRuntime(
            waitable.includes(parameters.target as string),
            `wait-event-unsupported: Runtime wait must name an event it can wait for (${waitable.join(', ')}): ${nodeId}.target`
        );
        return;
    }
    if (kind === 'group') {
        for (const [id, least, most] of forgeGroupCounts) {
            if (!Object.hasOwn(inputs, id)) continue; // A wired count is judged by the kernel when it arrives.
            const value = inputs[id];
            requireRuntime(
                Number.isSafeInteger(value) && (value as number) >= least && (value as number) <= most,
                `group-input: Runtime group ${id} must be a whole number between ${least} and ${most}: ${nodeId}.${id}`
            );
        }
        return;
    }
    // A ramp's three legs are one pulse series: the kernel holds their sum to the same ceiling (`RampEnvelope.Read`).
    if (kind === 'ramp') {
        const legs = ['duration', 'release_delay', 'release_duration'].map(id => inputs[id]);
        if (legs.every(value => typeof value === 'number'))
            requireRuntime(
                (legs as number[]).reduce((sum, value) => sum + value, 0) <= forgeControlIterationLimit,
                `iteration-budget: Runtime ramp duration, release_delay and release_duration together must not exceed ${forgeControlIterationLimit}: ${nodeId}`
            );
        return;
    }
    // A repeat with neither an interval nor a count would run no round at all and continue at once.
    requireRuntime(
        kind !== 'repeat' || filled('interval') || filled('count'),
        `iteration-budget: Runtime repeat without an interval needs a count: ${nodeId}.count`
    );
    const counted = kind === 'for_each' ? ['budget'] : kind === 'repeat' ? ['count'] : [];
    const minimum = kind === 'repeat' && filled('interval') ? 1 : 0;
    for (const id of counted) {
        if (!contract.inputs.some(port => port.id === id)) continue;
        const value = Object.hasOwn(inputs, id) ? inputs[id] : parameters[id];
        if (value === undefined) continue; // A wired count is judged by the kernel when it arrives.
        requireRuntime(
            Number.isSafeInteger(value) && (value as number) >= minimum && (value as number) <= forgeControlIterationLimit,
            `iteration-budget: Runtime ${kind} ${id} must be a whole number between ${minimum} and ${forgeControlIterationLimit}: ${nodeId}.${id}`
        );
    }
}

/**
 * The lines of an action group are everything its `body` reaches. A step that waits for the machine holding
 * what it changes (`execution: 'owner'`) suspends outside the one scheduler, so it cannot be one of them; the
 * kernel refuses the same step with the same code (`group-owner-step`) if a plan carries one anyway.
 */
export function requireGroupLines(
    nodeId: string,
    next: (node: string, port?: string) => readonly string[],
    execution: (node: string) => string | undefined
): void {
    const seen = new Set<string>(),
        work = [...next(nodeId, 'body')];
    while (work.length) {
        const id = work.pop()!;
        if (seen.has(id)) continue;
        seen.add(id);
        requireRuntime(execution(id) !== 'owner', `group-owner-step: A step that runs on the player's own machine cannot be part of an action group: ${id}`);
        work.push(...next(id));
    }
}

/**
 * The shape a `repeat` or a `for_each` runs in is decided by which of its inputs the plan fills, and
 * each shape publishes only its own outputs, so a read of the other shape's output is refused here
 * instead of failing at the first dispatch. `RuntimePlan.LoopShapeOf` states the same rules on the
 * mod side with the same code.
 *
 * - `repeat` without an `interval` is a counted loop inside one activation: it needs its `count`,
 *   and it holds no schedule, so it has no `timer` to hand out. With an `interval` it is a pulse
 *   series owned by the one scheduler: `next` runs now and every pulse enters `body`.
 * - `for_each` walks either `candidates` or `positions`: the card's input pair in `graph.ts` refuses
 *   both, and this step refuses neither. `item` is the current candidate and `position` the current
 *   point, so each is readable only when its own list is the one walked.
 */
export function requireControlMode(kind: ForgeControlKind, nodeId: string, filled: ControlFilled, read: (port: string) => boolean): void {
    if (kind === 'repeat') {
        if (filled('interval')) return;
        requireRuntime(filled('count'), `control-shape: Runtime repeat without an interval requires a count: ${nodeId}.count`);
        requireRuntime(!read('timer'), `control-shape: Runtime repeat publishes a timer only when it has an interval: ${nodeId}.timer`);
        return;
    }
    if (kind === 'for_each') {
        const positions = filled('positions');
        requireRuntime(positions || filled('candidates'), `control-shape: Runtime for_each needs candidates or positions to walk: ${nodeId}.candidates`);
        requireRuntime(!(positions && read('item')), `control-shape: Runtime for_each over positions publishes position, not item: ${nodeId}.item`);
        requireRuntime(!(!positions && read('position')), `control-shape: Runtime for_each over candidates publishes item, not position: ${nodeId}.position`);
    }
}
