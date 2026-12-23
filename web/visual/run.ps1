param([Parameter(Mandatory)][string]$OutputDir,[string]$Image='cvu-visual',[int]$Port=19878,[string]$Filter='.',[switch]$Regression,[switch]$Account)
if($Regression -and $Account){throw 'Use isolated containers for the two suites'}
$previousFlag=$env:CVU_ISOLATED_ONBOARD
$ErrorActionPreference='Stop'
$env:VISUAL_DIR=[IO.Path]::GetFullPath($OutputDir)
$env:VISUAL_RUN=[guid]::NewGuid().ToString()
$env:BASE_URL="http://127.0.0.1:$Port"
$env:CVU_SETUP_TOKEN=node -p "require('crypto').randomBytes(24).toString('hex')"
$container='cvu-visual-'+$env:VISUAL_RUN
Push-Location "$PSScriptRoot/.."
try {
  $out=$env:VISUAL_DIR
  [IO.Directory]::CreateDirectory($out) | Out-Null
  $testArgs=@('test','-c','visual/playwright.config.ts','--grep',$Filter)
  $log="$out/visual.log"
  if($Regression){$testArgs=@('test','--grep-invert','account-flow\.spec\.ts',"--output=$out/reg");$log="$out/reg.log"}
  if($Account){
    $env:CVU_ISOLATED_ONBOARD='1'
    $testArgs=@('test','account-flow.spec.ts',"--output=$out/account")
    $log="$out/account.log"
  }
  docker run --rm -d --name $container -p "127.0.0.1:${Port}:8080" -e CVU_SETUP_TOKEN $Image
  if($LASTEXITCODE){throw 'Docker run failed'}
  try {
    $env:VISUAL_IMAGE_ID=docker inspect --format '{{.Image}}' $container
    if($LASTEXITCODE){throw 'Docker image ID unavailable'}
    $ErrorActionPreference='Continue'
    node node_modules/@playwright/test/cli.js @testArgs 2>&1 | ForEach-Object {"$_"} | Set-Content -Encoding utf8 $log
    $code=$LASTEXITCODE
    Get-Content -Encoding utf8 $log | Select-String 'Error:|Expected:|Received:|failed|passed|Timeout| at .*visual|^  (ok|x) ' | Select-Object -Last 34
    if ($code){throw "Playwright failed, see $log"}
    $env:VISUAL_IMAGE_ID | Set-Content -Encoding utf8 "$log.image"
  } finally {docker stop $container | Out-Null}
} finally {Pop-Location;Remove-Item Env:CVU_SETUP_TOKEN;$env:CVU_ISOLATED_ONBOARD=$previousFlag}
