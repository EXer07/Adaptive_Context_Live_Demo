# Validation record

Prepared 28 November 2026 for the Cognitive Computing presentation.

- 200 public HotpotQA inputs included, with a searchable dataset dropdown.
- Frozen sentence selections, serialized context text, and Qwen-tokenizer counts cross-checked against all 1,000 measured Qwen policy outcomes from the original experiment.
- Ten Python checks passed: nested budgets, complete source provenance, all recorded answers/EM/F1, bounded expansion, main missing-anchor case, unavailable manual replay, HTTP routes, input errors, and live-adapter success/blocked handling with mocks.
- Frontend DOM integration passed: 200 options, search/no results/reset, step navigation, 80→100% and 40→60%, recorded answers, per-policy comparisons, reference reveal, manual-unavailable handling, presentation view, aggregate results table, and missing-key handling.
- No paid live Qwen request was sent during this packaging run. Live HTTP request/response handling was checked with mocked responses. Actual service access depends on the user's key, region, and model permissions.
- The connected browser could not reach the isolated development server, so visual rendering in that browser was not confirmed. Frontend behavior was checked through a DOM integration harness; the code uses ordinary browser HTML/CSS/JavaScript.

Replay does not claim fresh inference. MiniLM features and exact prefix token counts are frozen; controller and coverage rules run again locally. Live mode requests a new final answer only.
