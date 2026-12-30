# Case study: Reels Studio

Reels Studio turns an idea or a script into a finished vertical video with characters, voices, music and captions. It then posts the video to Instagram and YouTube Shorts. It runs on one Mac and coordinates four paid AI providers: Anthropic, Google, ElevenLabs and Pruna.

Asking a model for a picture is the easy part. The hard part is a job of about 40 paid or slow steps, any of which can fail, that ends in a public post you can't take back. Three questions shaped the design:

1. How do you avoid paying twice for the same work?
2. How do you avoid posting twice?
3. What happens when a provider is slow, says no, or isn't there at all?

## Results

These figures come from the app's own database for 29 and 30 December 2026.

- **9 Reels published**, with 17 confirmed posts: 9 on Instagram and 8 on YouTube. The missing YouTube post hit the channel's daily upload limit.
- **Every render finished.** All 11 renders of those Reels ended with a video.

| Reel | Length | Pictures and movement | Render time | Paid per use |
| --- | --- | --- | --- | --- |
| They say one warrior never lost a fight… | 24 s | Drawn on the Mac, no clips | 17 min 0 s | $0.00 |
| Strawberry's Revenge: Part 1 | 20 s | Nano Banana 3, 3 clips | 2 min 18 s | $1.04 |
| A Day Longer Than a Year | 32 s | Nano Banana 3, 11 clips | 3 min 33 s | $1.93 |
| The Sun Just Vanished | 32 s | Characters speak in the scene, 10 clips | 4 min 8 s | $1.99 |
| Your Soda Can Submarine | 37 s | Characters speak in the scene, 12 clips | 5 min 13 s | $2.45 |
| शेर का राज | 34 s | Characters speak in the scene, 12 clips | 5 min 36 s | $2.54 |

Costs are the app's own records, not invoices. They leave out planning the script, about $0.10 each with Claude Sonnet 5.6, and the voices, which use credits from an ElevenLabs plan.

## Decision 1: count money before it's spent

A Reel needs many paid requests, and several run at once. Adding up the bill afterwards would let all of them pass a limit that only one should.

- **Before a render,** the app prices everything that's still missing and refuses to start if the whole Reel doesn't fit in the monthly limit.
- **Before a Google or Pruna request,** it sets the price aside, so requests running side by side can't spend the same dollar ([budget.ts](../src/lib/budget.ts)).
- **After a lost answer,** it counts the request as paid and doesn't repeat it blindly, because the provider may have done the work.
- **After a crash,** it picks up video clips that were already ordered. The order is saved as soon as Pruna accepts it, along with the picture and recording it belongs to ([clips.ts](../src/lib/clips.ts)).

Finished recordings, pictures and clips are kept, so a new render only makes what changed. For a one-minute Reel drawn on the Mac, the first render took almost 26 minutes. The third version reused the pictures and took 44 seconds.

**The trade-off:** Claude's price is only known once it has answered, so the last request of the month can go slightly over the limit.

## Decision 2: write it down before sending it

If the connection drops while Instagram is publishing, the app can't tell whether the Reel is live. Sending again might post it twice. Giving up might mean it never goes out.

So the app records "publish sent" **before** it sends the request. If the answer never arrives, or the app is closed at that moment, the next step is to ask Instagram what happened. It only sends again if Instagram says the Reel isn't published ([publish.ts](../src/lib/publish.ts)). For YouTube, it asks how much of the upload arrived and continues from there.

Two more rules protect what gets posted:

- **The database allows one live post per Reel and place.** That holds even if a bug skips the app's own checks.
- **You approve one exact video.** Changing the video needs a new render and a new approval, and a scheduled post always points to the approved file.

**The trade-off:** when Instagram can't confirm either way, the app says so and asks you to check, instead of guessing.

## Decision 3: always have a second way

Every step that your own script needs has a stand-in, so a missing key or a refused clip lowers the quality instead of stopping the Reel. Without a key, extras such as sound effects are left out. Ideas are the exception, because they need Claude.

| Step | First choice | Otherwise |
| --- | --- | --- |
| Planning your script | Claude | Rules in the app |
| Voice | ElevenLabs | The Mac's own voices |
| Pictures | Nano Banana 3 | FLUX.2 klein on the Mac, then drawings by Claude |
| Movement | P-Video-2-Pro | A moving camera over the still picture |
| Music | Lyria 4 | A beat made by the app |

Claude also looks at each new Nano Banana picture before it becomes video, because a bad picture costs more once it's animated. A picture that's clearly wrong is drawn once more. After that the Reel continues, and the app reports what Claude noticed.

**The trade-off:** every step has two paths to maintain. The choice between them sits in a few small functions shared by the price estimate, the pages and the worker ([stage.ts](../src/lib/stage.ts)).

## Decision 4: SQLite as the job queue

The web app and the background worker are separate processes that share one SQLite file. There is no Redis and no queue server, because this runs on one computer for one person. The database covers what the queue needs:

- A unique index allows only one open job per Reel.
- A lock that expires after 20 seconds allows only one worker, even after a crash.
- Writing and drawing have separate lines, so a new idea doesn't wait behind a long render.

**The trade-off:** this doesn't spread across several machines. A hosted version would need Postgres and a shared file store.

## An incident: Instagram's undocumented limit

The first one-minute Reel failed on Instagram nine times. Eight of the nine attempts ended with `ProcessingFailedError`, most of them about 35 seconds after they began. The video met every limit in Meta's documentation.

- **What the logs showed:** each attempt was stored with its response and time, and the times were nearly identical. That pointed to a time limit, not a broken file.
- **What tests showed:** the result depended on length and picture size, not on file size. Uploads that Instagram needed more than about 30 seconds to process failed.
- **The fix:** the app now sends a smaller copy of longer videos and goes one size down after repeated failures. The saved video stays at 1080 × 1920 ([upload-copy.ts](../src/lib/upload-copy.ts)).

That Reel went through at 720 pixels wide. The seven Reels made since were all accepted on the first attempt.

## How it's tested

More than 90 tests cover the rules, and five more make whole Reels from start to finish. Stand-in servers play the AI services, Instagram and YouTube, so the tests need no keys, cost nothing and refuse to reach the internet.

The most useful ones break things on purpose: an answer from Instagram gets lost, the app is closed while it's sending, or it crashes halfway through a render. The test then counts the posts and the paid requests.

## Known limits

- **Quality isn't measured yet.** Claude checks pictures, but nothing scores whether a Reel is good, or whether one model writes better than another.
- **A crash needs one click.** Nothing is lost, but you have to choose "Render again".
- **Money is set aside per process.** The web app and the worker both see what was spent, but not what the other has set aside. If both send a request at the same moment, they can go slightly over.
- **It needs a Mac that's awake.** The free voices and pictures depend on macOS, and Instagram posts go out only while the app is running.
- **Reels without a character are new.** They pass the tests, but none has been made with the real services yet.

## What's next

1. Score scripts and pictures on a fixed set of examples, to compare models by quality, cost and speed.
2. Bring in views and watch time, and use them when choosing new ideas.
3. Show the time, cost and retries of every step on each Reel's page.
