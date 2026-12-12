"""
Planning prompts: each call's task, the plan so far, and a chat type's words.
--------------------------------------------------------------------------------
`backend.chat_app.websocket.harnesses.planning.prompts`

Every call gets its chat type's instructions (`PlanningStyle.system`), its own
task, and the plan block: the avatar's own constraints (and which it has
mentioned), each item's choice, ideas, and turned-down choices, and what the
participant has said they want or must avoid. The instructions open with the
scenario's brief for the avatar (who it is, and who the user is). The
participant's own brief and constraints are never in a prompt.

What is worded for one planning chat type comes in its `PlanningStyle`, built in
that chat type's own `prompts.py`: how the two sides work things out, the
reactions it offers and when each fits, its example questions, its notes for the
reply check, the card's own words, and every line the avatar says from code. The
tasks, the plan block, and the builders here are the same for all of them.

A reply's behavior is one of the shared reactions its chat type offers
(`harnesses/reactions.py`), or one of the avatar's two looks at its card. A reply
can also carry a directive from code: nudge a participant who has gone quiet.
Once every item is agreed, code reads the plan back itself, with the chat type's
recap question (`recap_line`) after the reply's own words. When the reply check
thinks words were misheard, the avatar's question about them says back what the
user seems to mean (`CLARIFY_TASK`), so their yes or no settles what they meant,
not just a word. When the user talks over a reply and its audio is cut off, one
more call decides which of that reply's changes they had heard by then
(`HEARD_TASK`).

The reply check (`features/reply_gate/`) gets the chat type's own notes on
telling whether the user is done, and, as each check runs, what is being planned
and the ideas already on the table, so a slip that sounds like one of them is
read as that idea. The shared intro (`features/intro/`) gets how the chat type's
task works, the same for every scenario, with each scenario's own words for what
the task is and its first line.

The prompts stay in English for every chat. What the avatar says from code (the
read-back, and how the task works) is kept per content language, and so is the
scenario itself (`scenarios.py`), so a chat in German or Greek puts that
language's item names, brief, and constraints into these English instructions.

"""
from __future__  import annotations
from dataclasses import dataclass
from typing      import Literal, TYPE_CHECKING, get_args

# From this project
from ..features.intro.flow import IntroScript
from ..reactions           import reaction_lines
from  .response_models     import CardBehavior

if TYPE_CHECKING:
    from ..reactions  import ReactionName
    from  .plan_state import ItemState, PlanningState, Side
    from  .scenarios  import Scenario

# What code asks a reply to do this turn (`directive_for`)
Directive = Literal["nudge"]

# What joins a read-back's last two choices, by content language: when there are two, and when more
PLANNING_RECAP_JOINS = {
    "en" : (" and ", ", and "),
    "de" : (" und ", " und "),
    "el" : (" και ", " και "),
}


# --------------------------------------------------------------------------------
# Planning Style
# --------------------------------------------------------------------------------
# Everything worded for one planning chat type, handed to the builders as one argument
@dataclass(frozen=True, slots=True)
class PlanningStyle:
    kind : str  # The chat type's name, which its card, its reveal, and its history carry

    # Its prompts
    system           : str                       # How the two sides work things out, for every call (`brief`: the avatar's own; `items`: the labels)
    reactions        : tuple[ReactionName, ...]  # The shared reactions its replies can pick, in the order its prompt lists them
    reaction_when    : dict[ReactionName, str]   # Its own words for when some of them fit (the rest keep the catalog's)
    clarify_examples : str                       # Questions that say back what the user seems to mean, as `CLARIFY_TASK` quotes them
    directives       : dict[Directive, str]      # What each directive asks of the reply (`label`: the first open item's)

    # Its notes for the reply check (`features/reply_gate/`)
    turn_end_notes : str  # Telling whether the user is done
    misheard_notes : str  # Looking for a misheard word (`event` and `items`: the scenario's; `ideas`: the plan's, as the check runs)

    # Its intro (`features/intro/`)
    intro_rules       : dict[str, str]  # How the task works, by content language (the same for every scenario)
    intro_starts_task : str             # What an answer to the intro that already starts the task holds

    # What the avatar says from code, and the card's own words, by content language
    recap       : dict[str, str]             # The read-back once every item is agreed (`choices`: in the card's order)
    say_again   : dict[str, str]             # Said when no reply could be made (the plan stays as it was)
    card_labels : dict[str, dict[str, str]]  # The card's words: over its title, over the constraints, and once approved


# --------------------------------------------------------------------------------
# Prompt Templates
# --------------------------------------------------------------------------------
# The changes either side's list can hold
CHANGES_FIELD = """
  Each change is an object with an "op":
  - suggest {item, choice}: an idea for an item.
  - agree {item, choice}: saying yes to the other side's idea for an item. It goes on the card
    at once, in place of anything agreed for it before. The user's yes to your idea is the
    user's agree (in user_changes); your yes to their idea is yours (in avatar_changes). Never
    put an agree with your own idea in avatar_changes.
  - reject {item, choice, reason}: turning an idea down, and why (turning down an agreed choice
    takes it off the card).
  item is the item's id; choice is a few words, the same words as the idea it answers.
""".strip("\n")

# The changes only the user makes
USER_ONLY_FIELD = """
  The user's changes can also be:
  - note_preference {kind, text}: something the user needs or wants (kind "want") or must avoid
    (kind "avoid"), in a few words. Note each one only once.
  - reopen {item, reason}: they take an agreed item back off the card, to choose it again.
  - approve_plan {}: after the whole plan was read back to them, they're happy with it as it is
    ("no, that's perfect").
""".strip("\n")

# The change only the avatar makes
AVATAR_ONLY_FIELD = """
  Your changes can also be:
  - reveal {constraint}: your reply mentions one of your own constraints (its id).
""".strip("\n")

# The avatar's two looks at its card, listed after its chat type's reactions
CARD_BEHAVIOR_LINES = """
  - glance_at_card: a quick look at your card, when you mention the plan or an item.
  - check_card: read your card carefully first, when you bring up one of your constraints.
""".strip("\n")

# The last field of every reply: its words
MESSAGE_FIELD = "- message: what you say, in one or two short sentences."

# track_then_reply's first call
TRACK_TASK = f"""
Don't reply to the user. Work out how their latest message changes the plan. Fill in:
- basis: one short reason for the changes.
- user_changes: what the user's latest message does to the plan, in order (empty if nothing). Only
  what they said, not what you would like.
{CHANGES_FIELD}
{USER_ONLY_FIELD}
""".strip()

# track_then_reply's reply, up to how the avatar acts (`reply_task` adds that and the message)
REPLY_TASK_OPENING = f"""
Reply to the user's latest message. The plan below already includes what that message changed.
Fill in:
- basis: one short reason for your reply.
- avatar_changes: what your reply does to the plan, in order (empty if nothing).
{CHANGES_FIELD}
{AVATAR_ONLY_FIELD}
""".strip()

# single_call's only call, up to how the avatar acts (`combined_task`)
COMBINED_TASK_OPENING = f"""
Reply to the user's latest message, and work out how the exchange changes the plan. The plan below
doesn't include their latest message yet. Fill in:
- basis: one short reason for your reply and the changes.
- user_changes: what the user's latest message does to the plan, in order (empty if nothing). Only
  what they said, not what you would like.
- avatar_changes: what your reply does to the plan, in order (empty if nothing).
{CHANGES_FIELD}
{USER_ONLY_FIELD}
{AVATAR_ONLY_FIELD}
""".strip()

# reply_then_track's reply, up to how the avatar acts (`quick_reply_task`)
QUICK_REPLY_TASK_OPENING = """
Reply to the user's latest message. The plan below doesn't include that message yet, so take it into
account yourself. Fill in:
- basis: one short reason for your reply.
""".strip()

# reply_then_track's second call, once the reply has been said
TRACK_EXCHANGE_TASK = f"""
Don't reply to the user. Work out how the last exchange changed the plan: the user's latest message,
then your reply to it (the last message). Fill in:
- basis: one short reason for the changes.
- user_changes: what the user's latest message did to the plan, in order (empty if nothing).
- avatar_changes: what your reply did to the plan, in order (empty if nothing).
{CHANGES_FIELD}
{USER_ONLY_FIELD}
{AVATAR_ONLY_FIELD}
""".strip()

# The question asked instead of a reply when the reply check thinks words were misheard
# (`misheard` is the words it flagged, `check_question` the question it would have asked, and
# `examples` the chat type's own questions of this kind)
CLARIFY_TASK = """
Don't reply to the user's latest message yet. A quick check thinks the speech recognizer misheard
part of it, the words "{misheard}", and would have asked: "{check_question}". Ask them yourself
instead, so that their answer settles what they meant, not just the word. Fill in:
- understood: what you take their latest message to tell you, in a few words, with those words
  read as you think they meant them.
- message: one short, friendly question that says that back to them, so a yes or a no answers it
  ({examples}). Never ask about the word alone, and never blame them or the
  recognizer.
""".strip()

# Which of a cut-off reply's changes the user heard (`heard` and `unsaid`: the two parts of the
# reply; `changes`: the avatar's changes it made, as a numbered list)
HEARD_TASK = """
Don't reply to the user. They started talking over your last reply, so your voice was cut off
partway through it.
They heard only this much: "{heard}"
They never heard the rest: "{unsaid}"

Your whole reply made these changes to the plan:
{changes}

Work out which of them the user heard. A change counts only if the words they heard already say
it: an idea once its choice was named, a turn-down once it was clear what you turned down, and
one of your constraints once you had said it. Fill in:
- basis: one short reason.
- heard: the numbers of the changes the user heard, in order (empty if they heard none of them).
""".strip()


# --------------------------------------------------------------------------------
# A Chat Type's Tasks
# --------------------------------------------------------------------------------
# Every behavior a chat type's replies can pick: its reactions, then the avatar's looks at its card
def behavior_names(style: PlanningStyle) -> tuple[str, ...]:
    return (*style.reactions, *get_args(CardBehavior))

# How the avatar acts while it speaks: the chat type's reactions, then its two looks at its card
def behavior_field(style: PlanningStyle) -> str:
    return (
        "- behavior: how you act while you say it. Choose one only when it fits:\n"
        f"{reaction_lines(style.reactions, style.reaction_when)}\n"
        f"{CARD_BEHAVIOR_LINES}\n"
        "- about: the id of the item your behavior is about, or null."
    )

# Each reply's task: its opening, then how the avatar acts (the chat type's menu) and what it says
def reply_task      (style: PlanningStyle) -> str: return f"{REPLY_TASK_OPENING}\n{behavior_field(style)}\n{MESSAGE_FIELD}"
def combined_task   (style: PlanningStyle) -> str: return f"{COMBINED_TASK_OPENING}\n{behavior_field(style)}\n{MESSAGE_FIELD}"
def quick_reply_task(style: PlanningStyle) -> str: return f"{QUICK_REPLY_TASK_OPENING}\n{behavior_field(style)}\n{MESSAGE_FIELD}"

# The clarifying question's task, with the chat type's own examples of such a question
def clarify_task(style: PlanningStyle, misheard: str, check_question: str) -> str:
    return CLARIFY_TASK.format(misheard=misheard, check_question=check_question, examples=style.clarify_examples)


# ================================================================================
# Build Messages
# ================================================================================
# One call's messages: the chat type's instructions, this call's task (and directive), and the plan, then the conversation
def build_messages(
    task      : str,                   # This call's task (one of the templates above)
    style     : PlanningStyle,         # The chat type's instructions and its directives' words
    scenario  : Scenario,              # The scenario being planned
    state     : PlanningState,         # The plan as this call should see it
    history   : list[dict[str, str]],  # The conversation, oldest first
    directive : Directive | None,      # What code asks of a reply this turn (None for nothing)
) -> list[dict[str, str]]:
    items  = ", ".join(item.label.lower() for item in scenario.items)
    system = f"{style.system.format(brief=scenario.avatar.brief, items=items)}\n\nYOUR TASK:\n{task}"
    if directive is not None: system += f"\n\nRIGHT NOW: {_directive_text(directive, style, scenario, state)}"
    return [{"role": "system", "content": f"{system}\n\n{plan_block(scenario, state)}"}, *history]

# What code asks of the reply this turn: a nudge for a quiet user, while items are still open
def directive_for(state: PlanningState, *, nudge: bool) -> Directive | None:
    return "nudge" if (nudge and state.open_items) else None

# A directive in the chat type's words (the nudge names the first open item)
def _directive_text(
    directive : Directive,      # What code asks of the reply
    style     : PlanningStyle,  # The chat type's words for each directive
    scenario  : Scenario,       # The scenario, for the item's label
    state     : PlanningState,  # The plan, for its first open item
) -> str:
    label = next(item.label.lower() for item in scenario.items if item.id == state.open_items[0])
    return style.directives[directive].format(label=label)

# The read-back in the chat's language ("So that's soup and pie. Anything you'd change?")
def recap_line(
    style    : PlanningStyle,  # The chat type's recap question
    scenario : Scenario,       # The scenario, for the items' order
    state    : PlanningState,  # The plan, with every item agreed
    content  : str,            # The chat's content language
) -> str:
    choices   = [state.items[item.id].agreed for item in scenario.items]
    two, more = PLANNING_RECAP_JOINS[content]
    spoken    = f"{', '.join(choices[:-1])}{more}{choices[-1]}" if (len(choices) > 2) else two.join(choices)
    return style.recap[content].format(choices=spoken)

# The misheard check's notes as it runs: what is planned, its items, and the ideas on the table
def misheard_notes(style: PlanningStyle, scenario: Scenario, state: PlanningState) -> str:
    items = ", ".join(item.label.lower() for item in scenario.items)
    return style.misheard_notes.format(event=scenario.event, items=items, ideas=_ideas_text(scenario, state))

# Every idea on the table by item ("music: lo-fi beats (agreed), jazz"), or "none yet"
def _ideas_text(scenario: Scenario, state: PlanningState) -> str:
    parts = []
    for item in scenario.items:
        current = state.items[item.id]
        ideas   = ([f"{current.agreed} (agreed)"] if (current.agreed is not None) else []) + [idea.choice for idea in current.suggestions]
        if ideas: parts.append(f"{item.label.lower()}: {', '.join(ideas)}")
    return "; ".join(parts) or "none yet"

# One scenario's intro lines in its language: its description, first line, and how its chat type's task works
def intro_script(style: PlanningStyle, scenario: Scenario, content: str) -> IntroScript:
    return IntroScript(about=scenario.intro, rules=style.intro_rules[content], start=scenario.start_line, starts_task=style.intro_starts_task)


# --------------------------------------------------------------------------------
# The Plan Block
# --------------------------------------------------------------------------------
# The avatar's constraints, every item's state, and what the user has said about what they need
def plan_block(scenario: Scenario, state: PlanningState) -> str:
    # The avatar's own constraints, and which it has brought up
    lines = ["YOUR CONSTRAINTS (only you know these):"]
    for constraint in scenario.avatar.constraints:
        mentioned = "you have mentioned it" if (constraint.id in state.revealed) else "you haven't mentioned it yet"
        lines.append(f"- {constraint.text} [id: {constraint.id}] ({mentioned})")

    # Every item, and where the plan stands
    lines += ["", "THE PLAN SO FAR:"]
    lines += [f"- {item.label} [id: {item.id}]: {_item_text(state.items[item.id])}" for item in scenario.items]
    if state.stage == "final_check": lines.append("The whole plan has been read back to the user, and you're waiting to hear whether they'd change anything.")

    # What the user has said they need or must avoid
    lines += ["", "WHAT THE USER HAS TOLD YOU:"]
    if state.user_wants : lines.append(f"- They need or want: {'; '.join(state.user_wants)}")
    if state.user_avoids: lines.append(f"- They must avoid: {'; '.join(state.user_avoids)}")
    if not (state.user_wants or state.user_avoids): lines.append("- Nothing yet.")
    return "\n".join(lines)

# One item's state in words: agreed, or open with the ideas and the turned-down choices
def _item_text(item: ItemState) -> str:
    if item.agreed is not None: return f"agreed: {item.agreed}."

    # An open item
    parts = ["open."]
    if item.suggestions: parts.append(f"Ideas: {', '.join(f'{s.choice} ({_who(s.by)})' for s in item.suggestions)}.")
    else:                parts.append("No ideas yet.")
    if item.refused:     parts.append(f"Turned down: {', '.join(f'{r.choice} (by {_who(r.by)}: {r.reason})' for r in item.refused)}.")
    return " ".join(parts)

# A side in a parenthetical ("user", "you")
def _who(side: Side) -> str:
    return "user" if (side == "user") else "you"
