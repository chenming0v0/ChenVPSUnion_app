#requires -Version 7.0
param(
  [Parameter(Mandatory)][string]$OutputDir,
  [string]$Image = 'cvu-visual',
  [string]$Reviewer,
  [string]$Filter = '.',
  [switch]$Regression,
  [switch]$Account
)
$ErrorActionPreference = 'Stop'
if ($env:GITHUB_ACTIONS) { throw '原型验收仅限本地 Docker' }
if ($Regression -and $Account) { throw '常规回归和账号专项需要独立数据库' }
if (!$Reviewer) {
  $root = (Resolve-Path "$PSScriptRoot/../../..").Path
  $Reviewer = docker build -q -f "$root/原型评审/Dockerfile" $root
  if ($LASTEXITCODE) { throw '构建本地验收容器失败' }
}
$dir = [IO.Directory]::CreateDirectory([IO.Path]::GetFullPath($OutputDir)).FullName
$suite = if ($Regression) { 'reg' } elseif ($Account) { 'account' } else { 'visual' }
$run = [guid]::NewGuid().ToString()
$controller = "cvu-review-$run"
$previousToken = $env:CVU_SETUP_TOKEN
try {
  $env:CVU_SETUP_TOKEN = [Convert]::ToHexString([Security.Cryptography.RandomNumberGenerator]::GetBytes(24))
  # 每组使用全新控制端，仅与验收容器共享回环网络。
  docker run --rm -d --network none --name $controller --tmpfs /opt/cvu/data:uid=65532,gid=65532,mode=700 `
    -e CVU_SETUP_TOKEN $Image | Out-Null
  if ($LASTEXITCODE) { throw '启动测试控制端失败' }
  try {
    $imageId = docker inspect --format '{{.Image}}' $controller
    if ($LASTEXITCODE) { throw '读取测试镜像信息失败' }
    docker run --rm --init --shm-size=1g --network "container:$controller" `
      --mount "type=bind,source=$dir,target=/out" -e CVU_SETUP_TOKEN `
      -e "VISUAL_RUN=$run" -e "VISUAL_IMAGE_ID=$imageId" $Reviewer $suite $Filter
    if ($LASTEXITCODE) { throw "验收失败，详见 $dir/$suite.log" }
  } finally { docker stop -t 5 $controller | Out-Null }
} finally { $env:CVU_SETUP_TOKEN = $previousToken }
