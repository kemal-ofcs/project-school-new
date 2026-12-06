Use Context7 MCP ONLY when you need current docs for unfamiliar libraries, breaking version changes (e.g., Next.js 16, Tauri v2, Biome 2), or specific library/SDK errors — NOT for routine React, TypeScript, Tailwind, refactoring, business-logic debugging, or code review.

## Steps

1. Start with `resolve-library-id` using the library name and specific topic (unless an exact `/org/project` ID is known).
2. Pick the best match and call `query-docs` scoped to one specific concept (avoid broad multi-topic queries).
3. Answer concisely from the fetched docs without pasting large doc dumps.
