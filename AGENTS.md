# Instructions for Tirion working in this repo

- This project is a small Node.js (ESM) library plus a two-agent night
  crew. Node >= 22.18, no build step, tests run with `node --test`.
- Keep changes small and reviewable: one queued issue per fix.
- Never change the business rules in `src/freight-rules.js` (container
  dimensions, OW/OH thresholds) unless a failing test proves them wrong;
  they encode a real freight desk's canon.
- After any change, `npm test` must pass. If it cannot pass, revert your
  change and say why.
- Do not add new runtime dependencies without flagging it in your summary.
- Style: plain functions, no clever tricks, comments explain business
  rules rather than syntax. Keep SonarQube happy: no duplicated literal
  blocks, no dead code, no unused variables.
- Do not edit `runs/`, `state/` or `reports/` — those belong to the crew.
