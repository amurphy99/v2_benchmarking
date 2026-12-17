# Turn-Taking Lights: Literature Notes

What prior work says about using a light as a conversational cue, and what each result means for the Robot avatar's state lights.\
**Last updated:** 2026-12-10

These notes were gathered while planning the state lights (the Robot's lights showing whether it is listening, thinking, speaking, or idle). They are a reading list as much as a summary: every entry says how much of the source was actually read, so nothing here should be cited without opening the paper first.

| Mark | How much was read |
|:---:|---|
| 📖 | The full text |
| 📄 | The abstract only |
| 🔎 | A search result's summary, or another paper's description of it |



## The Short Version

| Finding | Source | What it means for our avatar |
|---|---|---|
| A light from the end of the user's speech to the robot's reply cut repeats during processing (5.4% to 1.3%). When it stayed off after a missed utterance, people repeated more (24% to 55%). 21 of 23 noticed it, and most read it as intended without being told | [Funakoshi et al. 2008](#funakoshi-2008) 📖 | Listening and Thinking must be truthful: no light unless the backend really has the words |
| The light started when speech was detected. With slow replies, 3 of 12 people had a speech collision with the light and 8 of 12 without. It made a 4 s wait more comfortable after a long request, and made no difference after a greeting or a "yes" | [Funakoshi et al. 2010](#funakoshi-2010) 📖 | "Acknowledge users immediately". The Thinking light matters for long waits, so it fades in slowly |
| Briefly brightening the eye LEDs as the robot's turn ended: 854 ms to the person's first word, against 944 ms with no cue. Turning the head back to them: 1,033 ms | [van Schendel & Cuijpers 2015](#van-schendel-2015) 📖 | A visible change of the lights at the end of Speaking helps. Gaze shifts at the hand-over can slow people down |
| Owners recognized 34% of their smart speaker's light behaviors (12 on an Echo, 17 on a Google Home) | [Kunchay et al. 2019](#kunchay-2019) 📖 | Few states, one meaning each |
| Spinners and progress badges on an agent drew eyes off its face and made it seem less human. Embodied "thinking" behavior did better | [Gonzales et al. 2025](#gonzales-2025) 📄, [Arora et al. 2026](#arora-2026) 📄 | Lights on the Robot's own body, beside its looks, never in their place |
| A red "not listening" LED paced the conversation for some people and distracted one | [Skantze & Irfan 2025](#skantze-2025) 📖 🔎 | No red, and nothing that blinks hard |
| A turn change is likelier the more turn-yielding cues appear together | [Gravano & Hirschberg 2011](#gravano-2011) 📄 | Each state gets a set of cues: its light, its look, its motions |
| Pepper: blue rotating is listening, green is processing, white is neither | [Aldebaran's support pages](#pepper) 🔎 | No color code is standard, so ours has to be consistent |
| No more than three flashes a second. Telling colors apart along the blue-yellow axis declines with age, and red-green confusion is the common inherited kind | [WCAG 2.3.1](#wcag) 🔎, vision reviews 🔎 | Pulses no faster than 2.5 a second, smooth, and states that differ by brightness and pattern too |



## What We Built From It

The avatar is always in one of four states, and each has its own set of cues (`backend/chat_app/websocket/harnesses/README.md` has the details).

While the lights are on, they rest on white, and the Robot's own lilac becomes the speaking light. With them off, the Robot is lilac in every state.

| State | Its light | Where the choice came from |
|---|---|---|
| Listening | Green, from the participant's first words, its glow swelling slowly | The 2008 and 2010 studies: the light has to come on with their speech, and its absence has to mean "not heard" |
| Thinking | Yellow, on within 0.4 s, its glow swelling every 2.5 s | The 2010 study: "acknowledge users immediately". A slow rise over 4 s was tried first and felt late in testing |
| Speaking | The Robot's lilac, its glow swelling every 2 s | Speech is its own cue. The Robot keeps the color it has without the lights |
| Idle | A paler lilac | The 2015 study: a visible change of the lights as the avatar's turn ends |

Three things the papers argue against, which we left out:

- **A hue for every action.** Seven or more colors would be a vocabulary nobody learns ([Kunchay et al. 2019](#kunchay-2019)).
- **A fast blink.** The 2008 and 2010 LEDs blinked at 1/30 s intervals. On a screen that is the kind of flashing [WCAG](#wcag) rules out.
- **A separate status widget.** A spinner or a badge reads as a machine loading ([Gonzales et al. 2025](#gonzales-2025)).

### Our own numbers, for comparison

From saved test chats in the local development database (97 timed replies in 8 chats from November 20, 2026). These are test chats, so treat them as rough.

Corrected on 2026-12-16: in some of these chats every word was dated up to 4 s too late, so the rows marked * now count only the 48 replies whose times are right. The first version had 1.0 s, 4.0 s (3.1 to 5.6 s), and 1.5 s there.

| Stage | Median | Middle half |
|---|---|---|
| Last word to the transcript's final * | 1.1 s | 1.0 to 1.25 s |
| Final to the reply check's verdict | 0.85 s | 0.6 to 1.9 s |
| Final to the reply being ready | 1.25 s | 0.8 to 2.3 s |
| First sentence's speech | 1.2 s | 0.95 to 1.4 s |
| Last word to the avatar's voice * | 4.0 s | 3.2 to 5.7 s |
| End of a reply's audio to the participant's first word * (44 turns, 5 chats) | 0.9 s | 0.0 to 1.9 s; 25% started before it ended |

Our 4 s wait is the "slow reply" case of the 2010 study (4.5 s), which is where its light helped most. The last row is the measure the 2015 study used (its robot's best cue got 854 ms), and the completed chat page now shows it for every reply ("They answered after" on the Response timing card), so chats with and without the lights can be compared.



## Lights as a Turn-Taking Cue

<a id="funakoshi-2008"></a>
### Funakoshi, Kobayashi, Nakano, Yamada, Kitamura & Tsujino (2008) 📖

**"Smoothing human-robot speech interactions by using a blinking-light as subtle expression."** ICMI '08, pp. 293-296. [doi:10.1145/1452392.1452452](https://doi.org/10.1145/1452392.1452452)

- **What they did.** 47 people played a word game (shiritori) for 10 minutes with a small humanoid robot run by a hidden operator. A red LED in its chest blinked from the moment the operator began entering the person's answer until the robot spoke. The robot's reply came after a random 0 to 15 s, and it ignored one answer in four, in which case the LED stayed off. Half the participants had the LED, and nobody was told what it meant.
- **Repeats while the robot was processing:** 1.3% with the light, 5.4% without (p = .079, which the authors call a tendency).
- **Repeats after the robot missed an answer:** 55.3% with the light, 24.3% without (p = .010). This is the repeat you want, and the dark LED prompted it.
- **Pace:** the robot got through 25.8 answers with the light and 21.1 without (p < .005).
- **Reading the light:** 21 of 23 noticed it. 14 took it as "recognizing my answer" and 4 as "preparing the next answer". Repeat rates didn't change between the first and second five minutes, so people worked it out quickly.
- **Why people repeated:** without the light, 7 of 24 said the robot was late. With it, nobody did.
- **For us:** the light's value came from being tied to what the system was really doing. A light that came on for noise, or stayed on after a missed utterance, would have removed the second result.

Another report of the same study is Kobayashi et al., "Smoothing human-robot speech interaction with blinking-light expressions", RO-MAN 2008 🔎.

<a id="funakoshi-2010"></a>
### Funakoshi, Nakano, Kobayashi, Komatsu & Yamada (2010) 📖

**"Non-humanlike spoken dialogue: a design perspective."** SIGDIAL 2010, pp. 176-184. [aclanthology.org/W10-4331](https://aclanthology.org/W10-4331/)

- **Their argument.** Copying human turn-taking is costly and fragile, so a system should slow down and acknowledge the user in a way that suits a machine. They call such a signal an *artificial subtle expression*.
- **Study 1 (48 people, hotel reservations, a real recognizer).** The LED started blinking when a speech signal was detected and stopped when the system began its reply. Two factors: a reply after about 1.4 s or about 4.5 s, with or without the light.
  - Speech collisions the system caused: 5 (slow, light), 11 (slow, no light), 45 (faster, light), 30 (faster, no light). Slowing down was what mattered most (p < .005).
  - Among the slow conditions, 3 of 12 people had a collision with the light and 8 of 12 without (p < .05).
  - The light gave a marginally more comfortable impression (p = .07), and the slow replies were not rated worse.
- **Study 2 (40 people, scripted exchanges, replies after 1 s or 4 s).** The light made a 4 s wait about neutral after a long request. It made no difference after a greeting or a "yes", where people expect a quick answer whatever the light does.
- **Their guideline:** "Never be obsessed with quick turn-taking but acknowledge users immediately", and "Think of users' expectations".
- **For us:** this is the closest study to our situation (a real system, replies several seconds late). It is why Listening starts with the participant's speech, and why the Thinking light comes on as soon as their utterance is finished.

The journal version is Funakoshi et al., "Reducing speech collisions by using an artificial subtle expression in a decelerated human-robot spoken dialogue", Transactions of the Japanese Society for Artificial Intelligence 26(2), 2011 📄 ([J-STAGE](https://www.jstage.jst.go.jp/article/tjsai/26/2/26_2_353/_article/-char/en)). Its abstract adds one line worth keeping: systems "do not need to quickly respond verbally as long as they quickly respond non-verbally".

### Kobayashi, Funakoshi, Yamada, Nakano, Komatsu & Saito (2011) 🔎

**"Blinking light patterns as artificial subtle expressions in human-robot speech interaction."** RO-MAN 2011, pp. 181-186. [ieeexplore.ieee.org/document/6005289](https://ieeexplore.ieee.org/document/6005289)

- **Not read.** From its abstract as a search described it: thirteen blink patterns were rated for how agreeable they felt, and the best and worst went into a hotel reservation study with 52 people, comparing a sine wave, a random wave, a square wave, and no light.
- **Why it matters:** it is the one study found on the *shape* of the pulse. Our pulses are smooth (a sine), which was chosen for safety and not from this paper. Worth reading before the pulse is tuned.

A 2012 follow-up by the same group (RO-MAN 2012, [doi:10.1109/ROMAN.2012.6343756](https://doi.org/10.1109/ROMAN.2012.6343756)) 🔎 compared a humanoid and a box-shaped robot, with and without the light. As a search described it, the robot's shape changed impressions and the light "did not create a strong impression of anything". If that holds, expect the lights to change what participants do more than how they rate the avatar.

<a id="van-schendel-2015"></a>
### van Schendel & Cuijpers (2015) 📖

**"Turn-yielding cues in robot-human conversation."** AISB 2015, New Frontiers in Human-Robot Interaction. [PDF](https://www.cs.kent.ac.uk/events/2015/AISB2015/proceedings/hri/13-Schendel-turnyieldingcues.pdf)

- **What they did.** 19 people took turns with a NAO robot reciting the alphabet, which gave 1,310 moments where the robot handed the turn over. At each one it gave one of four cues: nothing, turning its head back to the person, stopping its arm gestures, or briefly brightening its eye LEDs.
- **Time to the person's first word:** 944 ms with no cue, 854 ms with the eye flash (p = .006), 916 ms with the arms (no difference), and 1,033 ms with the head turn (slower, p = .003).
- **Ratings:** the eye flash scored highest on "made it obvious it was my turn". One participant: "It signals that he is done, and that he won't interrupt me." Several called it natural.
- **Their reading:** the movement cues may have distracted people, who "just waited until it was done". A cue copied from humans isn't automatically the best one for a robot.
- **A detail:** their cue came about 225 ms after the robot's voice ended, and they expected a bigger effect without that lag. Our lights change at the moment the audio ends, because the browser knows that moment itself.
- **For us:** the reason Idle's light differs from Speaking's, and the reason the eyes stay on the participant for a few seconds after the avatar's turn before they start to wander.

The same group published a follow-up on the timing of these cues 🔎. As a search described it, strong cues work considerably better only when they come before the silence.

<a id="skantze-2025"></a>
### Skantze & Irfan (2025) 📖 🔎

**"Applying general turn-taking models to conversational human-robot interaction."** HRI 2025. [arxiv.org/abs/2501.08946](https://arxiv.org/abs/2501.08946)

- **What they did.** 39 people talked with a Furhat robot for 7 minutes under each of two systems. The baseline waited for a fixed silence and used an LED under the robot: red while it was not listening, off otherwise. Participants were shown a video and told "only speak when there is no light". The new system used learned turn-taking models and no LED.
- **Results (from a summary of the paper, not read directly):** the new system answered sooner (a median 1.5 s against 2.7 s), interrupted less (6.9% of turns against 16.6%), and was preferred. Nine people still preferred the baseline, some because "the red light helped pace the conversation", and one called the light distracting.
- **For us:** an LED that means "don't speak" is a brake. Ours says what the avatar is doing and leaves the participant free to speak at any time, which our overlap feature already handles.



## How Well People Read Lights

<a id="kunchay-2019"></a>
### Kunchay, Wang & Abdullah (2019) 📖

**"Investigating users' perceptions of light behaviors in smart-speakers."** CSCW '19 Companion, pp. 262-266. [doi:10.1145/3311957.3359479](https://doi.org/10.1145/3311957.3359479)

- **What they did.** 243 owners of an Amazon Echo or a Google Home were shown animations of their own device's lights and asked what each meant.
- **Results:** 34% identified correctly on average. The Echo has 12 light behaviors and the Google Home 17, and the ten least recognized were all Google's. Only a quarter said they always or almost always pay attention to the light. Age and how long they had owned the device predicted accuracy (the poster doesn't say in which direction).
- **Among the ten best-recognized** were the two tied to the conversation, "thinking" and "processing", at about 53%.
- **Also:** 55% said light showing emotion would be very useful, positive emotions more than negative ones.
- **For us:** four states, each tied to something the participant can hear happening. Age mattered in their data, which is a reason to check the lights with older participants.

A later, larger survey by the same group (1,006 users in seven countries, 37% correct, with expert interviews) is "Assessing effectiveness and interpretability of light behaviors in smart speakers" 🔎.

### Not read, on designing light behaviors

- **Harrison, Horstman, Hsieh & Hudson (2012),** "Unlocking the expressivity of point lights", CHI 2012 ([project page](https://www.figlab.com/research/2012/unlocking-the-expressivity-of-point-lights)). A vocabulary of behaviors for a single light, and how people read each.
- **Baraka & Veloso (2018),** "Mobile service robot state revealing through expressive lights", International Journal of Social Robotics 10(1) ([link](https://link.springer.com/article/10.1007/s12369-017-0431-x)). Choosing a color, a waveform, and a speed for each robot state, with user studies.
- **Pörtner et al. (2018),** "The power of color: a study on the effective use of colored light in human-robot interaction", IROS 2018 ([arXiv](https://arxiv.org/abs/1802.07557)). Which colors 56 people chose for a robot that succeeded, failed, or waited for help.
- **Song & Yamada (2017),** "Expressing emotions through color, sound, and vibration with an appearance-constrained social robot", HRI 2017 ([doi](https://doi.org/10.1145/2909824.3020239)). For the emotion colors we have not built yet.
- **Yamauchi, Terada & Ito (2012),** "Artificial emotion expression for a robot by dynamic color change", RO-MAN 2012 ([record](https://cir.nii.ac.jp/crid/1390001277346142976)) 🔎. Hue carried the kind of emotion (red for anger, yellow for joy, green for trust, blue for sadness), and the blink's period and shape carried its strength.

<a id="pepper"></a>
### What shipping robots do 🔎

Aldebaran's support pages for Pepper and NAO ([Interacting with Pepper](https://aldebaran.com/support/kb/pepper/interactions/interacting-with-pepper)): navy blue, rotating eye LEDs mean it is listening; green means it has stopped listening and is processing; white or pale blue means it is not listening. The Furhat baseline above used red for "not listening". The robot this project used before showed blue by default and green while listening. Nothing is standard, so a participant brings no reliable expectation with them.



## Waiting Cues on LLM-Driven Agents

<a id="gonzales-2025"></a>
### Gonzales, Kalamkar, Jörg & Grubert (2025) 📄

**"Behavioral and symbolic fillers as delay mitigation for embodied conversational agents in virtual reality."** Accepted to IEEE TVCG. [arxiv.org/abs/2508.11781](https://arxiv.org/abs/2508.11781)

24 people met an agent that filled its reply delay in one of four ways: gestures and spoken fillers, idle motion only, a progress badge on its body, or a "thinking" bubble beside it. The gestures and fillers improved how quick, present, human, and natural it seemed. The badge and the bubble made people look away from its face more often and improved nothing. 12.5% preferred the badge and 4.2% the bubble.

<a id="arora-2026"></a>
### Arora, Lodha & Siddharth (2026) 📄

**"Wait for it: a component-level analysis of latency feedback mechanisms for LLM agents in VR."** Preprint. [arxiv.org/abs/2610.23336](https://arxiv.org/abs/2610.23336)

18 people compared spoken fillers, loading spinners, and embodied thinking gestures, each on its own. The gestures did better than the spinners on several measures, and the spinners made the agent seem less human by reminding people of a machine loading.

### Maslych et al. (2025) 📄

**"Mitigating response delays in free-form conversations with LLM-powered intelligent virtual agents."** CUI '25. [arxiv.org/abs/2507.22352](https://arxiv.org/abs/2507.22352)

Delays above 4 s hurt the experience, and natural fillers (gestures and words) help most at long delays. Our median delay sits right at that line.

**For us, from all three:** the lights are part of the Robot's body and come with its thinking look, not in place of it. This is also the argument for keeping the antennas as the place for the state, and not adding a badge or a bar.



## Turn-Taking Background

- **Skantze (2021),** "Turn-taking in conversational systems and human-robot interaction: a review", Computer Speech & Language 67 ([doi](https://doi.org/10.1016/j.csl.2020.101178)) 📄. The review to start from: end-of-turn detection, interruptions, generating turn-taking cues, and multi-party settings.
- **Duncan (1972),** "Some signals and rules for taking speaking turns in conversations", Journal of Personality and Social Psychology 23(2) 🔎. The classic account: turn-yielding signals, signals that hold off the other speaker, and back-channel signals.
- <a id="gravano-2011"></a>**Gravano & Hirschberg (2009, 2011),** "Turn-yielding cues in task-oriented dialogue", SIGDIAL 2009 ([link](https://aclanthology.org/W09-3936/)), extended in Computer Speech & Language 25 📄. In recorded conversations, the chance that the listener takes the turn rises with the number of turn-yielding cues the speaker shows together.
- **Traum & Hinkelman (1992),** "Conversation acts in task-oriented spoken dialogue" 🔎, and **Raux & Eskenazi (2009),** "A finite-state turn-taking model for spoken dialog systems", NAACL 2009 ([link](https://aclanthology.org/N09-1071/)) 📄. Two small vocabularies of turn-taking actions: take, keep, release, and assign the turn; and grab, keep, release, and wait. Our first idea (claim, hold, yield, backchannel, elicit) lines up with both.
- **Cassell & Thórisson (1999),** "The power of a nod and a glance: envelope vs. emotional feedback in animated conversational agents", Applied Artificial Intelligence 13 ([abstract](https://www.media.mit.edu/gnl/publications/cassell-thor-abs.html)) 📄. Feedback about the *process* of the conversation mattered more to users than emotional feedback. An argument for building the state cues before the emotion colors.
- **Edlund & Nordstrand (2002),** "Turn-taking gestures and hourglasses in a multi-modal dialogue system" 🔎. 24 people, an animated agent's turn-taking gestures against an hourglass symbol. Not read; a later study says it found the agent's "thinking" look helped show the system was busy. The oldest version of the gesture-or-spinner question.



## Safety and Color Vision

<a id="wcag"></a>
- **WCAG 2.3.1, "Three flashes or below threshold"** ([W3C](https://www.w3.org/WAI/WCAG22/Understanding/three-flashes-or-below-threshold.html)) 🔎. Nothing may flash more than three times in any one second, and saturated red flashes are the riskiest. The client refuses any pulse faster than 400 ms (2.5 a second), and every pulse is a smooth swell.
- **Color vision with age** 🔎. Reviews agree that the largest age-related losses in telling colors apart fall along the blue-yellow axis (the lens yellows). Red-green confusion is the common inherited kind, in about one man in twelve. So no pair of states should differ by hue alone: ours also differ by brightness (Idle is faded), by pattern (Thinking pulses), and by order (they always come in the same sequence).



## What to Read First

1. **Funakoshi et al. 2010.** Nine pages, and the closest to what we are building.
2. **van Schendel & Cuijpers 2015.** Short, with the measure we can copy directly.
3. **Skantze 2021.** For the wider picture, and for anything on turn-taking this page misses.
4. **Kobayashi et al. 2011.** Before tuning the pulse.
5. **Gonzales et al. 2025.** For the full results behind its abstract.



## Questions the Papers Leave Open for Our Study

- **Do we tell participants what the lights mean?** The 2008 and 2010 studies told no one, and most people worked it out. The 2025 Furhat study showed a video. The smart-speaker surveys suggest that without teaching, recognition stays low when there are many states. We have four.
- **Does it help older participants as much?** The robot studies above used mostly younger adults or did not report on age. In the smart-speaker survey, age predicted how well people recognized the lights.
- **Does a light change how much people say?** The studies measured collisions, repeats, and response times in short task dialogues. None measured the length of what people said, which is what a speech elicitation task cares about.
- **Which measure do we report?** Repeats (2008) are not recorded here. Collisions (2010) are close to what the overlap feature logs. The time to the participant's first word (2015) is now on the completed chat page.
