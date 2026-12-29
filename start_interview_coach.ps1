$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"
$EnvFile = Join-Path $BackendDir ".env"

Write-Host "=== InterviewCoach (Practice-Only Mock Interview Studio) ===" -ForegroundColor Cyan

if (Test-Path $EnvFile) {
    $envText = Get-Content $EnvFile -Raw
    if ($envText -match "GEMINI_API_KEY=\s*$" -or $envText -match "your_gemini_api_key_here") {
        Write-Host ""
        Write-Host "NOTE: GEMINI_API_KEY is not set yet in backend\.env." -ForegroundColor Yellow
        Write-Host "Get a free key at https://aistudio.google.com/apikey and paste it into:" -ForegroundColor Yellow
        Write-Host "  $EnvFile" -ForegroundColor Yellow
        Write-Host ""
    }
}

Write-Host "Starting FastAPI backend on http://127.0.0.1:8000 ..." -ForegroundColor Green
Start-Process -FilePath (Join-Path $BackendDir ".venv\Scripts\uvicorn.exe") -ArgumentList "app.main:app","--reload","--host","127.0.0.1","--port","8000" -WorkingDirectory $BackendDir

Write-Host "Starting React + Vite frontend on http://localhost:5173 ..." -ForegroundColor Green
Start-Process -FilePath "cmd.exe" -ArgumentList "/k","npm run dev" -WorkingDirectory $FrontendDir

Start-Sleep -Seconds 3
Start-Process "http://localhost:5173"
Write-Host "Opened http://localhost:5173 (use Google Chrome for Web Speech API voice + MediaPipe webcam)." -ForegroundColor Cyan
