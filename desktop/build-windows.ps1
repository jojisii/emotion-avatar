[CmdletBinding()]
param(
    [string]$EmotionModelsZip,
    [string]$ApiPython,
    [string]$F5Python
)

$ErrorActionPreference = 'Stop'
$env:PIP_NO_CACHE_DIR = '1'
Set-Location (Join-Path $PSScriptRoot '..')
if ($env:PROCESSOR_ARCHITECTURE -ne 'AMD64') {
    throw 'Build on Windows x64.'
}

function Run-Checked([string]$Program, [string[]]$Arguments) {
    & $Program @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "$Program exited with code $LASTEXITCODE"
    }
}

function Download-Asset([string]$Url, [string]$Destination) {
    Write-Host "Downloading: $Url"
    if (Test-Path $Destination -PathType Leaf) { return }
    $Partial = "$Destination.partial"
    Run-Checked 'curl.exe' @('--fail', '--location', '--retry', '3', '--output', $Partial, $Url)
    Move-Item -Force $Partial $Destination
}

if (-not $ApiPython) { $ApiPython = & py -3.13 -c 'import sys; print(sys.executable)' }
if (-not $F5Python) { $F5Python = & py -3.12 -c 'import sys; print(sys.executable)' }
if (-not $ApiPython -or -not $F5Python) { throw 'Python 3.13 and 3.12 are required on the build PC.' }

$Root = (Get-Location).Path
if (-not (Test-Path 'artifacts/models/base/model.safetensors') -or -not (Test-Path 'artifacts/models/tiny/model.safetensors')) {
    if (-not $EmotionModelsZip) {
        $EmotionModelsZip = @('emotion-models.zip', 'submission/emotion-models.zip') |
            Where-Object { Test-Path $_ -PathType Leaf } | Select-Object -First 1
    }
    if (-not $EmotionModelsZip) { throw 'Provide emotion-models.zip from the project release.' }
    Run-Checked $ApiPython @('-m', 'zipfile', '-e', $EmotionModelsZip, $Root)
}

$Work = Join-Path $Root 'dist/windows-build'
$Output = Join-Path $Root 'dist/Emotion Avatar Windows x64'
if (Test-Path $Output) { throw "Move the existing Windows build first: $Output" }
$F5Weights = Join-Path $Work 'f5-russian'
$Vocos = Join-Path $Work 'vocos'
$Ollama = Join-Path $Work 'ollama'
New-Item -ItemType Directory -Force $Work, $F5Weights, $Vocos | Out-Null
$F5Source = 'https://huggingface.co/Misha24-10/F5-TTS_RUSSIAN/resolve/433e98c/F5TTS_v1_Base_v2'
$Checkpoint = Join-Path $F5Weights 'model_last_inference.safetensors'
$Vocabulary = Join-Path $F5Weights 'vocab.txt'
Download-Asset "$F5Source/model_last_inference.safetensors" $Checkpoint
Download-Asset 'https://huggingface.co/Misha24-10/F5-TTS_RUSSIAN/resolve/ea166adeae4c80ec5ee423a671e2bdb83906cf84/F5TTS_v1_Base/vocab.txt' $Vocabulary
if ((Get-FileHash $Checkpoint).Hash -ne 'f11e788c8d2d86b8d6e3e2e7a12c583932d2494b015b544793c1924360b474d3' -or
    (Get-FileHash $Vocabulary).Hash -ne '2a05f992e00af9b0bd3800a8d23e78d520dbd705284ed2eedb5f4bd29398fa3c') {
    throw 'The downloaded F5 files did not match the project checksums.'
}

$VocosSource = 'https://huggingface.co/charactr/vocos-mel-24khz/resolve/0feb3fdd929bcd6649e0e7c5a688cf7dd012ef21'
Download-Asset "$VocosSource/config.yaml" (Join-Path $Vocos 'config.yaml')
Download-Asset "$VocosSource/pytorch_model.bin" (Join-Path $Vocos 'pytorch_model.bin')
if (-not (Test-Path (Join-Path $Ollama 'ollama.exe'))) {
    $OllamaZip = Join-Path $Work 'ollama-windows-amd64.zip'
    Download-Asset 'https://github.com/ollama/ollama/releases/download/v0.40.21/ollama-windows-amd64.zip' $OllamaZip
    New-Item -ItemType Directory -Force $Ollama | Out-Null
    Run-Checked 'tar.exe' @('-xf', $OllamaZip, '-C', $Ollama)
    $Executable = Get-ChildItem -LiteralPath $Ollama -Filter 'ollama.exe' -File -Recurse | Select-Object -First 1
    if (-not $Executable) { throw 'ollama.exe is missing from the archive.' }
    $Ollama = $Executable.DirectoryName
}

$ApiEnv = Join-Path $Work 'venv-api'
$F5Env = Join-Path $Work 'venv-f5'
Run-Checked $ApiPython @('-m', 'venv', $ApiEnv)
Run-Checked $F5Python @('-m', 'venv', $F5Env)
$Api = Join-Path $ApiEnv 'Scripts/python.exe'
$F5 = Join-Path $F5Env 'Scripts/python.exe'
$CpuIndex = 'https://download.pytorch.org/whl/cpu'
Run-Checked $Api @('-m', 'pip', 'install', '--index-url', $CpuIndex, 'torch==2.15.0')
Run-Checked $Api @('-m', 'pip', 'install', '-r', 'requirements-demo.txt', 'PySide6==6.11.0')
Run-Checked $F5 @('-m', 'pip', 'install', '--index-url', $CpuIndex, 'torch==2.15.0', 'torchaudio==2.11.1')
Run-Checked $F5 @('-m', 'pip', 'install', 'f5-tts==1.1.22', 'fastapi==0.162.0', 'uvicorn==0.54.0', 'edge-tts==7.3.1', 'num2words==0.5.14', 'soundfile==0.14.0')

$env:TORCH_HOME = Join-Path $Work 'torch'
Run-Checked $Api @('-c', "from tts.silero_provider import _get_model; _get_model()")
$Silero = Join-Path $env:TORCH_HOME 'hub/snakers4_silero-models_master'
Run-Checked $Api @('-m', 'desktop.build', '--python-f5', $F5, '--f5-weights', $F5Weights,
    '--vocos', $Vocos, '--silero', $Silero, '--ollama-dir', $Ollama, '--output', $Output)
Write-Host "Windows app: $Output"
