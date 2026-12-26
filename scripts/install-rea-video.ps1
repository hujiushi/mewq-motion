# Requires Git, uv, FFmpeg and FFprobe on PATH. Use -Development for a source checkout.
param([switch]$Development, [switch]$OCR, [switch]$ASR, [switch]$AudioModels, [switch]$Capsule)
$ErrorActionPreference = "Stop"
foreach ($tool in "git","uv","ffmpeg","ffprobe") { Get-Command $tool | Out-Null }
$runtime = if ($Development) {
  Join-Path $PSScriptRoot "../.git/mewq-toolchain/rea-video"
} else {
  Join-Path $HOME ".mewq-motion/tools/rea-video"
}
$python = Join-Path $runtime "Scripts/python.exe"
if (!(Test-Path -LiteralPath $python)) {
  uv --system-certs venv --python 3.12 $runtime
  if ($LASTEXITCODE) { throw "Cannot create rea-video environment" }
}
$extras = @()
if ($OCR) { $extras += "ocr" }
if ($ASR -or $AudioModels) { $extras += "asr" }
$package = "rea-video"
if ($extras.Count) { $package += "[" + ($extras -join ",") + "]" }
$requirement = "$package @ git+https://github.com/JuneYaooo/rea-video.git@951275620a906f2aa16bd071af1c50aecc89be0d"
if ($OCR) {
  # RapidOCR's GUI package would overwrite the same cv2 files as opencv-python-headless.
  "opencv-python" | uv --system-certs pip install --python $python --excludes - $requirement
} else {
  uv --system-certs pip install --python $python $requirement
}
if ($LASTEXITCODE) { throw "Cannot install rea-video" }
if ($OCR) {
  & $python -I -c "import cv2, rapidocr_onnxruntime"
  if ($LASTEXITCODE) { throw "Cannot load the OCR dependencies" }
}
if ($ASR -or $AudioModels) {
  & $python -I -c "import sherpa_onnx"
  if ($LASTEXITCODE) { throw "Cannot load the ASR dependencies" }
}
if ($AudioModels) {
  Write-Host "Preparing local voice, music, effects and transcription models (~380 MB)"
  & $python -I -X utf8 -c "from rea_video import stems, effects, speech; print(stems.models_dir()); stems.ensure_model(); speech.ensure_models(); effects.ensure_model()"
  if ($LASTEXITCODE) { throw "Cannot prepare audio models. Re-run with -AudioModels to retry." }
}
if ($Capsule) {
  $capsulePath = Join-Path (Split-Path -Parent $runtime) "capsule-cinema"
  $revision = "a828355027c44af5a36c127e811ba259309db278"
  if (!(Test-Path -LiteralPath $capsulePath)) {
    git clone --filter=blob:none --sparse --no-checkout https://github.com/JuneYaooo/capsule-cinema.git $capsulePath
    if ($LASTEXITCODE) { throw "Cannot download Capsule Cinema" }
    git -C $capsulePath sparse-checkout set scripts lib references
    if ($LASTEXITCODE) { throw "Cannot configure Capsule Cinema" }
    git -C $capsulePath checkout --detach $revision
    if ($LASTEXITCODE) { throw "Cannot select Capsule Cinema revision" }
  }
  if ((git -C $capsulePath rev-parse HEAD) -ne $revision -or !(Test-Path (Join-Path $capsulePath "lib/src/remake_runner.py"))) {
    throw "Unexpected Capsule Cinema installation. Existing files left in place."
  }
}
& $python -I -X utf8 -m rea_video survey --help
if ($LASTEXITCODE) { throw "Cannot load rea-video" }
