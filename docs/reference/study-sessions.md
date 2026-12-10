# Study Sessions

How to run a full study session, and what the participant sees along the way.\
**Last updated:** 2026-12-09

A "study session" walks one participant through a "protocol" one step at a time, on a shared study account (see [Accounts and Roles](accounts.md)).


## Running a Session

**(1) Build a protocol**\
Under `Studies`, open `Protocols`, create a new protocol (or open an existing one), add the steps in order, and configure each one.

<img src="../images/study/protocol-timeline.webp" width="760" alt="A protocol's timeline: questionnaires, instructions, a break, and the three speech tasks, with their cue pills and the steps that wait for the researcher">
<br><br>
<img src="../images/study/protocol-step.webp" width="760" alt="One speech task step opened in the protocol designer: its task, its version, and a switch for each cue">
<br><br>

**(2) Start a session**\
Under `Studies`, open `Study Sessions` and press "Start session". Pick a study account and the protocol, and type the participant ID (you track which ID matches each participant; the system doesn't know). *An account can only be in one session at a time.*

<img src="../images/study/session-start.webp" width="760" alt="The Start a session form on the Study Sessions page: study account, protocol, participant ID, pilot, and notes">
<br><br>

**(3) Participant setup**\
Log the participant in on whatever study account you started the session for.

**(4) Session**\
The participant completes the session, pressing "Start" or "Continue" on each step as they go, and the researcher can follow along via the `Study Sessions` page.

<img src="../images/study/session-running.webp" width="760" alt="The top of a running session's page: the step it is on, how long its chat has run, and Open live chat, End chat, Skip, and Restart">
<br><br>

**(5) Finish**\
After the last step the participant sees a thank-you screen, and the data is saved automatically.

| Choices and typed answers (pre-session) | Ratings (mid-session) |
|:---:|:---:|
| <img src="../images/study/session-answers-choices.webp" width="400" alt="A finished session's pre-session questionnaire opened on its session page: each question beside its answer, with chosen options, a typed answer, Not asked, and Not answered"> | <img src="../images/study/session-answers-ratings.webp" width="400" alt="The same session's mid-session questionnaire: each statement beside its rating, as a number, five dots, and the point's label"> |


<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Step States                                                                      -->
<!-- -------------------------------------------------------------------------------- -->
## Step States

During a session, whatever step the participant is currently on will be in one of the below states:

| Step State       | What the participant sees |
| ---------------- | ------------------------- |
| **All Steps** | |
| `Waiting`        | "Please wait", until the researcher allows them to proceed. |
| `Ready`          | The step itself: the text and Continue, the questionnaire, or the speech task with its Start button. |
|                  | |
| **Speech Tasks** | |
| `Running`        | Shown while a speech task's chat runs. |
| `Ended`          | "This conversation is over" and Continue (+ the task's "reveal" if configured to be shown). |
| `Interrupted`    | "Try again". The chat stopped before it finished, or the participant never spoke in it. |

- *A speech task only counts as done if its chat ended normally and the participant actually said something. A chat that ended because nobody was using it counts as interrupted.*

| `Waiting` | `Ready` (a questionnaire) |
|:---:|:---:|
| <img src="../images/study/participant-waiting.webp" width="400" alt="The participant's screen while a step waits for release: Please wait"> | <img src="../images/study/participant-questionnaire.webp" width="400" alt="The participant's screen for a questionnaire: its title, its introduction, and the first question"> |
| **`Ready`** (a speech task) | **`Interrupted`** |
| <img src="../images/study/participant-task-start.webp" width="400" alt="The participant's screen for a speech task before it starts: the avatar, an empty card, and Start"> | <img src="../images/study/participant-try-again.webp" width="400" alt="The participant's screen after a try that didn't finish: the same stage, with a note to press Start again"> |



<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Researcher Controls                                                              -->
<!-- -------------------------------------------------------------------------------- -->
## Researcher Controls

Researchers have access to the following set of controls from the session page:

| Control         | What it does          |
| --------------- | --------------------- |
| **Release**     | Lets the participant into a step that is set to wait. |
| **Skip**        | Marks a step that hasn't been done yet as skipped, and the session moves on. |
| **Restart**     | Sends the session back to a step to do it again, then carries on from there. |
| **End chat**    | Ends the running chat normally. |
| **End session** | Ends the whole session early. |

- *A questionnaire whose answers were already submitted can't be restarted.*
- *Skipping or restarting a step, or ending the session, also ends a chat that is running in it.*

<img src="../images/study/session-waiting.webp" width="760" alt="The top of a session's page while a step waits for the researcher: Release and Skip">
<br><br>

Full details are in the [study README](../../backend/chat_app/services/study/README.md#sessions).


