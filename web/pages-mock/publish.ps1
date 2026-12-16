param([string]$Site = 'D:\code\BeaverH.github.io')
$ErrorActionPreference = 'Stop'
$target = 'guradrail_frontend_design/index.html'
function Invoke-SiteGit {
    $result = & git -C $Site @args
    if ($LASTEXITCODE -ne 0) { throw "Git failed: $args" }
    $result
}
if ((Invoke-SiteGit branch --show-current) -ne 'main') { throw "Select the Pages main branch." }
if ((Invoke-SiteGit remote get-url --push origin) -notmatch '^https://github\.com/BeaverH/BeaverH\.github\.io(\.git)?$') { throw "Unexpected Pages remote." }
if (Invoke-SiteGit status --porcelain -- $target) { throw "Local edits in $target. Review them first." }
if (Invoke-SiteGit diff --cached --name-only) { throw "Review staged changes in the Pages repository first." }
Invoke-SiteGit fetch origin main
if ((Invoke-SiteGit rev-parse HEAD) -ne (Invoke-SiteGit rev-parse FETCH_HEAD)) { throw "Pages main differs from the remote. Review before publishing." }
& node "$PSScriptRoot/build.mjs"
if ($LASTEXITCODE -ne 0) { throw 'Build failed.' }
New-Item -Path "$Site/guradrail_frontend_design" -ItemType Directory -Force | Out-Null
Copy-Item -LiteralPath "$PSScriptRoot/../../.artifacts/pages/$target" -Destination "$Site/$target"
if (Invoke-SiteGit status --porcelain -- $target) {
    Invoke-SiteGit add -- $target
    Invoke-SiteGit commit --only -m "Update AgentEval V2 Mock with Profile Evaluation" -- $target
    Invoke-SiteGit push origin HEAD:refs/heads/main
} else { Write-Host 'Already up to date.' }
Write-Host "https://beaverh.github.io/guradrail_frontend_design/"
