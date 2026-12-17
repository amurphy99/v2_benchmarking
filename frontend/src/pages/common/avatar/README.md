# Frontend // Avatar Control <br> `frontend/src/pages/common/avatar/..`

How the web app's avatars are driven: by the page itself, by the backend's
`robot_action` frames, and, for the Smiley, by backend **plans**: timed,
multi-step commands that line up with the reply the avatar speaks. This is the
overview of all of it, written for whoever designs the backend side. It walks
through every piece of frontend code involved, so the backend can be built
against what the client actually does.

| Read with | What it covers |
|---|---|
| `backend/chat_app/websocket/consumers/HARNESS_PROTOCOL.md` | The plan frames' exact contract: every field, default, range, and limit, plus the Smiley's names (and the `task_card` frame) |
| `smiley/README.md` | How the Smiley builds and draws each frame |
| `backend/chat_app/websocket/consumers/CLIENT_PROTOCOL.md` | Today's chat protocol: `robot_action`, `llm_response`, `audio_chunk`, `cancel_audio`, `pause_audio`, `resume_audio`, `tts_playback` |

> **Status:** the plan pathway runs end to end. The backend's
> `cooperative_planning` chat type sends setups and plans, and the chat page runs
> them through `useLiveChat` (§7). The avatar demo page (`/avatar-demo`) plays the
> backend's part with example plans. `robot_action` is unchanged.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- The Avatars                                                                      -->
<!-- -------------------------------------------------------------------------------- -->
## 1. The avatars

`avatarRegistry.tsx` lists them. A page renders `<Avatar model zoom ref />`
(`Avatar.tsx`) and drives the avatar through its `AvatarHandle`. The chat page
shows the participant's `UserSettings.modelChoice`, unless the chat's setup
picked another one for that chat; an id with no entry shows the Smiley. When
the chat starts, the page sends the avatar it shows (`avatar` on the socket),
and a task chat's run saves it.

| id | What it is | `robot_action` | Plans | Page-driven features |
|---|---|---|---|---|
| `smiley` | A code-drawn 2D emoji face, redrawn every animation frame | yes | yes | gaze, conversation state, speech level, speech gaze, sleep |
| `smiley-brows` | The same face, with its eyebrows always showing | yes | yes | the same |
| `robot` | The same face drawn as a silver robot: a wide head with antennas, and the face in light on a dark screen | yes | yes, and its lights show each conversation state's light and a plan's color | the same |
| `qt`, `buddy` | Clip-based 3D models of the two robots, shown in the web app | yes (their own clip names) | no | none |

* `AvatarEntry.plans` is the avatar's **plan catalog**: the names a plan may
  use with it. `null` means it can't run plans, and a plan sent to it is
  rejected.
* `AvatarEntry.features` lists the optional handle methods it implements. An
  avatar without one simply doesn't have it, so pages call them freely.
* The Robot is the Smiley's face controller with its own renderer (`robot/`),
  so everything below about the Smiley's actions, plans, and setups holds for
  it too. `smiley/README.md` covers what the two share and where the Robot is
  tuned. The Robot also has two props the Smiley doesn't: a laptop it types
  on, and hologram screens that open beside it (`robot/props/`).
* `smiley` and `robot` are `UserSettings.modelChoice` values, so a participant
  can be given either, and a new account starts with `robot`. `smiley-brows` is
  not, so it can only be picked for one chat in the chat page's setup, or on the
  avatar demo page (which opens on the Robot).
* Every id here is also in `ChatRun.AVATAR_CHOICES`
  (`backend/chat_app/models/runs/run.py`), the avatars a chat's socket may name.
  A new avatar goes in both, or the backend refuses chats that show it (close
  code `4005`).
* The physical QT and Buddy robots are separate clients with their own code.
  They only get `robot_action`.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Who Drives the Avatar                                                            -->
<!-- -------------------------------------------------------------------------------- -->
## 2. Three ways the avatar is driven

| Source | What it controls | Code |
|---|---|---|
| The page | Sleep, the conversation look, the mouth, and the automatic behaviors | `pages/chat/useChatAvatar.ts`, `useSpeakingAvatar.ts` |
| `robot_action` (today) | One named emotion or animation, with an optional hold | `performAction()` on every avatar |
| Plans (new, Smiley only) | Sequences of face, head, gaze, map, breath, blink, light, and state changes, timed to each other and to the reply | `avatar_setup` and `avatar_plan` in, `avatar_feedback` out (§3, §4) |

### 2.1 The page's part

* **Sleep:** asleep whenever the chat isn't running and no reply is playing;
  waking plays the Yawn (`useChatAvatar`).
* **Conversation look:** listening while the microphone is on, thinking from
  the participant's finished utterance until the reply starts, speaking while
  the reply plays, and idle while the chat is stopped (`useChatAvatar`).
* **Mouth:** follows the reply's loudness at the moment the speakers play it
  (`useSpeakingAvatar`). The speech phases (looking away at pauses, aside over
  the last few words) are only sent on the demo page for now.
* **Breath before speaking** (`prepareToSpeak`): only the demo's simulated turn
  calls it.

### 2.2 `robot_action`

`{kind, value, duration_ms}` (`CLIENT_PROTOCOL.md` §3.1). The backend sends the
LLM's mood as an `emotion` as soon as the LLM returns, before the reply's
`llm_response`. The mood and the admin panel's buttons go out through the same
relay, which fills in `duration_ms: 3000` when one is missing
(`format_send_actions_command` in
`backend/chat_app/websocket/consumers/utils/groups.py`). The Smiley matches the
value by name in its three categories, or picks a random name for a mood
(`smiley/actions/smileyActions.ts`); an unknown value goes back to the resting
face. A `robot_action` also counts as a newer plan: it drops the running plan's
waiting steps.

### 2.3 Plans

A **setup** (`avatar_setup`) sets the session's resting face, which automatic
behaviors run, and the light each conversation state shows, and hands the
conversation state to the backend. A **plan**
(`avatar_plan`) is a list of steps that run in order on the client's clock.
Each step does one or more actions at a moment: when the step before ends, or a
moment in a reply. The client reports back (`avatar_feedback`) when a plan asks,
and always when it rejects one. The backend picks this pathway by chat type;
there is no handshake.

### 2.4 When the sources overlap

* **Conversation state:** the face shows the page's "speaking" while reply audio
  plays. Otherwise it shows the backend's state once a setup or a plan's `state`
  has set one, and otherwise the page's (`shownState` in
  `smiley/useFaceController.ts`).
* **Gaze**, highest first: the demo's gaze pad, a plan's look, the speech
  phase's look (when speech gaze is on), the conversation state's look, then
  the idle look (`smiley/behavior/gaze.ts`).
* **Lights:** the light of the state the face shows (from the setup's `lights`),
  with a plan's `light` over it (`smiley/behavior/lights.ts`).
* **Face:** a plan's `face` and a `robot_action` emotion use the same expression
  layer, and the newest wins. A new movement replaces the one playing.
* **Holds outlive their plan:** a held face, look, pose, or light, or the
  raised map, stays until replaced, released, or reset.

### 2.5 What runs on its own

| Behavior | Switch (`avatar_setup.auto`) |
|---|---|
| Blinks at random gaps (a plan can add one) | always on |
| Breathing (a plan can take a deliberate breath; the Robot's lights swell with each one) | always on |
| Lip sync, and easing between targets | always on |
| The idle look: eyes on the user for the first 3 s idle, then small glances around them, then wider looks around the room (the head following) once it has been idle 8 s. Outside `idle`, the small glances | `idle_glances` |
| Eyes drifting up and aside while thinking | `thinking_look` |
| Speech gaze: away at pauses, aside over the last words, back at the end | `speech_gaze` (the page must also send speech phases) |
| A slight sway, and now and then a head cock, while listening | `listening_motions` |
| Slightly wider eyes while listening, and slower blinks while thinking | `state_eyes` |
| The shown state's light, on an avatar drawn with lights | the setup's `lights` (none without a setup) |

Without a setup, every switch is on. A setup sets each one, and a switch it
leaves out takes the protocol's default: on, except `speech_gaze`. With every
switch off, the face looks the same in every state (what a chat without cues
gets), and a state's light still shows.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- What a Plan Can Do                                                               -->
<!-- -------------------------------------------------------------------------------- -->
## 3. What a plan can do

A summary; every field, default, and limit is in `HARNESS_PROTOCOL.md` §2-§3.

### 3.1 Frames

| Frame | Direction | What it carries |
|---|---|---|
| `avatar_setup` | backend → client | `rest` (the resting face), `auto` (the switches in §2.5), `sounds` (short clips a plan can play), and `lights` (a light for each conversation state). Each setup replaces the last, and plans never cancel it |
| `avatar_plan` | backend → client | `{id, turn?, feedback?, expire_ms?, steps}`: up to 64 steps that run in order. No steps is a pure cancel |
| `avatar_feedback` | client → backend | `rejected` always; `started`, `step`, `dropped`, `ended` when the plan asks (§4.6) |

### 3.2 Steps

Each step has a moment, a length, and its actions.

* **When it starts:** `start_on` plus `wait_ms`. `start_on` is `previous` (the
  default: when the step before ends), `reply_text` (the reply's `llm_response`
  arrived), `reply_audio` (its first audio is heard), `reply_end` (its last
  audio ends), or `{"sentence": n}` (sentence n's first audio is heard).
* **Starting early:** `wait_ms` may be negative on the audio moments.
  `hold_audio_ms` lets the client delay that reply's audio so such a step gets
  its full lead (§5.3).
* **How long it lasts:** `ms`, or by default its actions' natural length (the
  longest one). `ms` never cuts an action short: a short `ms` (even 0) lets the
  next step start while this one's actions keep playing. That is how two things
  overlap in one plan.

### 3.3 Actions

| Action | What it does on the Smiley |
|---|---|
| `face` | Shows an expression at a strength (0 to 1, partway from the resting face), for a hold, with its own in and out times. `"rest"` goes back |
| `move` | Plays a movement (Nod, Shake No, …), scaled by `strength`, faster or slower by `speed` |
| `animation` | Plays an animation: a held one (Ponder) acts like a face, a timed one (Yawn, the Glances) runs its length |
| `pose` | Holds the head turned and leaning, on top of the face's own pose, for a hold. `"rest"` eases out |
| `gaze` | Looks at a point, scans around one, traces a path, or reads line by line, in the `user`, `screen`, `map`, or `card` frame, for a hold. `head` turns the head along by a share. `"release"` goes back to the automatic look. The Robot can also look at its `laptop` and at each hologram screen (`hologram_left`, `hologram_right`), which turns its whole head to face them. A look there that names no form is the prop's own: the laptop is read line by line, and a screen is hopped around |
| `prop` | Brings out or puts away the map or the card (`hold`), and raises it from 0 to 1 (`raise`). On the Robot, also the `laptop` (raising opens its lid) and the `hologram` screens (one of them or both, by `screens`; they have no lowered form, so a lower closes them) |
| `breath` | One deliberate breath: in, held (a null hold lasts until "speaking" starts, at most 2.5 s), and out |
| `blink` | One blink now |
| `sound` | Plays one of the setup's short sounds ("mm-hm") beside any reply's audio. The plans hook plays it (`plans/planSounds.ts`), not the face |
| `light` | Puts a color on some of the Robot's lights (its antenna tips, the face on its screen, the glow on its glass), over the light of the state it is in, at a strength, for a hold, with its own fade times and, if asked, a pulse. `"rest"` goes back to the state's light. The Smiley has no lights and shows nothing |
| `state` | Sets the conversation state: `idle`, `listening`, or `thinking` (the client owns `speaking`). The Robot's lights fade to that state's light |
| `reset` | Face back to rest, the movement stopped, the look and pose released, breathing back to its rhythm, and a plan's color off the lights (the map, the state, and the state's light stay) |

### 3.4 Coordinates

* **Gaze and head:** -1 to 1 each way, left and right always the viewer's,
  positive y down. The user is at (0, 0).
* **The map and the card:** 0 to 1 across and down the prop **as the avatar
  reads it**, from its top-left. We see the prop's back, so its top-left looks up
  and to the viewer's right. A spot's look follows how far the prop is raised.
  The card is the same size as the map, so the same spot looks the same way on
  either.
* **The laptop and the hologram screens:** 0 to 1 across and down each. The
  laptop's points are its screen as the avatar reads it (we see its lid's
  back, so they flip on our screen); a hologram screen's are as we see it.

### 3.5 Names

A plan uses the avatar's own names, exactly as `HARNESS_PROTOCOL.md` §9 lists them
(matched ignoring case), never mood labels: `"Happy"` is rejected in a plan.
The names are checked against the catalog before anything runs, and one unknown
name rejects the whole plan.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- How a Plan Runs                                                                  -->
<!-- -------------------------------------------------------------------------------- -->
## 4. How a plan runs

```text
avatar_setup / avatar_plan (from the backend)
 │
 ├─ hooks/live-chat/avatarPlanChecks.ts ......... the frame's shape, types, ranges, limits (bad: "rejected")
 │
 ├─ plans/useAvatarPlans.ts ...................... its names against the avatar's catalog (bad: "rejected")
 │   ├─ a setup goes straight to the avatar (applySetup)
 │   └─ a plan goes to the scheduler, ticked every animation frame with the replies' moments
 │
 ├─ plans/planScheduler.ts ....................... when each step runs; cancelling, expiry, feedback events
 │
 └─ AvatarHandle.runPlanStep (the Smiley)
     └─ smiley/plans/smileyStepRunner.ts ......... each action through a lever of smiley/useFaceController.ts
         └─ the layers: expression, movement, map, gaze and pose, breath, blink, lights, state
             └─ one FaceState per frame, drawn by smiley/render_2d/

audio_chunk ──► hooks/live-chat/useAudioPlayer.ts ──► replyMoments.ts: each reply's start, sentences, end
llm_response ─► useAvatarPlans.noteReplyText: when each reply's text arrived
                 (both are read by the scheduler every frame; it can ask the player to hold the next reply)
```

### 4.1 Checks on arrival (`hooks/live-chat/avatarPlanChecks.ts`)

`parseAvatarPlan` and `parseAvatarSetup` check every field: types, ranges,
limits, unknown keys, and the rules between fields (a negative `wait_ms` only
on the audio moments, `hold_audio_ms` only on `reply_audio` with a negative
wait, at most one of `at` / `offset` / `scan` / `trace` in a look, an animation
never sharing a step with a face or a movement). They fill in the protocol's
defaults and return the typed frame (`avatarPlanFrames.ts`), or the rejection to
send back, naming the field. A plan runs whole or not at all.

### 4.2 The plans hook (`plans/useAvatarPlans.ts`)

One hook for every page that runs plans: the demo page now, the chat page next.
The page gives it the avatar, an `onFeedback` callback, and the audio player's
view of the replies (`ReplyFeed`: the reply timeline, the audio lead, and the
hold). It gives back:

| Method | What it does |
|---|---|
| `runPlan(plan)` | Checks the plan's names against the shown avatar's catalog, then starts it (steps due now run at once) |
| `applySetup(setup)` | Checks the resting face's name, applies the setup to the avatar at once, and keeps it for the session (a newly picked avatar gets it as it mounts) |
| `clearSetup()` | Forgets the setup: every automatic behavior back on, and the page's conversation state counts again |
| `noteRobotAction()` | A `robot_action` arrived: drops the running plan's waiting steps |
| `noteReplyText(responseId)` | A reply's `llm_response` arrived (the `reply_text` moment) |
| `setup` | The session's setup, or null |

Every animation frame it ticks the scheduler with the time and the replies'
moments, and passes the scheduler's audio hold to the player.

On the chat page, the backend's setups and plans reach the hook through
`plans/useCueHiding.ts`, which debug mode's cues switch uses to hide the cues in
this browser only. While they are hidden, a setup applies with every automatic
behavior off, and each plan runs cut down to what isn't a cue: the conversation
state it sets, so the Robot's state lights keep following the chat, and what the
avatar's prop does. Its map or card stays in its hands, as a chat without cues
holds it, and goes on being raised, read, and looked at while the backend has
the prop in use (the prop's own setting, which the debug panel's Prop pill sets;
the backend cuts a plan the same way for a chat without cues: `prop_plan` in
`websocket/harnesses/avatar.py`). Hiding also drops the running plan and rests
the avatar. Showing them again applies the latest setup as sent.

### 4.3 The scheduler (`plans/planScheduler.ts`)

Pure timing: no timers of its own, ticked by the hook. One plan runs at a time.

* **Steps run in order.** A step starts at its moment plus its wait, does its
  actions at once, and lasts its `ms` (or the natural length the avatar reports).
  The next step's `previous` moment is that end, and frame-to-frame jitter is not
  allowed to build up along a chain.
* **Reply moments** (§5.4) all belong to one reply per plan, unless a step names
  its own `response_id`.
* **Cancelling:** a newer plan, or a `robot_action`, drops the running plan's
  waiting steps, and that plan ends `cancelled`. Actions already started keep
  playing on the avatar.
* **Late and missing moments:** a step whose moment has passed by the time it
  comes up runs at once and reports how late it was. A step waiting for a sentence
  its reply doesn't have is dropped, and so is every step still waiting
  `expire_ms` (15 s by default) after its plan arrived.
* **Ending:** a plan ends `finished` once its last step's length has passed.

### 4.4 Running a step on the Smiley

`runPlanStep(actions)` hands the step to `smiley/plans/smileyStepRunner.ts`,
which runs `reset` first, then pulls each action's lever on the face controller
(`smiley/useFaceController.ts`). Each lever starts its action and returns how
long it takes, and the step's natural length is the longest of them. The levers
only change the layers' state; the frame loop builds the next frame from them.

| Action | Layer | Where |
|---|---|---|
| `face` | The expression: blends from the resting face by the strength, holds, eases back | `useFaceController.ts`, `actions/faceExpressions.ts` |
| `move` | The movement playing (one at a time), resized and sped up | `actions/faceMotions.ts` |
| `animation` | Held: like a face. Timed: its face, motion, and breath over its length | `actions/faceAnimations.ts` |
| `pose`, `gaze` | Where the eyes and head point | `behavior/gaze.ts` |
| `prop` | The prop: which one, how far out, and how far raised (each prop's own pace, and what waits for what) | `behavior/mapTask.ts`, `render_2d/SmileyMap2D.tsx` (the map and the card), `robot/props/` and `robot/render_2d/RobotLaptop2D.tsx`, `RobotHologram2D.tsx` (the Robot's laptop and screens) |
| `breath` | A deliberate breath over the breathing rhythm | `behavior/breathing.ts` |
| `blink`, `state` | A blink request, and the backend's conversation state | `useFaceController.ts` |
| `light` | A plan's color on each zone of the lights, fading in and back over the state's light (the Robot draws it; the Smiley has none) | `behavior/lights.ts`, `robot/render_2d/robotColors.ts` |

Every name was checked against the catalog before the plan ran, so a name the
runner can't find is a bug and fails loudly.

### 4.5 Setups on the Smiley

`applySetup(setup)` sets the automatic-behavior switches, makes the backend the
owner of the conversation state (starting at `idle`, unless a plan already set
one), sets the resting face (`rest`, by default Slightly Smiling Face), and
hands the light layer the setup's `lights`. From then on, each time the state
the face shows changes (the page's own "speaking" too), the light that was
showing fades out and the new state's light comes in over it at its own pace.
A state with none shows the color the lights rest on, and so does a sleeping
avatar: the avatar's own, or the setup's `lights.own` in its place (it fades
over 600 ms when a setup changes it, and it hides an emotion's tint on the
lights). Each setup replaces the last one completely. `applySetup(null)` turns every
switch back on, gives the conversation state back to the page, and leaves no
state with a light. The resting face stays as the setup left it (the demo page
puts its own back).

### 4.6 Feedback

| Event | Sent when the plan's `feedback` is | Meaning |
|---|---|---|
| `rejected` | always | The plan (or a setup, with `id: null`) never ran; `reason` says why, naming the field at fault |
| `started` | `"end"`, `"steps"` | Its first step ran |
| `step` | `"steps"` | A step ran: `late_ms` (how much later than asked) and, for a step timed to a reply, `reply_ms` (when it ran, against the reply's first audio) |
| `dropped` | `"end"`, `"steps"` | A step that will never run (`expired`, or `no such sentence`) |
| `ended` | `"end"`, `"steps"` | `finished` or `cancelled` |

Feedback echoes the plan's `id` and `turn`. Like `tts_playback`, it carries no
timestamps, only durations measured on the client; the backend stamps each
event as it arrives.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Timing Against the Reply                                                         -->
<!-- -------------------------------------------------------------------------------- -->
## 5. Timing against the reply audio

### 5.1 How reply audio plays

`hooks/live-chat/useAudioPlayer.ts` schedules each `audio_chunk` on one Web
Audio timeline, right after the audio already queued. A new reply's first chunk
is scheduled `bufferAhead` (0.2 s) ahead, so it is heard about 0.2-0.26 s after
it arrives, counting the speakers' latency. The player's `systemSpeaking` turns
on as that chunk is scheduled (so "speaking" starts about that much before the
voice) and off once the queued audio runs out. That is normally the reply's
end, but it also happens in a gap between sentences if synthesis falls behind
playback, and while the backend holds a reply's audio (§5.5). The web app
already reports each reply's `tts_playback` start and finish to the backend, and
a reply cut off partway with how much of it was heard (`hooks/useLiveChat.ts`).

### 5.2 Reply moments

`hooks/live-chat/replyMoments.ts` keeps each recent reply's moments by
`responseId`: its first audio, each numbered sentence's first audio (from
`audio_chunk.sentence`), and its end (from the chunk marked `last`). They are
kept in the timeline's own seconds and turned into page time as they are read,
from the speakers' output timestamps, so they track what is actually heard.

| Moment | Known this far ahead |
|---|---|
| `reply_text` | Not ahead: it is when the page receives `llm_response` |
| `reply_audio` | About 0.2 s: once the first chunk is scheduled |
| `{"sentence": n}` | Once that sentence's first chunk is scheduled: usually well ahead, since the backend synthesizes a sentence while the one before it plays |
| `reply_end` | Once the last chunk is scheduled: at least the last sentence's length ahead |

### 5.3 Starting before the voice

A step with a negative `wait_ms` runs as soon as its time is known. When it
asks for more lead than that, it runs late and reports `late_ms`. A step's
`hold_audio_ms` opts into delaying its reply instead: each frame the scheduler
works out how long the next reply's first audio should wait (within each
step's cap), and the player holds that reply's first chunk, and so the whole
reply, by that much. "Speaking" waits out the hold too. Nothing is delayed unless
a step asks.

### 5.4 Which reply a plan's moments mean

All of a plan's reply moments belong to one reply, picked by its first reply
moment:

| First reply moment | The plan's reply |
|---|---|
| `reply_text` | The next reply whose `llm_response` arrives after the plan |
| `reply_audio` | The next reply whose audio starts after the plan arrived (so a plan sent just after a reply's text still means that reply) |
| `reply_end`, `{"sentence": n}` | The reply playing when the plan arrived, if any, otherwise the next |

### 5.5 Cancelled replies

On `cancel_audio` the player drops its queued audio and opens a fresh timeline.
Each reply's moments are frozen first: a reply already heard ends at the cancel
(its later sentences never start), and one not heard yet never started. Plans
are not touched; the backend sends a fresh plan for what the avatar should do
now.

Each reply cut off this way (or by the page's own pause button) is reported to
the backend with how much of its audio reached the speakers (`tts_playback`
with `cut_off`, `CLIENT_PROTOCOL.md` §2.5), worked out from its chunks' spans
on the timeline before that timeline closes. The backend trims the reply to the
words heard and answers with `reply_cut_off`, which the page uses to trim its
caption. Chunks of a dropped reply that arrive afterwards are ignored, and a
reply whose audio arrives while the page has no timeline (the chat is paused or
ending) is reported as unheard.

**Paused replies.** While the user talks over a reply, the backend can hold its
audio (`pause_audio`) and let it go on (`resume_audio`, `CLIENT_PROTOCOL.md`
§3.8). The player suspends and resumes the reply's timeline (`pauseAudio`,
`resumeAudio`), so the audio queued on it needs no rescheduling, and chunks
that arrive meanwhile queue behind it. While it is held, `systemSpeaking` is
off, so the face leaves "speaking" and the mouth closes, and the reply's
moments that have not come yet move later by as long as the pause lasts: the
speakers' clock is never read ahead of the timeline's own (`heardTime`). No
plan arrives for a pause, so the steps waiting on the reply wait with it. A
pause for a reply with no audio left to hold is ignored.

### 5.6 Caveats

* A timeline that was just opened (when the chat starts, or after a
  `cancel_audio`) can take about 0.5 s to start its clock, and until it runs,
  its reply's moments read as unknown.
* `{"sentence": n}` counts the pieces the backend synthesizes, which are not
  always single sentences (§7, item 5).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- The Demo Page                                                                    -->
<!-- -------------------------------------------------------------------------------- -->
## 6. Trying it without a backend: the demo page

`/avatar-demo` (`pages/avatar_demo/`) needs no backend. It is two pages with a
switch between them at the top left of each (the page showing is the tab
filled in): the avatar demo itself, and the prop previews under it
(`/avatar-demo/props`). Both share one look (`utils/demoStyles.ts`): white
panels, small uppercase headings, white buttons that fill dark when chosen,
and the theme's `admin-cyan` for sliders and for what plays a reply or runs a
turn.

**The avatar demo.** The avatar sits in a panel of its own, and a switch in the
panel's corner puts it on a dark background (a dark wall over a lit floor, so
its shadow still shows). Everything else is in two sets of tabs, one group
showing at a time:

* **Under the avatar:** Face Controls, then State Lights and Lights (avatars
  drawn with lights).
* **Beside it:** Actions (the action buttons, the `robot_action` path: the same
  actions the AdminChat panel offers, from the same capability profile), Plans
  (the example plans), Sent (the log of everything sent), and Setup (the
  avatar, its resting face, and each action's hold and strength).

Its example plans, for avatars that can run plans, are chains on the face
alone: Look Away and Back, Puzzle It Out, Z Look, Lean In, and two timed to the
sample reply: Turn-Yielding Reply (away 0.4 s into it, aside at sentence 2,
back 0.4 s before the end) and Breath Before Speaking (a breath 0.6 s before
the voice, the audio held for it). Everything that uses a prop is on the other
page.

**The prop previews** (`pages/avatar_demo/prop_preview/`): one prop at a time
(the hologram screens, the laptop, the map, or the card). Like the demo page it
fills the screen: the Robot is top-left in a dark card shaped like the chat
page's, with a caption bar that says the state and what the avatar is doing.

* **The column on the right**, a group at a time with a thin line between
  groups: the avatar's box (a conversation's, a planning chat's, or the Map
  Task's), the prop, the turn controls, and how the avatar looks at the prop
  (what its eyes do there, and its head's turn and lean).
* **Turn controls:** "Set turn state" (the state the avatar is in is filled
  in, so the row follows a turn as it runs), "Run a turn" and "Longer turn"
  (idle, listening, thinking with the prop, the sample reply), and what the
  avatar does before it turns to the prop. What only the chosen prop has sits
  in a box outlined in cyan: which screens open, when the prop goes away once
  the reply starts, and the prop's own moves by hand.
* **The panel under the avatar**, for the laptop and the screens, has a switch
  between views. "Look settings": lettered places to start from, and every
  setting of the prop's own look, down to whether the laptop's lid opens and
  shuts as it comes and goes (`utils/robotPropLookSettings.ts`). "Example
  plans": the prop's examples. The map and the card have nothing to set, so
  their panel is their example plans, beside a picture of the map or the card
  as the avatar reads it.
* **"Negotiation turns"**, the view between those two
  (`prop_preview/utils/negotiationTurns.ts`): the turns the Negotiation chat
  type sends with the prop on the page when its avatar is the Robot, written as
  its harness sends them (the backend's `harnesses/negotiation/behaviors.py`,
  which has the same timings). A chat uses the laptop (the backend's
  `NEGOTIATION_PROP`), and the screens' turns are kept beside it as the other
  choice. They run at the pace of saved planning chats (the reply check answers
  0.6 s after the user's utterance is final, the reply's text is ready 0.3 s
  later, and its voice is heard 1.7 s after that), where the page's own turns
  think for 5 s or more. The avatar turns to its prop as the check answers, and
  the start of the reply shows what kind of reply it is: it looks up at once,
  reads a limit off its prop first, or enters a choice just agreed. Others show
  a slow reply, a reply cancelled by more speech, a held reply, the intro's
  "how it works" line, and the prop's two other levels in a chat without cues,
  None and Shown. Each runs with its own captions, like the turns the page
  builds, and the page's words for a turn with each prop are in
  `prop_preview/utils/negotiationTurnText.ts`.
  * **The laptop** stays beside the avatar through the chat. Its lid is half
    shut between turns (the "Half shut" move by hand; `PREVIEW_LAPTOP_HALF_SHUT`
    in `utils/propTurns.ts`, the backend's `NEGOTIATION_LAPTOP_REST_RAISE`) and
    opens while the avatar works at it. A choice just agreed is typed in.
    Shown, it is out and open through the whole chat, and nothing moves it or
    looks at it.
  * **The screens** come out only for a turn: the right one opens as the check
    answers, and a choice just agreed is entered on the left one. Shown, one
    still opens while the avatar thinks, and it never turns to it.
* **Each prop's example plans** are whole exchanges written by hand, sent with
  the state lights on:
  * **Map** (on the made-up map, `utils/sampleMap.ts`): finding the bridge,
    tracing the way to the bus, the missing castle, a barge-in, a Z across the
    map, and a glance at it while listening.
  * **Card** (the dinner party card, `utils/sampleCard.ts`): eight examples
    copying what the cooperative planning chat sends with cues: the card read
    over while a reply is worked out, then one reply behavior each (checking
    its constraints, glancing at an item, writing a choice in, pondering,
    apologizing, the approved plan), plus the item-glance and
    back-to-listening cues.
  * **Laptop and hologram screens** (`utils/robotPropExamples.ts`): the turns
    these two were designed around, before either was in a chat (what a
    Negotiation chat does with each is under "Negotiation turns"): the prop
    comes out as the avatar starts thinking, it turns to it and looks it
    over, and the prop goes away a moment into the reply. The
    screens' examples also open one screen alone, and a second one partway
    through a longer think. Others think first (the Pondering Face, or one
    raised eyebrow, or Ponder) before the prop comes out, show a quick reply
    that never brings it out, and wait for a reply of unknown length by going
    from one screen to the other in turn.

The looks are stored in the browser, so they are still there after a reload; a
chat's Robot never takes them. "Copy the looks" gives them as text, for writing
into the Robot's own (`robot/props/`). `?prop=laptop&box=medium` picks the prop
and the box.

The avatar demo's two light groups:

* **State Lights** (avatars drawn with lights: the Robot): a table, with a
  row per conversation state for that state's light (its color or none, its
  zones, its strength, its onset, and whether it is steady or pulses; a pulse
  also picks the strength it dims to and how long a swell takes), then the
  color the lights rest on ("Rests on": the avatar's own, or another in its
  place). A state's button shows it on the avatar, and so does any
  change to its row: each one sends a setup carrying the whole table and a plan
  that sets the state. Four tables to start from (white, green, yellow, which
  is the backend's; then three on the Robot's lilac: green, amber, lilac; blue,
  green, lilac; green, white, lilac), "Copy table", which gives the table in the
  setup's form (`harnesses/features/state_lights/config.py` holds its `own`
  apart, as `STATE_LIGHT_OWN_COLOR`), and
  three runs through a turn with the sample reply: a whole turn, a long think,
  and an unfinished thought (a sign's flash, a false start, and the two soft
  pulses that tell the user to go on). "Lights off" forgets the setup.
* **Lights** (avatars drawn with lights: the Robot): a button per color, sent
  as a one-step plan with the choices beside it (which zones take the color,
  how strongly, for how long, and how fast it fades). Changing a choice shows
  the last color again with it, and a light sits over a face held from the
  action buttons, so combinations can be compared. Three examples: a thinking
  light on the antennas, a smile and a nod in yellow, and two quick flashes.

The avatar stays in view while the controls scroll: side by side, each tab's
panel scrolls on its own; stacked on a narrow screen, the avatar is pinned to
the top.

`utils/usePlanExamples.ts` plays the backend's part. Each example
(`utils/planExamples.ts`) is a list of frames in wire format, sent at set times
after the click through the same checks, hook, and scheduler a chat uses. Each
plan carries the run's number as its `turn` and asks for `"end"` feedback, so the
log can show how each run ended: finished, cancelled, or rejected with the
reason. An example with a reply sends the reply's text at a set time, then plays
the saved sample clip (`frontend/public/audio/sample_reply.wav`) 0.5 s later as
a new reply, its two sentences numbered the way the backend will number them
(`utils/useSampleReply.ts`). An example can give that wait itself (`synthMs`),
as the Negotiation turns do to run at a chat's pace.

* Starting an example stops the one running. An action button or Reset cancels
  it like a newer command, but a reply already playing plays on.
* Every map example turns on the Map Task setup, so plans own the conversation
  state, and the face controls' state buttons have no effect. "Put it away"
  clears the setup. The State Lights group's setup does the same until "Lights
  off".
* Only the page can show "speaking" (it hears the reply), so the State Lights
  group's Speaking button asks the page for it, and its runs leave it to the
  sample reply.
* Adding an example is one entry in `utils/planExamples.ts`; its button appears
  on its own. The examples are realistic sequences a backend can copy. The State
  Lights runs are built from the table being edited
  (`utils/stateLightExamples.ts`).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- What the Backend Needs                                                           -->
<!-- -------------------------------------------------------------------------------- -->
## 7. What the backend does

Paths are under `backend/chat_app/`; `websocket/consumers/HARNESS_PROTOCOL.md` §10
has the details.

1. **A chat type that uses plans** is a harness (`websocket/harnesses/`, see its
   README) that sends `avatar_setup` from its `start()` and then drives the avatar
   only with plans, never `robot_action` (an LLM mood or an admin button would cut
   the running plan short). `cooperative_planning` is the first; the chat page
   picks it with `chat_type` (`frontend/src/pages/chat/chatModes.ts`).
2. **A reply's own plan** rides on its `ResponseOutcome` and goes out just before
   its `llm_response`. A plan made while the reply is prepared goes through
   `TurnAttempt.publish_plan`, dropped once newer speech has cancelled the reply
   (the check moods already had). A cue's plan goes out at once.
3. **Reply timing as it is today.** `llm_response` goes out when the exchange
   commits (`ChatHandler._commit_response`), with `responseId` set to the
   assistant message's id. TTS starts after that
   (`synthesize_and_stream_tts` in `websocket/services/speech/tts/tts_streaming.py`),
   and every `audio_chunk` carries the same `responseId`. So `reply_text` always
   comes before `reply_audio`, by at least the first sentence's synthesis time.
4. **Sentence numbers.** Every `audio_chunk` carries a 1-based `sentence`: the
   piece TTS synthesized it from (`_speech_pieces` splits the reply at sentence
   ends, a sentence shorter than 24 characters joins the next, and a short tail
   joins the last piece). The chunk the sender holds back keeps its own piece's
   number.
5. **`avatar_feedback`** is checked and logged once per event
   (`websocket/consumers/processing/avatar_feedback.py`), a rejection as a
   warning. Nothing waits on it, and it isn't stored yet.
6. **Long waits:** a plan waiting on the end of a long reply sets `expire_ms`
   above the 15 s default (the planning harness's reply plans use 45 s).
7. **The conversation state** comes from one shared cue in both conditions
   (`TurnState` in `websocket/harnesses/cues.py`): `listening` as the user's
   first new words arrive, `thinking` as a reply attempt starts, `idle` after
   2 s with nothing new, and each reply's plan sets `idle` as its audio starts.
   A chat without cues is sent the same states with nothing else in its plans,
   apart from its first one, which picks up the map or the card: such a chat
   starts with its prop shown, held and never used. The prop has a setting of
   its own with three levels (`websocket/harnesses/features/props/`): the
   backend sends all of the prop's part of each plan (its `prop` actions and the
   looks at it) while the prop is in use, only its coming and going while it is
   shown, and none of it for no prop. The other cues' part goes out with the
   `cues` condition.
8. **State lights** are a shared feature (`websocket/harnesses/features/state_lights/`):
   while it is on, the setup carries its table, and each sign of listening
   carries a `light` flash.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Not Built Yet                                                                    -->
<!-- -------------------------------------------------------------------------------- -->
## 8. Not built yet, and known issues

**Not built yet:**

* **Other avatars:** only the Smiley has a plan catalog. The 3D QT and Buddy
  avatars reject plans, and the physical robots don't know about them.
* **Strength on `robot_action`:** not on the wire (plans have it).

**Known issues:**

* `tts_playback` "started" can be reported early for a reply on a timeline that
  was just opened: its timer is set before the new timeline's clock runs. The
  chat page opens its timeline when the chat starts, so this mostly shows on the
  demo page, and right after a `cancel_audio`.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Decisions and Open Questions                                                     -->
<!-- -------------------------------------------------------------------------------- -->
## 9. Decisions so far, and open questions

**Decided** (with the plan design):

* New frames for capable avatars; `robot_action` stays as it is.
* A plan is a flat list of steps, and one step can drive several parts at once.
* A newer plan, or a `robot_action`, drops older plans' waiting steps. What
  already started keeps playing, holds stay, and a plan with no steps is a pure
  cancel. `cancel_audio` doesn't touch plans.
* A step may start before the reply's audio (a negative wait). It runs as early
  as the client can manage, and `hold_audio_ms` (opt-in) can delay the audio for
  it.
* Sentence moments are designed now; the backend turns them on with
  `audio_chunk.sentence`.
* All of a plan's reply moments mean one reply, picked by its first reply moment.
* Feedback is opt-in per plan, except rejections. It carries durations only, no
  timestamps.
* No handshake: the chat type picks the pathway. The client rejects anything it
  can't run, and a bad plan is rejected whole.
* The backend owns the conversation state and every decision about what the
  avatar does. The client keeps blinks, breathing, the idle look (when on), lip
  sync, and timing steps to its own audio.
* Each state's light follows the state on the client, from a table the setup
  carries. A plan never carries a state's light, so the rule that a newer plan
  drops older waiting steps can't lose one, and the light changes at the moment
  the reply's audio starts and ends, which only the client knows.
* In the Map Task, the thinking look, the speech-pause look-aways, the listening
  sway and head cock, and raising the map are the backend's job (the Map Task
  setup turns the automatic ones off).

**Settled since:** the Map Task's moves come from its harness (code reads each
turn, the LLM picks the move, code applies it), its cues react to interim speech
(landmark and direction glances), and newer speech cancelling a reply sends the
avatar back to listening with its map down (the shared `BackToListening` cue). See
`backend/chat_app/websocket/harnesses/map_task/README.md`.
* How often to send plans: every plan cuts the one before short, so each new
  plan has to carry everything still wanted.
* Whether the admin panel should see plans and feedback, and whether its action
  buttons should be blocked in a plan-driven chat.
* Whether the robots get plan catalogs, or plan-driven chats stay web-only.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- File Map                                                                         -->
<!-- -------------------------------------------------------------------------------- -->
## 10. File map

```diff
 frontend/src/
 ├── hooks/
 │   ├── useLiveChat.ts                    # The chat page's socket, microphone, TTS player, avatar plans (reports `tts_playback`), commands, debug mode's pings, and the chat's end
 │   └── live-chat/
 │       ├── useChatSocket.ts              # Routes the chat socket's frames, checking the plan frames, task cards and reveals, acks, and debug frames
 │       ├── debugFrames.ts                # Command acks and the debug-mode frames (`reply_timing`, `control_state`, `pong`), checked on arrival
 │       ├── taskCardFrame.ts              # The `task_card` frame's types, checked on arrival
 │       ├── taskRevealFrame.ts            # The `task_reveal` frame's types, checked on arrival
 │       ├── avatarPlanFrames.ts           # The plan frames' types and vocabularies, as the client runs them
 │       ├── avatarPlanChecks.ts           # Checks a setup or plan on arrival: the frame, or its rejection
 │       ├── useAudioPlayer.ts             # Schedules TTS chunks: loudness for the mouth, reply timeline and hold for plans, pausing a reply, reporting one cut off
 │       └── replyMoments.ts               # Each reply's start, sentence starts, and end, on the speakers' clock, and how much of a cut-off reply was heard
 │
 └── pages/
     ├── common/avatar/
     │   ├── README.md                     # This overview
     │   ├── avatarRegistry.tsx            # The avatar contract (`AvatarHandle`, `RobotAction`) and the avatar list
     │   ├── Avatar.tsx                    # Shows the avatar for a model id
     │   ├── useSpeakingAvatar.ts          # The mouth (and speech phases) from the reply's audio
     │   ├── plans/
     │   │   ├── useAvatarPlans.ts         # Runs plans and setups on the page's avatar, and sends feedback
     │   │   ├── useCueHiding.ts           # Holds the backend's cues back in this browser while debug mode hides them
     │   │   └── planScheduler.ts          # Step timing, reply moments, cancelling, expiry, feedback events
     │   ├── smiley/                       # The Smiley (see its README for the rest)
     │   │   ├── useFaceController.ts      # The frame loop, the handle, the plan levers, and setups
     │   │   ├── plans/smileyStepRunner.ts # One plan step, through the levers
     │   │   ├── actions/smileyActions.ts  # Name lookup, the moods, and the plan catalog
     │   │   └── behavior/                 # Gaze and poses (the idle look too), the map, breathing, listening motions, antenna sway, each state's light and a plan's
     │   ├── robot/                        # The Robot: the Smiley's face controller, drawn as a silver robot
     │   │   ├── RobotAvatar.tsx           # Entry component: the controller as the avatar handle, drawn by its renderer, with its own props
     │   │   ├── robotExpressions.ts       # The expressions it reshapes for its screen
     │   │   ├── props/                    # Its laptop and hologram screens: how each looks, what each does every frame, and where each is
     │   │   └── render_2d/                # Its renderer: head, screen, eyes, mouth, colors and lights (the shape math is the Smiley's), the laptop, and the screens
     │   └── GltfRobotAvatar.tsx           # The 3D QT and Buddy avatars (with GltfRobotScene, QTModel, BuddyModel)
     │
     ├── common/debug/                     # What the chat page's debug mode and the admin pages share
     │   ├── useChatTimings.ts             # Each reply's timing and the round trips, the averages, and the breakdown helpers
     │   ├── voiceComparison.ts            # The voice detector beside Google, over a chat's replies (the history page's card)
     │   ├── VoiceComparisonTable.tsx      # That comparison, drawn as three small tables
     │   └── debugLabels.ts                # What each switch and timing number is called, and one line on each
     │
     ├── chat/
     │   ├── Chat.tsx                      # The participant chat page: picks the chat, with the configure-chat modal and debug mode around its stage (an end bar once the chat ends)
     │   ├── chatModes.ts                  # The chat types the page can open (`chat_type`, `condition`, `variant`), and a study step's socket query (`study_step`)
     │   ├── chatText.ts                   # The stage's own words, one table per content language (English unless a page hands the stage another)
     │   ├── useChatStage.ts               # One live chat as its page holds it: what shows, where the chat is, and what its buttons do
     │   ├── useChatAvatar.ts              # Sleep, the conversation look, and the mouth on the chat page
 │   ├── useChatStats.ts               # The end bar's numbers: the chat's length, its saved messages, and the participant's words
     │   ├── useFeatureSwitches.ts         # Debug mode: the shared feature switches, before and during the chat
     │   ├── usePropLevel.ts               # Debug mode: the level of the avatar's prop (none, shown, or used), before and during the chat
     │   └── components/                   # The stage (the avatar, the reply caption, the task panel, and the controls), the configure-chat modal, the end bar, the task panel's views (the planning card and the avatar's, the Map Task map, a speech elicitation chat's threads), and debug mode's panel, help, and timing pills
     │
     ├── study/                            # A study account's page: its session one step at a time, with a speech task on the chat page's stage
     │
     ├── avatar_demo/
     │   ├── AvatarDemo.tsx                # The demo page
     │   ├── utils/demoStyles.ts           # Both demo pages' look: buttons, panels, headings, labels, pickers, and the page switch
     │   ├── utils/planExamples.ts         # The example plans (frames in wire format)
     │   ├── utils/stateLightExamples.ts   # The State Lights group's table, its presets, and its runs through a turn
     │   ├── utils/usePlanExamples.ts      # Sends them like a backend, plays their replies, reports how each ended
     │   ├── utils/sampleMap.ts            # The made-up map's landmarks and start
     │   ├── utils/sampleCard.ts           # The planning card's constraints and item lines
     │   ├── utils/robotPropExamples.ts    # The laptop's and the hologram screens' example turns
     │   ├── utils/robotPropLookSettings.ts # Every setting of the Robot's prop looks: its control, its limits, and how it is stored
     │   ├── utils/useStoredPropLooks.ts   # The looks set on the prop preview page, kept in the browser
     │   ├── utils/useSampleReply.ts       # Plays the sample reply through the chat's audio player, sentences numbered
     │   ├── utils/useSimulatedTurn.ts     # "Think, then reply" on the `robot_action` path
     │   ├── utils/useActionLog.ts         # The log of everything sent
     │   ├── components/                   # The switch between the two pages, the groups (the action buttons, Face Controls, State Lights and its rows, Lights, Example Plans, the log, the setup), and what both pages draw with (choice buttons, example buttons, the map's and the card's pictures)
     │   └── prop_preview/
     │       ├── PropPreview.tsx           # The prop preview page (`/avatar-demo/props`)
     │       ├── utils/propTurns.ts        # A whole turn with a prop from the page's options, each prop's moves by hand, and its example plans with the page's lights
     │       ├── utils/negotiationTurns.ts # The Negotiation chat's turns with the laptop or the hologram screens, at a chat's pace
     │       ├── utils/negotiationTurnText.ts # The page's words for those turns with each prop: the heading, the captions, and what each turn shows
     │       ├── utils/propPresets.ts      # The chat page's box shapes, and the places to start a look from
     │       ├── utils/useTurnCaption.ts   # What the avatar is doing, a step of a turn at a time
     │       └── components/               # The avatar's card, the turn controls, the gaze settings, the panel under the avatar (look settings, the prop's Negotiation turns, and example plans), and one setting's control
     │
     └── admin/
         ├── capabilities/profiles.ts      # Each avatar's admin and demo buttons
         └── FRONTEND_CAPABILITIES.md      # How every frontend's action names work
```

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Gotchas                                                                          -->
<!-- -------------------------------------------------------------------------------- -->
## 11. Gotchas

The protocol's own list is `HARNESS_PROTOCOL.md` §12. From the client's side:

* **Every plan cuts the one before short**, and so does every `robot_action`,
  including an admin's button press. Put everything still wanted into the new
  plan.
* **Holds outlive their plan.** Clear them with `"rest"`, `"release"`, or
  `reset`. A `light` with no `hold_ms` is one of them.
* **A state's light isn't a hold.** It belongs to the setup, so `"rest"` and
  `reset` leave it, and it changes only with the state or a new setup.
* **The client owns "speaking"** and shows it from about 0.2 s before the voice
  until the queued audio runs out, then returns to the last state the backend
  set. It does the same while the backend holds a reply's audio (§5.5).
* **About 0.2 s is all the lead `reply_audio` has**, unless a step holds the
  audio.
* **Map coordinates are the avatar's own**, so they are mirrored on screen.
* **A setup's `rest` replaces the page's resting face** for the session, and a
  setup that leaves out `speech_gaze` turns speech gaze off.
* **Plans use exact names, not moods**, and one bad name or field rejects the
  whole plan, with feedback off or not.
