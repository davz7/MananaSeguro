# Contributing to Mañana Seguro

Thanks for your interest in contributing! This guide covers how to participate, which areas are open, and how to get your PR accepted.

> This repository participates in the **[Stellar Wave Program](https://www.drips.network/wave/stellar)**. During active Wave cycles, issues labeled `Stellar Wave` have review priority.

---

## 🌊 Stellar Wave

Wave issues are listed under the [`Stellar Wave` label](../../issues?q=is%3Aissue+is%3Aopen+label%3A%22Stellar+Wave%22). Each one has a `complexity: low`, `complexity: medium` or `complexity: high` label, plus area labels (`frontend`, `backend`, `contract`, `bot`, `test`…). New to the project? Start with `good first issue`.

Every Wave issue is designed to be completed **without access to maintainer credentials**. You will never need Supabase, Etherfuse, Google, AWS, Banxico, Telegram or Anthropic keys: tests mock every external service.

### What runs locally without credentials

| Works | Requires credentials (not needed for any Wave issue) |
|---|---|
| Landing, navigation, dark mode | Login with Google |
| Language switcher (ES / EN) | Deposit / withdrawal end-to-end |
| Simulators and contribution planner | Goal persistence to Supabase |
| All test suites (frontend, functions, contracts, bot) | Live Etherfuse / Stellar calls |

### Branch naming

Use `type/<issue-number>-short-description`, e.g. `test/7-rate-hooks` or `fix/10-jwt-redaction`.

---

## Before you start

1. Read the [README](./README.md) to understand the project.
2. Comment on the issue you want to work on, so two people don't do the same work.
3. If you want to propose something new, open an issue first before writing code. This avoids duplicate work and keeps everyone aligned.

---

## Project layout

| Folder | What it is | Stack |
|---|---|---|
| `CreditRoot/` | Web app | React 19, Vite, Tailwind CSS 4, i18next, Vitest + Testing Library |
| `netlify/functions/` | Backend (serverless functions) | Node 22, Supabase, Stellar SDK, Vitest |
| `CreditContract/` | Soroban smart contracts (`score`, `retiro_chain`) | Rust, soroban-sdk 23 |
| `manana-seguro-bot/` | Telegram bot (and WhatsApp prototype) | Python 3, python-telegram-bot 21, pytest |
| `supabase/migrations/` | Database migrations | SQL |

---

## Setting up and running tests

You need **Node 22**, and for contract or bot issues, **Rust (stable)** or **Python 3**.

**Frontend:**
```bash
cd CreditRoot
npm ci
npm run dev          # http://localhost:5173
npx vitest run       # tests
npm run lint         # must pass before you open a PR
```

**Netlify functions:**
```bash
cd netlify/functions
npm ci
npx vitest run
```

**Frontend + functions together** (only needed when an issue asks for it):
```bash
cd CreditRoot && npm ci && cd ..
npx netlify-cli dev  # http://localhost:8888, proxies /api/* to the functions
```
Without credentials, the endpoints that call external services will return errors. That is expected.

**Smart contracts:**
```bash
cd CreditContract
cargo test --workspace
cargo fmt --all -- --check
```

**Telegram bot:**
```bash
cd manana-seguro-bot
pip install -r requirements.txt pytest
pytest
```

---

## Contribution process

### 1. Fork and clone

```bash
git clone https://github.com/your-username/MananaSeguro.git
cd MananaSeguro
```

### 2. Create a branch

See [Branch naming](#branch-naming). Valid types: `feat`, `fix`, `docs`, `test`, `chore`, `refactor`.

### 3. Make your changes

- Keep changes focused on the issue you're solving.
- Don't mix multiple issues in one PR.
- Run the tests and linters of every area you touched.

### 4. Commits

We use [Conventional Commits](https://www.conventionalcommits.org/):

```
feat: add aria-labels to dashboard buttons
fix: handle Etherfuse API timeout gracefully
docs: add setup guide for bot local development
test: add unit tests for calcular_proyeccion
```

### 5. Open your Pull Request

- Write a clear title describing what changed.
- Reference the issue it resolves: `Closes #42`.
- Fill in what the issue's **Acceptance criteria** ask for (decisions, lists, output).
- Include screenshots or a GIF if your change affects the UI.
- All CI checks must pass: frontend (vitest + lint), Netlify functions (vitest), Soroban contracts (cargo test + fmt) and secret scanning (gitleaks).

---

## Secrets and test data

The `Secret scanning (gitleaks)` check fails any PR that contains something shaped like a secret, **even a fake one in a test**.

- Never commit `.env` files or real keys. Use `.env.example` for new variables, with placeholder values.
- In tests, **generate** fake secrets at runtime (for example with `crypto.randomBytes`, or helpers like `makeTestSeed` / `makeTestJwt` in `netlify/functions/_lib/redaction.test.js`) instead of pasting literal tokens, JWTs or Stellar secret seeds.
- Don't add personal data (real emails, phone numbers, CLABEs, wallet addresses of real people) to code, tests or fixtures.

---

## Reporting a security issue

**Do not open a public issue for security vulnerabilities.** Email **contactomananaseguro@gmail.com** with a description and steps to reproduce. We'll reply and coordinate a fix before anything is made public.

---

## What we won't accept

To protect the integrity of the project, **we will not merge PRs** that:

- Change the Etherfuse integration without a related issue
- Change custody, key management or transaction-signing code without prior discussion
- Introduce new dependencies without clear justification
- Hardcode API keys, tokens or secrets anywhere in the codebase
- Break existing functionality without a clear migration path

If you're unsure whether your change falls into any of these, open an issue first and we'll discuss it there.

---

## Code style

**Frontend (JavaScript/JSX):**
- ESLint is configured: run `npm run lint` before committing
- Components in PascalCase, functions and variables in camelCase
- Prefer functional components with hooks
- User-facing text goes in `src/i18n/es.json` and `src/i18n/en.json`, never hardcoded

**Netlify functions:**
- ES modules; shared code lives in `netlify/functions/_lib/`
- Mock every external service in tests

**Contracts (Rust):**
- Run `cargo fmt` before committing
- Return `Error` variants from the `#[contracterror]` enum instead of panicking; never renumber existing variants

**Bot (Python):**
- Follow PEP 8
- Telegram handlers must be `async` functions
- Document new functions with docstrings

---

## Reporting a bug

Open an issue with the `bug` label and include:

- Description of the unexpected behavior
- Steps to reproduce it
- Expected behavior
- Screenshots if applicable
- Environment (browser, OS, Node/Python version)

---

## Questions

If you have questions, open an issue with the `question` label. No question is too basic.
