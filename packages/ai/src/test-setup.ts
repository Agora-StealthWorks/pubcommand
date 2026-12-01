// Tests choose their provider themselves: a developer's own OpenRouter keys must not leak in.
for (const name of ["OPENROUTER_API_KEY", "OPENROUTER_API_BG_KEY", "OPENROUTER_API_DEV_KEY", "OPENROUTER_BASE_URL", "AI_PROVIDER"]) delete process.env[name];
