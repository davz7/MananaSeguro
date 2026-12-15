# Scope: SEC-06 npm audit fix

## In Scope

- Run `npm audit` to capture baseline vulnerability report (save output)
- Run `npm audit fix` **without** `--force` to apply non-breaking fixes
- Run `npm audit` again to capture post-fix vulnerability report (save output)
- Verify project builds successfully (`npm run build` or equivalent)
- Verify all existing tests pass (`npm test` or `npx vitest run`)
- Document any remaining high/critical vulnerabilities with justification if they cannot be fixed without breaking changes
- Open a PR with:
  - `npm audit` output before fix
  - `npm audit` output after fix
  - Summary of changes (package.json, package-lock.json diffs)
  - Build and test verification results

## Out of Scope

- Major version updates of primary dependencies (e.g., React, Vite, Stellar SDK major bumps)
- Code changes not directly caused by dependency updates
- Adding new dependencies to work around vulnerabilities
- `--force` flag usage (explicitly prohibited)
- Changes to `package.json` beyond what `npm audit fix` produces automatically

## Done When

- [ ] `npm audit` shows **zero high and critical** vulnerabilities, OR remaining high/critical are documented with clear rationale (e.g., "requires major version bump of X, tracked in separate ticket")
- [ ] Project builds without errors (`npm run build` exits 0)
- [ ] All existing tests pass (`npx vitest run` exits 0)
- [ ] PR opened against `develop` branch with:
  - `audit-before.txt` — baseline `npm audit` output
  - `audit-after.txt` — post-fix `npm audit` output
  - `package.json` and `package-lock.json` diffs
  - Build/test verification logs
- [ ] PR description references SEC-06 and SOW Instaward 1/D3