# Database Query Review Report Schema

This schema defines the required structure of every Database Query Review
Report produced by the `database-query-reviewer` subagent
(`.agents/definitions/database-query-reviewer.md`).

## Required Sections

```markdown
# Database Query Review Report

**Review date:** YYYY-MM-DD
**Reviewer:** database-query-reviewer
**Change under review:** <short description>

---

## 1. Scope Inspected

- Files read: `<path>` (line range or function)
- Functions/methods reviewed: `<name>` in `<path>`
- Queries reviewed: `DQR-XX` identifiers (if catalog exists)

## 2. Queries Reviewed

| Query ID | Location    | Operation  | Tables  | Summary              |
| -------- | ----------- | ---------- | ------- | -------------------- |
| DQR-01   | `path:line` | Read/Write | `table` | one-line description |

## 3. Documentation Mismatches

Discrepancies between `docs/database-queries.md` and the actual implementation.

| Finding    | Catalog entry | Actual implementation | Severity                   |
| ---------- | ------------- | --------------------- | -------------------------- |
| DQR-DOC-01 | ...           | ...                   | BLOCKER/WARNING/SUGGESTION |

(Write "none" when empty.)

## 4. Projection Findings

Over-fetching, unnecessary relations, wide projections where a narrow one
suffices.

| Finding ID | Severity | Location | Problem | Impact | Recommendation |
| ---------- | -------- | -------- | ------- | ------ | -------------- |

(Write "none" when empty.)

## 5. Performance Findings

N+1, redundant round trips, missing pagination, full scans, transaction scope.

| Finding ID | Severity | Location | Problem | Impact | Recommendation |
| ---------- | -------- | -------- | ------- | ------ | -------------- |

(Write "none" when empty.)

## 6. Index Recommendations

Each recommendation must include all fields from the reviewer's checklist:
query identifier, code location, query pattern, existing indexes, missing
index requirement, proposed index definition, technical rationale, expected
benefit, write/storage trade-offs, execution-plan evidence.

| Finding ID | Severity | Query | Proposed index | Rationale | Trade-offs |
| ---------- | -------- | ----- | -------------- | --------- | ---------- |

(Write "none" when empty. Recommendations only — never implementations.)

## 7. Query Correctness Issues

Filtering, pagination, cardinality, null handling, transactional consistency,
parameter binding, concurrency behavior, data leakage through over-fetching.

| Finding ID | Severity | Location | Problem | Impact | Recommendation |
| ---------- | -------- | -------- | ------- | ------ | -------------- |

(Write "none" when empty.)

## 8. Evidence and Code Locations

Bullet list of files, functions, line numbers, and any `EXPLAIN` output
provided by the primary agent (with environment noted: dev/test only).

## 9. Required Follow-up Actions

Numbered list of actions the primary agent must take before re-review:

1. ...
2. ...

(Write "none" when empty.)

## 10. Final Verdict

Exactly one of:

- `QUERY_REVIEW_APPROVED`
- `QUERY_REVIEW_APPROVED_WITH_SUGGESTIONS`
- `QUERY_REVIEW_CHANGES_REQUIRED`

**Distinguish confirmed problems from potential risks:** mark each finding
as CONFIRMED (verified against code/DB) or RISK (plausible but not proven).
```

## Field Rules

- **Finding ID:** stable across iterations (e.g., `DQR-01`, `DQR-DOC-01`),
  preserved by the primary agent until resolved. Status carried as
  `OPEN`/`FIXED`/`DISPUTED` in re-reviews.
- **Severity:** `BLOCKER` | `WARNING` | `SUGGESTION` (see definition file).
- **Location:** `path:line` or function name — always verifiable.
- **Verdict:** exactly one of the three allowed strings, on its own line.
- Never include PII, credentials, tokens, OTP values, or production
  parameter values in the report.
