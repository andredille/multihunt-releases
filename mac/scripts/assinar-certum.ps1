# Assina o MultiHunt.exe no Windows com um certificado Certum "Code Signing in the Cloud" (SimplySign).
# Antes: instale o SimplySign Desktop, conecte (código do app SimplySign no celular) e instale o
# Windows SDK (signtool). Uso:  .\scripts\assinar-certum.ps1 -Arquivo dist\MultiHunt.exe -Nome "Seu Nome"
param(
  [Parameter(Mandatory = $true)][string]$Arquivo,
  [Parameter(Mandatory = $true)][string]$Nome  # nome que aparece no certificado (Subject CN)
)
$signtool = Get-ChildItem "C:\Program Files (x86)\Windows Kits\10\bin" -Recurse -Filter signtool.exe |
  Where-Object { $_.FullName -match "x64" } | Select-Object -Last 1
if (-not $signtool) { Write-Error "signtool.exe não encontrado. Instale o Windows SDK."; exit 1 }
& $signtool.FullName sign /n "$Nome" /fd sha256 /tr http://time.certum.pl /td sha256 /v "$Arquivo"
if ($LASTEXITCODE -ne 0) { Write-Error "Falha ao assinar."; exit 1 }
& $signtool.FullName verify /pa /v "$Arquivo"
