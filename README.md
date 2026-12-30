# Reels Studio

Makes short Reels about any topic, from Claude's ideas or your own script, without showing you on camera. You review them, and it posts them to Instagram and YouTube Shorts, right away or at the time you pick. It runs on your Mac. Claude writes and directs, and you can add ElevenLabs, Google and Pruna for a better voice, pictures, music and video in which the characters act and speak.

![Four frames from finished Reels: a robot when the Sun disappears, a purple creature diving with a soda can, a sleepy Venus in space, and a lion on a throne in a Hindi story](docs/images/reels.jpg)

*Frames from four Reels made and posted with this app.*

## How it works

```mermaid
flowchart LR
  you([You]) <--> web["Web app<br/>Next.js"]
  web <--> db[("SQLite<br/>jobs, Reels, spending")]
  db <--> worker["Worker<br/>writes, renders, posts"]
  worker <--> ai["Claude, Google,<br/>ElevenLabs, Pruna"]
  worker <--> mac["Your Mac<br/>FLUX.2 klein, voices, ffmpeg"]
  worker --> posts["Instagram and<br/>YouTube Shorts"]
```

A Reel takes about 40 paid or slow steps and ends in a public post. Three decisions keep that under control:

- **Money is set aside before it's spent.** Several paid requests run at once, so each Google and Pruna request reserves its price first. Finished parts and accepted orders are saved, so a crash doesn't mean paying twice.
- **A post is written down before it's sent.** If the connection drops, the app asks Instagram what happened instead of sending again. The database allows only one live post per Reel and place.
- **Every essential step has a stand-in.** If a key is missing or a request is refused, the Reel gets simpler instead of failing.

In its first two days of use, the app made 9 Reels and posted them 17 times. Reels of about 35 seconds with talking characters took 4 to 6 minutes and cost $1.99 to $2.54 each, plus voice credits.

**Read more:** [Case study](docs/case-study.md), with the trade-offs, an Instagram failure and the known limits · [Architecture](docs/architecture.md) · [Demo outline](docs/demo.md)

## What makes each part

| Part | Made by |
| --- | --- |
| Ideas, scripts, captions, directing, checking the pictures | Claude, Sonnet 5.6 unless you pick another model in Settings. Without a key: your own script, with the scenes planned by this app |
| Characters and scene pictures | Nano Banana 3 by Google, about $0.04 each, or $0.05 for the larger ones that stay still. Without a key: FLUX.2 klein, on your Mac, at no cost |
| Characters that speak inside the scene | P-Video-2-Pro Avatar by Pruna, $0.04 or $0.06 a second. Without a key: a cut-out character in front of the picture |
| Other video clips | P-Video-2-Pro by Pruna, $0.025 to $0.075 a second. Without a key: a moving camera over the picture |
| Voice | ElevenLabs v4, one credit a character, or half that with v4 Turbo. Without a key: the voices built into macOS |
| Music | Lyria 4 by Google, $0.10 a track, shared by Reels with the same mood. Without a key: a simple beat made by this app |
| Watching reference videos on YouTube | Gemini Helium by Google, about $0.04 for a one-minute video. Without a key: no references |
| Sound effects | ElevenLabs, about 50 credits each. Without a key: none |
| Simple drawings, if you choose them for ideas or have no picture maker | Claude |
| Mixing, animation, captions, video file | This app, on your Mac |

## Start

```bash
npm install
npm run dev
```

Open http://127.0.0.1:4310. You need macOS and Node 22.12 or later.

## Set up

1. **Settings, Your Reels.** Fill in your niche, voice, timezone and usual posting time.
2. **Settings, Budget.** Set one monthly limit for Claude, Google and Pruna together. Your ElevenLabs plan is billed separately.
3. **Settings, AI services.** Paste the keys you have. None is required for Reels from your own script. Ideas and rewriting need Claude.
   - **Claude:** https://platform.claude.com. The API is billed separately from a Claude subscription.
   - **ElevenLabs:** https://elevenlabs.io/app/developers/api-keys. The key needs access to Text to Speech and Sound Effects, and to read Voices and User.
   - **Google:** https://aistudio.google.com/api-keys. Billing must be on.
   - **Pruna:** https://dashboard.pruna.ai.
4. **Settings, Character.** For Reels from Claude's ideas, Claude invents a new character each time. Describe or choose one here to use the same character every time, choose to have no character at all, or switch to Claude's simple drawings, which cost the least.
5. **Settings, Instagram.** Paste the access token from your Meta app (Instagram API, "API setup with Unified login"). It needs a professional Instagram account and permission to publish content.
6. **Settings, YouTube Shorts.** Open https://console.cloud.google.com/auth/overview/personal with the Google account that owns your channel, choose **Desktop app** and continue. Copy the client ID and secret into the app (Google shows the secret only once), turn on **YouTube Data API v3** and **YouTube Analytics API** in the same project, then sign in and leave everything ticked. A personal project needs no review by Google, and only your own account can use it.

Without Instagram connected, the app reminds you at the chosen time and gives you the video and caption to post by hand.

## Install the on-Mac picture maker

```bash
npm run setup:pictures
```

This downloads about 6 GB into `.image-ai` and needs an Apple silicon Mac with 16 GB of memory and Python 3.11 or later. Nano Banana 3 needs it too, because characters are always cut out of their background on your Mac. Without it, Claude draws the pictures. FLUX.2 klein 4B is under the Apache 2.0 license, which allows commercial use.

## Make a Reel

Get ideas, choose one, edit the script, render, watch, approve, then schedule or post now. If your voice in Settings is an ElevenLabs one, Claude picks the voice that suits each of these Reels, and you can change it on the Reel's page. "Regenerate with Claude" redoes one scene's text, one drawing, the character or the caption. Any change after approval needs a new approval.

With Google and Pruna keys, characters act and speak inside the scenes. Claude picks a shot, a feeling and an action for each scene, and you can change them. The first three, 32 to 37 seconds long, cost $1.99 to $2.54 each with their new characters. To spend about $0.90, let characters stand in front of the pictures instead (Settings, Pruna). Then only the opening and the key moments become clips, as many as you chose.

**Without a character:** a Reel can also have only a voice in the background, while every scene shows the objects and places it talks about. For your own script, choose "No character, only a voice in the background" under Characters. For Claude's ideas, choose it in Settings, Character. Your own scripts then start with it too. Every scene becomes a clip, and a Reel of 30 seconds costs about $1.30. You can switch off the clip of any scene to spend less. Several speakers keep their own voices. A finished Reel can't change between the two, but "Make another version from this script" can.

Before a picture becomes video, Claude looks at it. If something is clearly wrong, it's drawn once more. If that doesn't help, the Reel is still made and says what Claude noticed.

Each scene has a switch for video, and a field for a sound effect. The music follows the mood, gets quieter while someone speaks, and you can pick another mood or have another track composed. Before you render, the Reel's page shows what it will cost. Recordings, pictures and clips are kept, so a new render only pays for what changed. "New voice take" and "New clip" make another version.

### Instagram and YouTube together

When you schedule a Reel, choose what happens on each: post, don't post, or on Instagram a reminder. Both get the same video at the same time, and one failing never stops the other. If a post failed here but is live anyway, choose "It's already posted there" on its page. A Reel that is already posted in one place can still be sent to the other from its page. The Reel's title is the YouTube title, and the caption with hashtags is the description.

The app uploads to YouTube 5 minutes early as a private video with a time set, and YouTube makes it public at that time. After the upload you can't cancel it in this app, only in YouTube Studio. Unlisted and private videos are sent at the chosen time instead.

### Post now

An approved Reel has **Post now** next to **Schedule**, with the same choices for Instagram and YouTube. A Reel that is already scheduled has it too, and then goes out right away instead of at its time. The app asks once before it sends. Instagram and YouTube need a few minutes to process the video before it's live. If YouTube already has a scheduled video, it keeps its time, because the app can't change videos there.

### From your own script

Open Reels, **Use my own script**, and paste it or open a text or subtitle file. The page shows how it understood the script while you type: who speaks, what is read aloud, and how long it takes. Click any part to correct it. The words are read exactly as written.

- **Speakers:** `Robot:`, `Robot (excited):`, or a screenplay with names in capitals. Each of up to three characters gets a look and a voice. Let Claude choose, describe one, or reuse a character that is already drawn. Or have no character, so they are only heard.
- **Not read:** headings, `Scene 2`, times, notes in brackets, and lines such as `Visual:`, `On screen:` or `SFX:`. They guide the scenes.
- **Acting:** with an ElevenLabs voice, notes such as `(whispering)` or `[excited]` change how the next line is spoken. You can also let Claude add feeling, choose Eleven v4 Turbo for half the credits, and set how lively the voice is. "Hear the first line" plays a line with these settings and uses credits.
- **Languages:** write in Hindi, Bengali, Marathi, Telugu, Tamil, Gujarati, Urdu, Kannada, Malayalam, Odia, Punjabi or Hinglish, as well as English. Acting notes such as `(फुसफुसाते हुए)`, picture notes such as `[दृश्य: गहरा समुद्र]` and narrator names such as `कथावाचक:` work too. For a natural accent, add a voice in that language to your ElevenLabs account and choose "Refresh voices" in Settings. Among the Mac voices, only one made for the language can read its letters. For ideas from Claude, set the language in **Settings, Your Reels**.
- **Look:** art style, reference, pace, who makes the pictures, and how many scenes become video clips. These apply to this Reel only.
- **What it uses:** a table with every model, updated while you change things. Anthropic and Google count the tokens they will read, ElevenLabs gives your credit rate, and Pruna's bill gives your discount. None of these requests cost anything. No service quotes a full price in advance, so published prices are used for the rest, and the length of Claude's answer is your average so far, or a first guess. Models without a key stay visible, but can't be chosen until you add one in Settings. Until then, FLUX.2 klein draws the pictures on your Mac and the camera moves over them, also for a Reel that was set to use Nano Banana 3 or clips.
- **Without a Claude key:** the app plans the scenes on your Mac, for free. It takes each picture from your notes, such as `[Visual: a satellite above the Earth]`, or else from what is said, and picks characters and voices. It can't invent pictures the way Claude does, so notes help a lot. You can change every picture's description on the Reel's page before you render.
- **Improve it with Claude:** suggests a stronger opening, a shorter version, corrected spelling, acting notes or a dialogue. Your script changes only if you choose "Use this version".

**Plan this Reel** lets you check the plan before anything is drawn. **Plan and render** goes straight to the video, within your monthly limit. On a finished Reel, "Make another version from this script" opens the page again with the same choices. With Nano Banana 3, a one-minute Reel takes about 5 minutes. On your Mac, drawing takes about 5 minutes for each character and 3 minutes for each scene.

### Reference videos

On the same page, paste a link to a YouTube video or Short you like. Google opens the link and watches the video with its sound, so nothing is downloaded. This needs a Google key. A one-minute video costs about $0.04, and none costs more than about $0.17, because only the first 5 minutes are watched. The video has to be public, not unlisted.

The app writes down what kind of characters it has and how they look and act, the places, objects, art style, colors, camera, movement, opening, structure, pacing, on-screen text, sound and mood. You can read all of it under "What the app learned". If you say what you like about the video, those points get the most detail.

Pick the reference under "Follow a reference" for your own script, or choose "Use for ideas too" for Claude's ideas. Claude then designs new characters and places in the same spirit. It is told never to copy names, exact designs, lines or story, but check the result before you post. A character you already made keeps its look. Without a Claude key, only the art style is used.

### See how Shorts do

**Results** lists every Short the app posted, with views, likes and comments from YouTube. With YouTube Analytics API turned on, it also shows how much of each Short people watch, and the Reel's page draws where they leave, next to the words spoken at that moment. If you connected YouTube before this existed, views work right away. For the rest, turn on the API and choose **Sign in again** on the Results page.

Once 3 Shorts have 100 views each and watch figures, Claude sees how your last 10 did when it thinks up ideas and writes them. "What Claude sees" shows the exact text, and "Stop using results" turns it off. Your own scripts are never changed by it. Instagram's results aren't read yet.

- Views are checked every 15 minutes for new Shorts, and once a day after two weeks. Watch figures are two to three days behind at YouTube.
- YouTube counts a view as soon as a Short starts playing. "Engaged views" are those that went on.
- YouTube shows no curve until enough people have watched, and has no "viewed or swiped away" figure for apps.
- YouTube's rules want saved figures refreshed or deleted within 30 days. The app deletes any it couldn't refresh for 29 days, and all of them when you disconnect YouTube.

## Know before you rely on it

- The Mac must be awake with the app running at posting time. Up to 60 minutes late it still posts. After that it marks the post as missed.
- Instagram gives up on videos that take it more than about 30 seconds to process. So the app uploads Reels over 25 seconds at 720 pixels wide and Reels over 65 seconds at 540, and goes one size smaller if that still fails. Your saved video stays 1080 wide. Around 60 seconds or less is the safest length.
- "Scheduled in this app" means only this app knows about it. "Published on Instagram" appears only after Instagram confirms.
- Apple licenses the macOS voices for personal, non-commercial use. The app shows a warning on every Reel that uses one. ElevenLabs' paid plans allow commercial use.
- Posts are sent with Instagram's AI label and YouTube's altered or synthetic content label on.
- YouTube makes you say whether a video is made for kids. The app asks each time you schedule one.
- The monthly limit is checked before each request. Pictures and clips stop before the limit. The last Claude request can go slightly over. Costs shown are the app's own estimates.
- If Pruna declines or fails a clip, the scene uses its still picture and the Reel says so.
- Pruna requires a clear AI label on posts. The app sets it on Instagram and YouTube. If you post by hand, set it yourself.
- If a safety check declines a request, Anthropic may answer it with another Claude model (`fallbacks` in `src/lib/claude.ts`). Claude Haiku 5.5 has no such stand-in. Claude Opus 5.6 and Fable 5.2 require 30-day data retention at Anthropic.
- Google and ElevenLabs set their own rules for using music and sound effects commercially. Check the terms of your plan before you rely on them.

## Data

Everything is in `.data/`: the database, videos and the encryption key. All keys, the Instagram token and the YouTube sign-in are stored encrypted. Don't share that folder.

## Code

- `src/app`: screens and server actions
- `src/worker`: runs rendering, writing and posting in the background
- `src/lib`: `script.ts` reads your own scripts, `plan.ts` plans them without Claude, `claude.ts` writes and draws, `elevenlabs.ts` and `narrate.ts` speak, `google.ts` and `pictures.ts` make pictures, `pruna.ts` and `clips.ts` make video clips, `stage.ts` decides how a scene is put together, `sound.ts` and `audio.ts` make music and effects, `models.ts` lists the Claude models, `prices.ts` asks the services what a script will need, `budget.ts` keeps the limit, `render.ts` makes the video, `publish.ts` posts to Instagram, `publish-youtube.ts` posts to YouTube, `results.ts` reads how Shorts do and tells Claude, `studio.ts` holds the rules
- `tests`: see below

## Tests

```bash
npm run typecheck
npm test
npm run test:e2e
```

`npm test` takes a few seconds. It covers reading scripts, the monthly limit, approvals, scheduling, prices, saved keys, and posting to Instagram and YouTube when something goes wrong: a lost answer, a dropped upload, a crash while sending. A post must never go out twice.

`npm run test:e2e` takes about a minute. It makes whole Reels with the real worker and video encoder, checks the finished files, and force-quits the worker halfway to see that nothing is paid for twice.

Neither needs keys, costs money or touches your Reels. Every test gets its own empty data folder, and small servers on this computer stand in for Claude, Google, ElevenLabs, Pruna, Instagram and YouTube (`tests/standins`). They answer the way those services are documented, so they can't show that a real service has changed.

GitHub runs all of this, and a production build, for every pull request and every push to `main` or `develop`.
