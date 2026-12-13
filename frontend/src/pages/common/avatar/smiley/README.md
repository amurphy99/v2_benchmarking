# Frontend // Smiley Avatar <br> `frontend/src/pages/common/avatar/smiley/..`

The Smiley is a code-drawn, iOS-emoji-style face: an SVG that redraws every
animation frame. It is one of the web app's avatars (`avatarRegistry.tsx` lists
it twice: `smiley`, and `smiley-brows`, which always shows its eyebrows) and
shows up in three places:

* **The chat page** (`pages/chat/`): it dozes while the chat is stopped, looks
  like it's listening, thinking, or speaking, and moves its mouth with the
  reply's audio.
* **The admin Live Chat panel** (`pages/admin/`): an admin can send it any of
  its named actions.
* **The public avatar demo** (`/avatar-demo`): every behavior, with no backend.

For how the avatars are driven overall (the page, `robot_action`, and backend
plans, end to end), see `../README.md`; this file covers the Smiley itself.

The code is split so that **behavior** (what the face is doing over time) and
**drawing** (turning one frame's numbers into SVG) never mix. The controller
produces one `FaceState` per frame, and the 2D renderer only draws it, so a
different renderer (say, 3D) could replace `render_2d/` without touching the
rest. The Robot avatar (`../robot/`) is exactly that: this controller with its
own renderer (see [The Robot](#the-robot)).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- File Layout                                                                      -->
<!-- -------------------------------------------------------------------------------- -->
# File Layout
```diff
 smiley/
 ├── SmileyAvatar.tsx          # Entry component: exposes the controller as the avatar handle, draws its face
 ├── useFaceController.ts      # The frame loop: combines every layer into one FaceState each frame, plus the handle
 │
 ├── state/
 │   └── faceState.ts          # FaceState (every number the renderer draws), the base face, blending two faces
 │
 ├── actions/                  # The public action names, in three categories
 │   ├── smileyActions.ts      # The categories, the moods, and the lookup that plays an incoming name
 │   ├── faceExpressions.ts    # Expressions: named faces (one line each)
 │   ├── faceMotions.ts        # Movements: named head/eye motions, plus the shared offset and easing helpers
 │   └── faceAnimations.ts     # Animations: a face combined with movement and/or breath
 │
 ├── behavior/                 # Things the avatar does on its own
 │   ├── passiveMotions.ts     # Passive motions on channels (listening sway, head cock; breathing's channel)
 │   ├── breathing.ts          # Breathing rhythm, deliberate breaths (yawn), and the breath before speaking
 │   ├── gaze.ts               # Where the eyes and head point: automatic looks, and plans' looks and poses
 │   ├── mapTask.ts            # The prop (the map, the card, or the Robot's laptop or hologram screens): out or away, raised or lowered, at each one's own pace
 │   ├── antenna.ts            # How far antenna tips trail the head (for avatars drawn with antennas: the Robot)
 │   └── lights.ts             # Each conversation state's light, and a plan's color over it (for avatars drawn with lights: the Robot)
 │
 ├── plans/
 │   └── smileyStepRunner.ts   # One backend plan step, each action through the face controller's levers
 │
 ├── objects/
 │   └── faceObjects.ts        # Objects (hands, hearts): face spots, placement, blending, animation offsets
 │
 └── render_2d/                # The SVG renderer (pure: draws whatever FaceState it is given)
     ├── SmileyFace2D.tsx      # The whole face: gradients, head, features, objects, ground shadow
     ├── SmileyEye2D.tsx       # One eye and its brow (open, closed arcs, spirals, hearts)
     ├── SmileyMouth2D.tsx     # The mouth: closed line, or opening with teeth and tongue
     ├── SmileyExtras2D.tsx    # The tear and the sleep Zs
     ├── SmileyHand2D.tsx      # One hand object
     ├── SmileyHeart2D.tsx     # One floating heart object
     ├── SmileyMap2D.tsx       # The held map or card, and the fists holding it
     ├── faceDrawing2D.ts      # Face layout and shape math (eyes, brows, mouth, extras), sized by a `FaceLayout`
     ├── objectDrawing2D.ts    # Object shapes (hands, heart, tear), placement, and lighting
     └── gradients2D.tsx       # Gradient elements and color mixing (shared with the Robot's renderer)
```

Outside this folder:

| File | What it does for the Smiley |
|---|---|
| `../avatarRegistry.tsx` | The avatar contract (`AvatarHandle`, `RobotAction`) and the registry entries |
| `../robot/` | The Robot avatar: this folder's controller with its own renderer (see [The Robot](#the-robot)) |
| `../useSpeakingAvatar.ts` | Turns the audio player's loudness into mouth movement and speech phases |
| `pages/chat/useChatAvatar.ts` | Drives the avatar on the chat page (sleep, conversation state, mouth) |
| `pages/avatar_demo/` | The demo page and its controls |
| `pages/admin/capabilities/profiles.ts` | Builds the Smiley's admin/demo buttons from `SMILEY_ACTION_SECTIONS` |
| `pages/admin/FRONTEND_CAPABILITIES.md` | How every frontend's buttons and action names work |
| `frontend/src/index.css` | The `no-transition` class the SVG needs (see [Gotchas](#gotchas)) |

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- How a Frame Is Made                                                              -->
<!-- -------------------------------------------------------------------------------- -->
# How a Frame Is Made

1. **The page talks to the handle.** Pages hold a `ref` to the avatar and call
   `AvatarHandle` methods: `performAction` (a backend `robot_action` or an admin
   button) and the optional ones (`setConversationState`, `setSpeechLevel`,
   `sleep` / `wake`, `prepareToSpeak`, …). The handle methods only write refs,
   so calling them often is cheap.
2. **The frame loop builds the face** (`useFaceController.ts`), in layers:
   1. **Expression:** the face showing now, easing into a new one (180 ms),
      holding for the action's `duration_ms`, then easing back to the resting
      face. A timed animation's face shows on top of it, by an amount over time.
   2. **Offsets:** the movement or timed animation playing (one at a time),
      plus the passive motions: a sway or head cock while listening (never
      during a movement or animation) and breathing (always).
   3. **The prop** (`behavior/mapTask.ts`), when one is out: which one (the map
      or the card; on the Robot, also its laptop or hologram screens), how far
      out, and how far raised.
   4. **Gaze** (`behavior/gaze.ts`), by priority: a point the page set → a
      backend plan's look (a point on the user, the screen, or the held map or card, a scan,
      or a trace) → the speech phase's look → the conversation state's look →
      the idle look (the user at first, small glances around them, then wider
      looks around the room that the head follows). Faces that set `wander`
      (Ponder) add a slow drift, and a plan can hold the head in a pose.
   5. **Blinks**, at random gaps or when a plan asks.
   6. **Listening look and mouth:** slightly bigger eyes while listening (when a
      setup leaves `state_eyes` on), and the voice level the page reports.
   7. **Antenna sway** (`behavior/antenna.ts`): how far antenna tips trail
      the head this frame, for avatars drawn with antennas.
   8. **Lights** (`behavior/lights.ts`): on each zone of the lights, the light
      of the conversation state the face shows, with the color a plan's `light`
      put over it, each partway through its fade and its pulse, for avatars
      drawn with lights.
   9. **Combine** into one `FaceState`, including the objects (with any
      animation offsets applied).

   Backend plans (`backend/chat_app/websocket/consumers/HARNESS_PROTOCOL.md`)
   reach these layers through `runPlanStep`, one step at a time (`plans/smileyStepRunner.ts`), and a setup
   through `applySetup` picks the resting face, which automatic behaviors
   run, and the light each conversation state shows.
3. **The renderer draws it** (`render_2d/SmileyFace2D.tsx`). Anything animated
   in the drawing (the tear's drip, the Zs, a heart's bob) is worked out from the
   face's clocks (`timeSec`, `expressionSec`), so drawing stays a pure function.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- The Face Model                                                                   -->
<!-- -------------------------------------------------------------------------------- -->
# The Face Model

`FaceState` (`state/faceState.ts`) is every number the renderer needs: where
the eyes and head point, eye shape and style, brows, mouth shape, extras (tear,
frost, Zs, …), color, size and position. Every field is a number (or an RGB
color), so **any two faces can blend**: an expression change is just a blend
from one face to another. Styles like closed-eye arcs or spiral eyes are
crossfade amounts for the same reason.

The one exception is `objects` (hands and hearts), which has its own blending
rules (see [Objects](#objects)).

A few fields are for avatars drawn with lights and antennas (the Robot), and
the Smiley's renderer ignores them: `glow` (how bright its lights are),
`antennaPerk` (drooping to perked up), the antenna sway the controller fills
in, and `faceTint`. `faceTint` says how much of `faceRgb` is an emotion's
color, so the Robot can tint its lights with that color while keeping its own.
The controller also fills in `lights` (the color on each zone of the lights),
`breath` (this frame's breath, so lights can swell with it), and `pulseSwell`
(where a pulsing light's pulse is and which state it pulses in, which stands
in for the breath while one shows). No
named face sets any of them, and none blends between faces.

Every named face is written as **changes to the base face** (`FaceChanges`):
only the fields that differ, plus an optional `objects` list. `fullFace()`
turns that into a complete `FaceState`.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Public Actions                                                                   -->
<!-- -------------------------------------------------------------------------------- -->
# Public Actions

Every name in these three categories is part of the Smiley's public API: the
backend and the admin panel send them by name.

| Category | What it is | Where | Examples | Sent as |
|---|---|---|---|---|
| Expressions | A face that changes the face's shapes, held for `duration_ms` | `actions/faceExpressions.ts` | `Grinning Face`, `Cold Face` | `emotion` |
| Movements | A head/eye motion that leaves the face alone, at its own length | `actions/faceMotions.ts` | `Nod`, `Head Tilt` | `animation` |
| Animations | A face combined with movement or breath | `actions/faceAnimations.ts` | `Ponder` (held), `Yawn` (timed) | `animation` |

* **Lookup** (`resolveSmileyAction` in `actions/smileyActions.ts`): an incoming
  action is matched by **name**, case-insensitively, in any category; its
  `kind` is ignored. An unknown name returns to the resting face.
* **Moods** (the LLM's labels, like `Happy` or `Tired`, in `smileyActions.ts`)
  each pick a random name from a short list, which can mix expressions and
  animations.
* **Rules for names:** unique across the three categories, and never the same
  as a mood (a `Thinking` animation would be read as the `Thinking` mood).
  Expressions are named after the iOS emoji they borrow from (a look no emoji
  has is named after the look: `Furrowed Brow`, `Squinting Face`, `Wide-Eyed`);
  animations and movements are verbs.
* **Strength:** `performAction(action, strength)` shows an expression only
  partway (0 to 1) from the resting face. Its shapes and tints move partway,
  while its on-or-off parts (brows, eye styles, the tear, the Zs, the icicles,
  objects) show fully (`faceAtStrength` in `state/faceState.ts`). No backend
  frame carries it yet; the demo's Setup tab has a picker.
* **Adding one:** an expression or movement is one table entry; an animation is
  one entry (held: just a face; timed: a length, a face amount over time, a
  motion, and an optional breath). Buttons appear automatically.
* **The protocol is unchanged:** `robot_action` still carries `emotion` /
  `animation` (`backend/chat_app/websocket/consumers/CLIENT_PROTOCOL.md` §3.1).

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Objects                                                                          -->
<!-- -------------------------------------------------------------------------------- -->
# Objects

Objects are things drawn on or around the face that aren't its own features:
**hands** and **floating hearts** today. (The tear and the Zs are still extras;
heart eyes are an eye style that borrows the heart shape.)

A face places its objects in its `objects` list:

```ts
objects: [{kind: "hand", side: "left", shape: "pointing", at: "chin", dx: -34, angle: -15}]
objects: [{kind: "heart", at: "center", dx: -96, dy: -50, scale: 1, bob: 4, pulse: 0.12}]
```

* **Spots** (`at`): `center`, `mouth`, `chin`, `eyeLeft` / `eyeRight`,
  `cheekLeft` / `cheekRight` (`SMILEY_FACE_SPOTS` in `objects/faceObjects.ts`).
  `dx` / `dy` are face units from the spot, `angle` is degrees, and `scale`
  multiplies the kind's size.
* **Hands:** one per screen side (`left`, `right`). Shapes are drawn as left
  hands and mirrored for the right one; positions are plain screen directions.
  Shapes: `raised` (✋) and `pointing` (☝️), in `render_2d/objectDrawing2D.ts`.
* **Hearts:** each heart is its own object, with its own size, bob, pulse, and
  optional `phase` (left out, a face's hearts are spread evenly through the bob).
* **Keys and blending:** hands are keyed `hand-left` / `hand-right`, hearts
  `heart-1`, `heart-2`, … in order. Between two faces, the same key and shape
  slides to its new spot; anything else fades out or in where it is. A hand
  fading in rises into place; a heart grows in.
* **Animations can move objects** by key (`MotionOffsets.objects`), and
  `mirrored()` sends a left hand's offsets to the right hand.
* **Lighting:** objects are lit from the top of the head, like the face's own
  shading, at the object's own angle (`shadeLine`), and a hand's shadow falls
  down the head.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Behaviors                                                                        -->
<!-- -------------------------------------------------------------------------------- -->
# Behaviors

* **Movements** play one at a time; a new one replaces the one playing. One
  that favors a side is written once and listed again through `mirrored()`.
* **Timed animations** (Yawn, Glance Up) run their own length: their face
  shows by an amount over time while the face underneath settles to rest, so
  they always end on the resting face. Held animations (Ponder) act like an
  expression.
* **Passive motions** (`behavior/passiveMotions.ts`) play on channels.
  *Episodic* channels (`head`: the listening sway and head cock) take turns,
  rest a random gap, and pause for movements and animations. *Continuous*
  channels (`breath`) always play. Different channels always overlap.
* **Breathing** (`behavior/breathing.ts`): a steady rhythm (slower and deeper
  while asleep) that a deliberate breath can take over. The Yawn takes one, and
  so does `prepareToSpeak(inMs?)`: a breath in that tops out just before the
  reply is heard and lets go once the conversation state turns "speaking".
  Without `inMs`, it uses the gap it measured on earlier turns.
* **The idle look** (`behavior/gaze.ts`), while the state is idle and the face is
  awake: the eyes stay on the user for 3 s (they may be about to answer), then
  glance around them, and after 8 s idle they look around the room in wider
  looks that the head turns part of the way with. The eyes snap back to the user
  when the state turns "listening". A setup's `idle_glances` switches it off,
  and then the eyes stay on the user.
* **Sleep / wake:** while asleep, Neutral means the sleeping face; waking plays
  the Yawn.
* **Speech** comes from outside this folder: `../useSpeakingAvatar.ts` reads the
  audio player and calls `setSpeechLevel` (the mouth) every frame and, when the
  `speechGaze` feature is on, `setSpeechPhase` (looking away at pauses and back
  at the end). The demo has speech gaze on; the chat page has it off for now.

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Coordinates and Conventions                                                      -->
<!-- -------------------------------------------------------------------------------- -->
# Coordinates and Conventions

* **Units:** SVG units, with the face a radius-100 circle at the origin. Negative
  y is up.
* **Left and right** always mean the screen's (the viewer's) left and right:
  `gazeX`, `Look Left`, `Glance Up Left`, `hand-left`.
* **Groups:** the features (eyes, mouth, extras, objects) sit in a group that
  slides with the head turn (`turnX` / `turnY`). Everything on the face leans
  with the head tilt.
* **Gaze** is measured from `SMILEY_USER_GAZE` (where the user is), so moving
  that one constant moves every look at the user and every look away.
* **Tuning constants** are named, at the top of the file that uses them:

| To tune… | Look in |
|---|---|
| A face | `actions/faceExpressions.ts` or `actions/faceAnimations.ts` |
| A movement's size or length | `actions/faceMotions.ts` |
| Easing, gaze, glances, blinks, wander, speech mouth gain | `useFaceController.ts` |
| Passive motions and their rest times | `behavior/passiveMotions.ts` |
| Breathing and the breath before speaking | `behavior/breathing.ts` |
| Face spots, heart defaults | `objects/faceObjects.ts` |
| Hand shapes and size, heart size, object shading | `render_2d/objectDrawing2D.ts` |
| Eye, brow, and mouth sizes | `SMILEY_FACE_LAYOUT` in `render_2d/faceDrawing2D.ts` |
| Eye, brow, mouth, and extras shapes (both avatars) | `render_2d/faceDrawing2D.ts` |
| Colors and gradients | `render_2d/SmileyFace2D.tsx` |

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- The Robot                                                                        -->
<!-- -------------------------------------------------------------------------------- -->
# The Robot

The Robot (`../robot/`, avatar id `robot`) is a second renderer for the same
`FaceState`: a wide silver head with ear pads and two antennas, and the face
drawn in lilac light on a dark screen. It uses this folder's controller,
actions, behaviors, plans, and objects, so every name and plan in this README
works on it. It reshapes some expressions for its screen (see **Its own
expressions** below).

```diff
 robot/
 ├── RobotAvatar.tsx           # Entry component: this folder's controller as the avatar handle, drawn by its renderer, with its own props
 ├── robotExpressions.ts       # The expressions it reshapes: its changes to each, by name
 ├── props/
 │   ├── robotProps.ts         # What the laptop and the screens do each frame (typing, opening, moving content), and where each is for the gaze
 │   ├── robotPropLooks.ts     # Every look together with how the avatar looks at a prop, and the context a page changes them through
 │   ├── laptopLook.ts         # The laptop's look: its view, size, place, and colors
 │   ├── laptopShape.ts        # The laptop flattened onto the screen, and its keys
 │   ├── hologramLook.ts       # The screens' look, and their size and distance for the room beside the avatar
 │   └── hologramContent.ts    # Made-up screen content: scribbled text and image squares
 └── render_2d/
     ├── RobotFace2D.tsx       # The whole avatar: shadow, head, screen, the face on it, objects, the held map or card, the laptop
     ├── RobotLaptop2D.tsx     # The laptop: base and keys, typing hands, lid and logo
     ├── RobotLaptopGlow2D.tsx # The light the open laptop throws on the chin
     ├── RobotHologram2D.tsx   # The hologram screens, placed in the avatar's box and turned in depth (a layer over it)
     ├── RobotHologramPanel2D.tsx # One screen: glass, content, border
     ├── RobotShell2D.tsx      # The head: silver shell, ear pads, antennas
     ├── RobotAntenna2D.tsx    # One antenna: stalk and lit ball
     ├── RobotGlass2D.tsx      # The screen without the face: bezel, glass, the face's light on it, reflections, and the fear shade and frost
     ├── RobotOverlays2D.tsx   # Looks that cover the shell: fearful shading, frost, icicles
     ├── RobotEye2D.tsx        # One eye (a pill with a shine) and its brow
     ├── RobotMouth2D.tsx      # The mouth in light: an even line, or an outlined opening with a tongue or a grille of teeth
     ├── robotColors.ts        # The shell and light colors, how an emotion tints them, and each light zone's color from the lights layer
     └── robotDrawing2D.ts     # The frame around the head, head and screen sizes, the feature layout, ear pad and antenna geometry
```

* **Shared drawing:** the eyes, brows, and mouth use `render_2d/faceDrawing2D.ts`
  at the Robot's own sizes (`ROBOT_FACE_LAYOUT`), and the hands, hearts, and
  held prop are this folder's components with the Robot's colors. A face field
  therefore means the same on both avatars. The Robot draws those shapes its
  own way: the mouth line is one width with round ends, an open mouth is a
  see-through outline, teeth are flat pale light, and the cold face's lip
  icicles are left out.
* **Its own expressions:** `robot/robotExpressions.ts` lists the expressions
  the Robot reshapes (`ROBOT_FACE_VARIANTS`). Each entry holds only the fields
  it changes, laid over that expression in `actions/faceExpressions.ts`, and an
  expression with no entry is drawn as the Smiley's. `RobotAvatar` passes the
  table to `useFaceController`, which uses it wherever a name becomes a face
  (an action, a plan step, the resting face, the sleeping face). The
  animations' faces (Ponder, Yawn) have no variants.
* **Fear and cold:** the shell takes a faint blue shade or frost, and the glass
  shows its own version (a blue shade down from its top, frost creeping in
  from its edges).
* **Turning:** the features slide as on the Smiley, and the screen slides half
  as far, so they move across the glass. The ear pads and antennas are placed
  on the head in 3D, turned with it, and drawn flat: the ear pad swinging
  toward the viewer shows its end.
* **Antennas:** they stretch or droop with `antennaPerk`, light up by `glow`,
  and trail the head (`behavior/antenna.ts`). Expressions set both fields. The
  conversation state does not drive them.
* **Emotion color:** a face that colors the whole Smiley (angry, cold, sick)
  tints the Robot's lights fully and its shell a little.
* **Lights:** three zones share its lilac: the antenna tips (`antennas`), the
  eyes, brows, and mouth on the screen (`face`), and the soft light they throw
  on the glass (`glow`). Two layers color them (`behavior/lights.ts`). The
  first is the conversation state's light: a chat's setup can give each state
  one (`HARNESS_PROTOCOL.md` §2). When the state the face shows changes, the
  light that was showing fades out and the new state's comes in over it, at its
  own pace. The second is a plan's `light` action (§3.3), which
  puts a color over the state's light on some zones for a hold, then fades
  back to it. Either can pulse. Both show over an emotion's tint. No expression
  colors the lights. `reset` takes a plan's color off, and a sleeping Robot
  shows the color its lights rest on whatever the state (its own lilac, or a
  setup's `lights.own`, which also hides an emotion's tint).
* **Breathing glow:** the antenna halos (how far they reach, and how bright)
  and the light on the glass each alternate between a low and a high. With no
  pulsing light they follow the breath, beside the head's change in size: low
  at the bottom of a waking breath, high at its top, and past both in
  proportion for a deeper breath (asleep, a yawn). While a state's light pulses
  they follow the pulse instead, between that state's own low and high, and
  hand back to the breath when it ends (`swellBetween` in `robotColors.ts`, fed
  by `swell` in `behavior/lights.ts`).
* **A dim face leaves the glass dark:** the light on the glass is as bright as
  `glow`, so the sleeping face (and the sad ones) show on dark glass.
* **Its own props:** a plan brings out the laptop or the hologram screens with
  the `prop` action, like the map (`HARNESS_PROTOCOL.md` §3.3). The controller
  keeps which prop is out, how far, how far raised, and the frame a plan's look
  is in; `robot/props/robotProps.ts` adds what each does with that, stepped
  once a frame by `RobotAvatar`. The laptop is typed on while the avatar looks
  at it with its lid open, and a screen's content moves while the avatar looks
  at that screen, so a plan only brings one out and looks at it. Both have
  places of their own, so a look at one turns the whole head to face it, and
  a look of their own for a plan that names none: the laptop is read line by
  line, and a screen is hopped around (`PropSpots` in `behavior/gaze.ts`,
  filled in by `robotPropSpots`). A plan says whether one screen opens or
  both (`prop.screens`). The laptop is part of the Robot's
  drawing. The screens hang beside it, past its own frame, so they are a layer
  over the avatar's box, sized to the room the box leaves beside the head.
  `RobotAvatar` takes both props' looks, and how it looks at them, from
  `RobotPropLooksContext` (`robot/props/robotPropLooks.ts`): the Robot's own in
  a chat, where nothing provides another, and the prop preview page's on the
  avatar demo pages.
* **To tune it:**

| To tune… | Look in |
|---|---|
| Shell and light colors, and how strongly an emotion tints the shell | `robot/render_2d/robotColors.ts` |
| How the laptop looks and where it sits (its turn, size, place, color, logo) | `ROBOT_LAPTOP_LOOK` in `robot/props/laptopLook.ts` |
| How the screens look (their angle, glass, color, how they open, how each one's content moves), and their size in each box | `ROBOT_HOLOGRAM_LOOK` and `ROBOT_HOLOGRAM_FITS` in `robot/props/hologramLook.ts` |
| How fast each prop comes out, goes away, rises, and lowers | `SMILEY_PROP_MOVES` in `behavior/mapTask.ts` |
| Whether the laptop's lid opens as it arrives and shuts before it leaves, or it slides up and away open | `lidOpens` in `ROBOT_LAPTOP_LOOK` (`robotPropMoves` in `robot/props/robotProps.ts` hands it to the prop layer as the laptop's `comesRaised`) |
| The typing (bursts, pauses, taps), and how fast a screen's content moves | `robot/props/robotProps.ts` |
| How far the head turns and leans to a prop beside it, how far past it the eyes go, and what the eyes do on each prop | `ROBOT_PROP_GAZE` in `robot/props/robotPropLooks.ts` |
| How long that turn takes, and how the eyes read | `SMILEY_SPOT_*` and `SMILEY_READ_*` in `behavior/gaze.ts` |
| Any of the looks above, by eye | The prop preview page (`/avatar-demo/props`): sliders and choices for every one, tried on the avatar as it runs a turn; "Copy the looks" gives the values to write into the constants |
| Its shade of each color a light can name | `ROBOT_LIGHT_COLORS` in `robot/render_2d/robotColors.ts` |
| How long a light takes to fade in and back when the frame doesn't say | `behavior/lights.ts` |
| Each conversation state's light in a chat | `STATE_LIGHTS` in `backend/chat_app/websocket/harnesses/features/state_lights/config.py` (try a table first on the demo page's State Lights group) |
| The idle look's stages, and how far its wide looks reach | `SMILEY_IDLE_*` and `SMILEY_ROAM_*` in `behavior/gaze.ts` |
| The halo's size and brightness, and the glass glow's brightness | The `[low, high]` tables: `ROBOT_HALO_REACH` and `ROBOT_HALO_GLOW` in `robot/render_2d/RobotShell2D.tsx`, `ROBOT_AMBIENT_GLOW` in `RobotGlass2D.tsx`. Each has a `breath` row (no pulsing light) and a row per conversation state (while its light pulses) |
| Eye, brow, mouth, and heart-eye sizes and positions | `ROBOT_FACE_LAYOUT` in `robot/render_2d/robotDrawing2D.ts` |
| One expression's shapes on the Robot only | `ROBOT_FACE_VARIANTS` in `robot/robotExpressions.ts` |
| Head, screen, ear pad, and antenna sizes | `robot/render_2d/robotDrawing2D.ts` |
| Glow, cheeks, eye shading, tongue, teeth, hearts and heart eyes, the ground shadow | `robot/render_2d/RobotFace2D.tsx` |
| The fear shade and frost | `robot/render_2d/RobotGlass2D.tsx` (glass), `robot/render_2d/RobotOverlays2D.tsx` (shell) |
| How springy the antennas are | `behavior/antenna.ts` |
| Each expression's antenna pose and glow | `actions/faceExpressions.ts` |

<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Working on It                                                                    -->
<!-- -------------------------------------------------------------------------------- -->
# Working on It

* **Use the demo page.** `/avatar-demo` needs no backend. It opens on the Robot;
  `?avatar=smiley` (or `smiley-brows`, or `robot`) picks the avatar, and `?face=<name>` plays a name on load,
  so Vite's reload after each save lands back on it (`?face=Ponder` holds
  Ponder). The Setup tab's duration picker has "Hold" for keeping an expression.
  "Think, then reply" simulates a full turn: thinking, then the reply's text
  arrives (a breath in, plus a Nod and a Smiling Face sent as separate
  commands, the smile lasting into the speech), then the sample reply.
* **Try plans with the example buttons.** Example Plans and the Map Task group
  send `avatar_setup` and `avatar_plan` frames on a timer, through the same
  checks and scheduler a chat uses (`pages/avatar_demo/utils/planExamples.ts`),
  and play the sample reply when an example needs one. The log shows how each
  run ended: finished, cancelled, or rejected with the reason. A Map Task
  example turns on the Map Task setup, which gives the conversation state to the
  plans (the face controls' state buttons stop working); "Put it away" clears it.
* **Try a state's light with the State Lights group** (the Robot only). Change a
  state's color, zones, strength, or pattern and the avatar shows that state with
  it at once; the runs walk the table through a whole turn with the sample reply,
  and "Copy table" gives it in the form the backend's config holds.
* **Checks:** `npm run build` in `frontend/` catches syntax and import errors.
  There is no frontend test suite, so check behavior on the demo page.

### Gotchas

* **Keep `no-transition` on the SVG.** `index.css` gives every element
  `transition: 0.2s`. On a face that redraws every frame, that makes the
  drawing trail its own values and lurch when motion stops.
  `SmileyFace2D` opts out with the `no-transition` class.
* **The renderer must stay pure:** no timers or state in `render_2d/`. Anything
  that animates reads the face's clocks.
* **Names are public.** Renaming an expression, movement, or animation breaks
  anything that sends the old name (admin buttons rebuild themselves, but saved
  links, `?face=` URLs, and the moods' lists do not).
* **Blending needs numbers.** A new `FaceState` field must be a number added to
  the base face and the blended-fields list in `state/faceState.ts`. Anything
  that can't blend as a number needs its own rules, like `objects`.
* **A face with its own color sets `faceTint: 1`** beside `faceRgb`. Without
  it the Robot's lights shift toward an off color instead of the emotion's.
* **Both avatars draw every face.** A change to an expression, or to the shape
  math in `render_2d/faceDrawing2D.ts`, shows on the Smiley and the Robot, so
  check both on the demo page. A field the Robot's variant also sets keeps the
  Robot's value, so a change to that field in `actions/faceExpressions.ts`
  shows on the Smiley only.
* **A variant's key is the expression's exact name.** A misspelled key in
  `ROBOT_FACE_VARIANTS` matches nothing and is ignored without an error.
* **Other avatars:** the QT and Buddy avatars are clip-based 3D models outside
  this folder. Every avatar ignores the optional handle methods it doesn't
  list in `features` (`avatarRegistry.tsx`), so pages can call them freely.
