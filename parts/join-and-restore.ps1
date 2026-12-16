<#
.SYNOPSIS
    把分片的还原脚本拼接回 restore-eSDK_JS.ps1，并可以接着执行还原。
.DESCRIPTION
    把本脚本、restore-eSDK_JS.manifest.txt 和全部 restore-eSDK_JS.part-NNNN.txt 放在同一个目录，然后运行：
        powershell -NoProfile -ExecutionPolicy Bypass -File .\join-and-restore.ps1 -Target D:\work\eSDK_JS

    拼接时会逐个分片核对 SHA-256，有分片缺失或损坏会指出是哪一个并且不执行还原。
    只拼接、不还原时省略 -Target。
.PARAMETER Target
    还原到的目录；给出时拼接完成后立即执行还原。
.PARAMETER PartDir
    分片所在的目录，默认是本脚本所在目录。
.PARAMETER Out
    拼接生成的还原脚本路径，默认是分片目录下的 restore-eSDK_JS.ps1。
.EXAMPLE
    .\join-and-restore.ps1 -Target D:\work\eSDK_JS
#>
param(
    [string]$Target = '',
    [string]$PartDir = $PSScriptRoot,
    [string]$Out = (Join-Path $PSScriptRoot 'restore-eSDK_JS.ps1')
)

$ErrorActionPreference = 'Stop'
$timer = [Diagnostics.Stopwatch]::StartNew()
try {
    $PartDir = $PartDir.TrimEnd('\')
    $manifestPath = Join-Path $PartDir 'restore-eSDK_JS.manifest.txt'
    if (-not [IO.File]::Exists($manifestPath)) { throw "找不到清单文件: $manifestPath" }
    $manifest = @([IO.File]::ReadAllLines($manifestPath) | Where-Object { $_.Trim().Length -gt 0 })
    $parts = @(Get-ChildItem -LiteralPath $PartDir -Filter 'restore-eSDK_JS.part-*.txt' | Sort-Object Name)
    if ($parts.Count -ne $manifest.Count) { throw ("分片数量不对: 目录里有 {0} 个，清单里登记了 {1} 个" -f $parts.Count, $manifest.Count) }

    $sha = [Security.Cryptography.SHA256]::Create()
    $utf8 = [Text.Encoding]::UTF8
    $bad = [Collections.Generic.List[string]]::new()
    $writer = [IO.StreamWriter]::new($Out, $false, [Text.UTF8Encoding]::new($true))
    try {
        for ($i = 0; $i -lt $parts.Count; $i++) {
            # 按行归一化后计算哈希：分片的换行符在传输中变成 LF 或 CRLF、末尾多出或少一个换行，都不影响校验
            $text = [IO.File]::ReadAllText($parts[$i].FullName).Replace("`r`n", "`n").TrimEnd([char]10)
            $actual = ([BitConverter]::ToString($sha.ComputeHash($utf8.GetBytes($text)))).Replace('-', '').ToLowerInvariant()
            $expected = ($manifest[$i] -split '\s+')[0]
            if ($actual -ne $expected) { $bad.Add($parts[$i].Name) }
            $writer.Write($text.Replace("`n", "`r`n") + "`r`n")
        }
    } finally { $writer.Dispose() }

    if ($bad.Count -gt 0) {
        Remove-Item -LiteralPath $Out -Force
        Write-Host ("有 {0} 个分片校验失败，没有执行还原:" -f $bad.Count) -ForegroundColor Red
        $bad | Select-Object -First 30 | ForEach-Object { Write-Host ("  " + $_) }
        if ($bad.Count -gt 30) { Write-Host ("  ...另外 {0} 个" -f ($bad.Count - 30)) }
        exit 1
    }
    Write-Host ("拼接完成: {0} 个分片 -> {1}（{2:N1} MB），用时 {3:N0} 秒，全部通过校验。" -f $parts.Count, $Out, ((Get-Item -LiteralPath $Out).Length / 1MB), $timer.Elapsed.TotalSeconds)

    if ($Target) {
        & powershell -NoProfile -ExecutionPolicy Bypass -File $Out -Target $Target
        exit $LASTEXITCODE
    }
    Write-Host ("接下来运行: powershell -NoProfile -ExecutionPolicy Bypass -File `"{0}`" -Target <目标目录>" -f $Out)
} catch {
    Write-Host ("拼接失败: " + $_.Exception.Message) -ForegroundColor Red
    exit 1
}
