"""
Verify that startup fixture seeding is idempotent and preserves linked data.
--------------------------------------------------------------------------------
`backend.chat_app.tests.test_seed_data_safety`

These tests replace the analyzed-chat LLM call with a local async mock version.

"""
from django.contrib.auth    import get_user_model
from django.core.management import call_command
from django.test            import TestCase, override_settings
from datetime            import date
from unittest            import mock

import json

# From this project
from chat_app.management.commands.seed_demo             import Command, STUDY_PARTICIPANTS, STUDY_PROTOCOL_ACCOUNTS, STUDY_PROTOCOLS_FIXTURE_PATH, STUDY_RESEARCHER
from chat_app.management.seed_data.analyzed             import ANALYZED_SOURCE, seed_analyzed_chats
from chat_app.management.seed_data.sample               import seed_chats, seed_images, seed_reminders
from chat_app.management.seed_data.transcript           import seed_transcript_chat
from chat_app.management.seed_data.transcript_data.data import DEMO_IMAGES
from chat_app.models                                    import Access, Account, AlbumImage, ChatSession, Profile, SessionAudio, StudyProtocol, UserSettings
from chat_app.services.study.protocols                  import check_steps


# ================================================================================
# Non-Destructive Account Setup
# ================================================================================
class SeedAccountSafetyTests(TestCase):

    # Preserve chats while refreshing environment-managed account fields
    def test_ensure_user_preserves_linked_chat_data(self) -> None:
        command = Command()
        user    = command.ensure_user(
            username         = "persistent_user",
            password         = "initial-password",
            refresh_password = True,
            first_name       = "Initial",
        )
        profile = command.ensure_patient_profile(user, date(2026, 1, 1))
        session = ChatSession.objects.create(profile=profile, source="webapp", is_active=False)

        refreshed_user = command.ensure_user(
            username         = "persistent_user",
            password         = "updated-password",
            refresh_password = True,
            first_name       = "Updated",
        )

        self.assertEqual(refreshed_user.id, user.id)
        self.assertEqual(refreshed_user.first_name, "Updated")
        self.assertTrue(refreshed_user.check_password("updated-password"))
        self.assertTrue(ChatSession.objects.filter(id=session.id, profile=profile).exists())

    # Preserve an orphaned session while moving restart recovery out of seed_demo
    def test_close_stale_sessions_marks_rows_inactive_without_deleting(self) -> None:
        command = Command()
        user    = command.ensure_user(username="active_user", password="test-password")
        profile = command.ensure_patient_profile(user, date(2026, 1, 1))
        session = ChatSession.objects.create(profile=profile, source="webapp", is_active=True)

        call_command("close_stale_sessions")
        session.refresh_from_db()

        self.assertFalse(session.is_active)
        self.assertIsNotNone(session.end_ts)
        self.assertTrue(ChatSession.objects.filter(id=session.id).exists())

    # Give a staff admin a caregiver account even when no workshop profile exists to link
    @override_settings(ADMIN_USERNAME_0="lonely_admin", ADMIN_PASSWORD_0="admin-password", DEMO_USERNAME_0="", DEMO_PASSWORD_0="")
    def test_admin_gets_caregiver_account_without_workshop_profile(self) -> None:
        Command().setup_environment_accounts(date(2026, 1, 1))

        account = Account.objects.get(user__username="lonely_admin")
        self.assertEqual(account.role, "caregiver")
        self.assertTrue(account.user.is_staff)
        self.assertFalse(Access.objects.filter(account=account).exists())


# ================================================================================
# Study Accounts
# ================================================================================
@override_settings(STUDY_CAREGIVER_PASSWORD="caregiver-password", STUDY_PARTICIPANT_PASSWORD="participant-password")
class StudyAccountSeedTests(TestCase):

    # Create one researcher and its free-testing participants, once, on the participant defaults
    def test_study_accounts_are_created_once_with_defaults(self) -> None:
        command = Command()
        command.setup_study_accounts(date(2026, 1, 1))
        command.setup_study_accounts(date(2026, 1, 1))

        researcher = Account.objects.get(user__username=STUDY_RESEARCHER[0])
        self.assertEqual(researcher.role, "researcher")
        self.assertFalse(researcher.user.is_staff)
        self.assertTrue(researcher.user.check_password("caregiver-password"))

        # Each participant has one profile, linked once, with Smiley, recording off, and English,
        # and isn't a study account until staff or the researcher makes it one
        usernames = [username for username, _, _ in STUDY_PARTICIPANTS]
        profiles  = Profile.objects.filter(account__user__username__in=usernames)
        self.assertEqual(profiles.count(), 3)
        self.assertEqual(Access.objects.filter(account=researcher).count(), len(STUDY_PARTICIPANTS) + len(STUDY_PROTOCOL_ACCOUNTS))
        for profile in profiles:
            self.assertTrue (profile.account.user.check_password("participant-password"))
            self.assertTrue (Access.objects.filter(account=researcher, profile=profile).exists())
            self.assertFalse(profile.save_audio_by_default)
            self.assertFalse(profile.study_account)
            self.assertEqual(profile.language, "en-US")
            self.assertEqual(UserSettings.objects.get(profile=profile).modelChoice, "smiley")

    # Keep a setting and a password changed on the admin pages when startup seeding runs again
    def test_study_seeding_keeps_later_setting_changes(self) -> None:
        command = Command()
        command.setup_study_accounts(date(2026, 1, 1))

        username = STUDY_PARTICIPANTS[0][0]
        UserSettings.objects.filter(profile__account__user__username=username).update(modelChoice="qt")
        user = get_user_model().objects.get(username=username)
        user.set_password("changed-by-staff")
        user.save(update_fields=["password"])
        command.setup_study_accounts(date(2026, 1, 1))

        self.assertEqual(UserSettings.objects.get(profile__account__user__username=username).modelChoice, "qt")
        self.assertTrue(get_user_model().objects.get(username=username).check_password("changed-by-staff"))

    # A study login created as a caregiver, before the researcher role existed, becomes a researcher
    def test_existing_study_caregiver_becomes_a_researcher_with_its_links(self) -> None:
        user    = get_user_model().objects.create_user(username=STUDY_RESEARCHER[0], password="changed-by-staff")
        account = Account.objects.create(user=user, role="caregiver")
        Command().setup_study_accounts(date(2026, 1, 1))

        account.refresh_from_db()
        self.assertEqual(account.role, "researcher")
        self.assertEqual(Access.objects.filter(account=account).count(), len(STUDY_PARTICIPANTS) + len(STUDY_PROTOCOL_ACCOUNTS))
        self.assertTrue(get_user_model().objects.get(id=user.id).check_password("changed-by-staff"))

    # A participant made a study account on the admin pages stays one when startup seeding runs again
    def test_study_seeding_keeps_a_study_account(self) -> None:
        command = Command()
        command.setup_study_accounts(date(2026, 1, 1))

        username = STUDY_PARTICIPANTS[0][0]
        Profile.objects.filter(account__user__username=username).update(study_account=True)
        command.setup_study_accounts(date(2026, 1, 1))
        self.assertTrue(Profile.objects.get(account__user__username=username).study_account)

    # Create each study protocol account once, as a study account in its language, analysis off
    def test_protocol_accounts_are_created_once_as_study_accounts(self) -> None:
        command = Command()
        command.setup_study_accounts(date(2026, 1, 1))
        command.setup_study_accounts(date(2026, 1, 1))

        # One profile each, linked once, on the shared password, with recording and biomarkers off
        researcher = Account.objects.get(user__username=STUDY_RESEARCHER[0])
        for username, _, _, language in STUDY_PROTOCOL_ACCOUNTS:
            profile = Profile.objects.get(account__user__username=username)
            self.assertTrue (profile.account.user.check_password("participant-password"))
            self.assertEqual(Access.objects.filter(account=researcher, profile=profile).count(), 1)
            self.assertTrue (profile.study_account)
            self.assertEqual(profile.language, language)
            self.assertFalse(profile.run_post_chat_analysis)
            self.assertFalse(profile.save_audio_by_default)
            self.assertFalse(profile.run_biomarkers)

    # Keep a study protocol account's settings changed on the admin pages when seeding runs again
    def test_study_seeding_keeps_protocol_account_changes(self) -> None:
        command = Command()
        command.setup_study_accounts(date(2026, 1, 1))

        username = STUDY_PROTOCOL_ACCOUNTS[0][0]
        Profile.objects.filter(account__user__username=username).update(study_account=False, language="en-GB", run_post_chat_analysis=True)
        command.setup_study_accounts(date(2026, 1, 1))

        profile = Profile.objects.get(account__user__username=username)
        self.assertFalse(profile.study_account)
        self.assertEqual(profile.language, "en-GB")
        self.assertTrue (profile.run_post_chat_analysis)

    # Skip the whole group while either password is blank
    @override_settings(STUDY_PARTICIPANT_PASSWORD="")
    def test_study_accounts_skipped_without_both_passwords(self) -> None:
        Command().setup_study_accounts(date(2026, 1, 1))
        self.assertFalse(get_user_model().objects.filter(username=STUDY_RESEARCHER[0]).exists())


# ================================================================================
# Study Protocols
# ================================================================================
@override_settings(STUDY_CAREGIVER_PASSWORD="caregiver-password", STUDY_PARTICIPANT_PASSWORD="participant-password")
class StudyProtocolSeedTests(TestCase):

    # The protocols in the fixture file, as the seeder reads them
    def setUp(self) -> None:
        self.fixtures = json.loads(STUDY_PROTOCOLS_FIXTURE_PATH.read_text(encoding="utf-8"))

    # Create each seeded protocol once, by the researcher, with its steps as the designer saves them
    def test_seeded_protocols_are_created_once_by_the_researcher(self) -> None:
        command    = Command()
        researcher = command.setup_study_accounts(date(2026, 1, 1))
        command.setup_study_protocols(researcher)
        command.setup_study_protocols(researcher)

        self.assertEqual(StudyProtocol.objects.count(), len(self.fixtures))
        for fixture in self.fixtures:
            protocol = StudyProtocol.objects.get(name=fixture["name"])
            self.assertEqual(protocol.steps,         check_steps(fixture["steps"]))
            self.assertEqual(protocol.description,   fixture["description"])
            self.assertEqual(protocol.show_progress, fixture["show_progress"])
            self.assertEqual(protocol.created_by,    researcher)
            self.assertFalse(protocol.locked)

    # Keep a seeded protocol changed on the designer when startup seeding runs again
    def test_protocol_seeding_keeps_a_changed_protocol(self) -> None:
        command = Command()
        command.setup_study_protocols(None)

        name = self.fixtures[0]["name"]
        StudyProtocol.objects.filter(name=name).update(description="Changed on the designer", steps=[], show_progress=False, locked=True)
        command.setup_study_protocols(None)

        protocol = StudyProtocol.objects.get(name=name)
        self.assertEqual(protocol.description, "Changed on the designer")
        self.assertEqual(protocol.steps, [])
        self.assertFalse(protocol.show_progress)
        self.assertTrue (protocol.locked)


# ================================================================================
# Idempotent Fixture Datasets
# ================================================================================
class SeedFixtureIdempotencyTests(TestCase):

    # Create one otherwise-empty patient profile for each fixture test
    def setUp(self) -> None:
        user         = get_user_model().objects.create_user(username="fixture_owner", password="test-password")
        self.profile = Command().ensure_patient_profile(user, date(2026, 1, 1))

    # Preserve unrelated images while safely refreshing known fixture topics
    def test_seed_images_preserves_unrelated_rows(self) -> None:
        custom_image = AlbumImage.objects.create(
            topic            = "Researcher Custom Topic",
            url              = "https://example.com/custom.jpg",
            photographer     = "Researcher",
            photographer_url = "https://example.com",
        )

        seed_images()
        seed_images()

        self.assertTrue(AlbumImage.objects.filter(id=custom_image.id).exists())
        self.assertEqual(AlbumImage.objects.count(), len(DEMO_IMAGES) + 1)

    # Avoid duplicate random chats and reminders across repeated startup runs
    def test_ui_sample_seeders_create_missing_data_once(self) -> None:
        seed_images()

        self.assertEqual(seed_chats(self.profile, days_back=1), 2)
        self.assertEqual(seed_chats(self.profile, days_back=1), 0)
        self.assertEqual(ChatSession.objects.filter(profile=self.profile, source="demo").count(), 2)

        self.assertEqual(seed_reminders(self.profile, num_reminders=2), 3)
        self.assertEqual(seed_reminders(self.profile, num_reminders=2), 0)
        self.assertEqual(self.profile.reminder_user.count(), 3)

    # Recognize one imported recording before storage or analysis work begins
    @mock.patch("chat_app.management.seed_data.transcript.store_recording")
    @mock.patch("chat_app.management.seed_data.transcript._file_sha256", return_value="fixture-checksum")
    def test_transcript_seed_skips_existing_audio_checksum(
        self,
        checksum_call : mock.Mock,  # Stable test replacement for hashing the source WAV
        storage_call  : mock.Mock,  # Must remain unused when the fixture already exists
    ) -> None:
        session = ChatSession.objects.create(profile=self.profile, source="transcript", is_active=False)
        SessionAudio.objects.create(
            session         = session,
            storage_backend = "local",
            object_key      = "recordings/existing.wav",
            sha256          = "fixture-checksum",
        )

        seeded_session = seed_transcript_chat(self.profile, self.profile.account.user, test_dir="test_02")

        self.assertIsNone(seeded_session)
        checksum_call.assert_called_once()
        storage_call.assert_not_called()

    # Keep analyzed fixtures distinct from real webapp sessions and avoid LLM calls
    @mock.patch("chat_app.management.seed_data.analyzed.ChatService.save_session_fields")
    @mock.patch("chat_app.management.seed_data.analyzed.post_chat_analysis", new_callable=mock.AsyncMock)
    def test_analyzed_chats_use_dedicated_source_and_seed_once(
        self,
        analysis_call       : mock.AsyncMock,  # Local replacement for post-chat analysis
        save_session_fields : mock.Mock,       # Avoid unrelated image/session enrichment
    ) -> None:
        analysis_call.return_value = {
            "summary"     : "",
            "sentiment"   : "",
            "emotion"     : "",
            "topics"      : [],
            "risk_rating" : 0,
            "risk_reason" : "",
            "risk_quotes" : [],
        }
        user = self.profile.account.user

        created = seed_analyzed_chats(self.profile, user)

        self.assertGreater(created, 0)
        self.assertEqual(seed_analyzed_chats(self.profile, user), 0)
        self.assertEqual(ChatSession.objects.filter(profile=self.profile, source=ANALYZED_SOURCE).count(), created)
        self.assertFalse(ChatSession.objects.filter(profile=self.profile, source="webapp").exists())
        self.assertEqual(analysis_call.await_count, created)
        self.assertEqual(save_session_fields.call_count, created)
