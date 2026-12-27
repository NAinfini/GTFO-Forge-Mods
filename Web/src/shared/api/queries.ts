import {useEffect} from 'react';
import {queryOptions, useQuery, useQueryClient} from '@tanstack/react-query';
import {requestJson} from './api.ts';
import {endpoints, type SessionResponse, siteConfigSchema} from '../../forge/api-contract.ts';
import {getSession, onSessionChange} from '../lib/session.ts';

/** The site's public configuration (/api/v1/config): sign-in and sharing switches, download limits. */
export const siteConfigQuery = queryOptions({
    queryKey: ['site-config'],
    queryFn: ({signal}) => requestJson(endpoints.config, {signal}, siteConfigSchema.parse)
});

let sessionFetchedOnce = false;

/** The signed-in reader, read through shared/lib/session.ts so pages and the site shell share one session. The store refreshes on
 *  focus, page show and sign-in changes and `useSession` copies each change in, so a reader that mounts later does not fetch again. */
export const sessionQuery = queryOptions({
    queryKey: ['session'],
    queryFn: (): Promise<SessionResponse | null> => {
        const refresh = sessionFetchedOnce;
        sessionFetchedOnce = true;
        return getSession(refresh, {strict: true});
    },
    staleTime: Infinity
});

/** The session as a query that follows sign-in, sign-out and refreshes made anywhere on the site. */
export function useSession() {
    const client = useQueryClient();
    useEffect(() => onSessionChange(session => client.setQueryData(sessionQuery.queryKey, session)), [client]);
    return useQuery(sessionQuery);
}
