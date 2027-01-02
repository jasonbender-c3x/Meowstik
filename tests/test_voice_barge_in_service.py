import unittest
from unittest.mock import Mock, patch

from scripts.voice_barge_in_service import app, parse_command


class VoiceBargeInServiceTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_recognizes_supported_voice_commands(self):
        self.assertEqual(parse_command("Next paragraph!"), "skip")
        self.assertEqual(parse_command("pause"), "pause")
        self.assertEqual(parse_command("explain in more detail"), "explain")
        self.assertIsNone(parse_command("what is the weather"))

    def test_command_endpoint_distinguishes_commands_from_new_prompts(self):
        command = self.client.post("/api/voice/command", json={"text": "Summarize"})
        prompt = self.client.post("/api/voice/command", json={"text": "What is new?"})

        self.assertEqual(command.json, {"action": "summarize"})
        self.assertEqual(prompt.json, {"action": "transcript", "text": "What is new?"})

    def test_rejects_empty_synthesis_text(self):
        response = self.client.post("/api/voice/synthesize", json={"text": "  "})
        self.assertEqual(response.status_code, 400)

    def test_synthesizes_each_paragraph_through_existing_tts_service(self):
        mocked_response = Mock()
        mocked_response.json.return_value = {
            "success": True,
            "audioBase64": "YXVkaW8=",
            "mimeType": "audio/mpeg",
        }
        with patch("scripts.voice_barge_in_service.requests.post", return_value=mocked_response) as post:
            response = self.client.post(
                "/api/voice/synthesize",
                json={"text": "A paragraph."},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json, {"audioBase64": "YXVkaW8=", "mimeType": "audio/mpeg"})
        post.assert_called_once()
        self.assertEqual(post.call_args.kwargs["json"]["text"], "A paragraph.")

    def test_limits_paragraph_size(self):
        response = self.client.post(
            "/api/voice/synthesize",
            json={"text": "x" * 5001},
        )
        self.assertEqual(response.status_code, 413)


if __name__ == "__main__":
    unittest.main()
