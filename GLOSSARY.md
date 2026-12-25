# Chittle

A web app for interview practice and story rehearsal: you prepare Target Roles and a STAR Story Bank, record yourself answering interview questions, and receive a role-calibrated assessment and follow-up coaching.

## Practice

**Category**:
An interview question type — Behavioural, Intro & Pitch, Opinion / Case, or Project / Technical Walkthrough — that groups topics and sets the framework an answer is judged against.
_Avoid_: Type, mode, general speaking category

**Topic**:
A single interview question to speak about, belonging to one category. A topic may be predefined, AI-generated (shared or private role-tailored), or custom. In the UI this is often shown as a question; in the data model and API it is a topic.
_Avoid_: Prompt

**Custom topic**:
A private interview question a speaker writes for themselves, or one created from a likely follow-up question. It belongs to the category they chose and is judged against its framework.
_Avoid_: Own topic, personal topic

**Recording**:
One take of a speaker answering a topic (or rehearsing a Story), on video and audio or audio only, optionally linked to a Target Role and/or a Story.
_Avoid_: Video, session (use "take" only for Story rehearsal counts and history)

**Mode**:
Whether a recording captures video and audio or audio only.

**Retake**:
A new recording of a topic the speaker has already recorded, started from the previous recording's results.
_Avoid_: Retry (that means re-running a failed assessment)

**Previous attempt**:
The speaker's most recent earlier recording of the same topic that has a score, which a retake's results are compared with.

## Roles & Profile

**Speaker profile**:
A speaker's single reusable pasted-text or Markdown Resume / Background, private to their account and used to tailor questions and role-calibrated assessments.
_Avoid_: Bio, CV upload

**Target Role**:
A specific job a speaker is preparing for, storing a job title, optional company, seniority level, pasted job description, and an editable Role Brief. Can be attached to practice sessions and used to filter the Library and Story Bank.
_Avoid_: Job, position, application

**Role Brief**:
The structured, editable summary extracted from a Target Role's job description: seniority level, 4–6 priority competencies from the shared taxonomy with a one-line role-specific bar note each, and an optional summary.
_Avoid_: Job summary, rubric, role profile

**Competency**:
One of the 10 universal interview competencies in the shared static taxonomy (such as Ownership & Accountability or Conflict & Disagreement) referenced by both Role Briefs and Stories so coverage matching is deterministic.
_Avoid_: Skill, trait, tag

## Story Bank

**Story**:
A reusable personal experience in a speaker's Story Bank, holding a title, one lightweight set of core S/T/A/R bullet notes, shared-taxonomy competency tags, and a readiness status (`draft`, `practising`, or `ready`).
_Avoid_: Script, anecdote, case study

**Story Bank**:
A speaker's private library of reusable STAR Stories, showing each Story's linked recordings by question angle and its competency coverage against saved Target Roles.
_Avoid_: Story library, portfolio

**Coverage Matrix**:
The Competency Coverage Matrix on the Story Bank, filtered by a Target Role, mapping each required competency and its role-specific bar note to the speaker's matching Stories and highlighting zero-story gaps.
_Avoid_: Gap chart, skill matrix

**Cue card**:
A collapsible panel on the record screen showing an attached Story's core S/T/A/R bullets, controlled by a single "Show / Hide notes" toggle usable before and during recording.
_Avoid_: Teleprompter, script, cheat sheet

## Assessment

**Assessment**:
The app's evaluation of one recording: its score, dimension scores, Bar signal, feedback, coach insights, and likely follow-up questions.
_Avoid_: Rating, analysis, review, self-assessment

**Transcript**:
The words spoken in a recording, with when each word was said and how clearly it was heard.

**Score**:
A recording's overall result out of 1000, the sum of its seven dimension scores.
_Avoid_: Index, grade

**Dimension**:
One of the seven areas a recording is scored on: Substance & Role Fit, Shape, Brevity, Conviction, Clarity, Fluency and Rhythm. Each has a fixed maximum.
In code they use the keys `substance`, `structure`, `conciseness`, `confidence`, `pronunciation`, `fillerRate` and `pace`.
_Avoid_: Category (that's an interview question type), criterion, and the old names Structure, Conciseness, Confidence, Pronunciation, Filler rate and Pace

**Dimension group**:
One of the two headings the dimensions are shown under: "What you said" (the four judged dimensions, 650 points) and "How you said it" (the three measured dimensions, 350 points).

**Sub-score**:
A scored part of a dimension, such as Specificity & Ownership within Substance & Role Fit or Signposting within Shape, with its own feedback.
_Avoid_: Criterion, metric

**Measured dimension**:
A dimension calculated directly from the transcript's words and timings (Clarity, Fluency, Rhythm), as opposed to a judged dimension.

**Judged dimension**:
A dimension scored by the language model against a rubric (Substance & Role Fit, Shape, Brevity, Conviction).

**Framework**:
The interview answer structure a category is judged against: STAR for Behavioural, Present / Past / Future for Intro & Pitch, PREP for Opinion / Case, and Context / Trade-offs / Execution / Outcome for Project / Technical Walkthrough.
_Avoid_: Template, format

**Bar signal**:
The Interviewer Bar Signal — a calibrated hiring-panel-style read on an answer (`exceeds_bar`, `meets_bar`, or `below_bar`: "Exceeds bar", "Meets bar", or "Below bar") paired with a concise rationale anchored to the Target Role's seniority bar, or the general interview bar when no Target Role is attached.
_Avoid_: Verdict, hiring decision, grade

**Follow-up question**:
One of 2–3 likely follow-up questions generated from gaps, vague claims, or interesting threads in the speaker's actual transcript, each with a one-click "Practise this follow-up" action.
_Avoid_: Next question, bonus question, probe

**Scoring version**:
The version of the scoring rules and prompts that produced an assessment.

**Re-assess**:
Re-running the assessment of a recording from its existing transcript, replacing the previous assessment.

**Retry**:
Re-running an assessment that failed or stalled.

## Feedback

**Overview**:
A short paragraph summarising a recording's strongest point and the most useful thing to change.
_Avoid_: Summary

**Strength**:
Something the speaker did well in a recording.

**Area to improve**:
One concrete change the speaker should make next time.
_Avoid_: Weakness, issue

**Focus vote**:
A speaker's thumbs up ("I want to work on this") or thumbs down ("not useful") on an area to improve.
_Avoid_: Rating, like

**Coach insights**:
The rewrite-based feedback for one recording: a summary of the one change that would help most, the speaker's order compared with a better order, a suggested opening, shorter ways to say long sentences, and the ideal version.
_Avoid_: Tips

**Ideal version**:
The speaker's own answer rewritten to follow the category's framework.
_Avoid_: Model answer, example answer

**Progress insight**:
A coaching observation across a speaker's recent assessments, shown on their dashboard.
On the dashboard, its card is headed "Coach's insight".
_Avoid_: Coach insights (those are about one recording), trend

**Filler word**:
A word that fills a pause without adding meaning, such as "um", "uh", or "well" and "like" when used that way.

**Hedge**:
A phrase that softens a claim, such as "I think", "sort of" or "probably".
_Avoid_: Qualifier

## Rhythm

**Overall WPM**:
Words spoken divided by the recording's full duration, pauses included.

**Active WPM**:
Words spoken divided by speaking time, leaving out long thinking pauses.

**Baseline WPM**:
The speaker's typical pace when speaking fluently, with the range it usually falls in.

**Rush zone**:
A stretch of speech noticeably faster than the speaker's baseline.

**Drag zone**:
A stretch of speech noticeably slower than the speaker's baseline.

**Hesitation zone**:
A long pause in the middle of a sentence, as opposed to a pause between sentences.

## Accounts

**Speaker**:
A signed-in user of the app.
_Avoid_: Customer, member

**Provider key**:
An API key a speaker supplies for a service the app runs on (Deepgram, Anthropic, or OpenAI), paid for by them.
_Avoid_: Token, credentials
