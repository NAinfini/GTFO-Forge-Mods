import {z} from 'zod';

/** The result of one test script run on the development console (`run.json` in the session folder).
 *  The Python console writes it; the website only reads it. One format and one version: a file that differs is refused, never converted. */
const sha256 = z.string().regex(/^[0-9a-f]{64}$/);
const text = z.string();

export const consoleRunRowSchema = z
    .object({
        line: z.number().int().min(1),
        text,
        kind: z.enum(['command', 'expect', 'wait']),
        ok: z.boolean(),
        actual: text,
        expected: text,
        detail: text,
        ms: z.number().int().min(0),
        /** Path of this command's log inside the session folder; empty for a line that ran no command. */
        log: text,
        screenshot: text
    })
    .strict();

export const consoleRunSchema = z
    .object({
        format: z.literal('forge.console-run'),
        version: z.literal('1.0.0'),
        script: z.object({path: text, sha256: sha256.or(z.literal('')), lines: z.number().int().min(0)}).strict(),
        session: z
            .object({
                processId: z.number().int().nullable(),
                workDir: text,
                recorder: z.object({session: text, path: text}).strict()
            })
            .strict(),
        packages: z.array(z.object({id: text, version: text, sha256: sha256.or(z.literal(''))}).strict()),
        startedAt: z.string().min(1),
        endedAt: z.string().min(1),
        rows: z.array(consoleRunRowSchema),
        summary: z
            .object({
                commands: z.number().int().min(0),
                expects: z.number().int().min(0),
                passed: z.number().int().min(0),
                failed: z.number().int().min(0)
            })
            .strict()
    })
    .strict()
    .superRefine((run, context) => {
        const failed = run.rows.filter(row => !row.ok).length;
        if (run.summary.failed !== failed || run.summary.passed !== run.rows.length - failed)
            context.addIssue({code: 'custom', path: ['summary'], message: 'summary does not match rows'});
    });

export type ConsoleRun = z.infer<typeof consoleRunSchema>;
export type ConsoleRunRow = z.infer<typeof consoleRunRowSchema>;

export type ConsoleRunReading = {ok: true; run: ConsoleRun} | {ok: false; reason: 'json' | 'format' | 'version' | 'schema'};

/** Read one `run.json`. The reason says which refusal applies, so the page can tell a wrong file from a damaged or newer one. */
export function readConsoleRun(textContent: string): ConsoleRunReading {
    let value: unknown;
    try {
        value = JSON.parse(textContent);
    } catch {
        return {ok: false, reason: 'json'};
    }
    const head = typeof value === 'object' && value !== null ? (value as {format?: unknown; version?: unknown}) : {};
    if (head.format !== 'forge.console-run') return {ok: false, reason: 'format'};
    if (head.version !== '1.0.0') return {ok: false, reason: 'version'};
    const parsed = consoleRunSchema.safeParse(value);
    return parsed.success ? {ok: true, run: parsed.data} : {ok: false, reason: 'schema'};
}

/** A run passes when it checked at least one expectation and no line failed: commands that only ran prove nothing about the result. */
export const consoleRunPassed = (run: ConsoleRun): boolean => run.summary.expects > 0 && run.summary.failed === 0;
