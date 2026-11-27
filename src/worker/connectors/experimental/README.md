# Experimental Connectors Directory

Reserved plugin slot for experimental / closed-platform connectors (e.g. Bilibili, Douyin, Kuaishou, Xiaohongshu) as documented in `docs/TECH_DOC.md`.

All connectors added here must implement `BaseConnector` from `../base.ts`, remain disabled by default, respect platform terms & rate limits, and strictly set accurate `evidenceLevel` (`full_content` | `snippet` | `metadata_only`).
