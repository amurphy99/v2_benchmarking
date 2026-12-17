# Frontend // Hooks <br> `frontend/src/hooks/..`
All hooks used in the project.

TODO: 
* Restructure `live-chat` similar to `chat-listener`
* Can also probably share some utilities...

<br>

# Project Architecture
```diff

 hooks/
 ├── queries/       # For querying the backend API 
 │   └── ...
 │
 ├── style/                  # Dynamic style helpers
 │   ├── useElementHeight.ts # Share height with another element on the page
 │   ├── useElementSize.ts   # Follow an element's width and height as it changes
 │   └── ...
 │
 ├── live-chat/                  # The main chat page for users
 │   ├── useLocalChatSessions.tx # Frontend compatible models for chat objects
 │   ├── useChatSocket.ts        # Hook for connecting to backend ChatConsumer
 │   ├── useAudioPlayer.ts       # Plays streamed TTS; loudness for the avatar's mouth; reply timing for plans; pauses a reply, and reports one cut off
 │   ├── replyMoments.ts         # When each reply's audio is heard (start, sentences, end), and how much of a cut-off reply was heard
 │   ├── avatarPlanFrames.ts     # Avatar plan frame types (`pages/common/avatar/README.md`)
 │   ├── avatarPlanChecks.ts     # Checks avatar plan and setup frames on arrival
 │   ├── taskCardFrame.ts        # The participant's task card frame (`task_card`: a planning card or a Map Task map), checked on arrival
 │   ├── taskRevealFrame.ts      # What a task chat reveals as it ends (`task_reveal`: the avatar's map, its planning card, or the threads), checked on arrival
 │   ├── debugFrames.ts          # Command acks and the debug-mode frames (`reply_timing`, `control_state`, `voice_activity`, `pong`), checked on arrival
 │   └── ...
 │
 ├── chat-listener/          # The admin chat monitor page 
 │   ├── chat-controls/      # Sending commands to the frontend
 │   ├── ws/                 # General WebSocket management
 │   ├── data_utils/         # Data types & samples
+│   └── useChatListener.ts  # Hook for connecting to backend ChatListenerConsumer
 │
 ├── useNow.ts               # The current time, refreshed on an interval (for clocks and "seconds ago" labels)
 └── ...

```

<br><hr>
