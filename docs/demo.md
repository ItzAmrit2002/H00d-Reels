# Demo outline

There are two versions: a 60-second video for the README, and a 5-minute walkthrough for an interview. Both use Reels that are already finished, so nobody waits for a render.

## The 60-second video

**The one idea to get across:** a script goes in, a finished video comes out, and the app stays in control of cost and posting.

| Time | On screen | Say |
| --- | --- | --- |
| 0:00–0:06 | The opening of "The Sun Just Vanished", full screen, with its own sound | Nothing. Let the Reel play. |
| 0:06–0:12 | Cut to the Library with all the Reels | "This was made by an app I built. It turns a script into a finished video and posts it." |
| 0:12–0:22 | **Use my own script**, then paste a short script with two speakers. The app marks who speaks and what isn't read | "It reads the script as you type: who's speaking, what to say, and what's only a note." |
| 0:22–0:30 | Scroll to **What it uses**, with the price of each model | "It coordinates four AI providers, and shows the cost before anything is bought." |
| 0:30–0:40 | The render, sped up, with the progress text changing | "Voices, pictures, a check by Claude, clips, music. Each step is saved, so a crash never means paying twice." |
| 0:40–0:50 | The finished Reel's page. Play three seconds, then **Approve this video** | "Nothing is posted until I approve that exact video." |
| 0:50–0:56 | The live posts on Instagram and YouTube | "Then it goes to both. If the connection drops, it checks before it sends again." |
| 0:56–1:00 | The diagram from the README, with the link to the repo | "The code and the case study are linked below." |

### Before you record

- **Use a finished Reel** for everything except 0:30–0:40. Recording that part means one new render. Recent ones cost $1.99 to $2.54 and took 4 to 6 minutes.
- **Keep private things off screen:** Settings, your notifications, and other tabs. Settings shows your accounts and spending.
- **Record at 1920 × 1080,** with the browser zoomed until the text is readable on a phone.
- **Add captions.** Many people will watch without sound.
- **Export two files:** the full video, and a silent clip of about 8 seconds for the top of the README.

### Adding it to the README

Drag the video into the README while editing it on GitHub, and GitHub inserts a link that plays in the page. Put it above the picture of the four Reels.

## The 5-minute walkthrough

1. **Start with the result (30 s).** Play one Reel. Say what the app does in one sentence.
2. **Show a script being read (60 s).** Choose **Try an example** on the script page. Correct one line to show that you stay in control. Point to the cost table.
3. **Open a finished Reel (60 s).** Show the scenes, then **History and sources**, which lists what made each part and under which license.
4. **Explain one hard decision (90 s).** Use the Instagram diagram in [architecture.md](architecture.md). Ask: "The connection drops while a post is being published. What should the app do?" Then show the "publish sent" stage.
5. **Prove it (45 s).** Run the tests for exactly that case. They need no keys and take a few seconds:

   ```bash
   npm test
   ```

   Point to "isn't sent twice when Instagram posted it but the answer got lost".
6. **End with a limit (15 s).** Say what you'd do next, for example measuring quality. It shows judgment and invites a good question.

### Questions to expect

| Question | Short answer | Read first |
| --- | --- | --- |
| Why SQLite and not a real queue? | One user on one computer. Unique indexes and a lock cover what the queue needs. | [Decision 4](case-study.md#decision-4-sqlite-as-the-job-queue) |
| What if it crashes halfway? | Finished parts and accepted orders are saved. One click makes the rest. | [Decision 1](case-study.md#decision-1-count-money-before-its-spent) |
| How do you stop overspending? | The price is set aside before each Google or Pruna request, not added up afterwards. | [Decision 1](case-study.md#decision-1-count-money-before-its-spent) |
| How would you host this for many users? | Real sign-in, Postgres, a shared file store, several workers, and replacements for the parts that need macOS. | [Known limits](case-study.md#known-limits) |
| How do you know the videos are good? | A person approves each one, and Claude checks the pictures. A real quality score is the next step. | [What's next](case-study.md#whats-next) |
| What was the hardest bug? | Instagram rejecting a valid video because of a time limit it doesn't document. | [The incident](case-study.md#an-incident-instagrams-undocumented-limit) |
| How much did AI help you build it? | Answer honestly, and be ready to explain any file they open. | |

### If something goes wrong

- **No internet:** finished Reels, their pages and `npm test` all work offline.
- **The app won't start:** another copy may be running. Close it, then run `npm run dev` again.
- **A service is down:** say so and show the stand-in. That's one of the design decisions.
