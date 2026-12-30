# Architecture

Reels Studio is two processes on one Mac that share a database and a media folder. The web app never does slow work itself. It adds a job, and the worker picks it up.

```mermaid
flowchart TB
  you([You, in the browser])

  subgraph mac [Your Mac]
    web["Web app<br/>Next.js, 127.0.0.1 only"]
    db[("SQLite<br/>jobs, Reels, posts,<br/>spending, encrypted keys")]
    worker["Worker<br/>writes, renders, posts"]
    media[/"Media folder<br/>pictures, voices, clips, videos"/]
    local["Local tools<br/>FLUX.2 klein, macOS voices, ffmpeg"]
  end

  posts["Instagram and YouTube Shorts"]
  ai["AI services, each optional<br/>Claude: scripts, directing, picture check<br/>Google: pictures, music, reference videos<br/>ElevenLabs: voices, sound effects<br/>Pruna: video clips, talking characters"]

  you <--> web
  web -->|adds jobs| db
  db <-->|takes jobs, saves results| worker
  worker <--> media
  worker <--> local
  worker -->|approved videos| posts
  worker <--> ai
```

The web app also calls the AI services itself for quick things: checking a key, counting tokens for a price, improving a script or playing a first line.

## Making a Reel

```mermaid
flowchart TD
  start([Idea or your own script]) --> plan["Plan scenes, cast and caption"]
  plan --> limit{"Does the whole Reel fit<br/>in the monthly limit?"}
  limit -->|no| stop([Stops before anything is bought])
  limit -->|yes| voice["Record the voices"]
  voice --> pictures["Draw characters and scenes"]
  pictures --> check{"Claude checks<br/>each new picture"}
  check -->|"clearly wrong, first time"| again["Draw it once more"]
  again --> check
  check -->|"good, or second try"| clips["Make video clips"]
  clips --> sound["Music and sound effects"]
  sound --> render["Draw 30 frames a second,<br/>encode with ffmpeg"]
  render --> verify["Check size, format, sound and captions"]
  verify --> approve{"You watch and approve"}
  approve -->|change something| limit
  approve -->|approve| post([Schedule or post now])
```

- **Voices come first.** They cost the least, and each scene and clip has to match the length of its recording.
- **Each step saves what it made.** A new render skips everything that's already there and still fits.
- **A clip belongs to its picture.** A talking clip also belongs to one recording. If either changes, only that clip is made again.
- **A refused clip doesn't stop the Reel.** The scene uses its still picture, and the Reel's page says so.

## Posting to Instagram

Each post moves through saved stages, so the worker always knows where to continue.

```mermaid
stateDiagram-v2
  state "Waiting" as waiting
  state "Container created" as container
  state "Uploaded" as uploaded
  state "Publish sent" as sent
  state "Published" as published
  state "Failed, you are told" as failed

  [*] --> waiting
  waiting --> container: 15 minutes early
  container --> uploaded: video sent
  container --> waiting: upload failed, try again
  uploaded --> waiting: processing failed, try again
  uploaded --> sent: at the chosen time, saved before sending
  sent --> published: Instagram confirms
  sent --> uploaded: Instagram says it isn't published
  waiting --> failed: after 4 tries, or over an hour late
  sent --> failed: unconfirmed for a day
  published --> [*]
  failed --> [*]
```

YouTube has its own loop, so neither service waits for the other. The app uploads a public video five minutes early as private with a time set, and YouTube makes it public. If an upload is cut off, the app asks YouTube how much arrived and sends only the rest.

While there's no clear answer after "Publish sent", the app keeps asking and sends nothing.

## What keeps it safe

| Risk | What prevents it | Where |
| --- | --- | --- |
| Two workers running at once | A lock in the database that expires after 20 seconds | [worker/index.ts](../src/worker/index.ts) |
| The same job queued twice | A unique index on open jobs | [db.ts](../src/lib/db.ts) |
| The same Reel posted twice | A unique index on live posts, and "publish sent" saved first | [db.ts](../src/lib/db.ts), [publish.ts](../src/lib/publish.ts) |
| Spending over the limit | Google and Pruna prices are set aside before each request | [budget.ts](../src/lib/budget.ts) |
| Paying again after a crash | Clip orders are saved as soon as they're accepted | [clips.ts](../src/lib/clips.ts) |
| Posting something you didn't approve | Approval belongs to one version and one file | [studio.ts](../src/lib/studio.ts) |
| Another website controlling the app | Other host names and cross-site changes are refused | [guard.ts](../src/lib/guard.ts) |
| Keys readable in the database | AES-256-GCM, with the encryption key in a separate file | [crypto.ts](../src/lib/crypto.ts) |

The reasons behind these choices, and what they cost, are in the [case study](case-study.md).
