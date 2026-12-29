# InterviewCoach — Free, Practice-Only Mock Interview Studio

[![CI](https://github.com/Damncoolcoder/InterviewCoach/actions/workflows/ci.yml/badge.svg)](https://github.com/Damncoolcoder/InterviewCoach/actions/workflows/ci.yml)
[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Damncoolcoder/InterviewCoach)

- **Live Deployed App (Free Render):** https://interview-coach-6s3w.onrender.com
- **Live Demo & Screenshots Showcase (GitHub Pages):** https://damncoolcoder.github.io/InterviewCoach/

InterviewCoach is a 100% free, local-first, **practice-only** mock interview web app built with **React + TypeScript + Vite**, **Python FastAPI**, **SQLite**, **Gemini Flash-Lite (`gemini-3.5-flash-lite` free tier)**, **Browser Web Speech API**, and **on-device MediaPipe**.

> **Practice-Only Policy:** InterviewCoach is strictly for self-practice. It includes no overlays, no screen-hiding, and no live help during real interviews. **Video never leaves your device.**

---

## Demo Walkthrough

![InterviewCoach Demo](docs/demo.gif)

*Full HD MP4 walkthrough available at [docs/demo.mp4](docs/demo.mp4).*

| Mock Interview Setup & Vault | Visa Expert Coach (Human Answers) |
|---|---|
| ![Setup](docs/screenshots/01_mock_interview_setup.png) | ![Visa Coach](docs/screenshots/02_visa_expert_coach.png) |

| DS-160 / Resume Red-Flag Audit | 60-Second Rapid-Fire Drill (0 API Calls) |
|---|---|
| ![Red-Flag Audit](docs/screenshots/03_red_flag_audit.png) | ![Rapid-Fire](docs/screenshots/04_rapid_fire_drill.png) |

| Editable JSON Question Banks | Dark Mode, Streak & SQLite Backup |
|---|---|
| ![Question Banks](docs/screenshots/05_question_banks.png) | ![History Dark Mode](docs/screenshots/06_dark_mode_history.png) |

---

## Key Features

- **4 Modes with Editable JSON Question Banks** (`backend/question_banks/*.json`):
  - **F-1 Visa Officer** (`f1_visa.json`) — realistic ~2-minute US consulate counter sprint expecting **1–2 short sentences (≤ 18s / 45 words)**, interrupting long answers, and firing rapid *"why this? / why not X?"* cross-questions.
  - **Software Engineer** (`software_engineer.json`)
  - **AI Data Annotation & Evaluation** (`data_annotation.json`)
  - **HR & Behavioral** (`hr.json`)
- **Visa & Interview Expert Coach**: Turns rough notes into ultra-short 1–2 sentence conversational answers using **only your real facts** (never robotic or memorized, never invents facts), shows what the officer actually checks, lists 3 rapid cross-questions, and includes a **0-API-call Flashcard Recall Drill**.
- **DS-160 / Resume Red-Flag & Timeline Audit**: Scans uploaded `.pdf`, `.txt`, or `.md` notes for High/Medium/Low risks, timeline overlaps, unfilled `[bracketed]` details, and Top 5 predicted cross-questions.
- **60-Second Rapid-Fire Drill (0 Gemini API Calls)**: Unlimited free timed voice sprints straight from your JSON banks.
- **Voice Mode (Web Speech API, best in Chrome)**: TTS questions + STT live transcription, WPM, filler word detection, long pauses (≥ 2s), live mic level meter, local-only `<audio>` self-playback, `"Could you please repeat that?"` button, and 1-second calm pause cue.
- **On-Device MediaPipe Webcam Body Language**: Bundled matching `0.10.35` WASM + Face & Pose landmarkers (GPU → CPU automatic fallback) estimating rough eye contact %, head movement, posture alignment %, and hand fidgeting. **Explicitly labeled as rough practice signals — video never leaves your device.**
- **Free-Tier API Conservation**: Strictly **1 Gemini call per question** + **1 call for the final report**, automatic `429` exponential backoff retry, and API key stored strictly in `backend/.env` (never exposed to the browser).
- **SQLite Persistence & Backup**: Saved Profile Vault, Playbook Cards, Audits, Session History, Score Progress Chart, Interview Countdown, Practice Streak, Markdown `.md` export, Print/PDF, and 1-click JSON Backup & Restore.

---

## Free Cloud Hosting (1-Click)

### Option A: Render.com (Free Docker Web Service)
1. Click the **Deploy to Render** button at the top of this README (uses [render.yaml](render.yaml) + [Dockerfile](Dockerfile)).
2. Add your free `GEMINI_API_KEY` from https://aistudio.google.com/apikey in Render's private Environment Variables.
3. Render builds both the React frontend and FastAPI backend into one free container!

### Option B: Hugging Face Spaces (Free Docker — 16 GB RAM, No Credit Card)
1. Create a new **Space** on https://huggingface.co/new-space with SDK = **Docker**.
2. Push this repo (the included [Dockerfile](Dockerfile) already exposes port `7860`).
3. Add `GEMINI_API_KEY` under **Settings → Variables and secrets**.

---

## Local Quick Start (Windows / Mac / Linux)

### 1. Configure your free Gemini API key (Backend only)
Copy `backend/.env.example` to `backend/.env` and paste your key from https://aistudio.google.com/apikey:
```env
GEMINI_API_KEY=your_actual_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
```

### 2. Run on Windows (1-Click)
Double-click `start_interview_coach.bat` (or run `.\start_interview_coach.ps1`) and open **http://localhost:5173** in Google Chrome.

### 3. Or Run Manually (2 Terminals)
```bash
# Terminal 1 — FastAPI Backend
cd backend
python -m venv .venv
# Windows: .venv\Scripts\pip install -r requirements.txt && .venv\Scripts\uvicorn app.main:app --reload --port 8000
# Mac/Linux: source .venv/bin/activate && pip install -r requirements.txt && uvicorn app.main:app --reload --port 8000

# Terminal 2 — React + Vite Frontend
cd frontend
npm install
npm run dev
```

### 4. Run Tests
```bash
cd backend
pytest -v
```

---

## Kaggle Dataset & Demo Notebook

Ready-to-upload Kaggle assets are bundled in [kaggle_bundle/](kaggle_bundle/):
- `dataset-metadata.json` — Kaggle Dataset config
- `question_banks/*.json` — All 4 structured interview question banks
- `interview_coach_demo.ipynb` — Runnable Kaggle Notebook with visualizations & deterministic speech filler analyzer
- `KAGGLE_WRITEUP.md` — Copy-paste Kaggle project description

Upload via Kaggle CLI once your `kaggle.json` is in `~/.kaggle/`:
```bash
kaggle datasets create -p kaggle_bundle --dir-mode zip
```
Or upload `kaggle_bundle/` + `docs/demo.mp4` + `docs/screenshots/` directly on https://www.kaggle.com/datasets.
