# Evals

They measure how good the scripts and pictures are, so that a new prompt or model can be compared with the old one instead of judged by feeling.

**Nothing is paid without `--max-usd`.** Without it, a command only shows what would run and what it would cost. With it, a run stops before the next request that could go over that amount. The monthly limit in Settings applies too.

```bash
npm run eval -- calibrate        # does the judge get known answers right? Do this first
npm run eval -- scripts          # 24 scripts
npm run eval -- pictures         # 20 scenes, and the app's own picture check
npm run eval -- compare --variant v1   # which scripts are better, v1 or the baseline?
npm run eval -- report           # makes the reports again, free
npm run eval -- cases            # writes CASES.md, free
```

Options: `--cases phone-cold,sky-blue` runs only some, `--repeats 3` runs each several times, `--model claude-haiku-5-5` picks the model. To compare, give each model or prompt its own name: `--variant v1 --about "Shorter openings"`. The first run is `baseline`.

## How it works

- The app's own code writes the scripts, draws the pictures and checks them. Only the answers are looked at here.
- Code checks what code can: lengths, number of scenes, repeated shots, hashtags, language.
- Claude Opus 5.5 judges the rest with yes-or-no questions and a reason for each. It's never one of the models being compared. `EVAL_JUDGE` picks another.
- A planned picture gets full marks only if a viewer could tell what the line says with the sound off. If it only fits the topic, it gets half.
- `compare` shows the judge two scripts for the same task and asks which is better, once in each order. Two good scripts can both get full marks, and this still tells them apart. It needs scripts that were written before, by `scripts` with both variants. `--against v2` compares with another one than the baseline.
- For the picture check, each picture also gets a damaged copy. A few are obvious: writing across it, a frame, a collage, or the wrong picture. Most are subtle: a small misspelled sign, an extra character, or a twisted object. A good check rejects those and keeps the good ones.
- A failed request or an unusable answer goes to `errors.jsonl`. It never counts as a bad score.
- Finished work is kept in `evals/results`, so a run that stopped goes on where it was and pays for nothing twice.

## Reading the results

The **Evals** page of the app shows the scores, every test case with what the judge said, and the pictures next to their damaged copies. It only reads results and never starts a run.

The same is in `evals/results/scripts/report.md` and `evals/results/pictures/report.md`: the scores, what each script or check cost, how long it took, and what was wrong with each case.

- With 24 cases, small differences are chance. Only differences in bold are larger than that. `--repeats` evens out luck within a case, but only more cases say more about other topics.
- Scores are only comparable when the same judge gave them. The report warns when that isn't so.
- The test cases were written by Claude and not taken from real Reels. Replace them in `evals/cases` with your own topics and scripts to measure what matters to you.
