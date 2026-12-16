"""
The Map Task chat type: the avatar follows the user's directions on its own map.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.map_task.harness`

The user is the instruction giver and the avatar is the follower. Each turn is
read in code against the avatar's map (`understanding.py`), the pipeline its
route picks writes the reply (`pipelines.py`), and the move that reply carries
is applied in code (`geometry.py`). The new position takes effect only once the
reply is saved, so a reply cut off by newer speech never moves the avatar. Each
saved reply is also recorded for the task history: the kind of turn it answered,
what it did, and how far it moved. See this directory's README for the map files
and the turn flow.

Every reply to finished speech goes through the reply gate
(`features/reply_gate/`), which holds it while the user seems mid-direction, or
asks about a likely misheard landmark name instead, in the conditions those
checks run in.

The chat opens with the shared intro (`features/intro/`): what the task is, and
how it works for anyone new to it. Its replies leave the avatar where it is, and
an answer that already gives a direction goes straight to the task. The task
ends itself (`finish.py`): a reply that leaves the avatar at the finish ends the
chat with a closing line, and so does the user's word that it's there, once the
avatar has said where it is and asked.

What the user says over a reply is weighed by the shared overlap feature
(`features/overlap/`): the avatar lets its reply play, pauses it, or gives up
the turn. A reply cut off partway keeps its move, but a question it never got
to ask (whether it's at the finish) no longer counts as asked.

The participant's map goes out as a `task_card` frame when the chat starts. The
avatar has a map of its own, at the level the chat's prop setting names
(`features/props/`). In use (where a chat with cues starts), it holds the map,
reads it while it works out each reply, each reply's plan shows what it did on
the map, and its eyes follow the landmarks and directions the user names
(`cues.py`). Shown (where a chat without cues starts), it only holds the map,
lowered and unread. With none, it has no map at all. With the `cues` condition
every reply also carries the reaction it picked (`behaviors.py`), and the
avatar gives signs of listening at the user's pauses. Each plan goes out with
the parts its chat shows (`avatar.prop_plan`). Without cues and with the map
out of use, each plan goes out cut down to the conversation state it sets, so
the avatar shows nothing of it. Admin listeners get both maps and the avatar's
path (`monitor_view`), and once the chat ends the participant's client is shown
the avatar's map and the path it took (`reveal_view`).

The avatar's conversation state follows the turn in both conditions (the shared
`TurnState` cue, and each plan in `behaviors.py`). With the state lights on
(`features/state_lights/`), an avatar drawn with lights shows a light for it.

The chat runs in English, German, or Greek (`harnesses/languages.py`). Both maps
are named in the chat's language (`maps.py`), each turn is read with that
language's word lists (`understanding.py`), every fixed or drafted line is in
it, and every call is told it.

"""
from __future__  import annotations
from dataclasses import asdict, dataclass, replace
from functools   import partial
from typing      import TYPE_CHECKING

import logging, time
logger = logging.getLogger(__name__)

# From this project
from ....services.llm.chat_utilities  import prepare_LLM_messages
from ....services.logging_utils       import RESET, BOLD, UNBOLD, LLM_MAIN
from   ..avatar                       import prop_plan, send_avatar_plan, send_avatar_setup
from   ..base                         import ChatHarness, ResponseOutcome, TurnAttempt
from   ..cues                         import BackToListening, TurnState
from   ..features.intro.flow          import Intro, intro_after_cut_off, intro_record
from   ..features.overlap.cue         import Overlap
from   ..features.props.setting       import PROP_LEVELS_WITH_PROP, PropSetting
from   ..features.reply_gate.gate     import MisheardCheck, ReplyGate, TurnEndCheck
from   ..features.state_lights.lights import StateLights
from   ..languages                    import content_languages
from    .behaviors                    import MAP_TASK_PROP, intro_plan, reply_plan, setup_for, start_plan, thinking_plan
from    .config                       import MAP_TASK_HOLD_SEC
from    .cues                         import DirectionGlance, LandmarkGlance, MapTaskBackchannels
from    .finish                       import finish_step
from    .geometry                     import approach, beside, step
from    .map_task_api                 import MapTaskAPIError, get_map_task_api
from    .maps                         import Point, follower_view, giver_view, load_map
from    .pipelines                    import ROUTE_PIPELINES
from    .prompts                      import MAP_TASK_INTRO, MAP_TASK_TURN_END_NOTES, misheard_notes
from    .response_models              import NO_MOVE, FollowerReply
from    .understanding                import TurnReading, read_turn

if TYPE_CHECKING:
    from ...consumers.consumers                 import ChatConsumer
    from  ..avatar                              import AvatarPlan
    from  ..base                                import CutOffReply, MonitorView, RevealView, SpeechRoute
    from  ..features.intro.flow                 import IntroState, IntroTurn
    from  ..features.reply_gate.response_models import Clarify
    from  ..languages                           import ChatLanguage
    from   .finish                              import MapTaskEnd
    from   .response_models                     import FollowerAct, Move
    from   .understanding                       import Route

# Maps a client can pick with `variant` (each one is `maps/<variant>.json`; the HCRC ones are the corpus's maps 1-4)
MAP_TASK_VARIANTS = ("demo", "hcrc_1", "hcrc_2", "hcrc_3", "hcrc_4")

# Languages a Map Task chat can run in (each map has its names in every content language among them)
MAP_TASK_LANGUAGES = ("en-US", "en-GB", "de-DE", "el-GR")

# Every map in every content language, loaded and checked when the backend starts
MAP_TASK_MAPS = {
    content: {variant: load_map(variant, content) for variant in MAP_TASK_VARIANTS}
    for content in content_languages(MAP_TASK_LANGUAGES)
}

# What the avatar says when no reply could be made, by content language (it stays where it is)
MSG_SAY_AGAIN = {
    "en" : "Sorry, could you say that again?",
    "de" : "Entschuldigung, könnten Sie das bitte noch einmal sagen?",
    "el" : "Συγγνώμη, μπορείτε να το επαναλάβετε;",
}


# One saved reply, for the task history: the kind of turn it answered, what it did, and how far it moved
@dataclass(frozen=True, slots=True)
class MapTaskReply:
    route     : Route        # Which kind of turn the user's words were read as
    act       : FollowerAct  # What the reply did
    waypoints : int          # Waypoints its move added to the path (0 when the avatar stayed put)

# Where the avatar is, its waypoints and saved replies, the intro's progress, and the task's end
@dataclass(frozen=True, slots=True)
class MapTaskState:
    position     : Point                             # Where the avatar is now
    path         : tuple[Point,        ...]          # Every committed waypoint, from the start
    replies      : tuple[MapTaskReply, ...] = ()     # Every saved reply, in order
    intro        : IntroState | None        = None   # The shared intro (None for a chat without one)
    finish_asked : bool                     = False  # The avatar asked whether it's at the finish (`finish.py`)
    ended        : MapTaskEnd | None        = None   # How the task ended (None while it runs, or for a chat ended otherwise)


# ================================================================================
# Map Task Harness
# ================================================================================
# Follow the user's directions on the avatar's map, one turn at a time
class MapTaskHarness(ChatHarness):
    NAME       = "map_task"
    CONDITIONS  = ("cues", "no_cues")
    VARIANTS    = MAP_TASK_VARIANTS
    FEATURES    = (MapTaskBackchannels.NAME, TurnEndCheck.NAME, MisheardCheck.NAME, Overlap.NAME, StateLights.NAME)
    PROP_LEVELS = PROP_LEVELS_WITH_PROP
    LANGUAGES   = MAP_TASK_LANGUAGES

    # The context starts empty (the intro opens the chat, or the user's first direction does)
    CONTEXT_OPENER = None

    # Where the avatar is, and the replies so far (each saved reply replaces this)
    state : MapTaskState

    # --------------------------------------------------------------------------------
    # Load the map, put the avatar at its start, and build its intro, cues, reply gate, and switches
    # --------------------------------------------------------------------------------
    def __init__(
        self,
        consumer : ChatConsumer,  # Connection this harness serves
        *,

        condition : str,           # Cue set it runs
        variant   : str,           # The map it runs
        language  : ChatLanguage,  # Language the whole chat runs in
        avatar    : str = "",      # The avatar the client shows ("" when it didn't say)
    ) -> None:
        super().__init__(consumer, condition=condition, variant=variant, language=language, avatar=avatar)
        self.task_map     = MAP_TASK_MAPS[language.content][variant]
        self.intro        = Intro(self, MAP_TASK_INTRO[language.content])
        self.state        = MapTaskState(position=self.task_map.start, path=(self.task_map.start,), intro=self.intro.initial_state())
        self.with_cues    = (condition == "cues")
        self.state_lights = StateLights(self, self.send_setup)
        self.backchannels = MapTaskBackchannels(self, self.state_lights)
        self.overlap      = Overlap(self)
        self.props        = PropSetting(self, held=MAP_TASK_PROP)

        # The cues every chat has (a cancelled reply's plan goes out as the chat shows it, and the two
        # glances act only while the map is in use)
        self.cues = [TurnState(self), self.backchannels, self.overlap, BackToListening(self, shown=self.shown), LandmarkGlance(self), DirectionGlance(self)]

        # Every reply to finished speech is checked first (each check runs in the conditions its switch lists)
        self.reply_gate = ReplyGate(
            self,
            checks       = (TurnEndCheck(self, MAP_TASK_TURN_END_NOTES), MisheardCheck(self, misheard_notes(self.task_map))),
            backchannels = self.backchannels,
            hold_sec     = MAP_TASK_HOLD_SEC,
        )

        # The shared features a command can switch partway through the chat, by name
        self.features = {feature.NAME: feature for feature in (self.backchannels, *self.reply_gate.checks, self.overlap, self.state_lights)}

    # Connection ready: the avatar's setup and start, the participant's map, and the intro's turn
    # (it starts idle, holding its map unless the chat's prop is set to none)
    async def start(self) -> None:
        await self.send_setup()
        await send_avatar_plan(self.consumer, self.shown(start_plan()))
        self.props.live = True
        await self.consumer.send_json({"type": "task_card", "data": {"kind": "map_task", **giver_view(self.task_map)}})
        if self.state.intro is not None: self.request_turn()

    # The avatar's setup: its condition's settings, the signs' sound (even while they are off), and each state's
    # light while those are on (sent again when the state lights are switched partway through the chat)
    async def send_setup(self) -> None:
        await send_avatar_setup(self.consumer, setup_for(self.with_cues, await self.backchannels.sounds(), self.state_lights.table()))
        self.state_lights.live = True

    # --------------------------------------------------------------------------------
    # The intro first, then read each turn against the map and reply through the reply gate
    # --------------------------------------------------------------------------------
    async def generate(self, attempt: TurnAttempt) -> ResponseOutcome:
        # The intro answers until the user is ready (an answer giving a direction goes on to the task)
        intro = self.state.intro
        if (intro is not None) and intro.running:
            turn = await self.intro.take_turn(attempt, intro)
            if turn.message is not None: return self._intro_outcome(turn)
            intro = turn.state

        # Read the turn against the map
        reading = read_turn(attempt.user_text, self.task_map, self.state.position, path=self.state.path, language=self.language)

        # The reply waits while the user seems mid-direction, or gives way to a question about a misheard name
        return await self.reply_gate.run(attempt, partial(self._reply, reading=reading, intro=intro), partial(self._clarify, reading))

    # Reply through the route's pipeline and propose the move (the intro over, if it handed on)
    async def _reply(self, attempt: TurnAttempt, reading: TurnReading, intro: IntroState | None) -> ResponseOutcome:
        started  = time.monotonic()
        pipeline = ROUTE_PIPELINES[reading.route]

        # The avatar thinks while it works out the reply, raising and reading its map while it is in use
        # (published from here, not from a cue, so it always goes out before the reply's own plan)
        await attempt.publish_plan(self.shown(thinking_plan(self.turn_number, reading, self.props.used)))

        # A failed call gets the scripted line and no move (see this directory's README)
        try: reply = await pipeline(get_map_task_api(), reading, prepare_LLM_messages(attempt.context))
        except MapTaskAPIError:
            logger.exception(f"{LLM_MAIN}[Map Task] The {pipeline.__name__} pipeline failed; asking the user to say it again.{RESET}")
            return self._outcome(reading, FollowerReply(message=MSG_SAY_AGAIN[self.language.content], act="clarify", move=NO_MOVE, reaction="none", basis="Every call failed."), (), intro)

        # Propose where the move takes the avatar
        path     = self._movement_path(reply.move)
        position = path[-1] if path else self.state.position
        _log_turn(reading, pipeline.__name__, reply, position, time.monotonic() - started)
        return self._outcome(reading, reply, path, intro)

    # Ask the check's question about a misheard name (the avatar and the intro stay where they are)
    async def _clarify(self, reading: TurnReading, verdict: Clarify) -> ResponseOutcome:
        return self._outcome(reading, FollowerReply(message=verdict.message, act="clarify", move=NO_MOVE, reaction="none", basis="The reply check heard a likely misheard word."), (), self.state.intro)

    # Propose the full path (loops included), the reply added to the record, and the task's end
    def _outcome(self, reading: TurnReading, reply: FollowerReply, path: tuple[Point, ...], intro: IntroState | None) -> ResponseOutcome:
        # Where the move leaves the avatar, and whether the task ends (at the finish, or on their word)
        position = path[-1] if path else self.state.position
        finish   = finish_step(self.task_map, position, reply.act, reply.message, self.state.finish_asked, self.state.ended, self.language.content)
        if finish.ended is not None: logger.info(f"{LLM_MAIN}[Map Task] The task ends: {BOLD}{finish.ended}{UNBOLD}.{RESET}")

        # The state once the reply is saved, and the chat's close after it when the task ended
        plan  = self.shown(reply_plan(self.turn_number, reading, reply, self.state.position, path, finish))
        state = MapTaskState(
            position     = position,
            path         = (*self.state.path, *path),
            replies      = (*self.state.replies, MapTaskReply(route=reading.route, act=reply.act, waypoints=len(path))),
            intro        = intro,
            finish_asked = finish.asked,
            ended        = finish.ended,
        )
        return ResponseOutcome(message=finish.message, state=state, avatar_plan=plan, task_snapshot=self.history_view(state), close_after=(finish.ended is not None))

    # An intro reply: the avatar stays where it is, records no reply, and only the intro moves on
    def _intro_outcome(self, turn: IntroTurn) -> ResponseOutcome:
        state = replace(self.state, intro=turn.state)
        plan  = self.shown(intro_plan(self.turn_number, turn.move))
        return ResponseOutcome(message=turn.message, state=state, avatar_plan=plan, task_snapshot=self.history_view(state))

    # A plan as this chat shows it: the cues' part with cues, and what the map's level leaves of the map
    def shown(self, plan: AvatarPlan) -> AvatarPlan:
        return prop_plan(plan, self.with_cues, self.props.level)

    # Resolve a move to its actual waypoints, removing only consecutive repeated points
    def _movement_path(self, move: Move) -> tuple[Point, ...]:
        if   move.kind == "stay"      : return ()
        if   move.kind == "path"      : points = move.points
        elif move.kind == "direction" : points = [step(self.state.position, move.direction, move.size, self.task_map.scale)]
        else:
            landmark = self.task_map.landmarks[move.landmark]
            target   = approach(self.state.position, landmark, self.task_map.scale) if (move.side == "at") else beside(landmark, move.side, self.task_map.scale)
            points   = [target]

        path, previous = [], self.state.position
        for point in points:
            if point != previous: path.append(point)
            previous = point
        return tuple(path)

    # --------------------------------------------------------------------------------
    # Speech Over a Reply
    # --------------------------------------------------------------------------------
    # The overlap feature answers the pipeline's questions about speech over a reply
    def weighs_speech(self)            -> bool:        return self.overlap.weighing
    def route_speech (self, text: str) -> SpeechRoute: return self.overlap.route()

    # A cut-off reply keeps its move but not its finish question, and an unheard opening is said again
    def on_reply_cut_off(self, cut: CutOffReply) -> None:
        super().on_reply_cut_off(cut)
        if self.can_undo(cut): self.state = replace(self.state, finish_asked=False, intro=intro_after_cut_off(self.state_before.intro, self.state.intro, cut.heard))

    # --------------------------------------------------------------------------------
    # Task Views
    # --------------------------------------------------------------------------------
    # The admin listener's view: both maps, the avatar's spot, every committed waypoint, and every saved reply
    def monitor_view(self) -> MonitorView:
        return self.history_view()

    # Freeze both maps, the proposed or current path, the replies, and the intro's record
    def history_view(self, state: MapTaskState | None = None) -> dict[str, object]:
        saved = self.state if (state is None) else state
        return {
            "kind"     : "map_task",
            "giver"    : giver_view(self.task_map),
            "follower" : follower_view(self.task_map),
            "position" : list(saved.position),
            "path"     : [list(point) for point in saved.path],
            "replies"  : [asdict(reply) for reply in saved.replies],
            "intro"    : intro_record(saved.intro),
            "ended"    : saved.ended,
        }

    # What the participant is shown once the chat ends: the avatar's map, and the path it took
    def reveal_view(self) -> RevealView:
        return {"kind": "map_task", **follower_view(self.task_map), "path": [list(point) for point in self.state.path]}


# --------------------------------------------------------------------------------
# Log one turn
# --------------------------------------------------------------------------------
# Log its route, pipeline, and time taken, then what the reply did (and its look) & where it goes
def _log_turn(
    reading       : TurnReading,    # The turn as read against the map
    pipeline_name : str,            # Pipeline that replied
    reply         : FollowerReply,  # What it replied
    position      : Point,          # Where the move takes the avatar
    elapsed_sec   : float,          # Time from reading the turn to the reply
) -> None:
    named = ", ".join(mention.name for mention in reading.mentions) or "nothing"
    logger.info(
        f"{LLM_MAIN}[Map Task] {BOLD}{reading.route}{UNBOLD} turn replied by {BOLD}{pipeline_name}{UNBOLD} in ({BOLD}{elapsed_sec:.2f}s{UNBOLD}):{RESET}\n"
        f"    {LLM_MAIN}{BOLD}Named: {UNBOLD}{named} (not on the map: {', '.join(reading.missing) or 'none'}){RESET}\n"
        f"    {LLM_MAIN}{BOLD}Basis: {UNBOLD}{reply.basis}{RESET}\n"
        f"    {LLM_MAIN}{BOLD}Act:   {UNBOLD}{reply.act} (reaction: {reply.reaction}){RESET}\n"
        f"    {LLM_MAIN}{BOLD}Move:  {UNBOLD}{reply.move.model_dump_json()}, to ({position[0]:.2f}, {position[1]:.2f}){RESET}"
    )
