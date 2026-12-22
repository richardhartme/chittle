# Chittle — Product & Technical Spec

A web app for interview practice and story rehearsal. Speakers save their background and Target Roles, organise a personal STAR Story Bank with competency coverage tracking, and record themselves answering interview questions on video or audio only. Each recording is saved to a private library and **assessed automatically**: it's transcribed, scored out of 1000 across seven dimensions (including Substance & Role Fit), given an Interviewer Bar Signal, written coaching feedback, and likely follow-up questions to drill immediately. A dashboard tracks scores over time.

Terms used here are defined in [GLOSSARY.md](GLOSSARY.md). Key decisions are in [docs/adr](docs/adr).

## Audience

Job seekers preparing for interviews across seniority levels — behavioural loops, intro pitches, opinion/case discussions, and project or technical walkthroughs.

## Core user flow

1. User signs in with a magic link.
2. Optionally, the speaker saves their reusable **Speaker profile** (pasted Resume / Background) and creates one or more **Target Roles**, each extracting an editable **Role Brief** mapped to the shared competency taxonomy.
3. Optionally, the speaker builds their personal **STAR Story Bank** (from scratch or by promoting strong recordings) and filters it by a Target Role to inspect the **Coverage Matrix** for zero-story gaps.
4. On Practise setup, the speaker picks an interview **category** (Behavioural, Intro & Pitch, Opinion / Case, or Project / Technical Walkthrough), optionally selects a **Target Role** (or "General interview") and/or attaches a **Story** from their Story Bank.
5. The app serves a **topic** (interview question) for that category. The speaker can ask for **another topic** (generating private role-tailored questions when a Target Role is selected), choose one from the list, or write a **custom topic** of their own.
6. Speaker picks a **speaking time** of 2, 5 or 10 minutes, or unlimited, and chooses to record **video and audio** or **audio only**, then continues to the record page. Setup never turns on the camera or microphone.
7. The record page asks only for the devices the chosen mode needs and shows a camera preview or a microphone level meter. When a **Story** is attached, a collapsible **Cue card** shows its core S/T/A/R bullets with a single "Show / Hide notes" toggle usable before and during recording. The speaker prepares for as long as they like, then presses **Start recording**.
8. While recording, the speaking time counts down. At zero it flashes, then counts the overtime. With unlimited time it counts up instead. It never stops the recording: the speaker stops when they've finished.
9. The recording is uploaded and saved to the speaker's private library (linked to the chosen Target Role and Story, if any), and the speaker lands on its results page.
10. If the speaker has entered their provider keys, the recording is **assessed in the background**. The results page shows "Analysing…" and fills in when it's done.
11. Speaker reviews the 1000-point score, **Interviewer Bar Signal**, feedback, coach insights and **Likely follow-up questions**. From there they can click **Practise this follow-up** to drill a follow-up immediately, **Save to Story Bank** on an unlinked recording to promote it into a reusable Story, or **Practise this topic again** to retake.

## Features

### Interview question types & topics

- Chittle pivots cleanly to four interview-only categories (starting from a clean database slate that removes legacy general-speaking categories, topics and recordings). Each category has an interview-appropriate **framework** that answers are judged against:

| Category                        | Framework                                                                           | Code key                    |
| ------------------------------- | ----------------------------------------------------------------------------------- | --------------------------- |
| Behavioural                     | STAR: Situation, Task, Action, Result                                               | `star`                      |
| Intro & Pitch                   | Present / Past / Future: Present, Past, Future / Why this role                      | `present_past_future`       |
| Opinion / Case                  | PREP: Point, Reason, Example, Point restated                                        | `prep`                      |
| Project / Technical Walkthrough | Context / Trade-offs / Execution / Outcome: Context, Trade-offs, Execution, Outcome | `context_tradeoffs_outcome` |

- **Shared Core Competency Taxonomy**: a static, version-controlled list of 10 universal interview competencies referenced by both Role Briefs and Stories so coverage matching is instant, deterministic and requires zero LLM calls:
  - `ownership` — Ownership & Accountability
  - `conflict` — Conflict & Disagreement
  - `failure` — Failure & Learning
  - `leadership` — Leadership & Influence
  - `ambiguity` — Ambiguity & Trade-offs
  - `technical_depth` — Technical / Domain Depth
  - `execution` — Execution under Pressure
  - `collaboration` — Cross-team Collaboration
  - `impact` — User & Business Impact
  - `growth` — Growth, Feedback & Mentoring
- Three topic sources, all organised by category:
  - **Predefined** interview questions, seeded into the database across all four categories (e.g. Behavioural → "Tell me about a time you disagreed with a technical or product decision").
  - **AI-generated** questions:
    - For general practice (no Target Role attached), produced on demand by the Claude API (small, cheap model) using the **server's** API key and shared across speakers.
    - When a **Target Role** is selected, generated using that role's Role Brief (seniority, priority competencies, bar notes) and optional Speaker profile context, and stored as **private user-owned topics** so resume or job-description details never leak to other speakers.
  - **Custom** topics, written by a speaker on the setup page or created automatically via **Practise this follow-up**. Custom topics are private to the speaker who created them.
- **Custom topics**:
  - "Write your own topic" opens a field. The text is trimmed and must be 3–300 characters; nothing else checks it. "Use this topic" saves it in the chosen category straight away and selects it.
  - Each one is judged against its category's framework, like any other topic.
  - Every submission makes a new topic, even when the text matches an existing one.
  - The setup page's Topic list shows the speaker's own Custom topics in the category first (excluding Story free-rehearsal topics and private role-tailored generated topics), newest first, under "Your topics", then the shared ones under "All topics" (each list capped at 200).
  - Private topics are never served to other speakers and never shown to the shared topic generator.
  - No other user can reach a private topic: the topic list, choosing by id, the setup prefill, the record page and the upload all treat another user's private topic as unknown.
  - Deleting the account deletes all of the speaker's private topics.
- Each speaker's **seen topics are tracked**; picking and generation exclude topics the speaker has already seen, so questions don't repeat.
- Topic requests and creation are rate-limited per speaker (`POST /api/topics/next` at 30 requests per minute, shared AI topic generation at 1 batch per 5 minutes per category, and `POST /api/topics` at 20 custom topics per 10 minutes).

### Speaker Profile & Target Roles

- **Speaker profile**: one reusable plain-text or Markdown Resume / Background per speaker, private to their account, so career history doesn't have to be re-entered for every application.
- **Target Roles**: speakers can create, edit and delete multiple Target Roles, each with a job title, optional company, seniority level, pasted job description and an editable **Role Brief**.
- **Role Brief**: structured summary containing:
  - `seniorityLevel`
  - An ordered list of 4–6 priority competencies from the shared core taxonomy, each with a one-line role-specific `barNote`
  - Optional `summary`
- **Extraction & BYOK ([ADR 0002](docs/adr/0002-per-user-provider-keys.md))**:
  - Saving a Target Role automatically extracts its Role Brief using the speaker's own encrypted **Anthropic** provider key — never falling back to a server key.
  - Every field of the extracted Role Brief is editable, and the speaker can re-extract if they update the job description.
  - If the speaker has not saved an Anthropic key yet, saving a Target Role still succeeds with a manual/empty Role Brief so they can pick seniority, competencies and bar notes directly without being blocked.
- **Practice & Library integration**:
  - Practice setup lets the speaker attach any saved Target Role or choose "General interview".
  - Each recording remembers its `target_role_id`, and the Library can be filtered by Target Role.
  - Deleting a Target Role keeps existing recordings intact with `target_role_id` set to null.
- Strictly private: another speaker's profile or Target Role ID is always treated as not found.

### Personal STAR Story Bank & Coverage Matrix

- **Story Bank (`/stories`)**: a dedicated private library of reusable personal **Stories**.
- Each **Story** holds:
  - `title`
  - Lightweight core **S / T / A / R** bullet notes (`situation`, `task`, `action`, `result`) — one set of core facts rather than per-question scripts, so speakers practise adapting the same experience on their feet
  - **Competency tags** drawn from the 10-item shared core taxonomy
  - **Readiness status**: `draft` (Draft), `practising` (Practising) or `ready` (Interview-ready)
- **Competency Coverage Matrix**:
  - Filtering the Story Bank by any saved Target Role displays an instant, deterministic Coverage Matrix (zero LLM calls) showing each required competency from the Role Brief, its role-specific bar note, matching Stories (with take count and best score), and highlighted **zero-story gaps**.
  - Every zero-story gap offers one-click **Add a story** (pre-tagged with that competency) and **Practise a question** actions.
- **Rehearsal, angles & linking**:
  - Speakers can start rehearsing a Story directly from its detail page, or optionally attach any Story to any interview question on Practice setup to test how it answers a different angle.
  - A Story's detail page (`/stories/[id]`) lists all linked recordings labelled by the question/angle they answered (or free rehearsal) with scores over time.
- **Promoting a recording**:
  - On any unlinked recording's results page, **Save to Story Bank** pre-fills a new Story draft (title, S/T/A/R bullets derived from the assessment's ideal version or transcript, and suggested shared-taxonomy competency tags) for the speaker to review and edit before saving, then links the recording's `story_id`.
- **Safe deletion**:
  - Deleting a recording detaches it without deleting the Story; deleting a Story keeps linked recordings intact with `story_id` set to null.

### Recording & Cue cards

- Two modes, chosen on the setup page: **video and audio**, or **audio only**. The setup page remembers the last choice in the browser (`localStorage`); a mode in the URL takes priority.
- Recorded via `MediaRecorder`. Video mode shows a camera preview before and during recording; audio-only mode asks for the microphone alone and shows a live level meter.
- **Cue cards**: when a recording session has an attached `storyId`, the record page verifies ownership and renders a compact collapsible Cue card showing the Story's core S/T/A/R bullets, controlled by a single **Show / Hide notes** toggle. The toggle works both during prep and while recording without interrupting media capture.
- There's no prep timer: preparation is however long the speaker waits before pressing Start recording.
- The speaking time counts down, flashes at zero, then shows the overtime (e.g. "+0:23"). With unlimited time it counts up from 0:00. It never cuts the speaker off; the alert is visual only, so nothing is added to the recording.
- Store whatever format the browser produces (WebM on Chrome/Firefox, MP4 on Safari, for both video and audio) and record its MIME type. Whether a recording is audio only or video is derived from that MIME type. Transcoding is out of scope.
- Uploads are capped at 250 MiB by default (configurable via `MAX_RECORDING_BYTES`, returning HTTP 413 when exceeded) and 24 hours (`86_400` seconds) in duration, and rate-limited to 10 uploads per 10 minutes per speaker.

### Library

- Private list of the speaker's recordings with topic, date, duration, an Audio or Video label, Target Role (when attached), and the score once assessed.
- Filterable by Target Role.
- Audio-only recordings play in an audio player.
- Playback and delete. Deleting removes the file from disk **and** the database rows (including the transcript and assessment), without deleting any linked Story or Target Role.

### Provider keys

- Assessment and Role Brief extraction run on the speaker's own **Deepgram** key (transcription) and **Anthropic** key (scoring, feedback and Role Brief extraction), entered on the Account page. There's no fallback to server keys ([ADR 0002](docs/adr/0002-per-user-provider-keys.md)).
- Keys are checked with a test call when saved, stored encrypted (AES-256-GCM under `ENCRYPTION_KEY`), shown only masked (last four characters), and can be replaced or removed. Key validation checks are rate-limited to 10 per 10 minutes per speaker.

### Assessment

How a recording is assessed is described in [ADR 0001](docs/adr/0001-deepgram-transcripts-and-hybrid-scoring.md) and [ADR 0003](docs/adr/0003-assessments-run-in-after-with-stale-recovery.md).

**Pipeline**

1. After upload, if the speaker has both keys, an assessment starts in the background (`after()`).
2. **Transcribe**: the stored file is sent to Deepgram (Nova-3, English, filler words kept, punctuation on). The transcript, with every word's timing and confidence, is stored.
3. **Measure**: code calculates the measured dimensions and statistics from the words.
4. **Judge**: Claude (`claude-opus-5-5`, fixed) receives the transcript, the topic, the category's framework, the measured metrics, the speaker's 20 most recent focus votes (kept even when a re-assess drops their area), plus (when attached) the Target Role Brief & Speaker profile and/or the attached Story's title and core S/T/A/R bullets. It returns structured JSON: the judged dimension scores, the **Interviewer Bar Signal** and rationale, all feedback text, the overview, strengths, areas to improve, coach insights, the ideal version, and 2–3 **Likely follow-up questions**. When a Story is attached, Claude also evaluates how well the speaker framed and adapted that Story to answer the specific question asked (flagging canned or off-angle recitation or missing key metrics from their notes). Feedback is in British English, and accent never lowers a score.
5. **Store** the assessment with its scoring version, then refresh the speaker's progress insight.

**Status**: pending, done or failed. A pending assessment older than about 5 minutes counts as failed. Failed assessments show the error and a **Retry** button. Unassessed recordings (no keys, or recorded before assessment existed) show an **Assess** button, or a link to the Account page when keys are missing. Done assessments offer **Re-assess**, which re-runs the judging step on the stored transcript and replaces the result.

**Score (out of 1000)**

| Dimension            | Max | Sub-scores                                                                                  | Source                          |
| -------------------- | --- | ------------------------------------------------------------------------------------------- | ------------------------------- |
| Substance & Role Fit | 200 | Specificity & Ownership 70, Measurable Impact 65, Role & Question Fit 65                    | Claude                          |
| Shape                | 200 | Logical Sequence 40, Transitions 40, Signposting 40, Opening Quality 40, Closing Quality 40 | Claude                          |
| Brevity              | 150 | Word Choice 50, Word Economy 50, Sentence Length 50                                         | Claude                          |
| Conviction           | 100 | Hedging Frequency 50, Assertiveness 50                                                      | Claude                          |
| Clarity              | 125 | Word Clarity 125                                                                            | Code (Deepgram word confidence) |
| Fluency              | 125 | Filler Frequency 125                                                                        | Code                            |
| Rhythm               | 100 | Pause Timing 50, Words per Minute 50                                                        | Code                            |

Substance & Role Fit, Shape, Brevity and Conviction (650 points) are shown under **"What you said"**, and Clarity, Fluency and Rhythm (350 points) under **"How you said it"**. Total maximum is 1000.

- **Substance & Role Fit**: when a Target Role is attached, evaluates specificity, personal ownership (vs. vague "we"), measurable impact, and alignment with the Target Role's seniority bar and competencies (plus Story framing/adaptation when a Story is attached). When practising a General interview without a Target Role, evaluates general interview substance (specificity, personal ownership, measurable outcomes, and question fit).
- **Shape** is judged against the category's interview framework.
- Uptalk isn't scored (it needs pitch analysis, which is a future enhancement).

**Interviewer Bar Signal**

- Shown alongside the 1000-point score: **Exceeds bar** (`exceeds_bar`), **Meets bar** (`meets_bar`), or **Below bar** (`below_bar`), paired with a concise plain-English rationale anchored to the Target Role's seniority bar (or the general interview bar when no Target Role is attached).

**Likely follow-up questions**

- 2–3 probing questions grounded in gaps, vague claims or interesting threads from the speaker's actual transcript.
- Each follow-up has a one-click **Practise this follow-up** action that creates a private custom topic in the recording's category and opens practice setup/recording with `topicId`, `targetRoleId`, `storyId` and `mode` pre-filled.

**Statistics shown alongside the scores**

- Brevity: words, sentences, average sentence length (with a ≤20 / 21–30 / >30 band), long sentences, redundant phrases.
- Conviction: hedge total, hedges per minute, duration, and a breakdown by hedge phrase.
- Fluency: filler total, fillers per minute, duration, and a breakdown by filler word.
- Clarity: clarity percentage and the number of flagged (unclear) words.
- Rhythm: average WPM, standard deviation, range, WPM over time, and Active, Baseline and Overall WPM on banded scales. Active and Baseline bands are <140, 140–180, 180–220 (ideal), 220–260, >260. Overall bands are <100, 100–130, 130–160 (ideal), 160–190, >190. Also a pace-variation chart of each stretch of speech against the baseline, with rush and drag thresholds.

**Feedback**

- Each dimension has a summary paragraph, and each sub-score has its own feedback.
- **Overview**, **strengths** and **areas to improve**. Each area to improve takes a **focus vote** (thumbs up: "I want to work on this", thumbs down: "not useful"). Votes are given to later assessments and to the progress insight.
- **Coach insights**: a short summary of the one change that would help most, "Your order" (the answer's points in the order spoken) against a "Better order" with an explanation, "Try opening with", and "Shorter ways to say it" (original sentence, shorter version, words saved).
- **Ideal version**: the speaker's answer rewritten in the category's framework, one section per framework step.

### Results page (`/library/[id]`)

- Player (video uses the browser's controls; audio has the app's own: play/pause, a seek bar with the time, mute and volume, which phones leave to their own buttons), **Interviewer Bar Signal** with rationale, coach insights card, score composition bar (each of the seven dimensions' share of 1000), seven dimension cards under "What you said" and "How you said it", overview, strengths, areas to improve, **Likely follow-up questions** (each with **Practise this follow-up**), and the transcript as plain text.
- Clicking a dimension card opens a drawer (native `<dialog>`) with its sub-scores, "View feedback" toggles, statistics and charts. A "Coach insights" card above the score shows the summary and opens a drawer with the coach insights and the ideal version.
- When `storyId` is null, offers **Save to Story Bank** to promote the recording into a pre-filled Story draft.
- A "Practise this topic again" link under the date opens setup with the same topic, Target Role, Story and mode filled in, and the timed speaking time nearest the recording's length.
- When the speaker has an earlier assessed recording of the topic, the results show its score and the change beside the total (linking to it), and each dimension card shows its change.
- Retry or Assess as described above. Once assessed, Re-assess sits at the foot of the page, above Delete, each in its own card.

### Landing page (signed-out home, `/`)

- Focused entirely on interview preparation and story rehearsal: explains what Chittle does, the interview workflow (set your Target Role & Story Bank, record your answer with optional cue cards, get role-calibrated feedback and follow-up probes), and what's scored across the seven dimensions under "What you said" and "How you said it".
- Follows one sample answer from first attempt to retake: its transcript marked up beside its seven scores, then four steps (Prepare, Record, Tighten, Retake), each beside an illustration. The illustrations are drawn in code, not screenshots, and labelled as a sample. The words and judged scores are the demo account's (`npm run db:seed-demo`); the measured scores are illustrative.
- Has its own layout, in `src/app/_landing/landing.css`, on the app's shared look (see Look).
- Says under the headline that Chittle is free to use, and that speakers pay Deepgram and Anthropic directly for assessment.
- Answers common questions, including what Chittle costs, that assessment and Role Brief extraction run on the speaker's own Deepgram and Anthropic keys, who can see recordings, where they're sent and what deleting removes, mentions the dashboard, then ends with a second "Get started with email" button.

### Dashboard (signed-in home, `/`)

- Average score and a stacked bar chart of recent scores across all seven dimensions (including Substance & Role Fit), filterable by dimension (all, or one) and range (last 7, last 30 or all practices).
- The **progress insight**: a coaching observation across the speaker's last ~10 assessments, which takes their focus votes into account. It's regenerated after each assessment and stored, so the dashboard never waits on Claude.
  - It's shown in a "Coach's insight" card, with "Updated <relative time>", once the speaker has any recordings.
  - With fewer than 2 assessments, the card says "Your coach's insights appear after a couple of practices."
  - With 2 or more assessments but no stored insight yet (for example, when writing it failed), it says "Your coach's insight appears after your next practice."
- A prominent link to practise.

### Authentication

- Passwordless **magic link** by email. Magic-link requests are rate-limited per IP (15 per 15 minutes) and per email address (5 per 15 minutes).
- In development, magic links are logged to the console. In production, sent through Resend.
- Sessions stored in the database, delivered via an HTTP-only cookie.

### Account

- Provider keys (see above).
- Deleting an account removes all of the speaker's data (including profile, Target Roles, Stories, private topics, recordings, transcripts, assessments and keys) and recording files.

### Navigation

- Signed out, the header links to the landing page's **How it works**, **Scoring** and **Questions** sections and to **Sign in**.
- Signed in, the header links to **Home**, **Practise**, **Stories**, **Roles**, **Library** and **Account**, and offers **Sign out**.
- On narrow screens (720px and below) the links fold behind a menu button, which opens them in a panel under the header. The panel closes on a link, Escape, a tap outside it, or a change of page.

### Look

- One typeface (Schibsted Grotesk), black ink on white, 2px outlines and flat colour panels in lilac, mint, yellow and coral. Anything that opens or acts lifts onto a hard shadow on hover.
- Speech-bubble characters stand for the interview panel: around the landing page's headline, on the dashboard, and giving the Interviewer Bar Signal. They're decorative (`src/components/illustrations.tsx`). The yellow one in glasses is Chittle's mark, in the header and the browser icons.
- Colour carries meaning on the results and Story Bank pages: mint for exceeding the bar, covered competencies and ready Stories; lilac for meeting the bar; coral for below it; yellow for coach insights, cue cards and Stories being practised. Competency gaps have a dashed outline. The words always say it too.
- The colour roles are at the top of `src/app/globals.css`. Panels keep their colours in the dark theme.
- See `docs/design-language.md` for the codified design language, component primitives, accessibility rules, and pre-ship UI checklist.

### Theme

- A button at the right of the header, on every page and signed out too, cycles the colour theme: Light, Dark, System (follows the device). Light is the default. Its icon shows the current one. On a narrow screen, it moves to the foot of the menu, with the current theme's name beside the icon.
- The choice is kept in the browser (`localStorage`), not the account, and an inline script applies it before the page paints, so there's no flash of the other theme.

## Out of scope (planned later)

- Live turn-by-turn conversational AI interviews (real-time voice streaming, WebSockets/WebRTC, TTS playback, mid-session probing).
- Timed Mock Interview Playlist (multi-question back-to-back rehearsal with consolidated hiring debrief).
- PDF / DOCX resume parsing or job-board URL scraping (v1 uses plain-text / Markdown paste).
- Per-angle sub-notes on Stories (each Story holds one lightweight set of core S/T/A/R bullets; angle-specific framings live in the linked recordings and their assessments).
- Archiving or migrating legacy general-speaking recordings (clean database slate is accepted).
- Uptalk detection (pitch analysis of the audio).
- Body language or any analysis of the video picture.
- Synced clickable transcripts (plain-text transcript display remains unchanged).
- Sharing recordings or results with coaches/friends.
- Streaks, XP or other gamification.
- Languages other than English.
- Transcoding to a single format.
- Cloud object storage (S3/R2).
- Usage limits, quotas, payments.
- Mobile-optimised experience (desktop web first, free).

## Technical design

| Concern         | Choice                                                                     |
| --------------- | -------------------------------------------------------------------------- |
| Framework       | Next.js (App Router), TypeScript, full-stack                               |
| UI              | React; charts are hand-built SVG                                           |
| Database        | Postgres from the start                                                    |
| ORM             | Drizzle ORM with SQL migrations                                            |
| Auth            | Custom magic link + DB-backed sessions                                     |
| Email           | Console in dev, Resend in production                                       |
| Topics LLM      | Claude API (small model, server key for shared; private for role-tailored) |
| Role Brief LLM  | Claude API, structured outputs (speaker's Anthropic key)                   |
| Transcription   | Deepgram Nova-3 (speaker's key)                                            |
| Assessment LLM  | Claude API, `claude-opus-5-5`, structured outputs (speaker's key)          |
| Background work | Next `after()` with stale-pending recovery                                 |
| File storage    | Local disk behind a `Storage` interface (swap for S3/R2 later)             |

### Data model

- `users` — id, email (unique), created_at
- `magic_links` — id, user_id/email, token_hash, expires_at, consumed_at
- `sessions` — id, user_id, token_hash, expires_at
- `speaker_profiles` — user_id (PK), resume_text, updated_at
- `target_roles` — id, user_id, title, company (nullable), seniority_level, job_description, role_brief (JSON: `seniorityLevel`, ordered `competencies` of 4–6 `{ competencyId, barNote }`, optional `summary`), created_at, updated_at
- `stories` — id, user_id, title, situation, task, action, result, competencies (JSON/array constrained to shared-taxonomy competency IDs), readiness (`draft` | `practising` | `ready`), created_at, updated_at
- `categories` — id, slug, name, framework (`star` | `present_past_future` | `prep` | `context_tradeoffs_outcome`)
- `topics` — id, category_id, text, source (`predefined` | `generated` | `custom`), user_id (the author/owner of a custom or private role-tailored topic, null for shared topics), created_at; shared topics' text unique per category
- `user_seen_topics` — user_id, topic_id, seen_at (PK on both)
- `recordings` — id, user_id, topic_id, target_role_id (nullable, `ON DELETE SET NULL`), story_id (nullable, `ON DELETE SET NULL`), storage_key, mime_type, size_bytes, duration_seconds, created_at
- `provider_keys` — user_id, provider (`deepgram` | `anthropic`), encrypted_key, key_hint, updated_at (PK on user_id and provider)
- `transcripts` — recording_id (PK), text, words (JSON: word, punctuated word, start, end, confidence), audio_seconds, created_at
- `assessments` — recording_id (PK), status (`pending` | `done` | `failed`), started_at, completed_at, error, scoring_version, total_score, one score column per dimension (including `substance_score`), result (JSON: sub-scores, feedback, statistics, `barSignal`, `barRationale`, `followUpQuestions`, coach insights, ideal version)
- `focus_votes` — id, user_id, recording_id, area (the area-to-improve text), vote (`up` | `down`), created_at; unique on recording_id and area
- `progress_insights` — user_id (PK), text, generated_at

All rows referencing a recording or user cascade on delete, except `recordings.target_role_id` and `recordings.story_id` which set to null so deleting a Target Role or Story preserves practice history.

### Storage interface

```ts
interface Storage {
  put(key: string, data: ReadableStream<Uint8Array>): Promise<number>; // returns bytes stored
  get(key: string, range?: { start: number; end?: number }): Promise<StoredObject>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>; // e.g. all of a user's files
}
```

The local-disk implementation writes under a configurable directory outside the web root. Recordings are only served through an authenticated route that checks ownership.

### Key routes

- `/login`, `/auth/verify` — magic link request and consumption
- `/` — landing page when signed out; dashboard when signed in
- `/roles` — Speaker profile (Resume / Background) and Target Roles CRUD with Role Brief extraction and editing
- `/stories` — Personal STAR Story Bank and Target Role Competency Coverage Matrix; `/stories/[id]` — Story detail, core S/T/A/R notes, linked recordings by angle and direct rehearsal
- `/practice` — setup: category, optional Target Role, optional Story, topic, speaking time and mode. Reads query params to prefill when coming back from the record page, from "Practise this topic again", from "Practise this follow-up", or from a Story/Coverage Matrix action.
- `/practice/record?topic=<id>&speak=<seconds>|unlimited&mode=video|audio[&role=<id>][&story=<id>]` — device access, preview or level meter, collapsible Story cue card (when `story` is attached), recording and upload. Redirects to `/practice` if the topic is missing or unknown; a number of seconds is moved to the nearest of 120, 300 and 600, the speaking time defaults to 120 and the mode defaults to video.
- `/library` — list of recordings (filterable by Target Role); `/library/[id]` — results page
- `/account` — provider keys and account deletion
- `POST /api/recordings` — upload (raw audio or video body, `topicId`, `durationSeconds`, optional `targetRoleId` and `storyId` in the query string), then starts an assessment; `GET /api/recordings/[id]/file` — authenticated stream with byte-range support; `DELETE /api/recordings/[id]`
- `GET /api/recordings/[id]/assessment` — the assessment's status, polled by the results page while pending
- `GET /api/topics?category=<slug>` — the category's shared topics and the speaker's own Custom topics (excluding Story free-rehearsal topics and private role-tailored generated topics), as separate lists capped at 200 each; `POST /api/topics` — saves a custom topic (`category` and `text`)
- `POST /api/topics/next` — returns an unseen topic for a category (predefined first, then generated; role-tailored private questions when a Target Role is selected), or the given `topicId` if the speaker can see it

### Topic selection

1. Without a Target Role: choose a random predefined topic in the category the speaker hasn't seen; if none remain, generate new shared topics with the Claude API (given the category and its existing shared topics to avoid duplicates), store them, and serve one.
2. With a Target Role: generate private role-tailored interview questions grounded in the Role Brief (and optional Speaker profile), store them owned by the speaker, and serve one.
3. Mark the served topic as seen for the speaker.

### Privacy

- All Speaker profiles, Target Roles, Stories, private topics, recordings, transcripts and assessments are strictly private to their owner. Every query, server action and API route enforces `userId` ownership and treats another speaker's IDs as not found.
- Recordings are sent to Deepgram, and transcripts, Role Briefs and Story/profile context to Anthropic, under the speaker's own accounts with those providers.
- Deleting a recording or account deletes the associated files from disk.

## Known limitations

- MediaRecorder WebM (video or audio) from Chrome/Firefox has no duration header, so the video player can't show a total duration, and neither player can seek reliably, until recordings are transcoded/remuxed (already planned). The audio player shows the stored duration in the meantime.
- Topic generation happens inline in the request that needs it, so the first speaker to exhaust a category waits on the LLM call.
- An assessment interrupted by a restart isn't resumed; it shows as failed after about 5 minutes and must be retried.
- Clarity is approximated from transcription confidence, not judged from the sound.
