# ==============================================================================
# WhatsApp Marketing Suite - Windows Server Deployment Script (PowerShell)
# Configured for: https://campaigns.gitakshmi.com
# ==============================================================================

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "   WhatsApp Business Suite - Production RDP Deploy" -ForegroundColor Cyan
Write-Host "   Target Domain: https://campaigns.gitakshmi.com" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

$ErrorActionPreference = "Stop"
$ProjectRoot = $PSScriptRoot

Set-Location -Path $ProjectRoot

# 1. Check Node.js
Write-Host "`n[1/6] Verifying Node.js environment..." -ForegroundColor Yellow
try {
    $nodeVersion = node -v
    $npmVersion = npm -v
    Write-Host "  --> Node.js version: $nodeVersion" -ForegroundColor Green
    Write-Host "  --> npm version:     $npmVersion" -ForegroundColor Green
} catch {
    Write-Host "  [ERROR] Node.js is not found in PATH! Please install Node.js LTS (v18+) from https://nodejs.org/" -ForegroundColor Red
    exit 1
}

# 2. Ensure Directories
Write-Host "`n[2/6] Ensuring required directories exist..." -ForegroundColor Yellow
$Directories = @(
    "$ProjectRoot\logs",
    "$ProjectRoot\backend\public\uploads\campaigns",
    "$ProjectRoot\backend\sessions"
)
foreach ($dir in $Directories) {
    if (-not (Test-Path -Path $dir)) {
        New-Item -ItemType Directory -Path $dir -Force | Out-Null
        Write-Host "  --> Created: $dir" -ForegroundColor Green
    } else {
        Write-Host "  --> Verified: $dir" -ForegroundColor Gray
    }
}

# 3. Check Backend Environment Configuration
Write-Host "`n[3/6] Verifying environment configurations..." -ForegroundColor Yellow
$BackendEnv = "$ProjectRoot\backend\.env"
$BackendEnvExample = "$ProjectRoot\backend\.env.production.example"
if (-not (Test-Path -Path $BackendEnv)) {
    if (Test-Path -Path $BackendEnvExample) {
        Copy-Item -Path $BackendEnvExample -Destination $BackendEnv
        Write-Host "  --> Created backend\.env configured for campaigns.gitakshmi.com" -ForegroundColor Green
    }
} else {
    Write-Host "  --> backend\.env found." -ForegroundColor Gray
}

$FrontendEnv = "$ProjectRoot\frontend\.env.production"
Set-Content -Path $FrontendEnv -Value "VITE_API_BASE_URL=/api/v1`n" -Encoding UTF8
Write-Host "  --> Verified frontend\.env.production (VITE_API_BASE_URL=/api/v1)" -ForegroundColor Green

# 4. Install Dependencies
Write-Host "`n[4/6] Installing dependencies..." -ForegroundColor Yellow
Write-Host "  --> Installing backend dependencies..." -ForegroundColor Cyan
npm --prefix "$ProjectRoot\backend" install

Write-Host "  --> Installing frontend dependencies..." -ForegroundColor Cyan
npm --prefix "$ProjectRoot\frontend" install

# 5. Build Frontend Assets
Write-Host "`n[5/6] Building production frontend with Vite..." -ForegroundColor Yellow
npm --prefix "$ProjectRoot\frontend" run build
if ($LASTEXITCODE -ne 0) {
    Write-Host "  [ERROR] Frontend build failed!" -ForegroundColor Red
    exit 1
}
Write-Host "  --> Frontend build completed successfully (output located at frontend\dist)." -ForegroundColor Green

# 6. Process Manager Execution (PM2)
Write-Host "`n[6/6] Checking Process Manager (PM2)..." -ForegroundColor Yellow
$pm2Installed = $false
try {
    $null = Get-Command pm2 -ErrorAction SilentlyContinue
    if ($?) { $pm2Installed = $true }
} catch {
    $pm2Installed = $false
}

if ($pm2Installed) {
    Write-Host "  --> PM2 is available. Starting / Reloading application..." -ForegroundColor Green
    pm2 startOrReload "$ProjectRoot\ecosystem.config.js"
    pm2 save
    Write-Host "`n==========================================================" -ForegroundColor Green
    Write-Host "  SUCCESS! Project is running in production with PM2." -ForegroundColor Green
    Write-Host "  URL: https://campaigns.gitakshmi.com" -ForegroundColor Cyan
    Write-Host "  Commands:" -ForegroundColor Cyan
    Write-Host "    pm2 status" -ForegroundColor White
    Write-Host "    pm2 logs whatsapp-marketing-server" -ForegroundColor White
    Write-Host "==========================================================" -ForegroundColor Green
} else {
    Write-Host "  [INFO] PM2 is not installed globally." -ForegroundColor Yellow
    Write-Host "  To install PM2 globally and keep the server running 24/7 in background:" -ForegroundColor Cyan
    Write-Host "    npm install -g pm2" -ForegroundColor White
    Write-Host "    pm2 start ecosystem.config.js" -ForegroundColor White
    Write-Host "    pm2 save" -ForegroundColor White
    Write-Host "`n  You can also start the server directly using:" -ForegroundColor Cyan
    Write-Host "    npm start" -ForegroundColor White
}
