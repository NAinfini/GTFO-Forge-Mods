import {QueryClient} from '@tanstack/react-query';

/** The application's one QueryClient. bootstrap.ts provides it to the
 * router tree; code outside React (imperative pages, loaders) imports the same instance. Reads are not
 * retried and not refetched on focus: a failed read is shown on the page and retried by the reader. */
export const queryClient = new QueryClient({defaultOptions: {queries: {staleTime: 300000, gcTime: 600000, retry: false, refetchOnWindowFocus: false}}});
