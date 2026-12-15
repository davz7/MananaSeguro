---
jira_key: SEC-06
---

# SEC-06: Fix npm audit vulnerabilities in web repository

## User Story

**As a** security engineer  
**I want** to resolve high and critical npm audit findings in the web repository  
**So that** the project meets security baseline requirements for delivery (SOW Instaward 1, D3)

## Acceptance Criteria (Gherkin)

```gherkin
Given the web repository has npm audit vulnerabilities
When I run `npm audit fix` without --force
Then no high or critical vulnerabilities remain
And any remaining moderate/low vulnerabilities are documented with justification
And the project builds successfully
And all existing tests pass
And a PR is opened with before/after audit evidence
```

## Specification by Example

| Scenario | Before Audit | After Audit | Build | Tests | PR Evidence |
|----------|--------------|-------------|-------|-------|-------------|
| Happy path | High/Critical findings | Zero High/Critical | Pass | Pass | Before/after output saved |
| Residual moderate | Moderate findings remain | Documented with rationale | Pass | Pass | Before/after + rationale saved |