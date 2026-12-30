# InterviewCoach — Free, Practice-Only Mock Interview Studio (F-1 Visa, SWE, Data Annotation, HR)

**Live Deployed App (Free Render):** https://interview-coach-6s3w.onrender.com  
**GitHub Repo:** https://github.com/Damncoolcoder/InterviewCoach  
**Live Showcase & Demo Video:** https://damncoolcoder.github.io/InterviewCoach/  
**1-Click Free Deploy (Render):** https://render.com/deploy?repo=https://github.com/Damncoolcoder/InterviewCoach

## Overview
**InterviewCoach** is an open-source, 100% free, local-first mock interview web app built with **React + TypeScript + Vite**, **Python FastAPI**, **SQLite**, **Gemini Flash-Lite (free tier)**, **Browser Web Speech API**, and **on-device MediaPipe**.

It is strictly a **practice-only** studio — zero overlays, zero screen hiding, and zero live help during real interviews.

## Highlights
- **4 Modes with Editable JSON Question Banks:** F-1 US Student Visa (2-minute counter sprint, ≤ 18s / 45-word brisk interruption, rapid *"why this?"* cross-questions), Software Engineer, AI Data Annotation & LLM Evaluation, and HR.
- **Visa Expert Coach (Answer Like a Real Human):** Turns rough bullet points into ultra-short 1–2 sentence conversational answers (~10–15s), lists what the officer is actually checking, robotic phrases to avoid, 3 rapid cross-questions, and includes a **0-API-call Flashcard Recall Drill**.
- **DS-160 / Resume Red-Flag & Timeline Audit:** Scans uploaded PDF/TXT/MD notes for timeline overlaps, missing `[bracketed]` details, and Top 5 predicted cross-questions — never inventing facts.
- **60-Second Rapid-Fire Drill (0 Gemini API calls):** Unlimited free timed voice sprints from local JSON banks.
- **On-Device MediaPipe Body Language:** Bundled local WASM + Face & Pose landmarkers estimate rough eye contact %, head movement, posture alignment, and hand fidgeting. **Video never leaves your device.**
- **Free-Tier API Conservation:** Strictly 1 Gemini API call per question and 1 call for the final report, with automatic `429` exponential backoff retry.

## Screenshots & Demo Video
Upload `docs/demo.mp4` (or `docs/demo.gif`) and `docs/screenshots/*.png` from this repo alongside `interview_coach_demo.ipynb` when publishing your Kaggle Dataset / Notebook / Writeup.
