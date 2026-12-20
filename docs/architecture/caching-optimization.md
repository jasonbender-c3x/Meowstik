# Prompt Caching & Error Injection

## Overview
To maximize LLM context caching efficiency and minimize token costs and latency, we dynamically inject volatile state (like error log snippets) into the **user message** rather than the **system prompt**.

## The Problem
Injecting raw, constantly changing error logs directly into the system instructions invalidates the LLM's context cache on every single turn, destroying performance.

## The Solution
> "we proved error log snippets added to the system prompt... we can put them in the user mesage so as to not mess up caching." — *Jason*

By moving dynamic injection to the bottom of the context window (the user message), the massive system instructions remain perfectly cached.

