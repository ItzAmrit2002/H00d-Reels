# Reels Studio

Makes short Reels about any topic, from Claude's ideas or your own script, without showing you on camera. You review them, and it posts them to Instagram and YouTube Shorts, right away or at the time you pick. It runs on your Mac. Claude writes, and you can add ElevenLabs, Google and Pruna for a better voice, pictures and video clips.

| Part | Made by |
| --- | --- |
| Ideas, scripts, captions | Claude (`claude-opus-5-6`) |
| Your character and the scene pictures | Nano Banana 3 by Google, about $0.04 each. Without a key: FLUX.2 klein, on your Mac, at no cost |
| Video clips from chosen pictures | P-Video-2-Pro by Pruna, $0.025 to $0.075 a second. Without a key: a moving camera over the picture |
| Voice | ElevenLabs v4, one credit a character, or half that with v4 Turbo. Without a key: the voices built into macOS |
| Drawings, if you have no character | Claude |
| Beat, animation, captions, video file | This app, on your Mac |

## Start

```bash
npm install
npm run dev
```

Open http://127.0.0.1:4310. You need macOS and Node 22.12 or later.

## Set up

1. **Settings, Your Reels.** Fill in your niche, voice, timezone and usual posting time.
2. **Settings, Budget.** Set one monthly limit for Claude, Google and Pruna together. Your ElevenLabs plan is billed separately.
3. **Settings, AI services.** Paste the keys. Only Claude is required.
   - **Claude:** https://platform.claude.com. The API is billed separately from a Claude subscription.
   - **ElevenLabs:** https://elevenlabs.io/app/developers/api-keys. The key needs access to Text to Speech, and to read Voices and User.
   - **Google:** https://aistudio.google.com/api-keys. Billing must be on.
   - **Pruna:** https://dashboard.pruna.ai.
4. **Settings, Character.** Describe the character that talks in all your Reels, or choose one you already have. Without one, Claude draws simple pictures and nothing becomes a video clip.
5. **Settings, Instagram.** Paste the access token from your Meta app (Instagram API, "API setup with Unified login"). It needs a professional Instagram account and permission to publish content.
6. **Settings, YouTube Shorts.** Open https://console.cloud.google.com/auth/overview/personal with the Google account that owns your channel, choose **Desktop app** and continue. Copy the client ID and secret into the app (Google shows the secret only once), turn on **YouTube Data API v3** in the same project, then sign in. A personal project needs no review by Google, and only your own account can use it.

Without Instagram connected, the app reminds you at the chosen time and gives you the video and caption to post by hand.

## Install the on-Mac picture maker

```bash
npm run setup:pictures
```

This downloads about 6 GB into `.image-ai` and needs an Apple silicon Mac with 16 GB of memory and Python 3.11 or later. Nano Banana 3 needs it too, because characters are always cut out of their background on your Mac. Without it, Claude draws the pictures. FLUX.2 klein 4B is under the Apache 2.0 license, which allows commercial use.

## Make a Reel

Get ideas, choose one, edit the script, render, watch, approve, then schedule or post now. "Regenerate with Claude" redoes one scene's text, one drawing, the character or the caption. Any change after approval needs a new approval.

Each scene has a switch for a video clip. The app turns on the opening and the key moments, as many as you chose in Settings. Before you render, the Reel's page shows what it will cost. Recordings, pictures and clips are kept, so a new render only pays for what changed. "New voice take" and "New clip" make another version.

### Instagram and YouTube together

When you schedule a Reel, choose what happens on each: post, don't post, or on Instagram a reminder. Both get the same video at the same time, and one failing never stops the other. If a post failed here but is live anyway, choose "It's already posted there" on its page. A Reel that is already posted in one place can still be sent to the other from its page. The Reel's title is the YouTube title, and the caption with hashtags is the description.

The app uploads to YouTube 5 minutes early as a private video with a time set, and YouTube makes it public at that time. After the upload you can't cancel it in this app, only in YouTube Studio. Unlisted and private videos are sent at the chosen time instead.

### Post now

An approved Reel has **Post now** next to **Schedule**, with the same choices for Instagram and YouTube. A Reel that is already scheduled has it too, and then goes out right away instead of at its time. The app asks once before it sends. Instagram and YouTube need a few minutes to process the video before it's live. If YouTube already has a scheduled video, it keeps its time, because the app can't change videos there.

### From your own script

Open Reels, **Use my own script**, and paste it or open a text or subtitle file. The page shows how it understood the script while you type: who speaks, what is read aloud, and how long it takes. Click any part to correct it. The words are read exactly as written.

- **Speakers:** `Robot:`, `Robot (excited):`, or a screenplay with names in capitals. Each of up to three characters gets a look and a voice. Let Claude choose, describe one, or reuse a character that is already drawn.
- **Not read:** headings, `Scene 2`, times, notes in brackets, and lines such as `Visual:`, `On screen:` or `SFX:`. They guide the scenes.
- **Acting:** with an ElevenLabs voice, notes such as `(whispering)` or `[excited]` change how the next line is spoken. You can also let Claude add feeling, choose Eleven v4 Turbo for half the credits, and set how lively the voice is. "Hear the first line" plays a line with these settings and uses credits.
- **Look:** art style, reference, pace, who makes the pictures, and how many scenes become video clips. These apply to this Reel only.
- **Improve it with Claude:** suggests a stronger opening, a shorter version, corrected spelling, acting notes or a dialogue. Your script changes only if you choose "Use this version".

**Plan this Reel** lets you check the plan before anything is drawn. **Plan and render** goes straight to the video, within your monthly limit. On a finished Reel, "Make another version from this script" opens the page again with the same choices. With Nano Banana 3, a one-minute Reel takes about 5 minutes. On your Mac, drawing takes about 5 minutes for each character and 3 minutes for each scene.

### Reference videos

On the same page, add a video whose style you like. From a file (MP4, MOV or WebM, up to 10 minutes and 300 MB), Claude gets twelve still pictures and the timing of the cuts, not the sound. The app then deletes the video. From a YouTube link it gets only the title and cover, because YouTube doesn't let apps download videos. Claude writes down technique only, never characters, words or story.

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
- If a safety check declines a request, Anthropic may answer it with another Claude model (`fallbacks` in `src/lib/claude.ts`). Claude Opus 5.6 requires 30-day data retention at Anthropic.

## Data

Everything is in `.data/`: the database, videos and the encryption key. All keys, the Instagram token and the YouTube sign-in are stored encrypted. Don't share that folder.

## Code

- `src/app`: screens and server actions
- `src/worker`: runs rendering, writing and posting in the background
- `src/lib`: `script.ts` reads your own scripts, `claude.ts` writes and draws, `elevenlabs.ts` and `narrate.ts` speak, `google.ts` and `pictures.ts` make pictures, `pruna.ts` and `clips.ts` make video clips, `budget.ts` keeps the limit, `render.ts` makes the video, `publish.ts` posts to Instagram, `publish-youtube.ts` posts to YouTube, `studio.ts` holds the rules
