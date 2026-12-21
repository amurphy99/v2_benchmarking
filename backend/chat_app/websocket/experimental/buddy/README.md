# Speech System // Buddy Media (Experimental) <br> `backend/chat_app/websocket/experimental/buddy/..`

Backend support for Buddy's media experiments (Buddy's media protocol, the Android side
as of November 2, 2026). There are two parts:

1. **Input mode on the primary chat socket.** Buddy can switch between its own SDK speech
   recognizer (`sdk`) and streaming its microphone to our Google STT (`backend`).
2. **A second "media" socket.** It carries Buddy's camera images and sensor telemetry to
   a new admin page, the **Robot view**, and that page's commands back to Buddy: head
   looks and drives, wheel steps and drives, a stop for each, and the camera's frame
   rate. It also times the link to Buddy, for the page's latency bar.

A separate program, the **vision program** (the `robot-navigation-v1` repository), can
join a chat as one more viewer. It looks at the camera images on another computer and
sends back what is in them, and the backend passes that to the pages.

This is **tentative code, kept apart from the rest of the system**. The shared chat code
only calls into it from a few marked lines (see [Hooks in existing files](#hooks-in-existing-files)),
and a client that never uses it (the web app, QT) behaves exactly as before.

**Buddy is trusted to follow its own contract.** The backend does not check Buddy's
messages field by field; it forwards them as sent. The one check it keeps is about
access: who may see a participant's camera.

The backend relays the page's commands without reading their bodies; Buddy decides what
each one does and refuses what it will not do. In particular the wheels' safety is all
on the robot: Buddy takes one short step per `move_wheels`, and drives only while
`drive_wheels` keeps arriving. It does either only while its wheels are unlocked on its
own screen, and only when its distance and ledge sensors allow it.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Trying It                                                                        -->
<!-- -------------------------------------------------------------------------------- -->
## Trying it on Buddy

1. Start a chat on Buddy as usual. Nothing changes until one of Buddy's toggles is pressed.
2. On the admin dashboard, open the live chat. A Buddy session's monitor page has a
   **Robot view** button in its header, which opens `/admin/chat/<id>/robot`.
3. Turn on **Video** on Buddy. The **Camera Feed** area changes from "Camera not
   connected" to images several times a second (Buddy starts at 5). Two short columns sit
   against the picture. **Status**, on the left, has Buddy's battery across from its
   title, then the nearest object in front (the closest of the five front sensors) and
   behind, in centimeters, and the ledge sensors, over a **Map** of what the distance and
   ledge sensors report around Buddy (the same map as beside the Wheels pad, step 5).
   **Stream**, on the right, has the age of the newest image across from its title (amber
   past 5 seconds), then the frame rate arriving, the video delay (both a dash once images
   stop), and the input latency, over a map of where the head points. A reading that would
   make Buddy refuse a wheel step turns red, in a box that says why (`blocked: closer than
   15 cm`). The latency bar under the header fills in: each tile shows its recent average
   large and its average over the session beside it. The first tile, **Input latency**,
   fills in once a head, wheel, or frame rate button has been pressed: it times that press
   to the first picture Buddy took after answering it. The tabs under Chat History open on
   **None**, which leaves that space empty. **Telemetry** has everything else: each
   distance sensor, the ledge sensors, the video stream's numbers, every field of each
   sensor source, and the folded connection details. The **Keys** button in the Camera
   Feed header starts off, and turns off again whenever Video starts: switch it on to
   drive and turn the head with the keys (steps 4 and 5).

   On a wide window, the **Default / Medium / Max** switch at the end of the Camera Feed
   header picks how much room the camera gets. **Default** is the layout above. **Medium**
   runs the camera across the window, over Robot Controls and the chat. **Max** fills the
   window with it, with the Wheels pad at the bottom of its left column, the Head pad at
   the bottom of its right column, and an **FPS** dropdown in its header; scroll down for
   the room map, with the chat beside it. In Medium and Max the page's header hides until
   the pointer reaches the
   top edge of the window, and the Robot ↔ Server and Server ↔ Page tiles move under the
   head map, on the right. Every visit starts in Default.
4. In **Robot Controls**, press a button on the **Head** pad, on the right (in Max, at the
   bottom of the camera's right column): each moves the head one 15°
   step. The line under the pad shows Buddy's answer (`started`, or why it refused, such
   as `Head is busy`), a dot marks the button that was pressed (green for accepted, red
   for refused), and the head's angles beside the picture update with the next heartbeat.
   Or switch **Keys** on and hold an **arrow key**: the head turns at 30°/s until the
   key is let go, and two together, such as ↑ and ←, turn it diagonally. The red **Stop**
   in the middle of the pad stops any head move where the head is, and **Center**, under
   the head map (in Max, in the pad's bottom-right corner), straightens it, as **C** does
   while Keys is on. Each button shows its key in its corner. The angle
   signs, the head stop, and both motors moving at once are not yet checked on the robot.
5. Tap **Wheels** on Buddy's own screen to unlock them: the pill in the Robot Controls
   header changes from **Wheels Locked** to **Wheels Unlocked**, and the **Wheels** pad,
   on the left, is no longer grayed out (in Max, where the pad sits at the bottom of the
   camera's left column, its line stops saying Locked). Press **Forward**, **Backward**,
   or one of the two turn
   buttons. Buddy takes one slow step, about 10 cm or a turn of about 15° in place, or
   the line under the pad says why it will not (`Center ToF sees an object at 80 mm`).
   **Stop** always goes out at once, and stays red while the other buttons are grayed
   out. Or, with **Keys** on, hold **W**, **A**, **S**, or **D** (forward, left,
   backward, right; each
   button shows its key in its corner): Buddy drives at the same slow speeds until the
   keys are let go, and two together, such as W and A, drive a curve. Switching to
   another window or tab, pressing **Stop**, or Buddy refusing or cutting the drive short
   lets go of the keys, and they have to be pressed again. While a key is held its button
   turns blue until Buddy answers, green once Buddy has taken it up, and amber from the
   key's release until Buddy answers that; the head's arrow keys do the same. A click
   keeps its own look. Wheel steps ran on the robot on December 14, 2026, with its sensor
   checks off; driving has not been run on it yet. The map beside the pad shows Buddy
   from above as a solid circle 35 cm across, in the middle of a round map 2 m across in
   25 cm squares: each distance sensor's view is a faint wedge, an object it sees is an
   arc at the distance it reads (red inside the 15 cm stop distance), and a sensor in
   error or switched off is a red cross. Where each sensor sits and looks is an estimate.
   Under it, the seven ledge sensors are numbered dots (green quiet, red alarm, amber
   error), since where each sits is not known yet. Ledge sensor 3 is ignored by the
   page's warnings, so it never turns the **Ledge** row red; its dot is dimmed but still
   shows what it reports.
6. In the Robot Controls header (in Max, the dropdown in the Camera Feed header), pick an
   **FPS** (5, 10, 15, or 20). **FPS** beside
   the picture shows the rate arriving. **Video stream** in the Telemetry tab shows
   whether Buddy and the network keep up: frames asked for and arriving, Buddy's capture
   time per frame, the image size, its send queue, and the frames dropped and sent.
7. Turn on **Backend ASR** on Buddy. Under "Connection details and raw state", at the
   bottom of the Telemetry tab, the input mode becomes `backend (revision 1)`, and the
   user's speech now comes from our STT. Try this in manual response mode first
   (**Pause responses**, then **Respond now**). Buddy keeps streaming while it speaks,
   so in automatic mode it may hear and answer itself.

8. Run the vision program on another computer (`docker compose up`, see its repository).
   **Vision off** in the Camera Feed header becomes a **Vision** bar with a button for each
   layer: click one to turn it on, and again to turn it off. **Surfaces** colors the floor,
   walls, doors, windows, and furniture, and **Depth** colors what is near and far; turning
   one of them on turns the other off. **Objects** and **Corners** go on top of either. A
   button starts or stops its layer in the program, for everyone watching, and turns red if
   the layer has stopped on an error. **Vision program** in the Telemetry tab shows how
   many images each layer handles a second, and how far behind its image a result arrives.
   A red **Recording** mark shows beside the bar while the program is saving the drive.
9. Scroll down to the **Room Map**. With Surfaces and Objects on, it grows as Buddy drives:
   open floor, edges, named objects, and the path. **Start over** clears it for everyone.
   It is rough until Buddy's camera has been measured, and it drifts as Buddy drives.

Each step logs a `[BuddyMedia]` line in `docker logs backend` (connects, refusals with
their close code, start, the first image, each relayed command's name, and the close). A
drive's repeats are not logged.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Files                                                                            -->
<!-- -------------------------------------------------------------------------------- -->
## Files

```diff
+experimental/buddy/
+├── config.py            # Capability names, the viewer's command list, the vision frames, heartbeat interval, close codes, and the log tag
+├── primary_hooks.py     # Input mode and probe-ack fields on the primary socket; which socket is a chat's media socket
+├── media_consumer.py    # BuddyMediaConsumer: Buddy's media socket, commands sent to it, and the link timing
+└── viewer_consumer.py   # MediaViewerConsumer: the admin page's media socket, its commands, and the vision frames between viewers
```

The frontend half is `frontend/src/pages/admin/robot_view/`, and the tests are
`websocket/tests/test_buddy_media.py`. On the page, `RobotConsole` owns the viewer socket
(`useMediaViewer`) and everything it feeds, and `AdminRobotView` owns the listener socket
and the chat column. What the vision program sends is kept in `visionStore`, and drawn by
`VisionOverlay` and `RoomMap`.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Primary Socket                                                                   -->
<!-- -------------------------------------------------------------------------------- -->
## Primary chat socket additions

**The probe.** A connection joins the experiment when its client sends `get_control_state`.
From then on, every primary ack's `state` also carries `input_mode` and
`input_mode_revision`. The `get_control_state` ack also carries:

```json
"capabilities": ["buddy_input_mode_v1", "buddy_media_v1"],
"session":      {"chat_session_id": "123", "primary_connection_id": "<opaque hex>"}
```

The starting `input_mode` is `backend` for the web app and `sdk` for every other source.

**`set_input_mode`** (`{"mode": "sdk" | "backend", "expected_revision": <int>}`):

| Request | Result |
|---|---|
| `expected_revision` is not the current revision | `ok: false`, nothing changes; the ack's state has the current revision |
| `mode` is already the current mode | `ok: true`, same revision |
| A different mode | `ok: true`, revision + 1 |

- Switching to `backend` starts our STT and the session recording (when listening is
  active), and turns on `user_utt`.
- Switching to `sdk` pauses the recording and turns off `user_utt`. It also **shuts down
  the STT provider and puts in a fresh, stopped one**, so a sentence the old one had not
  finished is dropped instead of answered. The recording pause is written as silence if
  backend audio comes back, which keeps word timestamps aligned with the WAV.
- Admin listeners cannot send it (their commands go through `dispatch_command`, which
  calls it unknown).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Media Socket                                                                     -->
<!-- -------------------------------------------------------------------------------- -->
## The media socket

```text
wss://<host>/ws/buddy-media/?token=<access>&source=buddyrobot&primary_connection_id=<id>
```

| Close code | Meaning |
|---|---|
| `4001` | Not authenticated |
| `4004` | The `primary_connection_id` is not this user's open chat connection, or that connection ended or was replaced |

**Handshake.** Buddy sends `media_start`, and the ack's `state` is
`{protocol_version: 1, media_session_id, chat_session_id, primary_connection_id, status: "ready"}`.
Its body is not used. Buddy stops by closing the socket with `1000`; it sends no
`media_stop`, and any other command is acked `Unknown command`.

**Heartbeat.** Buddy turns media off after 3 s without a command from the backend. So
while media runs, the backend sends `get_media_state` every second (IDs `hb-1`, `hb-2`,
…). The state in each answer goes to viewers.

**Commands.** A viewer's command goes to Buddy as
`{"id": "cmd-<n>", "name": "<name>", "data": <the page's body, unread>}`. The backend
picks the ID (pages' own IDs could repeat), remembers which viewer asked, and sends
Buddy's ack back to that viewer alone under the viewer's ID. Only the names in
`VIEWER_COMMANDS` (`config.py`) are relayed:

| `name` | `data` | Buddy |
|---|---|---|
| `move_head` | `{"direction": "up" \| "down" \| "left" \| "right" \| "center"}` | Turns the head one 15° step, or straight for `center`, unless it is busy or the step would pass the head's range |
| `drive_head` | `{"pitch": 1 \| 0 \| -1, "yaw": 1 \| 0 \| -1}` | Turns the head that way at 30°/s (1 is up or right; both at once go diagonally) until told otherwise, unless another head move runs. Both 0 ends the drive, and so does half a second without another one (the page repeats it every 200 ms while a key is held) |
| `stop_head` | `null` | Stops any head move at once, where the head is |
| `move_wheels` | `{"direction": "forward" \| "backward" \| "turn_left" \| "turn_right"}` | Takes one short step, straight or turning in place, unless its wheels are locked or busy, or a sensor blocks it |
| `drive_wheels` | `{"forward": 1 \| 0 \| -1, "left": 1 \| 0 \| -1}` | Drives that way at the step speeds until told otherwise, unless refused as a step would be. Both 0 ends the drive, and so does half a second without another one (the page repeats it every 200 ms while a key is held) |
| `stop_wheels` | `null` | Stops the wheels at once |
| `set_video_config` | `{"fps": 10}` (1 to 20) | Changes the frame rate until Video turns off |

**Link timing.** The backend times each heartbeat and each relayed command from its send
to Buddy's ack, and sends the results to viewers as `link` in every `media_status`:

```json
"link": {
  "robot_rtt_ms": 80, "robot_rtt_recent_ms": 83, "robot_rtt_avg_ms": 85,
  "robot_clock_offset_ms": -1234,
  "last_command": {"name": "move_head", "robot_ms": 120, "page_rtt_ms": 40, "total_ms": 160},
  "command_total_recent_ms": 155, "command_total_avg_ms": 150
}
```

- `robot_rtt_ms` is the newest heartbeat's round trip. It includes the time Buddy takes
  to get to the command, which can be most of one camera capture.
- `robot_clock_offset_ms` is Buddy's clock minus the backend's, from the quickest of the
  last 10 heartbeats (Buddy's `robot_time_ms` taken as the middle of the round trip). The
  page uses it to work out how old an image is.
- `last_command` is the newest command any viewer sent. `robot_ms` is Buddy's part,
  `page_rtt_ms` is the round trip the asking page last reported in its `ping`, and
  `total_ms` is their sum (null until that page has reported one).
- Each `avg` covers this media socket's life, so it restarts each time Video turns on.
  Each `recent` is an average that leans on the newest readings: it starts as the first
  reading, and every later one moves it an eighth of the way (the smoothing TCP uses for
  its round trip). The page shows the recent average large and the whole-life one beside
  it. Nothing is saved.

**Optional fields.** `robot_time_ms` in Buddy's state, `captured_ms` in the image header,
`commands_handled` in both, and the state's `wheels` and newer `video` fields
(`capture_ms`, `frame_kb`, `queue_bytes`) are missing from a robot build older than
December 7, 2026. With such a build the camera, telemetry, and head moves still work;
`robot_clock_offset_ms` stays null, and the page shows a dash for what depends on the
missing fields. The image header's `pose` and `head` are missing before December 16, 2026;
the maps then show no path.

**Buddy's position.** The image header's `pose` is where Buddy was when it took the picture,
added up from its wheels since the app started. The page draws the path from it on the area
maps, with Buddy in the middle and its front up, and lists it in the Telemetry tab. It
drifts, and picking Buddy up throws it off.

**Input latency.** The backend measures nothing for it; it only relays what the page
needs. Buddy counts the commands it has answered (`commands_handled`), and puts the count
in every ack's state and in every image header as of that image's capture. The page notes
when it sent a command, reads the count from that command's ack, and stops its clock at
the first image whose count has reached it: the first picture taken after Buddy acted.
That is one stopwatch on the page's own clock, so it needs no clock comparison, and it
covers the way out, Buddy's handling, the wait for the next capture, and the way back.
Each page times only its own commands.

**Forwarding.** Images go to viewers byte for byte, and `telemetry` as the text Buddy
sent. Every ack Buddy sends (heartbeat or command) carries its state, which becomes the
newest state and goes to viewers as `media_status`. Other message types are logged and
ignored.

**Ending.** The media socket hears the chat connection's existing
`stream_status: "ended"` broadcast on the monitor group. When it arrives, the socket
closes with `4004`, so `ChatConsumer` needed no change. If a second media socket opens
for the same session, the newer one becomes its media socket, and the older one tells
viewers nothing when it closes: an `ended` from it would hide the newer socket's images
behind "Camera off".

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Viewer Socket                                                                    -->
<!-- -------------------------------------------------------------------------------- -->
## The admin viewer socket

`ws/chat/<session_id>/media/` uses the admin listener's access rule: staff, the
session's owner (unless theirs is a study account), and the caregivers and researchers
linked to the participant. Its close codes are `4001`,
`4404`, and `4003`. The Robot view opens it beside the usual listener socket.

| Frame | When |
|---|---|
| Binary `BMV1` | Every image Buddy sent |
| `media_session` | `{status, media_session_id}`; `status` is `none` (no media socket), `connected`, `ready`, or `ended` |
| `media_status` | `{state, link}`: Buddy's newest state, and the backend's timing of its link to Buddy |
| `telemetry` | Every telemetry message, as Buddy sent it |
| `command_ack` | Buddy's answer to this viewer's command, under the page's `id`, with that command's `timing` (the same object as `link.last_command`). The backend itself refuses a name outside `VIEWER_COMMANDS` (`Unknown command: <name>`) and any command while Video is off (`Robot video is off`), with `state: null` and `timing: null` |
| `pong` | `{client_ts, server_ts}`: reply to the page's `ping`, which also stops nginx from closing a quiet socket. The page reads the backend's clock from `server_ts` |

The page sends `{"type": "ping", "client_ts": <ms>, "rtt_ms": <its last round trip, or null>}`
and `{"type": "command", "data": {"id": "<page id>", "name": "move_head", "data": {"direction": "left"}}}`.
Anyone who may watch may send commands; the backend has no control lock. The wheels'
lock is on the robot.

On joining, a viewer gets the current media session and Buddy's newest state right away.

### Vision frames

The vision program opens this same socket with a staff account. The backend passes the
frame types in `VISION_FRAMES` (`config.py`) from one viewer to the chat's other viewers
without reading them, and keeps nothing: a page that joins later starts with the next
result. Anyone who may watch may send them.

| Frame | From | `data` |
|---|---|---|
| `vision` | Program | One layer's result for one image: `{media_session_id, image_seq, layer, took_ms, result}` |
| `vision_motion` | Program | How the picture moved since the image before: `{media_session_id, from_seq, image_seq, step, corners}` |
| `vision_status` | Program | Every second, and after each change: `{layers, recording}`. Each layer has `{on, rate_hz, took_ms, error}` |
| `vision_command` | Page | `{"name": "set_layers", "data": {"surfaces": true, "depth": false}}`, with only the layers to change |
| | | `{"name": "clear_room_map", "data": null}`: start the room map over |
| `room_map` | Program | Every second: `{png, top_m, left_m, tall_m, wide_m, objects, path}`, or null until Buddy has said where it is |

- `result` is `{png, legend}` for `surfaces`, `{jpeg}` for `depth`, and a list of
  `{name, score, box}` for `objects`, where a box is `[left, top, width, height]` in
  pixels of the image.
- `step` is the movement as an SVG matrix `[a, b, c, d, e, f]`, or null when it could not
  be told. The page adds the steps up, so that a result slides along with the picture
  until the layer's next one. The Telemetry tab can turn that off.
- `corners` is null while that layer is off.
- In `room_map`, `png` has one pixel per 10 cm square, seen from above. Positions are meters
  ahead of and to the left of where Buddy stood when its app started (the image header's
  `pose`), and `top_m` and `left_m` say where the picture's top and left edges are.
- A page that hears no `vision_status` for 3 s takes the program as stopped, clears the
  layers, and grays out the switches.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- What Buddy Needs                                                                 -->
<!-- -------------------------------------------------------------------------------- -->
## What Buddy's code needs

Buddy already does these four things, and the backend relies on them:

1. Sends `get_control_state` on the chat socket before opening the media socket. That
   ack carries the `primary_connection_id`.
2. Answers every backend command (`get_media_state` and the seven viewer commands) with
   one ack that carries its `state`.
3. Sends no `transcription` in `backend` mode and no audio in `sdk` mode. The backend does
   not filter either one.
4. Puts an `id` on every command it sends.

Where the backend does less than the contract describes:

- **No `protocol_error`.** The backend never sends one. A malformed message on the media
  socket closes only that socket; the chat keeps going.
- **No refusals except 4001 and 4004.** There is no `4002`, `4009`, or `1009`, and
  `media_start` is never refused.
- **No replay of duplicate command IDs.** A repeated `set_input_mode` fails the revision
  check rather than replaying the first ack.
- **Backend-mode `ok: true` means the backend is accepting audio.** A Google stream
  failure shows up in the backend logs, not in the ack.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Hooks and Removal                                                                -->
<!-- -------------------------------------------------------------------------------- -->
## Hooks in existing files

Each line is marked `Experimental Buddy media`.

| File | Hook |
|---|---|
| `websocket/routing.py` | The two routes, plus their docstring lines |
| `websocket/consumers/handlers/ws_events.py` | `handle_primary_command` before `dispatch_command`; `add_primary_ack_fields` on every primary ack |
| `frontend/src/App.jsx`, `frontend/src/pages/index.ts` | The `/admin/chat/:id/robot` route and its export |
| `frontend/src/pages/admin/AdminChat.tsx` | The **Robot view** button, shown for `buddyrobot` sessions |
| `frontend/src/pages/admin/components/admin_header/SessionHeader.tsx` | The optional `pills` prop, which the robot view uses to show fewer status pills |
| `frontend/src/pages/admin/components/common/ChatMessages.tsx` | The optional `compact` prop, which drops the space under each message's time stamp |

**To remove the experiment:**
1. Delete this folder, `websocket/tests/test_buddy_media.py`, and
   `frontend/src/pages/admin/robot_view/`.
2. Delete the marked lines.

**To graduate it:**
1. Move the consumers into `consumers/`, and move the log tag into `logging_utils.py`.
2. Document the frames in `CLIENT_PROTOCOL.md` and the consumers README.
3. Give the robot page and AdminChat one shared listener hook.

## Known limits

- **Single process.** The registry of chat connections (`primary_hooks.py`) is in memory,
  like the `InMemoryChannelLayer`. Running several backend workers would need both moved
  to Redis or similar.
- **Reads `ChatConsumer` attributes** (`user`, `session_id`, `streaming_active`,
  `stt_provider`, `audio_recorder`, `use_backend_STT`, `_close_scheduled`) and listens
  to its monitor-group broadcast. A rename there breaks this code.
- **An idle Google stream when listening is toggled in `sdk` mode.** If an admin toggles
  listening while Buddy is in `sdk` mode, the STT provider opens a Google stream that gets
  no audio and later logs a timeout error. Nothing else is affected.
- **A slow viewer falls behind before it loses frames.** The in-memory channel layer keeps
  up to 100 undelivered messages per viewer socket and drops what does not fit. At 20
  frames a second that is about 4 seconds of images, telemetry, and state, so a page on a
  slow link shows old pictures before it shows fewer of them. The page's video delay
  shows when this is happening. The vision program adds up to four messages to each image,
  so with it running those 100 messages are fewer seconds.
- **No control lock on the backend.** Any viewer may send any command at any time. Buddy
  takes one wheel step at a time, and its wheels are unlocked only on its own screen. Two
  pages driving with the keys at once would steer against each other.
- **Link timing is not saved.** The numbers live with the media socket and are gone when
  it closes.
