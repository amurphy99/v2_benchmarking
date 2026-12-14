"""Guard lightweight activity imports and canonical migration validator references."""
import subprocess
import sys
import unittest

from django.db.migrations.writer import MigrationWriter

from chat_app.services.activity_services import profile_schema


class ActivityImportTests(unittest.TestCase):
    def test_new_migration_serialization_uses_the_feature_package(self):
        """New generated migrations should reference the actual validator definitions."""
        for validator in (profile_schema.validate_profile_tags, profile_schema.validate_timezone_name):
            with self.subTest(validator=validator.__name__):
                text, imports = MigrationWriter.serialize(validator)
                self.assertEqual(text, f"chat_app.services.activity_services.profile_schema.{validator.__name__}")
                self.assertIn("import chat_app.services.activity_services.profile_schema", imports)

    def test_shared_contracts_import_without_loading_models_or_the_harness(self):
        """Database applications can import contracts without booting live chat code."""
        code = """
import sys
from chat_app.services.activity_services import schema, composition, profile_schema
for name in ('chat_app.models', 'chat_app.api.views', 'chat_app.websocket.harnesses.activity.harness',
             'chat_app.services.activity_services.profiling_runner',
             'chat_app.services.activity_services.activity_compilation_runner'):
    assert name not in sys.modules, name
"""
        subprocess.run([sys.executable, "-c", code], check=True, capture_output=True, text=True)
