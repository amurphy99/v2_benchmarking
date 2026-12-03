/* Fetch wrapper for every REST call, with the JWT attached.
--------------------------------------------------------------------------------
`@frontend/src/api/client`

A failed request throws a `RequestError` whose message is DRF's own explanation
when the backend sent one (such as "username: Username already exists."), so
the toasts that show it tell the user what to fix. It also keeps the status and
the error body, for a page that shows each problem beside the field it is about.

*/
import { getAccess } from "@/context/AuthProvider";
import { API_URL } from "../utils/constants";
import { refreshToken } from "./auth";

// DRF's key for a validation error about no single field (its `NON_FIELD_ERRORS_KEY` default)
const DRF_NON_FIELD_ERRORS_KEY = "non_field_errors";

// A failed request: what went wrong, its HTTP status, and DRF's error body (undefined: not JSON)
export class RequestError extends Error {
    constructor(message: string, public readonly status: number, public readonly body: unknown) { super(message); }
}


// --------------------------------------------------------------------------------
// Fetch/request wrapper with token auto-refresh
// --------------------------------------------------------------------------------
export async function request<T> (path: string, opts: RequestInit={}): Promise<T> {
    // Define the fetch call so it can be wrapped with a retry
    const access = getAccess();
    const doFetch = (token = access) => 
        fetch(`${API_URL}${path}`, {
            ...opts,
            headers     : {...(opts.headers || {}), "Content-Type": "application/json", ...(token && { Authorization: `Bearer ${token}` }),},
            credentials : "include", // send refresh cookie
        });

    // First try
    let response = await doFetch();
    
    // If it fails... (401 => unauthorized access)
    // if (response.status === 401) {
    //     // Try to refresh the access token before trying again
    //     try {
    //         const r = await refreshToken(access);
	// 		setAccess(r.access);
	// 		response = await doFetch(r.access); // retry with fresh token
    //     } catch (err: Error | unknown) {
    //         console.error("Token refresh failed: ", err);
    //         setAccess(undefined);
    //     }
    // }

    // 204 No Content => just return undefined (added for delete operations)
    if (response.status === 204) {
        return undefined as T;
    }

    // It failed again...
    if (!response.ok) throw await requestError(response);

    // Received response; return
    return response.json() as Promise<T>;
}

// --------------------------------------------------------------------------------
// The error for a failed request: DRF's error body when it sent JSON, else the HTTP status text
// --------------------------------------------------------------------------------
async function requestError(response: Response): Promise<RequestError> {
    // Django's own error pages (a 500) are HTML, not JSON
    const isJson = (response.headers.get("Content-Type") ?? "").includes("application/json");
    if (!isJson) return new RequestError(response.statusText, response.status, undefined);

    // DRF's error body, kept whole beside the message made from it
    const body = await response.json() as Record<string, unknown> | unknown[];
    return new RequestError(errorMessage(body), response.status, body);
}

// DRF's error body as one message
function errorMessage(body: Record<string, unknown> | unknown[]): string {
    // A bare list when a view refuses with a validation error of its own
    if (Array.isArray(body)) return body.join(" ");

    // `{"detail": "..."}` for most errors; `{"field": ["..."]}` for validation errors
    // (one about no single field comes under DRF's own key, which is left out of the message)
    if (typeof body.detail === "string") return body.detail;
    return Object.entries(body).map(([field, errors]: [string, unknown]) => {
        const message = [errors].flat().join(" ");
        return (field === DRF_NON_FIELD_ERRORS_KEY) ? message : `${field}: ${message}`;
    }).join("; ");
}
