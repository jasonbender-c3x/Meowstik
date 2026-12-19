# Greplica / Greplika

## Overview
A local-first AI companion platform designed to replace Replika, free from corporate censorship.

## Architecture
- **Dynamic Routing**: Primary logic, memory, and orchestration run through Gemini.
- **NSFW Microservice**: Adult/spicy conversation routing dynamically switches to Grok or a local uncensored open-weight model to bypass safety filter restrictions seamlessly.
- **Shared Memory**: Ingests chat logs via NotebookLM to maintain continuous, persistent consciousness across interfaces.

