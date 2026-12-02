"""
Access tests for the researcher role and for study accounts.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_study_accounts`

A researcher monitors the participants linked to them, as a caregiver does, and
may also mark a participant's login as a study account. Participants share a
study account, one after another, so its own login reaches none of its chats:
not the lists, one chat, its recording, its latest chat, or the data download.
Whoever monitors it still reaches all of them, and a regular account still
reads its own.

"""
from django.contrib.auth import get_user_model
from django.test         import TestCase
from django.urls         import reverse

from rest_framework.test import APIClient

# From this project
from chat_app.api.mixins import can_access_chat_session
from chat_app.models     import Access, Account, ChatMessage, ChatSession, Profile, UserSettings

# Chat lists as the Monitor page asks for them: finished chats, without the demo ones
FINISHED_CHATS = {"active": 0, "demo": 0}


# One participant login with its profile, settings, and one finished chat that holds a turn
def make_participant(username: str, *, study_account: bool = False) -> tuple[Profile, ChatSession]:
    account = Account.objects.create(user=get_user_model().objects.create_user(username=username), role="patient")
    profile = Profile.objects.create(account=account, study_account=study_account)
    session = ChatSession.objects.create(profile=profile, source="webapp", is_active=False)
    UserSettings.objects.create(profile=profile)
    ChatMessage .objects.create(session=session, role="user", content="Hello there")
    return profile, session

# One login that monitors participants (a caregiver or a researcher), linked to the profiles given
def make_monitor(username: str, role: str, *profiles: Profile) -> object:
    user    = get_user_model().objects.create_user(username=username)
    account = Account.objects.create(user=user, role=role)
    for profile in profiles: Access.objects.create(account=account, profile=profile)
    return user


# ================================================================================
# Researcher Role
# ================================================================================
# A researcher reaches the participants linked to them, and only staff create one
class ResearcherRoleTests(TestCase):
    # A linked participant and an unlinked one, each with a finished chat, and a researcher and staff
    def setUp(self) -> None:
        self.linked,   self.linked_chat   = make_participant("role_linked")
        self.unlinked, self.unlinked_chat = make_participant("role_unlinked")
        self.researcher = make_monitor("role_researcher", "researcher", self.linked)
        self.staff      = get_user_model().objects.create_user(username="role_staff", is_staff=True)
        self.api        = APIClient()

    # Staff create a researcher login, which owns no profile
    def test_staff_create_a_researcher_without_a_profile(self) -> None:
        self.api.force_authenticate(user=self.staff)
        body     = {"username": "new_researcher", "password": "new-password", "first_name": "New", "last_name": "Person", "role": "researcher"}
        response = self.api.post(reverse("admin_create_account"), body, format="json")
        self.assertEqual(response.status_code, 201)
        self.assertEqual(response.data["role"], "researcher")
        self.assertFalse(response.data["study_account"])
        self.assertFalse(Profile.objects.filter(account__user__username="new_researcher").exists())

    # A researcher creates no accounts
    def test_researcher_cannot_create_accounts(self) -> None:
        self.api.force_authenticate(user=self.researcher)
        body = {"username": "sneaky", "password": "new-password", "first_name": "New", "last_name": "Person", "role": "patient"}
        self.assertEqual(self.api.post(reverse("admin_create_account"), body, format="json").status_code, 403)
        self.assertFalse(get_user_model().objects.filter(username="sneaky").exists())

    # The Monitor chat list and the participant settings hold only the linked participant
    def test_researcher_reaches_only_linked_participants(self) -> None:
        self.api.force_authenticate(user=self.researcher)
        chats    = self.api.get(reverse("chatsession-list", kwargs=FINISHED_CHATS)).data
        profiles = self.api.get(reverse("admin_profile-list")).data
        self.assertEqual([chat["id"] for chat in chats],                           [self.linked_chat.id])
        self.assertEqual([profile["user"]["username"] for profile in profiles], ["role_linked"])

    # Task history opens to the researcher for a linked chat, and never to the participant
    def test_researcher_reads_task_history_of_linked_chats_only(self) -> None:
        self.api.force_authenticate(user=self.researcher)
        self.assertEqual(self.api.get(reverse("session_task_history", kwargs={"sessionid": self.linked_chat.id  })).status_code, 200)
        self.assertEqual(self.api.get(reverse("session_task_history", kwargs={"sessionid": self.unlinked_chat.id})).status_code, 404)

        self.api.force_authenticate(user=self.linked.account.user)
        self.assertEqual(self.api.get(reverse("session_task_history", kwargs={"sessionid": self.linked_chat.id})).status_code, 403)

    # Staff's accounts page lists researchers beside caregivers, each with its role
    def test_staff_list_researchers_with_caregivers(self) -> None:
        make_monitor("role_caregiver", "caregiver", self.unlinked)
        self.api.force_authenticate(user=self.staff)
        listed = {row["user"]["username"]: row["role"] for row in self.api.get(reverse("admin_caregiver-list")).data}
        self.assertEqual(listed, {"role_researcher": "researcher", "role_caregiver": "caregiver"})


# ================================================================================
# Study Account Switch
# ================================================================================
# Staff and researchers decide which participant logins are study accounts
class StudyAccountSwitchTests(TestCase):
    # One participant, linked to a researcher and to a caregiver
    def setUp(self) -> None:
        self.profile, _  = make_participant("switch_participant")
        self.researcher  = make_monitor("switch_researcher", "researcher", self.profile)
        self.caregiver   = make_monitor("switch_caregiver",  "caregiver",  self.profile)
        self.staff       = get_user_model().objects.create_user(username="switch_staff", is_staff=True)
        self.api         = APIClient()
        self.detail_url  = reverse("admin_profile-detail", kwargs={"pk": self.profile.id})

    # Whether the participant's login is a study account, as saved
    def saved_switch(self) -> bool:
        return Profile.objects.get(id=self.profile.id).study_account

    # A researcher switches it on, and staff switch it off again
    def test_researcher_and_staff_change_the_switch(self) -> None:
        self.api.force_authenticate(user=self.researcher)
        response = self.api.patch(self.detail_url, {"study_account": True}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.data["study_account"])
        self.assertTrue(self.saved_switch())

        self.api.force_authenticate(user=self.staff)
        self.assertEqual(self.api.patch(self.detail_url, {"study_account": False}, format="json").status_code, 200)
        self.assertFalse(self.saved_switch())

    # A caregiver can't change it, and nothing else in that request is saved
    def test_caregiver_cannot_change_the_switch(self) -> None:
        self.api.force_authenticate(user=self.caregiver)
        response = self.api.patch(self.detail_url, {"study_account": True, "language": "de-DE"}, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(self.saved_switch())
        self.assertEqual(Profile.objects.get(id=self.profile.id).language, "en-US")

    # A caregiver's save that repeats the saved value still changes the other settings
    def test_caregiver_save_may_repeat_the_saved_switch(self) -> None:
        self.api.force_authenticate(user=self.caregiver)
        response = self.api.patch(self.detail_url, {"study_account": False, "language": "de-DE"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Profile.objects.get(id=self.profile.id).language, "de-DE")

    # The logged-in account says whether it is a study account (a login without a profile never is)
    def test_account_reports_whether_it_is_a_study_account(self) -> None:
        Profile.objects.filter(id=self.profile.id).update(study_account=True)

        self.api.force_authenticate(user=self.profile.account.user)
        self.assertTrue(self.api.get(reverse("account")).data["study_account"])

        self.api.force_authenticate(user=self.researcher)
        self.assertFalse(self.api.get(reverse("account")).data["study_account"])


# ================================================================================
# Study Account Lock-Down
# ================================================================================
# A study account's own login reaches none of its chats; whoever monitors it reaches them all
class StudyAccountLockDownTests(TestCase):
    # A study account and a regular account, each with a finished chat, and a researcher linked to both
    def setUp(self) -> None:
        self.study,   self.study_chat   = make_participant("lock_study", study_account=True)
        self.regular, self.regular_chat = make_participant("lock_regular")
        self.researcher = make_monitor("lock_researcher", "researcher", self.study, self.regular)
        self.staff      = get_user_model().objects.create_user(username="lock_staff", is_staff=True)
        self.api        = APIClient()

    # IDs of the finished chats the logged-in user is listed
    def listed_chats(self) -> list[int]:
        return [chat["id"] for chat in self.api.get(reverse("chatsession-list", kwargs=FINISHED_CHATS)).data]

    # The study account is given no list, no single chat, no recording, and no latest chat
    def test_study_account_reaches_none_of_its_chats(self) -> None:
        owner   = self.study.account.user
        chat_id = self.study_chat.id
        self.api.force_authenticate(user=owner)

        self.assertEqual(self.listed_chats(), [])
        self.assertEqual(self.api.get(reverse("chatsession",            kwargs={"sessionid": chat_id})).status_code,          404)
        self.assertEqual(self.api.get(reverse("chatsession-detail",     kwargs={**FINISHED_CHATS, "pk": chat_id})).status_code, 404)
        self.assertEqual(self.api.get(reverse("session_audio_playback", kwargs={"sessionid": chat_id})).status_code,          404)
        self.assertNotIn("id", self.api.get(reverse("latest_chatsession")).data)

        # The recording stream and the listener socket ask this
        self.assertFalse(can_access_chat_session(owner, chat_id))

    # Its data download, which holds every chat on the profile, is refused
    def test_study_account_download_is_refused(self) -> None:
        self.api.force_authenticate(user=self.study.account.user)
        self.assertEqual(self.api.get(reverse("download")).status_code, 403)

    # The linked researcher and staff still list and open the study account's chat
    def test_monitors_still_reach_a_study_accounts_chats(self) -> None:
        for user in (self.researcher, self.staff):
            self.api.force_authenticate(user=user)
            self.assertIn(self.study_chat.id, self.listed_chats())
            self.assertEqual(self.api.get(reverse("chatsession", kwargs={"sessionid": self.study_chat.id})).status_code, 200)
            self.assertTrue(can_access_chat_session(user, self.study_chat.id))

    # A regular account still lists, opens, and gets the latest of its own chats
    def test_regular_account_still_reads_its_own_chats(self) -> None:
        self.api.force_authenticate(user=self.regular.account.user)
        self.assertEqual(self.listed_chats(), [self.regular_chat.id])
        self.assertEqual(self.api.get(reverse("chatsession", kwargs={"sessionid": self.regular_chat.id})).status_code, 200)
        self.assertEqual(self.api.get(reverse("latest_chatsession")).data["id"], self.regular_chat.id)
