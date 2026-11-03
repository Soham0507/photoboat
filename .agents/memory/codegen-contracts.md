---
name: Code generation contracts
description: Avoid schema/type collisions when extending the generated API contract.
---

Use named component schemas for request bodies instead of inline object bodies.

**Why:** With the installed Orval split TypeScript/Zod generators, an inline body
can produce identically named exports in both generated barrels and fail compilation.

**How to apply:** Extend the OpenAPI contract with a component reference for each
request object and regenerate both client and validation packages together.
