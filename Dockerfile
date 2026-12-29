# Multi-stage Dockerfile for 100% Free Hosting on Render.com or Hugging Face Spaces (Docker)
# Stage 1: Build React + TypeScript + Vite frontend (includes local MediaPipe WASM + models)
FROM node:22-slim AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

# Stage 2: Lightweight Python FastAPI + SQLite runtime serving both /api and built frontend
FROM python:3.13-slim
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PORT=7860 \
    DATABASE_PATH=/tmp/interview_coach.db \
    GEMINI_MODEL=gemini-3.5-flash-lite

COPY backend/requirements.txt ./backend/requirements.txt
RUN pip install --no-cache-dir -r backend/requirements.txt

COPY backend/app ./backend/app
COPY backend/question_banks ./backend/question_banks
COPY --from=frontend-builder /app/frontend/dist ./frontend/dist

WORKDIR /app/backend
EXPOSE 7860

CMD ["sh", "-c", "uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-7860}"]
