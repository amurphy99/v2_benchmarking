# Speech System // Frontend
Vite/React based frontend for the speech system. To run it:
1. `cd` into the `frontend` directory
2. `npm install` (only need to do once if you haven't already)
3. `npm run dev`


## Page Reworks (high level, still components missing on some):
```diff
Pages

- Chat
+ ChatDetails
+ Dashboard ("Speech Analysis" Page)
+ Login (no signup: staff create accounts on the admin Accounts page)
- ProgressSummary (robot, prog bar, info, games)
+ Schedule

```


## ToDo:
<details closed> <summary> <b>To Do</b> </summary>

* Do stuff when there are no chats 

* Theme 
    - universal color sources (change depending on patient/caregiver)
    - font size - throughout the project font size should be relative and then there should be like a global font size we can adjust

Differentiation between patient and caregiver profiles
* Add a bootstrap "theme" to switch things from blue or purple
* Header when signed in as a patient

Database related stuff
* "sentiment" field of the ChatSession model isn't correct
* Add "auto_renew" to Goal in the database
    - means we have to do this in a few spots: `models.py, serializers.py, models.ts`
* Can we set a value for if the user is a patient inside AuthContext or whatever and then import it...?


Misc.
* Add a refresh chats utility
    - call it when leaving the Chat page to make sure the new chat is on the Dashboard
    - add a button to the dashboard to also call the refresh thing

* Chat Page
    - Fix the stuff going on top of the buttons
    - Buttons could be a lot cleaner
    - Too many react updates going -> sometimes messages appear out of order

* Move files around / remove old
    - functions
    - components

</details>



## Admin chat history

The admin header's **Chat History** tab opens `/admin`. Its filter bar narrows both the live
and completed lists and has one refresh button for both. Live chats are one row each (a
single line when there are none), and the page asks for them again every 10 seconds, so a
chat that starts or ends shows up without the button. Completed chats are cards that
prominently identify chat type, with condition and variant underneath.

Completed Map Task, Cooperative Planning, and Negotiation sessions prioritize task materials beside a
compact transcript. `CompletedTaskHistory` reads the private
`/api/chatsession/<id>/task-history/` endpoint. Saved snapshots preserve the actual maps,
scenario, constraints, path, and decisions. Older sessions show current variant materials
with an explicit notice that historical state was not recorded. Biomarker panels appear
only when the session has recorded scores; task chats keep them in a collapsible section.
