# Voice-Controlled Headed Browser

## Overview
A hands-free browser automation system designed both as an autonomous developer tool and an accessibility product for paralyzed users. 

## Fallback Pipeline
1. **Accessibility Tree (AOM)**: Fast, semantic tree parsing (labels, roles, states).
2. **DOM Inspection Fallback**: Raw HTML elements and injected visual target labels (e.g., "Click box 42").
3. **Vision-Based Fallback**: Screenshot analysis with LLM coordinate prediction for non-DOM interfaces (Canvas, Flash).

> "imagine your technology as a product for paralyzed people = so they can be high paid devs. anything that lets a programmer be hands free lazy also lets a paralyzed man earn." — *Jason*

