# Reels Studio

Makes short Reels about any topic, from Claude's ideas or your own script, without showing you on camera. You review them, and it posts them to Instagram and YouTube Shorts at the time you pick. It runs on your Mac, and Claude is the only online AI service it uses.

| Part | Made by |
| --- | --- |
| Ideas, scripts, captions | Claude (`claude-opus-5-6`) |
| Your character and the scene pictures | FLUX.2 klein, on your Mac, at no cost |
| Drawings, if you have no character | Claude |
| Voice | The voices built into macOS |
| Beat, animation, captions, video file | This app, on your Mac |

## Start

```bash
npm install
npm run dev
```

Open http://127.0.0.1:4310. You need macOS and Node 22.12 or later.

## Set up

1. **Settings, Your Reels.** Fill in your niche, voice, timezone and usual posting time.
2. **Settings, Claude.** Paste an API key from https://platform.claude.com and set a monthly limit. The API is billed separately from a Claude subscription.
3. **Settings, Character.** Describe the character that talks in all your Reels. Making it takes a few minutes, once.
4. **Settings, Instagram.** Paste the access token from your Meta app (Instagram API, "API setup with Unified login"). It needs a professional Instagram account and permission to publish content.
5. **Settings, YouTube Shorts.** Open https://console.cloud.google.com/auth/overview/personal with the Google account that owns your channel, choose **Desktop app** and continue. Copy the client ID and secret into the app (Google shows the secret only once), turn on **YouTube Data API v3** in the same project, then sign in. A personal project needs no review by Google, and only your own account can use it.

Without Instagram connected, the app reminds you at the chosen time and gives you the video and caption to post by hand.

## Install the picture maker

```bash
npm run setup:pictures
```

This downloads about 6 GB into `.image-ai` and needs an Apple silicon Mac with 16 GB of memory and Python 3.11 or later. Without it, Claude draws the pictures. FLUX.2 klein 4B is under the Apache 2.0 license, which allows commercial use.

## Make a Reel

Get ideas, choose one, edit the script, render, watch, approve, schedule. "Regenerate with Claude" redoes one scene's text, one drawing, the character or the caption. Any change after approval needs a new approval.

### Instagram and YouTube together

When you schedule a Reel, choose what happens on each: post, don't post, or on Instagram a reminder. Both get the same video at the same time, and one failing never stops the other. If a post failed here but is live anyway, choose "It's already posted there" on its page. A Reel that is already posted in one place can still be sent to the other from its page. The Reel's title is the YouTube title, and the caption with hashtags is the description.

The app uploads to YouTube 5 minutes early as a private video with a time set, and YouTube makes it public at that time. After the upload you can't cancel it in this app, only in YouTube Studio. Unlisted and private videos are sent at the chosen time instead.

### From your own script

Open Reels, **Use my own script**, and paste it. Claude splits it into scenes and creates up to three characters, each with its own voice. The words are read exactly as written. Speaker names (`Robot:`), headings and notes in brackets guide the scenes and aren't read. Check the plan, then render. Drawing takes about 5 minutes for each character and 3 minutes for each scene.

### Reference videos

On the same page, add a video whose style you like. From a file (MP4, MOV or WebM, up to 10 minutes and 300 MB), Claude gets twelve still pictures and the timing of the cuts, not the sound. The app then deletes the video. From a YouTube link it gets only the title and cover, because YouTube doesn't let apps download videos. Claude writes down technique only, never characters, words or story.

## Know before you rely on it

- The Mac must be awake with the app running at posting time. Up to 60 minutes late it still posts. After that it marks the post as missed.
- Instagram gives up on videos that take it more than about 30 seconds to process. So the app uploads Reels over 25 seconds at 720 pixels wide and Reels over 65 seconds at 540, and goes one size smaller if that still fails. Your saved video stays 1080 wide. Around 60 seconds or less is the safest length.
- "Scheduled in this app" means only this app knows about it. "Published on Instagram" appears only after Instagram confirms.
- Check the license of the macOS voices before using them on a business account. The app shows this warning on every Reel.
- Posts are sent with Instagram's AI label and YouTube's altered or synthetic content label on.
- YouTube makes you say whether a video is made for kids. The app asks each time you schedule one.
- The monthly limit is checked before each request, so the last one can go slightly over. Costs shown are estimates.
- If a safety check declines a request, Anthropic may answer it with another Claude model (`fallbacks` in `src/lib/claude.ts`). Claude Opus 5.6 requires 30-day data retention at Anthropic.

## Data

Everything is in `.data/`: the database, videos and the encryption key. The Claude key, Instagram token and YouTube sign-in are stored encrypted. Don't share that folder.

## Code

- `src/app`: screens and server actions
- `src/worker`: runs rendering, writing and posting in the background
- `src/lib`: `claude.ts` writes and draws, `render.ts` makes the video, `publish.ts` posts to Instagram, `publish-youtube.ts` posts to YouTube, `studio.ts` holds the rules
