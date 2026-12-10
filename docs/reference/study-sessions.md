# Study Sessions

How to run a full study session, and what the participant sees along the way.\
**Last updated:** 2026-12-10

A "study session" walks one participant through a "protocol" one step at a time, on a shared study account (see [Accounts and Roles](accounts.md)).


## Running a Session

*Each of these steps is done while logged in with a ["researcher"](accounts.md) account.*

<!-- (1) Build a protocol -->
### (1) Build a protocol
Under the `Studies` tab, open `Protocols`, create a new protocol (or open an existing one), add the steps in order, and configure each step (e.g., questionnaire, task) as needed.

<dl><dd><details open><summary><em>The "timeline" (ordered steps) of a protocol + the expanded configuration view for a task.</em></summary>

<img src="../images/study/protocol-timeline.webp" width="760" alt="A protocol's timeline: questionnaires, instructions, a break, and the three speech tasks, with their cue pills and the steps that wait for the researcher">
<br><br>
<img src="../images/study/protocol-step.webp" width="760" alt="One speech task step opened in the protocol designer: its task, its version, and a switch for each cue">
<br>

</details></dd></dl>



<!-- (2) Start a session -->
### (2) Start a session
**Every session (a run through a protocol) must be initialized by a researcher.** Under the `Studies` tab, open `Study Sessions` and press "Start session". Pick a study account (the login to use for the participant), the protocol for them to complete, and give them a participant ID (researchers must track which ID matches each participant; the system doesn't know).

<dl><dd><details open><summary><em>"Start a session" form.</em></summary>

<img src="../images/study/session-start.webp" width="760" alt="The Start a session form on the Study Sessions page: study account, protocol, participant ID, pilot, and notes">
<br>

</details></dd></dl>



<!-- (3) Run the session -->
### (3) Run the session
If the participant is not already logged in, give them the selected study account's credentials. The session will begin automatically once they log in and click the "Start" button. The participant can then go through each step of the protocol on their own, or you can follow along via the `Study Sessions` page.

<dl><dd><details open><summary><em>Preview the current step of a running session (a full list of steps is further down the page).</em></summary>

<img src="../images/study/session-running.webp" width="760" alt="The top of a running session's page: the step it is on, how long its chat has run, and Open live chat, End chat, Skip, and Restart">
<br>

</details></dd></dl>



<!-- (4) Finish -->
### (4) Finish
After the last step the participant sees a thank-you screen, and the data is saved automatically.

<dl><dd><details open><summary><em>Inspect questionnaires for a completed session.</em></summary>

<img src="../images/study/session-finished.webp" width="760" alt="A finished session's page, opened from Study Sessions: the participant ID, study account, and protocol, the Finished summary, and the pre-session questionnaire step opened to show each question beside its answer">
<br><br>
<img src="../images/study/session-finished-ratings.webp" width="760" alt="Further down the same page, the mid-session questionnaire step opened: each statement beside its rating, as a number, five dots, and the point's label">
<br>

</details></dd></dl>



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


<!-- "Step States" Figure(s) -->
<dl><dd><details open><summary><em>The participant's screen in each state.</em></summary>

| `Waiting` | `Ready` (a questionnaire) |
|:---:|:---:|
| <img src="../images/study/participant-waiting.webp" width="400" alt="The participant's screen while a step waits for release: Please wait"> | <img src="../images/study/participant-questionnaire.webp" width="400" alt="The participant's screen for a questionnaire: its title, its introduction, and the first question"> |
| **`Ready`** (a speech task) | **`Interrupted`** |
| <img src="../images/study/participant-task-start.webp" width="400" alt="The participant's screen for a speech task before it starts: the avatar, an empty card, and Start"> | <img src="../images/study/participant-try-again.webp" width="400" alt="The participant's screen after a try that didn't finish: the same stage, with a note to press Start again"> |

</details></dd></dl>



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

<!-- "Researcher Controls" Figure(s) -->
<dl><dd><details open><summary><em>The participant has moved on to step 3, which was configured to require the researcher's approval before they can begin.<br>("Release" starts this step for the participant; "Skip" moves past it straight to step 4)</em></summary>

<img src="../images/study/session-waiting.webp" width="760" alt="The top of a session's page while a step waits for the researcher: Release and Skip">
<br>

</details></dd></dl>

<br>

<hr>

Full details are in the [study README](../../backend/chat_app/services/study/README.md#sessions).


