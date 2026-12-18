# AGENTS.md

- Start with [docs](docs/README.md), relevant [handoff](docs/HANDOFF.md), code and tests. Read only relevant ranges of the architecture/API. Treat historical choices as revisable evidence, not immutable requirements.
- Prefer standard APIs, existing modules and suitable maintained libraries; reuse shared UI, camera and behavior for equivalent interactions instead of creating sample-specific duplicates; verify identity, version, license and distribution before adding dependencies. Fix root causes; document and test justified fallback paths. Use licensed assets and record attribution in the relevant credits.
- Keep reusable engine behavior in core, game/world rules in plugins, and sample-only styling scoped to that sample. Preserve public contracts, data and unrelated work; document intentional breaking changes.
- Define observable acceptance criteria. Run appropriate tests/build and inspect CI; distinguish simulated browser tests, real devices and user studies. Measure frame time, draw calls, startup, transfer and memory before claiming performance improvements. Do not weaken tests to make CI pass.
- Use [knowledge](docs/knowledge/README.md) on demand. Prefer concise diffs, searches and focused logs. Keep secrets, personal details and unrelated project identifiers out of shared docs. Record decisions and results once; update handoff at meaningful checkpoints.
