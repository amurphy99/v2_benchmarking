/* The question before a chat ends: are you sure?
--------------------------------------------------------------------------------
`@frontend/src/components/modals/SaveChatModal`

The chat page shows it when the participant presses End chat, and a study
session's chat step shows it with its own words (`text`). An ended chat can't
be gone back to, so the modal can't be clicked away: it closes through one of
its two answers, or its close button (which is a no).

*/
import type { ReactElement  } from "react";
import      { Button, Modal } from "react-bootstrap";

// The modal's words: its title, its question, its two answers, and its close button's name
export type EndChatText = {title: string; body: string; no: string; yes: string; close: string};

// What the chat page asks
const END_CHAT_TEXT: EndChatText = {
    title : "Save & End Chat",
    body  : "Are you sure you want to finish chatting? You will not be able to continue this chat.",
    no    : "No",
    yes   : "Yes",
    close : "Close",
};


// ================================================================================
// Save Chat Modal
// ================================================================================
// Ask before ending the chat (yes ends it; no, or the close button, goes back to it)
export default function SaveChatModal({show, onClose, saveChat, text = END_CHAT_TEXT}: {
    show     : boolean;                   // The question is showing
    onClose  : () => void;                // The answer was no
    saveChat : () => void;                // The answer was yes: end the chat
    text?    : EndChatText | undefined;   // The modal's words (the chat page's unless given)
}): ReactElement {
    return (
        <Modal show={show} onHide={onClose} backdrop="static" keyboard={false} centered >

            <Modal.Header closeButton closeLabel={text.close}><Modal.Title> {text.title} </Modal.Title> </Modal.Header>
            <Modal.Body> {text.body} </Modal.Body>
            <Modal.Footer>
                <Button onClick={onClose } variant="outline-primary"> {text.no}  </Button>
                <Button onClick={saveChat} variant="danger"         > {text.yes} </Button>
            </Modal.Footer>

        </Modal>
    );
}
