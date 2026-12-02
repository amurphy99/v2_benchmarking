/* What the icons and marks on the protocol cards mean, in one line.
--------------------------------------------------------------------------------
`@frontend/src/pages/admin/study/components/ProtocolLegend`

A card shows its protocol as a strip of small icons (`ProtocolStrip`). This line
sits above the cards and names each one: the kinds of step, the two cue marks,
and the dashed rule where a session waits. It names only what the protocols on
the page use, so there is nothing in it to hunt for on the cards.

*/
import type { ReactElement } from "react";

// From this project
import type { ProtocolStep, StudyLibrary, StudyProtocol, TextPageKind         } from "@/api";
import type { ChatMode                                                        } from "@/pages/chat/chatModes";
import      { CHAT_MODES                                                      } from "@/pages/chat/chatModes";
import      { TEXT_PAGE_KINDS                                                 } from "../libraryLabels";
import type { StepCategory                                                    } from "../protocolSteps";
import      { chatTypeLabel, cuesLabel, stepSummary                           } from "../protocolSteps";
import type { StepLook                                                        } from "../stepLooks";
import      { chatLook, cueMarkClass, QUESTIONNAIRE_LOOK, STEP_WAIT_INK_CLASS } from "../stepLooks";
import      { STEP_WAIT_RULE_UPRIGHT_CLASS, TEXT_PAGE_LOOKS                   } from "../stepLooks";
import      { StepTile                                                        } from "./StepTile";

// One kind of step the legend names
type LegendEntry = {key: string; look: StepLook; label: string};

// One named mark: the mark, then its name
const LEGEND_ITEM_CLASS = "flex items-center gap-1.5 whitespace-nowrap";


// The kinds of step in use: questionnaires, each task's chat type, then each kind of text page
function legendEntries(steps: ProtocolStep[], library: StudyLibrary): LegendEntry[] {
    // What each step counts as (a text page counts as its file's kind)
    const used = new Set(steps.map((step: ProtocolStep): StepCategory | null => stepSummary(step, library).category));

    // The chat types in use, in the chat page's order, then any that page doesn't offer
    const offered   = CHAT_MODES.map((mode: ChatMode) => mode.chatType);
    const chatTypes = new Set(steps.flatMap((step: ProtocolStep) => (step.kind === "chat") ? [step.chat_type] : []));
    const ordered   = [...offered.filter((chatType: string) => chatTypes.has(chatType)), ...[...chatTypes].filter((chatType: string) => !offered.includes(chatType))];

    const entries: LegendEntry[] = [];
    if (used.has("questionnaire")) entries.push({key: "questionnaire", look: QUESTIONNAIRE_LOOK, label: QUESTIONNAIRE_LOOK.label});
    for (const chatType of ordered) entries.push({key: `chat:${chatType}`, look: chatLook(chatType), label: chatTypeLabel(chatType)});
    for (const kind of TEXT_PAGE_KINDS.filter((kind: TextPageKind) => used.has(kind))) entries.push({key: kind, look: TEXT_PAGE_LOOKS[kind], label: TEXT_PAGE_LOOKS[kind].label});
    return entries;
}


// --------------------------------------------------------------------------------
// Protocol Legend
// --------------------------------------------------------------------------------
// Each kind of step the page's protocols use, then the cue marks and the wait's rule where used
export function ProtocolLegend({protocols, library}: {
    protocols : StudyProtocol[];   // Every protocol the page shows
    library   : StudyLibrary;      // Every questionnaire and text page there is (it says what kind each text page is)
}): ReactElement {
    const steps = protocols.flatMap((protocol: StudyProtocol) => protocol.steps);
    const cues  = steps.some((step: ProtocolStep) => (step.kind === "chat") && (step.condition !== ""));
    const waits = steps.some((step: ProtocolStep) => step.gate);

    return (
        <div aria-label="What the icons on the cards mean" className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-admin-subtext" role="note">
            {/* The kinds of step */}
            {legendEntries(steps, library).map(({key, look, label}: LegendEntry) => (
                <span className={LEGEND_ITEM_CLASS} key={key}><StepTile look={look} size="sm" /> {label}</span>
            ))}

            {/* A speech task's cues, on and off */}
            {cues ? (
                <>
                    <span className={LEGEND_ITEM_CLASS}><span aria-hidden="true" className={cueMarkClass(true)}  /> {cuesLabel(true)}</span>
                    <span className={LEGEND_ITEM_CLASS}><span aria-hidden="true" className={cueMarkClass(false)} /> {cuesLabel(false)}</span>
                </>
            ) : null}

            {/* Where a session waits */}
            {waits ? (
                <span className={LEGEND_ITEM_CLASS}>
                    <span aria-hidden="true" className={`flex px-1 ${STEP_WAIT_INK_CLASS}`}><span className={`h-4 ${STEP_WAIT_RULE_UPRIGHT_CLASS}`} /></span> Waits for the researcher
                </span>
            ) : null}
        </div>
    );
}
