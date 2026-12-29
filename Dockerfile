# Multi-stage Dockerfile optimized for Render Free Tier (512 MB RAM) & Hugging Face Spaces (Docker)
# Stage 1: Build React + Vite frontend (bundles local MediaPipe WASM + models)
FROM node:22-slim AS frontend-builder
WORKDIR /app/frontend
COPY frontend/package.json frontend/package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY frontend/ ./
RUN npx vite build

# Stage 2: Lightweight Python FastAPI + SQLite runtime serving both /api and built frontend
FROM python:3.12-slim
WORKDIR /app

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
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
