import type {ComposedModel} from '../../forge/composed-model.ts';
import type {EditorContext} from '../../shared/editor/definition.ts';
import {
    runPageBatch,
    runPageCommand,
    runPageCommandAsync,
    runPageSteps,
    type PageCommandRun,
    type PageRunOptions
} from '../../shared/editor/page-command-run.ts';
import type {CommandStep} from '../../forge/lib/page-commands.ts';
import {modelCommands} from './commands/model-commands.ts';
import type {ModelCommandEnv} from './commands/model-command-context.ts';

// 模型工坊的命令：顶栏改名、左栏与抬头的复制删除、右栏的摆放对齐表面、视口里的拖动与聊天助手都经这一处执行。

export type ModelCommandRun = PageCommandRun;
type Context = Pick<EditorContext<ComposedModel>, 'edit' | 'latest'>;

export const runModelCommand = (context: Context, env: ModelCommandEnv, command: string, args: Record<string, unknown>, options?: PageRunOptions) =>
    runPageCommand(modelCommands, context, env, command, args, options);
/** 几条命令算一步撤销（同步）；全成功才写入。 */
export const runModelSteps = (context: Context, env: ModelCommandEnv, steps: readonly CommandStep[], options?: PageRunOptions) =>
    runPageSteps(modelCommands, context, env, steps, options);
export const runModelBatch = (context: Context, env: ModelCommandEnv, steps: unknown, options?: PageRunOptions) =>
    runPageBatch(modelCommands, context, env, steps, options);
export const runModelCommandAsync = (context: Context, env: ModelCommandEnv, command: string, args: Record<string, unknown>, options?: PageRunOptions) =>
    runPageCommandAsync(modelCommands, context, env, command, args, options);
