# Accounts and Roles

What each kind of login can see and do in the web app, and where it lands after logging
in. Three separate settings decide this: `User.is_staff` (admins), `Account.role`
(patient, caregiver, or researcher), and `Profile.study_account` (a patient login that
participants share).


## Roles

| | Lands on | Monitor Header| Chat Access | Study pages | Accounts page | Also has |
|---|---|---|---|---|---|---|
| **Staff** (`is_staff`) | `/admin`      | Full 5-tab bar | Everyone's | Yes, every study session | Every participant, caregiver and researcher links, creating accounts, setting passwords | Activity Instructions, Map Task Maps |
| **Researcher**         | `/admin`      | 3-tab bar | Linked participants | Yes, sessions on their linked study accounts (protocols are shared by all researchers) | "Participants": their linked participants' settings | |
| **Caregiver**          | `/goal`       | Older caregiver header and bottom bar | Linked participants | No | Their participants' settings, from a card on Monitor | The caregiver pages |
| **Patient**            | `/goal`       | | Their own | No | No | The chat page (`/chat`) |
| **Study account**      | `/study` only | | None, not even its own | | | |


- **Linked** means an `Access` row between the account and a participant's profile. A
  caregiver or researcher can hold any number of them
  ([models README](../../backend/chat_app/models/README.md#how-the-models-relate)).
- **Staff are caregivers underneath.** Both admins have `role = "caregiver"`, but
  `is_staff` alone opens every participant without links. That's why their profile menu
  also has "Caregiver Pages" (`/goal`), which show only the first participant linked to
  them.
- **Primary vs. secondary admin.** Identical in the app. Only the primary is
  `is_superuser`, which matters only on the Django admin dashboard
  (`/cognibot-manage-dashboard/`); the secondary can log in there but sees nothing unless
  given permissions by hand.
- **The tab bar** shows only on the pages it links to. Detail pages (one chat, one study
  session, a protocol's editor, Create account) have no header.
- **Study accounts** never read their own chats, since participants share the login one
  after another. Studies, protocols, and sessions are covered in the
  [study README](../../backend/chat_app/services/study/README.md).
- **Unused roles.** `family`, `physician`, and `other` are still in
  `Account.ROLE_CHOICES`, but nothing creates them.
- **Where it's decided:** landing pages and route guards in
  [`Protected.tsx`](../../frontend/src/routes/Protected.tsx) and
  [`App.jsx`](../../frontend/src/App.jsx), each role's tabs in
  [`Header.tsx`](../../frontend/src/components/Header.tsx) (`ADMIN_NAV`), and what the
  backend returns in [`api/mixins.py`](../../backend/chat_app/api/mixins.py).

<br>


<!-- -------------------------------------------------------------------------------- -->
<!-- Seeded Logins                                                                    -->
<!-- -------------------------------------------------------------------------------- -->
## Seeded logins

Startup (`seed_demo`) makes sure these exist:

| Login | What it is |
|---|---|
| `ADMIN_USERNAME_0` (`.env`) | Primary admin: staff and superuser |
| `ADMIN_USERNAME_1` (`.env`) | Secondary admin: staff             |
| `study_caregiver_1` | Researcher (the name is left over from when it was a caregiver), linked to the six study logins below |
| • `p1_english`  <br> • `p2_german`   <br> • `p3_greek`     | "Patient" accounts. These are setup for the avatar study to allow us to test each of the speech tasks independently. for trying single chats |
| • `us-study-001`<br> • `de-study-001`<br> • `gr-study-001` | Study accounts, one per language  |
| `DEMO_USERNAME_0`, `BUDDY_USERNAME` (`.env`) | Patients: the workshop participant (owns the seeded transcripts) and the Buddy robot |
| `demo_caregiver` / `demo_patient`<br> `sample_care` / `sample_user` | Caregiver and patient pairs that own the demo fixture data |


- *Passwords, what startup refreshes, and what it never touches are in the [seeding README](../../backend/chat_app/management/README.md#environment-variables).*



<!-- -------------------------------------------------------------------------------- -->
<!-- Adding Accounts and Links                                                        -->
<!-- -------------------------------------------------------------------------------- -->
## Adding accounts and links

- There is no public signup. Staff create logins on the **Accounts** tab with **Create
  account**: a patient, caregiver, or researcher. A new staff login can't be made in the
  app, only through the `.env` admins or by hand on the Django admin dashboard.
- Staff link a caregiver or researcher to participants on the same page, from that
  account's card.
- Staff and researchers turn a participant into a study account on its participant card.
  Only staff set passwords, and never one that `.env` controls.


<br><hr>

