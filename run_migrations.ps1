# run_migrations.ps1
# Aplica las migraciones 0058-0061 a Supabase via Management API.
# Uso:
#   $env:SUPABASE_ACCESS_TOKEN = "sbp_tu_token_nuevo"
#   .\run_migrations.ps1

$PROJECT_REF = "vzyqoduuxgmyuilcposg"
$BASE_URL    = "https://api.supabase.com/v1/projects/$PROJECT_REF/database/query"
$TOKEN       = $env:SUPABASE_ACCESS_TOKEN

if (-not $TOKEN) {
    Write-Error "ERROR: Establece la variable de entorno SUPABASE_ACCESS_TOKEN antes de ejecutar."
    Write-Host "Ejemplo: `$env:SUPABASE_ACCESS_TOKEN = 'sbp_xxxxx'"
    exit 1
}

$MIGRATIONS_DIR = Join-Path $PSScriptRoot "supabase\migrations"

$FILES = @(
    # 0047-0056 ya aplicadas OK; retomamos desde 0057
    "0057_m4_demo_seed.sql",
    # N1/N3 — 0058 y 0059 ya aplicadas
    "0060_n1_approvals.sql",
    "0061_n3_catalog.sql"
)

$HEADERS = @{
    "Authorization" = "Bearer $TOKEN"
    "Content-Type"  = "application/json"
}

foreach ($file in $FILES) {
    $path = Join-Path $MIGRATIONS_DIR $file
    if (-not (Test-Path $path)) {
        Write-Error "No se encontró: $path"
        exit 1
    }

    $sql = Get-Content $path -Raw -Encoding UTF8

    Write-Host "Aplicando $file..." -NoNewline

    $body = @{ query = $sql } | ConvertTo-Json -Depth 1

    try {
        $response = Invoke-RestMethod -Uri $BASE_URL `
            -Method POST `
            -Headers $HEADERS `
            -Body $body `
            -ErrorAction Stop

        Write-Host " OK" -ForegroundColor Green
    } catch {
        Write-Host " ERROR" -ForegroundColor Red
        $detail = $_.ErrorDetails.Message
        $msg    = $_.Exception.Message
        if ($detail) { Write-Host "  $detail" }
        elseif ($msg) { Write-Host "  $msg" }
        else          { Write-Host "  $_" }
        Write-Host "Abortando. Revisa el error antes de continuar."
        exit 1
    }
}

Write-Host ""
Write-Host "Migraciones aplicadas correctamente." -ForegroundColor Green
Write-Host "Verifica en Supabase -> Database -> Tables que existan:"
Write-Host "  vendors, tenant_commercial_config, referrals, referral_client_links,"
Write-Host "  referral_payments, cost_sheet_approvals"
