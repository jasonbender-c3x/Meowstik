# Gemini web behavior

- Start only when the user selects **Start hands-free request** on Gemini, in an idle chat with an empty composer.
- Start Gemini's microphone and submit the dictated request once. Never send hidden prompts, retries, or follow-up submissions.
- If the user selects **@desktop commander**, add that mention to the same request before submitting. This does not grant local execution permissions.
- After Gemini finishes generating, send the new response text to the configured Meowstik server's existing speech endpoint and play the returned audio. Do not speak partial or older responses.
- Cancel or time out without submitting if the required controls cannot be identified. If Gemini or the user submits independently, do not submit again.
- Gemini authentication, access controls, provider limits, and safeguards remain in effect. Canvas uploads and edits are initiated by the user in Gemini's normal interface.
