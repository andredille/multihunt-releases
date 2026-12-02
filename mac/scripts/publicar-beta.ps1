param(
    [ValidateSet('windows', 'linux')][string]$Platform = 'windows',
    [string]$Notes = 'Melhorias e correções de teste.'
)
$ErrorActionPreference = 'Stop'
$appRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -Raw (Join-Path $appRoot 'src/version.json') | ConvertFrom-Json).version
$shellVersion = (Get-Content -Raw (Join-Path $appRoot 'package.json') | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+\.\d+$') { throw "Versão inválida: $version" }
$artifactName = if ($Platform -eq 'linux') { 'MultiHunt-BETA-Linux-x64.zip' } else { 'MultiHunt-BETA.exe' }
$workflowName = if ($Platform -eq 'linux') { 'publicar-beta-linux.yml' } else { 'publicar-beta.yml' }
$branch = "upload-beta-$Platform"
if ($Platform -eq 'windows') { $branch = 'upload-beta-windows' }
$exe = Join-Path $appRoot "dist/$artifactName"
$bundle = Join-Path $appRoot "dist/MultiHunt-$version.bundle.json"
if (-not (Test-Path $exe) -or -not (Test-Path $bundle)) { throw 'Compile o BETA com npm run bundle e npm run dist antes de publicar.' }
$tempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath())
$work = Join-Path $tempRoot ("multihunt-beta-" + [guid]::NewGuid().ToString('N'))
try {
    git clone --depth 1 https://github.com/andredille/multihunt-beta $work
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível clonar o repositório beta.' }
    git -C $work checkout -b $branch
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível abrir o ramo beta.' }
    New-Item -ItemType Directory -Force (Join-Path $work 'files'),(Join-Path $work '.github/workflows') | Out-Null
    Copy-Item -LiteralPath $exe -Destination (Join-Path $work "files/$artifactName")
    Copy-Item -LiteralPath $bundle -Destination (Join-Path $work "files/MultiHunt-$version.bundle.json")
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $workflowName) -Destination (Join-Path $work ".github/workflows/$workflowName")
    Set-Content -NoNewline -LiteralPath (Join-Path $work 'VERSION') -Value $version
    Set-Content -NoNewline -LiteralPath (Join-Path $work 'SHELL_VERSION') -Value $shellVersion
    Set-Content -NoNewline -LiteralPath (Join-Path $work 'MIN_SHELL') -Value '1.1.0'
    Set-Content -LiteralPath (Join-Path $work 'NOTES.md') -Value $Notes
    git -C $work add -A
    git -C $work -c user.name='MultiHunt Beta Builder' -c user.email='beta@multihunt.local' commit -m "Envio BETA $Platform $version"
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível criar o commit beta.' }
    git -C $work push -u origin $branch
    if ($LASTEXITCODE -ne 0) { throw 'Não foi possível enviar ao repositório beta.' }
    Write-Host 'Enviado apenas ao beta: https://github.com/andredille/multihunt-beta/actions'
} finally {
    $resolved = [System.IO.Path]::GetFullPath($work)
    if ($resolved.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and [System.IO.Path]::GetFileName($resolved).StartsWith('multihunt-beta-')) {
        Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction SilentlyContinue
    }
}
