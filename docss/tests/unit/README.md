# Unit tests

Fast, isolated tests colocated with the code they cover (`src/**/*.test.ts`, Vitest) — this directory holds cross-module unit suites that are not naturally colocated.

## What belongs here

- Engine suites that other modules inject: eligibility engine (thresholds/rounding/condonation as injected parameters — PRD §3.1), scheduling engine (clash rules, capacities — PRD §3.3), result state machine (PRD §3.4).
- Fee math (integer paise, PRD §2.5).
- Policy-rule evaluation with settings supplied by fixtures — **never** against hardcoded threshold values (PRD §8).

## Rules (`.agent/rules/03-testing.md`)

- No network, no DB — inject fakes.
- Table-driven with boundary cases.
- Synthetic data only.
