import {useQueryClient} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import {t} from '../../shared/i18n/i18n.ts';
import {readJson} from '../../forge/lib/page-commands.ts';
import {useAssistantPage} from '../../shared/editor/assistant/assistant-host.ts';
import {toolDone, toolRefused} from '../../shared/editor/assistant/assistant-workshop.ts';
import {guideIndexQuery, guideMechanicsQuery, guideLevelQuery, guideMapUrl} from '../../shared/level-guide/guide-data.ts';
import {errorMessage} from '../../forge/json.ts';

const listLimit = 60;
const number = (value: unknown) => (typeof value === 'number' ? value : undefined);

/** The guide pages' tools for page commands (the guide and the guide map): list, show and read the guides the page shows. `level` is the level on screen. */
export function useGuideAssistant(level: string | null) {
    const client = useQueryClient(),
        navigate = useNavigate();
    useAssistantPage({
        page: 'guide',
        summary: async () => '[Open page]\nLevel guides' + (level ? ', level ' + level + ' open' : '') + '.\n\n[Request]',
        data: () => ({level}),
        run: async ({name, input}) => {
            const line = t('assistant.page.' + name.replace('_', '.'));
            try {
                if (name === 'guide_list') {
                    const index = await client.fetchQuery(guideIndexQuery),
                        words = typeof input.query === 'string' ? input.query.trim().toLowerCase() : '';
                    const levels = index.rundowns
                        .flatMap(rundown => rundown.levels)
                        .filter(row => !words || (row.code + ' ' + row.name).toLowerCase().includes(words));
                    return toolDone(
                        {
                            total: levels.length,
                            levels: levels.slice(0, listLimit).map(row => ({code: row.code, name: row.name, rundown: row.rundown})),
                            modules: index.modules.map(row => row.id)
                        },
                        line
                    );
                }
                if (name === 'guide_open') {
                    const index = await client.fetchQuery(guideIndexQuery);
                    const code = typeof input.level === 'string' ? input.level.toUpperCase() : null,
                        module = typeof input.module === 'string' ? input.module : null;
                    if (code) {
                        if (!index.rundowns.some(rundown => rundown.levels.some(row => row.code === code)))
                            return toolRefused('NOT_FOUND', 'No guide for that level; list them with guide_list', line);
                        await navigate({href: input.map === true ? guideMapUrl(code) : '/level-guides?level=' + encodeURIComponent(code)});
                        return toolDone({shown: code, ...(input.map === true ? {map: true} : {})}, line);
                    }
                    if (module) {
                        if (!index.modules.some(row => row.id === module))
                            return toolRefused('NOT_FOUND', 'No such mechanics page; list them with guide_list', line);
                        await navigate({href: '/level-guides?module=' + encodeURIComponent(module)});
                        return toolDone({shown: module}, line);
                    }
                    await navigate({href: '/level-guides'});
                    return toolDone({shown: 'home'}, line);
                }
                if (name === 'guide_read') {
                    const module = typeof input.module === 'string' ? input.module : null;
                    if (!module && !level) return toolRefused('NO_DOCUMENT', 'No level is open; show one with guide_open, or name a mechanics page', line);
                    const guide = module
                        ? (await client.fetchQuery(guideMechanicsQuery)).entries.filter(row => row.module === module)
                        : await client.fetchQuery(guideLevelQuery(level!));
                    if (Array.isArray(guide) && !guide.length) return toolRefused('NOT_FOUND', 'No such mechanics page; list them with guide_list', line);
                    const read = readJson(guide, typeof input.path === 'string' ? input.path : '', {
                        depth: number(input.depth),
                        offset: number(input.offset),
                        limit: number(input.limit)
                    });
                    return read.ok ? toolDone(read.value, line) : toolRefused(read.error.code, read.error.message, line);
                }
                return toolRefused('UNKNOWN_COMMAND', 'Unknown tool ' + name, line);
            } catch (error) {
                const why = errorMessage(error);
                return toolRefused('FAILED', why, line, why);
            }
        }
    });
}
