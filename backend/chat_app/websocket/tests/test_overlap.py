"""
Speech over a reply: what the overlap feature lets play, pauses, and stops.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.tests.test_overlap`

The cue runs for a stand-in chat whose connection records what it is asked to
do, so these tests check what code decides as the user's words arrive: which
words leave the reply alone, when its audio is paused and when it goes on, when
the user has taken the turn, which replies are never weighed, and what the
pipeline is told to do with each finished utterance.

"""
from datetime      import datetime, timedelta, timezone
from types         import SimpleNamespace
from unittest.mock import AsyncMock, Mock, patch

import asyncio, unittest

# From this project
from chat_app.websocket.harnesses.base                    import CutOffReply, FinalUtterance, InterimSpeech, ResponseOutcome, TurnAttempt
from chat_app.websocket.harnesses.features.overlap.config import OVERLAP_ONSET_SEC
from chat_app.websocket.harnesses.features.overlap.cue    import Overlap
from chat_app.websocket.harnesses.languages               import CHAT_LANGUAGES

# Where the cue looks up the wait these tests shorten
YIELD_SEC = "chat_app.websocket.harnesses.features.overlap.cue.OVERLAP_YIELD_SEC"

# The reply the user talks over, by its saved message
REPLY_ID = 7

# A wait short enough for a test, and long enough after it for a busy machine
SHORT_YIELD_SEC = 0.05
AFTER_YIELD_SEC = 0.20

# How long after the reply's voice started the test speech ends, unless a test says otherwise (well past its onset)
MID_REPLY_SEC = 2.0


# --------------------------------------------------------------------------------
# Test Doubles
# --------------------------------------------------------------------------------
# The cue for a chat in one condition and language, on a connection that records what it is asked
def make_cue(condition: str = "cues", *, backend_tts: bool = True, language: str = "en-US") -> tuple[Overlap, SimpleNamespace]:
    consumer = SimpleNamespace(send_json=AsyncMock(), answer_staged=AsyncMock(), cut_off_reply=Mock(), use_backend_TTS=backend_tts, _sent_replies={})
    return Overlap(SimpleNamespace(NAME="stub_chat", condition=condition, consumer=consumer, language=CHAT_LANGUAGES[language])), consumer

# One reply attempt for a user's turn
def make_attempt(trigger: str = "automatic") -> TurnAttempt:
    return TurnAttempt(context=[], user_text="hello", trigger=trigger, publish_mood=AsyncMock(), publish_plan=AsyncMock())

# Take the cue through one reply: saved, tracked as sent, and (unless `started` is off) its voice heard
def hear_reply(
    cue      : Overlap,          # The cue hearing the reply's events
    consumer : SimpleNamespace,  # Its connection, which tracks the reply as sent
    *,

    trigger     : str  = "automatic",  # What asked for the reply
    close_after : bool = False,        # The reply ends the chat
    started     : bool = True,         # The client has reported its voice started
) -> ResponseOutcome:
    outcome = ResponseOutcome(message="How about pizza for the main course?", close_after=close_after)
    cue.on_reply_started(make_attempt(trigger))
    cue.on_reply_saved(outcome)
    consumer._sent_replies[REPLY_ID] = SimpleNamespace(response_id=REPLY_ID, outcome=outcome)
    if started: cue.on_playback(REPLY_ID, "started")
    return outcome

# One interim result: the utterance so far, recognized as ending this long after now
def interim(text: str, after_sec: float = MID_REPLY_SEC) -> InterimSpeech:
    return InterimSpeech(text=text, new_speech=True, stability=0.9, ended_at=datetime.now(timezone.utc) + timedelta(seconds=after_sec))

# One finished utterance whose words ended this long after now (or with no word times at all)
def final(text: str, after_sec: float | None = MID_REPLY_SEC) -> FinalUtterance:
    if after_sec is None: return FinalUtterance(text=text, words=())
    ended = datetime.now(timezone.utc) + timedelta(seconds=after_sec)
    return FinalUtterance(text=text, words=tuple({"word": word, "start": ended, "end": ended} for word in text.split()))

# The audio frames a connection was sent, in order, once the cue's sends have gone out
async def audio_frames(consumer: SimpleNamespace) -> list[str]:
    await asyncio.sleep(0)
    return [call.args[0]["type"] for call in consumer.send_json.await_args_list]


# Builds each test's cue, and stops it once the test ends (so no wait outlives its test)
class OverlapTestCase(unittest.IsolatedAsyncioTestCase):
    def make(self, condition: str = "cues", *, backend_tts: bool = True, language: str = "en-US") -> tuple[Overlap, SimpleNamespace]:
        cue, consumer = make_cue(condition, backend_tts=backend_tts, language=language)
        self.addCleanup(cue.stop)
        return cue, consumer


# ================================================================================
# Words That Leave the Reply Alone
# ================================================================================
class ListeningWordTests(OverlapTestCase):
    # Signs of listening never stop the avatar, however many there are, and are saved as a backchannel
    async def test_signs_of_listening_never_stop_the_avatar(self) -> None:
        for text in ("yeah", "Mm-hmm.", "Oh, okay.", "I see.", "Uh-huh.", "Yeah yeah, okay, right."):
            with self.subTest(text=text):
                cue, consumer = self.make()
                hear_reply(cue, consumer)

                cue.on_interim(interim(text))
                cue.on_final(final(text))
                self.assertEqual(cue.route(), "backchannel")
                self.assertEqual(await audio_frames(consumer), [])
                self.assertTrue(cue.weighing)
                consumer.cut_off_reply.assert_not_called()

    # A German or Greek chat hears its own signs of listening, however they are accented or cased
    async def test_each_language_has_its_own_signs_of_listening(self) -> None:
        cases = {"de-DE": ("Ja, genau.", "Mhm.", "Ach so, okay.", "Ich verstehe."), "el-GR": ("ναι", "Εντάξει, σωστά.", "ΑΧΑ", "κατάλαβα")}
        for language, texts in cases.items():
            for text in texts:
                with self.subTest(language=language, text=text):
                    cue, consumer = self.make(language=language)
                    hear_reply(cue, consumer)

                    cue.on_interim(interim(text))
                    cue.on_final(final(text))
                    self.assertEqual(cue.route(), "backchannel")
                    self.assertEqual(await audio_frames(consumer), [])

    # Another language's listening words are ordinary speech: an English "yeah" pauses a Greek reply
    async def test_another_languages_listening_words_are_ordinary_speech(self) -> None:
        cue, consumer = self.make(language="el-GR")
        hear_reply(cue, consumer)
        cue.on_interim(interim("Yeah"))
        cue.on_interim(interim("Yeah right"))
        self.assertEqual(await audio_frames(consumer), ["pause_audio"])

    # A listening word followed by anything else is ordinary speech from its second word on
    async def test_a_listening_word_with_more_after_it_is_weighed(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_interim(interim("Yeah"))
        cue.on_interim(interim("Yeah but"))
        self.assertEqual(await audio_frames(consumer), ["pause_audio"])

    # A listening phrase arrives a word at a time: it doesn't pause the avatar until a word breaks it
    async def test_a_listening_phrase_still_arriving_does_not_pause_the_avatar(self) -> None:
        cases = {("Oh", "Oh I", "Oh I see"): [], ("Yeah", "Yeah got", "Yeah got it"): [], ("Oh", "Oh I", "Oh I think"): ["pause_audio"]}
        for texts, frames in cases.items():
            with self.subTest(texts=texts):
                cue, consumer = self.make()
                hear_reply(cue, consumer)
                for text in texts: cue.on_interim(interim(text))
                self.assertEqual(await audio_frames(consumer), frames)

    # A finished utterance is read as it stands: a phrase that never arrived whole is ordinary speech
    async def test_a_listening_phrase_that_never_finished_is_ordinary_speech(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_interim(interim("Oh I"))
        cue.on_final(final("Oh, I."))
        self.assertEqual(cue.route(), "hold")
        self.assertEqual(await audio_frames(consumer), [])

    # One word that isn't a sign of listening lets the reply play too, and is answered once it has finished
    async def test_one_other_word_waits_for_the_reply_to_finish(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)

        cue.on_interim(interim("No"))
        cue.on_final(final("No."))
        self.assertEqual(cue.route(), "hold")
        self.assertEqual(await audio_frames(consumer), [])
        consumer.answer_staged.assert_not_awaited()

        cue.on_playback(REPLY_ID, "finished")
        await asyncio.sleep(0)
        consumer.answer_staged.assert_awaited_once_with()
        self.assertFalse(cue.weighing)

    # A reply that finishes with nothing waiting asks for no reply of its own
    async def test_a_reply_nobody_spoke_over_just_finishes(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_playback(REPLY_ID, "finished")
        await asyncio.sleep(0)
        consumer.answer_staged.assert_not_awaited()
        self.assertFalse(cue.weighing)


# ================================================================================
# Pausing, Going On, and Giving Up the Turn
# ================================================================================
class WordCountTests(OverlapTestCase):
    # A second word pauses the reply, and with no new word in time it goes on from where it stopped
    async def test_a_second_word_pauses_the_reply_and_quiet_lets_it_go_on(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        with patch(YIELD_SEC, SHORT_YIELD_SEC):
            cue.on_interim(interim("not"))
            self.assertEqual(await audio_frames(consumer), [])

            cue.on_interim(interim("not pizza"))
            self.assertEqual(await audio_frames(consumer), ["pause_audio"])
            self.assertEqual(consumer.send_json.await_args.args[0], {"type": "pause_audio", "data": {"responseId": REPLY_ID}})

            await asyncio.sleep(AFTER_YIELD_SEC)
            self.assertEqual(await audio_frames(consumer), ["pause_audio", "resume_audio"])

        # Their words are answered once the reply has played
        cue.on_final(final("Not pizza."))
        self.assertEqual(cue.route(), "hold")
        self.assertTrue(cue.weighing)

    # A word counts once in any script: an umlaut doesn't split one, and Greek words count like others
    async def test_words_in_any_script_count_once_each(self) -> None:
        cases = {"de-DE": ("Für", "Für die", "Für die Brücke", "Für die Brücke über"), "el-GR": ("Πού", "Πού είναι", "Πού είναι το", "Πού είναι το λεωφορείο")}
        for language, texts in cases.items():
            with self.subTest(language):
                cue, consumer = self.make(language=language)
                hear_reply(cue, consumer)

                # One word leaves the reply alone, a second pauses it, and a fourth takes the turn
                cue.on_interim(interim(texts[0]))
                self.assertEqual(await audio_frames(consumer), [])
                cue.on_interim(interim(texts[1]))
                cue.on_interim(interim(texts[2]))
                self.assertEqual(await audio_frames(consumer), ["pause_audio"])
                consumer.cut_off_reply.assert_not_called()
                cue.on_interim(interim(texts[3]))
                consumer.cut_off_reply.assert_called_once_with(REPLY_ID)

    # The end of the utterance lets a paused reply go on at once, without waiting out the quiet
    async def test_the_end_of_the_utterance_lets_a_paused_reply_go_on(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_interim(interim("not pizza"))
        cue.on_final(final("Not pizza."))
        self.assertEqual(await audio_frames(consumer), ["pause_audio", "resume_audio"])
        self.assertEqual(cue.route(), "hold")

    # A reply that went on too early is paused again by the next word, since the count carries on
    async def test_a_new_word_after_going_on_pauses_again(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        with patch(YIELD_SEC, SHORT_YIELD_SEC):
            cue.on_interim(interim("not pizza"))
            await asyncio.sleep(AFTER_YIELD_SEC)
            cue.on_interim(interim("not pizza please"))
            self.assertEqual(await audio_frames(consumer), ["pause_audio", "resume_audio", "pause_audio"])

    # Each new word starts the wait over, and a revision that adds no word doesn't
    async def test_only_a_new_word_starts_the_wait_over(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        with patch(YIELD_SEC, 0.3):
            cue.on_interim(interim("not pizza"))
            await asyncio.sleep(0.15)
            cue.on_interim(interim("not pizza please"))
            await asyncio.sleep(0.15)
            self.assertEqual(await audio_frames(consumer), ["pause_audio"])

            cue.on_interim(interim("not pasta please"))
            await asyncio.sleep(0.3)
            self.assertEqual(await audio_frames(consumer), ["pause_audio", "resume_audio"])

    # A fourth word takes the turn: the reply is stopped, and what the user said is answered as a turn of its own
    async def test_a_fourth_word_takes_the_turn(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        for text in ("not", "not the", "not the pizza", "not the pizza please"): cue.on_interim(interim(text))

        consumer.cut_off_reply.assert_called_once_with(REPLY_ID)
        self.assertEqual(await audio_frames(consumer), ["pause_audio"])
        self.assertFalse(cue.weighing)

        # The rest of the utterance is no longer weighed against anything
        cue.on_interim(interim("not the pizza please I had it yesterday"))
        cue.on_final(final("Not the pizza please, I had it yesterday."))
        self.assertEqual(cue.route(), "reply")
        consumer.cut_off_reply.assert_called_once_with(REPLY_ID)

    # Words that arrive all at once take the turn without a pause first
    async def test_words_that_arrive_together_take_the_turn_at_once(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_interim(interim("not"))
        cue.on_interim(interim("not the pizza please thanks"))
        consumer.cut_off_reply.assert_called_once_with(REPLY_ID)
        self.assertEqual(await audio_frames(consumer), [])

    # An utterance that only ever arrives finished is weighed whole: enough words take the turn, and fewer wait
    async def test_a_final_with_no_interims_is_weighed_whole(self) -> None:
        cases = {"Not the pizza please.": ("reply", True), "Not pizza.": ("hold", False)}
        for text, (route, stopped) in cases.items():
            with self.subTest(text=text):
                cue, consumer = self.make()
                hear_reply(cue, consumer)
                cue.on_final(final(text))
                self.assertEqual(cue.route(), route)
                self.assertEqual(consumer.cut_off_reply.called, stopped)
                self.assertEqual(await audio_frames(consumer), [])

    # Words that waited for the reply aren't answered on their own once the user takes the turn: they join that turn
    async def test_words_that_waited_join_the_turn_the_user_takes(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_final(final("No."))
        self.assertEqual(cue.route(), "hold")
        cue.on_final(final("I would rather have pasta."))
        self.assertEqual(cue.route(), "reply")

        cue.on_playback(REPLY_ID, "finished")
        await asyncio.sleep(0)
        consumer.answer_staged.assert_not_awaited()

    # Words can't wait for a reply that finished before the pipeline staged them: they are a turn to answer now
    async def test_words_whose_reply_finished_first_are_answered_now(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_final(final("No."))
        cue.on_playback(REPLY_ID, "finished")
        await asyncio.sleep(0)

        self.assertEqual(cue.route(), "reply")
        consumer.answer_staged.assert_not_awaited()

    # Each finished utterance's route is kept until the pipeline asks, in the order they finished
    async def test_routes_come_back_in_the_order_the_utterances_finished(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_final(final("Mm-hmm."))
        cue.on_final(final("No."))
        self.assertEqual([cue.route(), cue.route()], ["backchannel", "hold"])


# ================================================================================
# Before the Avatar's Voice
# ================================================================================
class TurnStartTests(OverlapTestCase):
    # Any new word while the reply's audio is on its way drops the reply: the user was still speaking
    async def test_a_word_before_the_voice_is_heard_drops_the_reply(self) -> None:
        for speak in (lambda cue: cue.on_interim(interim("and")), lambda cue: cue.on_final(final("And then left."))):
            with self.subTest():
                cue, consumer = self.make()
                hear_reply(cue, consumer, started=False)
                speak(cue)
                consumer.cut_off_reply.assert_called_once_with(REPLY_ID)
                self.assertFalse(cue.weighing)

    # A reply still being saved isn't tracked yet, so the pipeline's own cancel reaches it
    async def test_a_reply_still_being_saved_is_left_to_the_pipeline(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer, started=False)
        consumer._sent_replies.clear()
        cue.on_interim(interim("and"))
        consumer.cut_off_reply.assert_not_called()

    # Speech recognized as ending just after the voice started began before it, so the reply gives way even to one word
    async def test_speech_from_before_the_voice_drops_a_reply_that_has_started(self) -> None:
        cases = {OVERLAP_ONSET_SEC / 2: True, OVERLAP_ONSET_SEC * 2: False}
        for after_sec, dropped in cases.items():
            with self.subTest(after_sec=after_sec):
                cue, consumer = self.make()
                hear_reply(cue, consumer)
                cue.on_interim(interim("yeah", after_sec))
                self.assertEqual(consumer.cut_off_reply.called, dropped)

    # A finished utterance from before the voice drops the reply and is answered; one with no word times is weighed by its words
    async def test_a_final_from_before_the_voice_is_answered(self) -> None:
        cases = {OVERLAP_ONSET_SEC / 2: ("reply", True), None: ("hold", False)}
        for after_sec, (route, dropped) in cases.items():
            with self.subTest(after_sec=after_sec):
                cue, consumer = self.make()
                hear_reply(cue, consumer)
                cue.on_final(final("And then left.", after_sec))
                self.assertEqual(cue.route(), route)
                self.assertEqual(consumer.cut_off_reply.called, dropped)


# ================================================================================
# Replies That Are Never Weighed
# ================================================================================
class NotWeighedTests(OverlapTestCase):
    # A forced reply, one that ends the chat, one the client speaks itself, and one in a condition without the feature
    async def test_some_replies_are_never_weighed(self) -> None:
        cases = {
            "a reply_now reply"       : ({},                       {"trigger": "reply_now"}),
            "a reply that ends it"    : ({},                       {"close_after": True}),
            "the client's own speech" : ({"backend_tts": False},   {}),
            "the feature's condition" : ({"condition": "no_cues"}, {}),
        }
        for name, (chat, reply) in cases.items():
            with self.subTest(name):
                cue, consumer = self.make(**chat)
                hear_reply(cue, consumer, **reply)
                self.assertFalse(cue.weighing)

                cue.on_interim(interim("not the pizza please thanks"))
                cue.on_final(final("Not the pizza please, thanks."))
                self.assertEqual(cue.route(), "reply")
                self.assertEqual(await audio_frames(consumer), [])
                consumer.cut_off_reply.assert_not_called()

    # Audio that isn't the saved reply's own (an admin's reply) starting doesn't start the weighing
    async def test_another_replys_audio_is_not_weighed(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer, started=False)
        consumer._sent_replies[8] = SimpleNamespace(response_id=8, outcome=None)
        cue.on_playback(8, "started")
        self.assertFalse(cue.weighing)

        cue.on_playback(REPLY_ID, "started")
        self.assertTrue(cue.weighing)


# ================================================================================
# The Switch, and Replies That Go Away
# ================================================================================
class SwitchAndLifecycleTests(OverlapTestCase):
    # Switched off while a reply is paused, that reply goes on, and the pipeline handles speech as before
    async def test_switched_off_a_paused_reply_goes_on(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_interim(interim("not pizza"))
        cue.on = False
        self.assertEqual(await audio_frames(consumer), ["pause_audio", "resume_audio"])
        self.assertFalse(cue.weighing)

        cue.on_interim(interim("not pizza please thanks"))
        cue.on_final(final("Not pizza please, thanks."))
        self.assertEqual(cue.route(), "reply")
        consumer.cut_off_reply.assert_not_called()

    # Switched back on while the same reply still plays, it is weighed again
    async def test_switched_back_on_the_reply_is_weighed_again(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on = False
        cue.on = True
        self.assertTrue(cue.weighing)

    # A reply that was cancelled or cut off while paused has no audio left to go on with
    async def test_a_reply_that_went_away_is_not_resumed(self) -> None:
        gone = {
            "cancelled" : lambda cue: cue.on_reply_cancelled(make_attempt(), saved=True),
            "cut off"   : lambda cue: cue.on_reply_cut_off(CutOffReply(attempt=None, outcome=None, heard="How about", unsaid="pizza for the main course?")),
            "stopped"   : lambda cue: cue.stop(),
        }
        for name, went in gone.items():
            with self.subTest(name), patch(YIELD_SEC, SHORT_YIELD_SEC):
                cue, consumer = self.make()
                hear_reply(cue, consumer)
                cue.on_interim(interim("not pizza"))
                went(cue)
                await asyncio.sleep(AFTER_YIELD_SEC)
                self.assertEqual(await audio_frames(consumer), ["pause_audio"])

    # A pause can reach the client as the reply's last audio plays: the reply still ends, and so does the pause
    async def test_a_paused_reply_that_finishes_has_its_pause_ended(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_interim(interim("not pizza"))
        cue.on_playback(REPLY_ID, "finished")
        self.assertEqual(await audio_frames(consumer), ["pause_audio", "resume_audio"])
        self.assertFalse(cue.weighing)

    # A new reply attempt starting while one is paused lets the paused one play on
    async def test_a_new_attempt_lets_a_paused_reply_play_on(self) -> None:
        cue, consumer = self.make()
        hear_reply(cue, consumer)
        cue.on_interim(interim("not pizza"))
        cue.on_reply_started(make_attempt("reply_now"))
        self.assertEqual(await audio_frames(consumer), ["pause_audio", "resume_audio"])
        self.assertFalse(cue.weighing)
