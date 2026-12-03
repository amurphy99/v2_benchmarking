/* The wrapper every "GET" query hook is built on.
--------------------------------------------------------------------------------
`@frontend/src/hooks/queries/common`

`useModelQuery` gives a page its data with a fallback until the first answer
arrives, and shows a failed request as a toast. A page that asks again every
few seconds and has its own way of saying it can't reach the backend turns the
toast off (`toastErrors`), so one outage isn't a toast per try.

*/
import        toast             from "react-hot-toast";
import      { useEffect       } from "react";
import type { UseQueryOptions } from "@tanstack/react-query";
import      { useQuery        } from "@tanstack/react-query";

// Common parameters
export const DEFAULT_STALE = 1000 * 60 * 5; // Cache cleared 5 min after component unloads

// --------------------------------------------------------------------
// "GET" query wrapper function that can be used for all types
// --------------------------------------------------------------------
interface ModelQueryOptions<T> {
    queryKey              : string;            // ["goal"] / ["chatSessions"]
    queryFn               : () => Promise<T>;  // fetcher that returns T
    empty                 : T;                 // default fallback
    staleTime?            : number;            // override
    refetchOnWindowFocus? : boolean;           // refetch on focus even if fresh
    enabled?              : boolean;           // wait until dependent query inputs are available
    refetchInterval?      : UseQueryOptions<T, Error>["refetchInterval"];  // ask again this often while a page shows it (never, unless given)
    toastErrors?          : boolean;           // show a failed request as a toast (yes, unless the page says so itself)
}

export function useModelQuery<T>({
    queryKey, 
    queryFn, 
    empty, 
    staleTime            = DEFAULT_STALE,
    refetchOnWindowFocus = true,
    enabled              = true,
    refetchInterval      = false,
    toastErrors          = true,
} : ModelQueryOptions<T>) {
    // TanStack Query
    const query = useQuery<T, Error>({
        queryKey             : [queryKey], // Cache key
        queryFn              : queryFn,    // Returns Promise<T>
        staleTime            : staleTime,  // Cache cleared X ms after component unloads
        refetchOnWindowFocus : refetchOnWindowFocus,
        enabled              : enabled,
        refetchInterval      : refetchInterval,
    });

    // Error handling
    useEffect(() => {
        if (query.isError && toastErrors) toast.error(query.error.message);
    }, [query.isError, query.error, toastErrors]);

    // Return
    return {...query, data: query.data ?? empty, refresh: query.refetch,};
}
