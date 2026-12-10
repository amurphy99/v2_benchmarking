# Accounts and Roles

Documentation covering what each "account type" can see and do in the web app.\
**Last updated:** 2026-12-10

Currently, three separate settings influence this: `User.is_staff` (admins), `Account.role` ("patient", "caregiver", or "researcher"), and `Profile.study_account` (a "patient" login that is designed to be shared by single-session participants).


> **Adding Accounts and Manager-Participant [Links](#links):**\
> **There is no public signup.** Staff accounts create new account logins on the **Accounts** tab. In the same page, staff can also link a manager account (a "caregiver" or "researcher") to participants, from that account's card.

<img src="../images/accounts/accounts-staff.webp" width="800" alt="The staff Accounts page: Create account, the filters by kind of account and language, and the caregivers' cards with their linked participants">




## Roles

| | Home Page | Monitor Header| Chat Access | Study pages | Accounts page |
|---|---|---|---|---|---|
| **Staff** (`is_staff`) | `/admin`          | Full 5-tab bar | Everyone's | Yes, every study session | Every participant, caregiver and researcher links, creating accounts, setting passwords |
| **Researcher**         | `/admin`          | 3-tab bar | Linked participants | Yes, sessions on their linked study accounts (protocols are shared by all researchers) | "Participants": their linked participants' settings |
| **Caregiver**          | `/admin`          | 2-tab bar, plus the caregiver bottom bar | Linked participants | No | "Participants": their linked participants' settings |
| **Patient**            | `/goal`           | No monitor access.<br> Can access the chat page (`/chat`) | Their own | No | No |
| **Study account**      | `/study`<br> only | No monitor access.<br> Exclusive access to study page (`/study`) | None, not even its own | | |

| | Monitor header |
|---|---|
| **Staff**      | <img src="../images/accounts/header-staff.webp" width="700" alt="The staff Monitor header: Chat History, Studies, Activity Instructions, Accounts, and Settings"> |
| **Researcher** | <img src="../images/accounts/header-researcher.webp" width="331" alt="The researcher Monitor header: Chat History, Studies, and Participants"> |
| **Caregiver**  | <img src="../images/accounts/header-caregiver.webp" width="476" alt="The caregiver Monitor header: Chat History, Participants, and Settings"> |



<br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Seeded Logins (premade accounts)                                                 -->
<!-- -------------------------------------------------------------------------------- -->
## Seeded Logins (premade accounts)

On startup of the system, `seed_demo` makes sure each of these accounts exists:

| Login               | Description                                      |
|---------------------|--------------------------------------------------|
| `ADMIN_USERNAME_0`  | Primary admin: `is_staff=True` **and** superuser |
| `ADMIN_USERNAME_1`  | Secondary admin: `is_staff=True`                 |
| `study_caregiver_1` | Researcher, linked to the six study logins below |
| • `p1_english`  <br> • `p2_german`   <br> • `p3_greek`     | "Patient" accounts. These are setup for the avatar study to allow us to test and debug each of the speech tasks independently. |
| • `us-study-001`<br> • `de-study-001`<br> • `gr-study-001` | Study accounts, one per language.<br> These are designed to be reused/shared by participants who will only be doing one session. |
| `DEMO_USERNAME_0`, `BUDDY_USERNAME` | Patients: the workshop participant (owns the seeded transcripts) and the Buddy robot |
| `demo_caregiver` / `demo_patient`<br> `sample_care` / `sample_user` | Caregiver and patient pairs that own the demo fixture data |

- *The `study_caregiver_1` account name is left over from when it was a "caregiver" -- this will change in a future update.*
- *Passwords, what startup refreshes, and what it never touches are in the [seeding README](../../backend/chat_app/management/README.md#environment-variables).*
- *Primary vs. secondary admin accounts are identical in the app. The only difference is that the primary admin is `is_superuser`, so they can see the Django admin dashboard (`/cognibot-manage-dashboard/`).*



<br><br>

<!-- -------------------------------------------------------------------------------- -->
<!-- Terminology                                                                      -->
<!-- -------------------------------------------------------------------------------- -->
## Terminology

| Term                            | Meaning                         |
|---------------------------------|---------------------------------|
| <a id="manager"></a>**Manager** | An account that monitors participants on the Monitor pages: a caregiver or a researcher, which sees only the participants it's [linked](#links) to. Staff are managers too, but see every participant. A manager owns no profile, so it has no chats of its own. |
| <a id="participant"></a>**Participant** | An account with a profile (`role = "patient"`): the person who chats. Its chats, settings, and recordings belong to that profile. A study account is a participant login shared by many people, one after another. |
| <a id="links"></a>**Links** | Connect the two tiers of accounts: a manager (a caregiver or researcher) is linked to each participant it monitors by one `Access` row, and can have any number of them. Staff need no links, since they see every participant ([models README](../../backend/chat_app/models/README.md#how-the-models-relate)). |



