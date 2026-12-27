import {formatVersion} from '../../../forge/forge-version.ts';
import {queryOptions} from '@tanstack/react-query';
import {loadDataResource} from '../../../forge/lib/data-resource.ts';
import {levelGuideDataRoot} from '../../../forge/level-guide/guide-public.ts';
import {
    guideTerminalFile,
    guideTerminalSessionsFile,
    guideTerminalSessionsFormat,
    guideTerminalSessionsIndex
} from '../../../forge/level-guide/guide-terminal.ts';

const root = levelGuideDataRoot.slice(1);

export const terminalQuery = queryOptions({
    queryKey: ['level-guide', 'terminal'],
    staleTime: Infinity,
    queryFn: ({signal}) => loadDataResource(`${root}/terminal.json`, value => guideTerminalFile.parse(value), signal)
});

export const terminalSessionsQuery = (level: string) =>
    queryOptions({
        queryKey: ['level-guide', 'terminal-sessions', level],
        staleTime: Infinity,
        retry: false,
        queryFn: async ({signal}) => {
            const sessions = `${root}/terminal-sessions`;
            const index = await loadDataResource(`${sessions}/index.json`, value => guideTerminalSessionsIndex.parse(value), signal),
                entry = index.levels[level];
            const levels: Record<string, unknown> = {};
            if (entry?.status === 'available') {
                const parts = await Promise.all(
                    entry.chunks.map(chunk =>
                        loadDataResource(
                            `${sessions}/chunks/${chunk.sha256}.json`,
                            part => {
                                if (typeof part !== 'string') throw new Error('Invalid terminal session chunk');
                                return part;
                            },
                            signal
                        )
                    )
                );
                levels[level] = {status: 'available', session: JSON.parse(parts.join(''))};
            } else if (entry) levels[level] = entry;
            return guideTerminalSessionsFile.parse({
                format: guideTerminalSessionsFormat,
                schemaVersion: formatVersion,
                gameRevision: index.gameRevision,
                sources: index.sources,
                levels
            });
        }
    });
