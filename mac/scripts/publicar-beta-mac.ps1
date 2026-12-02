param([string]$Notes = 'Melhorias e correções de teste para Mac.')
$ErrorActionPreference = 'Stop'
$appRoot = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$version = (Get-Content -Raw (Join-Path $appRoot 'src/version.json') | ConvertFrom-Json).version
if ($version -notmatch '^\d+\.\d+\.\d+\.\d+$') { throw "Versão inválida: $version" }
$tempRoot = [System.IO.Path]::GetFullPath([System.IO.Path]::GetTempPath())
$work = Join-Path $tempRoot ("multihunt-beta-mac-" + [guid]::NewGuid().ToString('N'))
try {
    git clone --depth 1 https://github.com/andredille/multihunt-beta $work
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao clonar repositório beta.' }
    git -C $work ls-remote --exit-code --heads origin upload-beta-mac *> $null
    if ($LASTEXITCODE -eq 0) {
        git -C $work fetch origin upload-beta-mac
        if ($LASTEXITCODE -ne 0) { throw 'Falha ao buscar ramo Mac beta.' }
        git -C $work checkout -B upload-beta-mac FETCH_HEAD
    } else {
        git -C $work checkout -b upload-beta-mac
    }
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao criar ramo beta.' }
    $dest = Join-Path $work 'mac'
    New-Item -ItemType Directory -Force $dest,(Join-Path $dest 'src'),(Join-Path $dest 'build'),(Join-Path $dest 'scripts'),(Join-Path $work '.github/workflows') | Out-Null
    Copy-Item -LiteralPath (Join-Path $appRoot 'package.json'),(Join-Path $appRoot 'package-lock.json') -Destination $dest
    Copy-Item -Path (Join-Path $appRoot 'src/*') -Destination (Join-Path $dest 'src') -Recurse -Force
    Copy-Item -Path (Join-Path $appRoot 'build/*') -Destination (Join-Path $dest 'build') -Recurse -Force
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'bundle.js'),(Join-Path $PSScriptRoot 'fuses.js') -Destination (Join-Path $dest 'scripts')
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot 'publicar-beta-mac.yml') -Destination (Join-Path $work '.github/workflows/publicar-beta-mac.yml')
    Set-Content -NoNewline -LiteralPath (Join-Path $work 'VERSION') -Value $version
    Set-Content -LiteralPath (Join-Path $work 'NOTES.md') -Value $Notes
    git -C $work add -A
    git -C $work -c user.name='MultiHunt Beta Builder' -c user.email='beta@multihunt.local' commit -m "Envio BETA Mac $version"
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao registrar envio beta.' }
    git -C $work push -u origin upload-beta-mac
    if ($LASTEXITCODE -ne 0) { throw 'Falha ao enviar para o repositório beta.' }
    Write-Host 'Enviado apenas ao beta: https://github.com/andredille/multihunt-beta/actions'
} finally {
    $resolved = [System.IO.Path]::GetFullPath($work)
    if ($resolved.StartsWith($tempRoot, [StringComparison]::OrdinalIgnoreCase) -and [System.IO.Path]::GetFileName($resolved).StartsWith('multihunt-beta-mac-')) {
        Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction SilentlyContinue
    }
}
