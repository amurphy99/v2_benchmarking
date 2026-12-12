/* How each kind of step looks on the study pages: name, icon, color, and shape.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/stepLooks`

A step's color and the shape behind its icon both say what kind of step it is,
and how much it matters. A speech task is a rounded square with its chat type's
own icon and color, the same as on the chat history cards
(`components/chat_lists/chatTypePresentation`). A questionnaire is a purple
circle. A page of text has no shape behind it at all: only its green icon, one
for instructions and another for a break, since those are the lightest parts of
a session. Purple and green stand apart from the tasks' blue, amber, lime, and
rose (lime is the yellow-green of the newest task, negotiation: a light tile
with a dark icon, where a page of text is a bare, darker green icon).

Two more things about a step are marks in ink, not colors of their own. A speech
task's cues are filled with them on and hollow with them off. Where the session
waits for the researcher is a dashed rule: across the gap on a timeline, and
upright between two steps in a card's strip.

A row opened on either timeline (the designer's, or a session's) sits on a cool
gray, so it stands apart from the warm page around the timeline.

*/
import type { IconType                                                                 } from "react-icons";
import      { LuCirclePause, LuCoffee, LuFileQuestion, LuFileText, LuListChecks, LuMic } from "react-icons/lu";

// From this project
import type { LibraryTextPage, ProtocolStep, StudyLibrary, TextPageKind } from "@/api";
import type { ChatTypePresentation                                      } from "../components/chat_lists/chatTypePresentation";
import      { chatTypePresentation                                      } from "../components/chat_lists/chatTypePresentation";
import      { TEXT_PAGE_KIND_LABELS                                     } from "./libraryLabels";

// What sits behind a step's icon: a rounded square, a circle, or nothing
export type StepShape = "square" | "circle" | "bare";

// What a step looks like wherever it is drawn: name, icon, colors, and the shape behind the icon
// (`tile` is the shape's fill and the icon's color; for a bare look, the icon's color alone)
export type StepLook = Pick<ChatTypePresentation, "label" | "icon" | "tile" | "accent"> & {shape: StepShape};

// The purple of questionnaires and the green of text pages: the icon's colors, then the solid one
const STEP_PURPLE = {tile: "bg-violet-100 text-violet-800", accent: "bg-violet-500" };
const STEP_GREEN  = {tile: "text-emerald-700",              accent: "bg-emerald-500"};

// Behind a timeline's row while it is open (the admin pages' warm grays sit too close to the page itself)
export const STEP_OPEN_ROW_CLASS = "bg-slate-100";


// --------------------------------------------------------------------------------
// Looks
// --------------------------------------------------------------------------------
// A questionnaire
export const QUESTIONNAIRE_LOOK: StepLook = {label: "Questionnaire", icon: LuListChecks, shape: "circle", ...STEP_PURPLE};

// A text page of each kind
export const TEXT_PAGE_LOOKS: Record<TextPageKind, StepLook> = {
    instructions : {label: TEXT_PAGE_KIND_LABELS.instructions, icon: LuFileText, shape: "bare", ...STEP_GREEN},
    break        : {label: TEXT_PAGE_KIND_LABELS.break,        icon: LuCoffee,   shape: "bare", ...STEP_GREEN},
};

// A text page the library doesn't have, so there is no telling which kind it was
export const TEXT_PAGE_UNKNOWN_LOOK: StepLook = {label: "Instructions or break", icon: LuFileQuestion, shape: "bare", ...STEP_GREEN};

// "A speech task", before a chat type is picked for it (the add button's look)
export const SPEECH_TASK_LOOK: StepLook = {label: "Speech task", icon: LuMic, shape: "square", tile: "bg-admin-muted text-admin-text", accent: "bg-admin-borderStrong"};

// A speech task of one chat type: that chat type's icon and colors, in a rounded square
export function chatLook(chatType: string): StepLook {
    return {...chatTypePresentation(chatType), shape: "square"};
}

// How one step looks: a speech task by its chat type, a text page by its file's kind
export function stepLook(step: ProtocolStep, library: StudyLibrary): StepLook {
    if (step.kind === "chat")          return chatLook(step.chat_type);
    if (step.kind === "questionnaire") return QUESTIONNAIRE_LOOK;

    const page = library.text_pages.find((file: LibraryTextPage) => file.id === step.text_page);
    return (page === undefined) ? TEXT_PAGE_UNKNOWN_LOOK : TEXT_PAGE_LOOKS[page.kind];
}


// --------------------------------------------------------------------------------
// Marks
// --------------------------------------------------------------------------------
// A speech task's cue mark: a filled dot with its cues on, a ring with them off
export function cueMarkClass(on: boolean): string {
    return on ? "h-2.5 w-2.5 shrink-0 rounded-full bg-slate-800" : "h-2.5 w-2.5 shrink-0 rounded-full border-2 border-slate-400";
}

// Where a session waits for the researcher: the icon beside the words that say so, and their ink
export const STEP_WAIT_ICON: IconType = LuCirclePause;
export const STEP_WAIT_INK_CLASS      = "text-slate-700";

// The dashed rule that marks the place: across a timeline's gap, faint beside its words,
// and upright in a card's strip and the legend, darker because it stands alone there
export const STEP_WAIT_RULE_ACROSS_CLASS  = "border-t-2 border-dashed border-current opacity-40";
export const STEP_WAIT_RULE_UPRIGHT_CLASS = "w-0 border-l-2 border-dashed border-current opacity-70";

// A wait's gap above its step on a timeline (the page's own background shows there), and the rule
// either side of its words (the designer's timeline and a session's draw it alike)
export const STEP_WAIT_BAND_CLASS      = "flex items-center gap-3 border-b border-admin-border bg-admin-surface px-4 py-1.5 text-xs font-semibold";
export const STEP_WAIT_BAND_RULE_CLASS = `h-0 flex-1 ${STEP_WAIT_RULE_ACROSS_CLASS}`;
