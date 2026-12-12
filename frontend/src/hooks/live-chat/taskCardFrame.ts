/* The participant's task card (`task_card`), checked where the frame arrives.
--------------------------------------------------------------------------------
`@frontend/src/hooks/live-chat/taskCardFrame`

Some chat types show the participant their task materials beside the avatar
(`backend/chat_app/websocket/consumers/HARNESS_PROTOCOL.md` §13). Each card
replaces the last. `kind` says which chat type's card it is: this page shows a
planning chat type's card (`cooperative_planning` and `negotiation` send the
same shape, each under its own name) and `map_task` maps, and drops any other
kind, or a card that doesn't match its shape. Field names keep the wire's
spelling. A planning card's texts arrive in the chat's language, its own few
words (`labels`) included, so the page shows them as sent.

*/
// From this project
import type { MapTaskGiverMap, PlanningChatType } from "@/api";
import      { isPlanningChatType                } from "@/api";
import      { parseGiverMap                     } from "@/components/map_task/mapTaskViews";

// One item's line on a planning card
export type PlanningCardItem = {
    id    : string;          // Item id ("starter")
    label : string;          // What the line is labeled ("Starter")
    value : string | null;   // The agreed choice, written on the line (null while open)
};

// A planning card's own words, in the chat's language
export type PlanningCardLabels = {
    card        : string;   // The line over the title ("Your card")
    constraints : string;   // The line over the participant's constraints ("Only you know these:")
    complete    : string;   // The line shown once the whole plan is approved ("Plan complete")
};

// A planning chat type's card: the participant's brief and constraints, then a line per item
export type PlanningCard = {
    kind        : PlanningChatType;     // The planning chat type whose card it is
    language    : string;               // The chat's language as a BCP-47 tag ("de-DE"), for the card's `lang`
    labels      : PlanningCardLabels;   // The card's own words
    title       : string;               // The card's heading
    brief       : string;               // Who the participant is and the situation (the avatar never sees this)
    constraints : string[];             // The participant's own constraints (the avatar never sees these)
    items       : PlanningCardItem[];   // One line per item, in order
    complete    : boolean;              // The whole plan was approved
};

// The participant's Map Task map: its landmarks, and the route from the start to the finish
export type MapTaskCard = {kind: "map_task"} & MapTaskGiverMap;

// Every kind of card this page can show
export type TaskCard = PlanningCard | MapTaskCard;


// --------------------------------------------------------------------------------
// Parse a Task Card
// --------------------------------------------------------------------------------
// A `task_card` frame's data as a card (null for a kind this page can't show, or a malformed card)
export function parseTaskCard(data: unknown): TaskCard | null {
    if (!isRecord(data)) return null;
    if (isPlanningChatType(data.kind)) return parsePlanningCard(data, data.kind);
    if (data.kind === "map_task")      return parseMapCard(data);
    return null;
}

// The participant's Map Task map (null when malformed)
function parseMapCard(data: Record<string, unknown>): MapTaskCard | null {
    const map = parseGiverMap(data);
    return (map === null) ? null : {kind: "map_task", ...map};
}

// A planning chat type's card, under that chat type's name (null when malformed)
function parsePlanningCard(data: Record<string, unknown>, kind: PlanningChatType): PlanningCard | null {
    const {language, title, brief, constraints, items, complete} = data;
    if ((typeof language !== "string") || (typeof title !== "string") || (typeof brief !== "string") || !isStringList(constraints) || !Array.isArray(items) || (typeof complete !== "boolean")) return null;

    // The card's own words, and every line, must be well formed
    const labels = readLabels(data.labels);
    const lines  = items.map(readItem);
    if ((labels === null) || !lines.every((line: PlanningCardItem | null): line is PlanningCardItem => line !== null)) return null;
    return {kind, language, labels, title, brief, constraints, items: lines, complete};
}

// A planning card's own words (null when malformed)
function readLabels(value: unknown): PlanningCardLabels | null {
    if (!isRecord(value)) return null;
    const {card, constraints, complete} = value;
    if ((typeof card !== "string") || (typeof constraints !== "string") || (typeof complete !== "string")) return null;
    return {card, constraints, complete};
}

// One item's line (null when malformed)
function readItem(value: unknown): PlanningCardItem | null {
    if (!isRecord(value)) return null;
    const {id, label, value: choice} = value;
    if ((typeof id !== "string") || (typeof label !== "string") || !isTextOrNull(choice)) return null;
    return {id, label, value: choice};
}

// A plain JSON object
function isRecord(value: unknown): value is Record<string, unknown> {
    return (typeof value === "object") && (value !== null) && !Array.isArray(value);
}

// An array of strings
function isStringList(value: unknown): value is string[] {
    return Array.isArray(value) && value.every((entry: unknown) => typeof entry === "string");
}

// A string, or null
function isTextOrNull(value: unknown): value is string | null {
    return (value === null) || (typeof value === "string");
}
