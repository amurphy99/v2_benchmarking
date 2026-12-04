/* A study account's only page: its study session, one step at a time.
--------------------------------------------------------------------------------
`@frontend/src/pages/study/StudySessionPage`

A study account lands here after signing in and can open no other page
(`routes/Protected`). The page asks the backend every few seconds what to show
(`useStudyParticipantView`), so a release, a skip, a restart, or the next
participant's session shows up without a reload:

- Nothing has run on the account yet: please wait for the researcher.
- A session is running: the step it is on. A step waiting for its release asks
  the participant to wait. An open one is a page of text with Continue
  (`StudyTextPageStep`), a questionnaire (`StudyQuestionnaireStep`), or a speech
  task (`StudyChatStep`).
- The session is over: a thank you, which stays until the next session starts.

The page frames itself in the chat page's colors, with no header, footer, or
navigation menu. Log out is offered only while no session is running, so the
shared account isn't signed out partway through by a stray click.

Two things are kept here across steps. A questionnaire's answers so far stay
with the page while the session shows another step, and are dropped as soon as
the session is over, since the next one is another participant's. And each try
at a speech task counts up, so that Try again gives the task a fresh stage.

The page's own words come in the language the backend names with every answer
(`content_language`): the account's until a session has run on it, and then
its latest session's, which is the language that session's questionnaires,
text pages, and chats are in. The questionnaire form and the chat stage get
their words in the same language (`formText`, `ChatTextContext`), and the
document is marked with it. Before the first answer the page doesn't know its
language, so it shows a spinner and no words. If the backend can't be reached
at all, it says so in English.

A speech task whose step leaves the avatar open shows the account's own, from
its settings (re-read on every visit, like the chat page's). Neither read
toasts when it fails: the page says in its own words that it can't reach the
backend, and keeps asking.

*/
import type { ReactElement        } from "react";
import      { useEffect, useState } from "react";

// From this project
import      { formText                  } from "@/components/study/formText";
import      { useAuth                   } from "@/context/AuthProvider";
import      { useStudyParticipantView   } from "@/hooks/queries/useStudyParticipant";
import      { useUserSettings           } from "@/hooks/queries/useUserSettings";
import      { ChatTextContext, chatText } from "@/pages/chat/chatText";
import      { StudyChatStep             } from "./components/StudyChatStep";
import      { StudyFrame                } from "./components/StudyFrame";
import      { StudyNotice               } from "./components/StudyNotice";
import type { StudyDraft                } from "./components/StudyQuestionnaireStep";
import      { StudyQuestionnaireStep    } from "./components/StudyQuestionnaireStep";
import      { StudyTextPageStep         } from "./components/StudyTextPageStep";
import      { studyText                 } from "./studyText";

// A questionnaire nobody has touched yet: no answers, on its first page
const STUDY_EMPTY_DRAFT: StudyDraft = {answers: {}, page: 0};

// The language of what the page says before the backend's first answer names its own
const STUDY_FIRST_LANGUAGE = "en";


// ================================================================================
// Study Session Page
// ================================================================================
// What a study account sees: a message while it waits, or the step its session is on
export function StudySessionPage(): ReactElement {
    const { logout } = useAuth();
    const { data: view, dataUpdatedAt: viewAt, isError: offline, refresh } = useStudyParticipantView();

    // The account's own avatar, for a task that leaves it open (null until the settings arrive)
    const { data: settings, isFetchedAfterMount } = useUserSettings(false);
    const accountAvatar = isFetchedAfterMount ? settings.modelChoice : null;

    // The account's latest session (null: none, or not known yet), and the running one (null: none is)
    const session = (view === null) ? null : view.session;
    const running = ((session !== null) && (session.status === "active")) ? session : null;

    // The page's words, in the language the backend names
    const content = (view === null) ? STUDY_FIRST_LANGUAGE : view.content_language;
    const text    = studyText(content);

    // The document carries the page's language, for screen readers and the browser's own tools
    // (put back as it was when the page goes away: the rest of the app is English)
    useEffect(() => {
        const before = document.documentElement.lang;
        document.documentElement.lang = content;
        return () => { document.documentElement.lang = before; };
    }, [content]);

    // --------------------------------------------------------------------------------
    // What the Page Keeps Across Steps
    // --------------------------------------------------------------------------------
    // Each questionnaire's answers so far, by step id, and how many times a speech task was tried again
    const [drafts, setDrafts] = useState<Record<number, StudyDraft>>({});
    const [tries,  setTries ] = useState(0);

    // A step's answers so far (none yet for an untouched one), and a change from what they are now
    const draftOf     = (all: Record<number, StudyDraft>, id: number): StudyDraft => (id in all) ? all[id] : STUDY_EMPTY_DRAFT;
    const changeDraft = (id: number, change: (draft: StudyDraft) => StudyDraft): void => {
        setDrafts((all: Record<number, StudyDraft>) => ({...all, [id]: change(draftOf(all, id))}));
    };

    // Nothing typed outlives its session: the next one is another participant's
    const runningId = (running === null) ? null : running.id;
    useEffect(() => { setDrafts({}); }, [runningId]);

    // A new step starts from the top of the page
    const stepId = (running === null) ? null : running.step.id;
    useEffect(() => { window.scrollTo({top: 0}); }, [stepId]);

    // --------------------------------------------------------------------------------
    // Render
    // --------------------------------------------------------------------------------
    // Nothing is known yet, not even the page's language: a spinner alone while the first answer
    // is on its way, and a line in English when the backend can't be reached
    if (view === null) {
        if (!offline) return <StudyFrame layout="message" text={text}><StudyNotice mark="working" /></StudyFrame>;
        return <StudyFrame layout="message" onLogOut={logout} text={text}><StudyNotice body={text.unreachable} mark="working" /></StudyFrame>;
    }

    // No session is running: wait for the first one, or the last one is over
    if (session === null) return <StudyFrame layout="message" offline={offline} onLogOut={logout} text={text}><StudyNotice body={text.waiting.body} mark="working" title={text.waiting.title} /></StudyFrame>;
    if (running === null) {
        const finished = (session.status === "completed");
        const words    = finished ? text.finished : text.endedEarly;
        return <StudyFrame layout="message" offline={offline} onLogOut={logout} text={text}><StudyNotice body={words.body} mark={finished ? "done" : "stopped"} title={words.title} /></StudyFrame>;
    }

    // A step waiting for its release: the participant waits for the researcher
    const {step: shown, progress} = running;
    if (shown.state === "gated") return <StudyFrame layout="message" offline={offline} progress={progress} text={text}><StudyNotice body={text.gated.body} mark="waiting" title={text.gated.title} /></StudyFrame>;

    // A page of text, or a questionnaire (each step mounts fresh, so nothing carries over)
    if (shown.kind === "text_page") return <StudyTextPageStep key={shown.id} offline={offline} page={shown.text_page} progress={progress} stepId={shown.id} text={text} untranslated={shown.untranslated} />;
    if (shown.kind === "questionnaire") {
        return (
            <StudyQuestionnaireStep
                draft         = {draftOf(drafts, shown.id)}
                formText      = {formText(content)}
                key           = {shown.id}
                offline       = {offline}
                onDraft       = {(change: (draft: StudyDraft) => StudyDraft) => changeDraft(shown.id, change)}
                progress      = {progress}
                questionnaire = {shown.questionnaire}
                stepId        = {shown.id}
                text          = {text}
                untranslated  = {shown.untranslated}
            />
        );
    }

    // A speech task: with its step's avatar, or the account's own once this visit's settings are in,
    // on a stage whose own words are in the page's language
    const model = (shown.chat.avatar !== "") ? shown.chat.avatar : accountAvatar;
    if (model === null) return <StudyFrame layout="message" offline={offline} progress={progress} text={text}><StudyNotice body={text.loading} mark="working" /></StudyFrame>;
    return (
        <ChatTextContext.Provider value={chatText(content)}>
            <StudyChatStep
                chat      = {shown.chat}
                key       = {`${shown.id}:${tries}`}
                model     = {model}
                offline   = {offline}
                onRefresh = {refresh}
                onRetry   = {() => setTries((count: number) => count + 1)}
                progress  = {progress}
                state     = {shown.state}
                stepId    = {shown.id}
                text      = {text}
                viewAt    = {viewAt}
            />
        </ChatTextContext.Provider>
    );
}
