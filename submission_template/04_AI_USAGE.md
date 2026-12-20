# AI usage

## Tools I used
I used ChatGPT for one conversation, Claude for everything else except the coding, and Antigravity to build the project.
ChatGPT (about 10% of the AI help, one chat only):
- I pasted Destila's shortlist email and asked why my name was in the Full-stack list although I registered for Data & Integration.
- It explained the asterisk (Destila moved me because my profile fits Full-stack better), the two roles, the deadline and how to submit.
- I then gave it the assignment ZIP and asked for a plan.
- It gave a roadmap: the CEO's two questions, the scoring table, a probability-based score idea, feature ideas, a tech stack, a phase plan and a warning about back-test data leakage.
- I used it only to understand the task and the plan. Shared chat: https://chatgpt.com/share/6b26c160-ffc8-83ee-bd6c-29012ad50ade
Claude (about 30%):
- I gave it the roadmap and the assignment and it wrote the first build prompt for Antigravity (score design, screens, back-test rules, tests, Docker).
- After each Antigravity round I gave it my screenshots and the agent's reports and asked for a strict review and a list of fixes.
- It found problems that I sent back to Antigravity: tabs that never finished loading, the November view showing December data, status badges that contradicted their reasons, mixed money units, the inbox compared at the wrong date, invented supplier values, a failing CI check, and a mismatch between the chase list and What-If.
- It wrote my follow-up prompts (speed, honesty, CI, README and screenshots, the submission folder) and helped with Docker port errors, the GitHub push, the email and a demo script.
Antigravity (about 60%):
- It wrote the code and documents from my prompts: backend, readiness engine, screens, tests, Docker, CI, README and screenshots.
- I ran the app, clicked every tab, reported what was wrong and asked for fixes.

## My 3-5 most important prompts (copied exactly) and what came back
1. Initial data audit, score engine, and full-stack build prompt:
Exact text: see 05_ai_transcripts/claude_chat.md (my Claude chat)

2. Performance profiling and hardening pass prompt:
Exact text: see 05_ai_transcripts/claude_chat.md (my Claude chat)

3. Release freeze and verification checklist prompt:
```text
Do not add features. Reply with ONE table covering every checklist item
(A to M plus the final checks): Done / Not done / Needs my action, with
the file or screen where it can be seen. Then: tag v1.0.1, update
CHANGELOG.md and docs/RELEASE_CHECK.md with the real results, and make
sure submission_private/.../08_code.zip is rebuilt from the FINAL commit
and audited. Push, and confirm the Actions run on the final commit is
green. Keep commands short and run nothing in the foreground for more than
5 minutes.
```
Came back with the complete checklist table, tagged `v1.0.1` at commit `f6d1037` with green CI run `#9` (`57s`), updated `CHANGELOG.md` and `docs/RELEASE_CHECK.md`, and audited the `139`-file archive.

4. Stuck-process triage and P0-only fast completion prompt:
```text
Stop what you are doing. Reply in 5 lines only:
1) Which part (A to M) are you on?
2) Which command is running right now, and for how long?
3) What is it waiting for (approval, a hung process, a long test, CI)?
4) What is already committed and pushed?
5) What is left in P0?

Then continue with P0 ONLY (parts A to F), nothing from P1 or P2. Rules to
finish fast:
- Run long commands in the background or with timeouts (docker build and
  pytest: at most 5 minutes each). Use `docker compose up -d`, never in
  the foreground.
- Do not use `gh run watch`. Poll `gh run list --limit 3` every 30 seconds
  for at most 5 minutes, then report the status.
- If a command fails twice for the same reason, stop and tell me the exact
  error instead of retrying.
- Commit and push after each part (A, B, C, D, E, F).
- Do not rebuild screenshots or run the fresh-clone Docker test until
  parts A to E are pushed; do them once at the end.
When P0 is pushed and CI is green, report and wait for my next message.
```
Came back with a 5-line diagnostic identifying a hung child handle in `smoke.mjs`, committed and pushed `b061c21`, `d9acff8`, `788b11c`, and `52e95a2` to pass CI (`50223671093`), and verified fresh-clone `docker compose up -d --build` in `85.8 s` on port `8080`.

## One time the AI was wrong, and how I caught it
The agent reported the initial build and hardening as complete, but when I opened the app in my browser the Back-Test and Data Trust tabs kept showing "Loading..." and never finished. I caught it by clicking through every tab myself in a live session. Profiling in `docs/PERF.md` showed `GET /api/dashboard` (`19,149.6 ms` warm) and `GET /api/backtest` (`22,970.3 ms` cold / `15,768.8 ms` warm) were recomputing supplier models, Monte Carlo loops, and `42.99 s` chase evaluations per request. Adding incremental counterfactual deltas (`10.2 ms`), precomputed startup warming, and `SingleFlightCache` brought warm responses down to `11.0–38.1 ms`.

## Roughly how much was AI-written vs written or heavily edited by me
Almost all of the code and documents were written by AI, mainly Antigravity, from prompts that I wrote and refined with Claude. My estimate of the split of AI help: ChatGPT about 10%, Claude about 30%, Antigravity about 60%. What I did myself: set the goals, chose and wrote the prompts, reviewed results and screenshots, tested the app in my browser, decided what to fix, and filled in and edited the submission files.

## What I would prompt differently next time
Give the agent the exact submission rules up front; ask it to profile before optimising; ask for a Linux CI run in the first hour (`mypy` errors failed the first GitHub CI run); and ask it to open the app in a real browser and click every tab after each phase.
