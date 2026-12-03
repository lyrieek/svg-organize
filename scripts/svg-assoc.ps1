#Requires -Version 5.1
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

# Ensure UTF-8 console I/O for Chinese output
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8

$IsZh = ([System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -eq "zh")

function Msg([string]$zh, [string]$en) {
    if ($IsZh) { return $zh } else { return $en }
}

$ProgId = "SVGOrganize.svg"
$AppName = "SVG Organize"
$ExeName = "svg-organize.exe"
$ExePath = Join-Path $PSScriptRoot $ExeName

$RegClasses = "HKCU:\Software\Classes"
$RegAppCap = "HKCU:\Software\SVG Organize\Capabilities"
$RegRegApps = "HKCU:\Software\RegisteredApplications"

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  SVG Organize - $(Msg 'Windows 文件关联工具' 'Windows File Association')" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# 1. Verify svg-organize.exe exists in the same directory
if (-not (Test-Path -LiteralPath $ExePath -PathType Leaf)) {
    Write-Host (Msg "[错误] 在当前目录未找到 $ExeName！" "[Error] $ExeName not found in the current directory!") -ForegroundColor Red
    Write-Host (Msg "请将本脚本放在与 $ExeName 相同的目录后重试。" "Please place this script in the same folder as $ExeName and try again.") -ForegroundColor Yellow
    Write-Host (Msg "当前目录: $PSScriptRoot" "Current directory: $PSScriptRoot") -ForegroundColor DarkGray
    Write-Host ""
    exit 1
}

# Helper: Refresh Windows Explorer icon & association cache
function Update-ShellAssociation {
    try {
        Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
public static class ShellNotifyHelper {
    [DllImport("shell32.dll", CharSet = CharSet.Auto, SetLastError = true)]
    public static extern void SHChangeNotify(uint wEventId, uint uFlags, IntPtr dwItem1, IntPtr dwItem2);
}
"@ -ErrorAction SilentlyContinue
        [ShellNotifyHelper]::SHChangeNotify(0x08000000, 0x0000, [IntPtr]::Zero, [IntPtr]::Zero)
    } catch {
        # Non-fatal if P/Invoke fails
    }
}

# Helper: Remove Explorer UserChoice override for an extension
function Remove-UserChoice([string]$ext) {
    $regPath = "HKCU\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\$ext\UserChoice"
    & reg.exe delete $regPath /f 2>$null | Out-Null
}

# Helper: Detect installed browser (Chrome / Edge)
function Find-Browser([string]$exeFile, [string]$progIdName, [string[]]$fallbackPaths) {
    $foundExe = $null
    foreach ($root in @("HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\$exeFile", "HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\$exeFile")) {
        if (Test-Path $root) {
            $val = (Get-ItemProperty -Path $root -ErrorAction SilentlyContinue).'(default)'
            if ($val -and (Test-Path -LiteralPath $val -PathType Leaf)) {
                $foundExe = $val
                break
            }
        }
    }
    if (-not $foundExe) {
        foreach ($p in $fallbackPaths) {
            if ($p -and (Test-Path -LiteralPath $p -PathType Leaf)) {
                $foundExe = $p
                break
            }
        }
    }

    $hasProgId = (Test-Path "HKCU:\Software\Classes\$progIdName") -or (Test-Path "HKLM:\Software\Classes\$progIdName")
    return [PSCustomObject]@{
        Installed = [bool]($foundExe -and $hasProgId)
        ExePath   = $foundExe
        ProgId    = $progIdName
        HasProgId = $hasProgId
    }
}

function Set-KeyDefault([string]$path, [string]$value) {
    if (-not (Test-Path $path)) {
        New-Item -Path $path -Force | Out-Null
    }
    Set-ItemProperty -Path $path -Name "(Default)" -Value $value
}

function Set-KeyValue([string]$path, [string]$name, [string]$value) {
    if (-not (Test-Path $path)) {
        New-Item -Path $path -Force | Out-Null
    }
    Set-ItemProperty -Path $path -Name $name -Value $value
}

function Register-SvgOrganize {
    # 1) ProgID
    Set-KeyDefault "$RegClasses\$ProgId" "SVG Vector Image"
    Set-KeyDefault "$RegClasses\$ProgId\DefaultIcon" "`"$ExePath`",0"
    Set-KeyDefault "$RegClasses\$ProgId\shell\open\command" "`"$ExePath`" `"%1`""

    # 2) Applications entry (Open With)
    $appKey = "$RegClasses\Applications\$ExeName"
    Set-KeyValue $appKey "FriendlyAppName" $AppName
    Set-KeyDefault "$appKey\shell\open\command" "`"$ExePath`" `"%1`""
    Set-KeyValue "$appKey\SupportedTypes" ".svg" ""
    Set-KeyValue "$appKey\SupportedTypes" ".svgz" ""

    # 3) Extensions (.svg & .svgz)
    foreach ($ext in @(".svg", ".svgz")) {
        Remove-UserChoice $ext
        Set-KeyDefault "$RegClasses\$ext" $ProgId
        Set-KeyValue "$RegClasses\$ext" "Content Type" "image/svg+xml"
        Set-KeyValue "$RegClasses\$ext" "PerceivedType" "image"
        Set-KeyValue "$RegClasses\$ext\OpenWithProgids" $ProgId ""
    }

    # 4) Windows Default Apps Capabilities
    Set-KeyValue $RegAppCap "ApplicationName" $AppName
    Set-KeyValue $RegAppCap "ApplicationDescription" "Fast SVG / SVGZ viewer, organizer, and editor"
    Set-KeyValue "$RegAppCap\FileAssociations" ".svg" $ProgId
    Set-KeyValue "$RegAppCap\FileAssociations" ".svgz" $ProgId
    Set-KeyValue $RegRegApps $AppName "Software\SVG Organize\Capabilities"

    Update-ShellAssociation
}

function Clear-SvgOrganize([bool]$clearDefaults = $true) {
    foreach ($ext in @(".svg", ".svgz")) {
        if ($clearDefaults) {
            Remove-UserChoice $ext
            $extKey = "$RegClasses\$ext"
            if (Test-Path $extKey) {
                $cur = (Get-ItemProperty -Path $extKey -ErrorAction SilentlyContinue).'(default)'
                if ($cur -eq $ProgId) {
                    Remove-ItemProperty -Path $extKey -Name "(Default)" -ErrorAction SilentlyContinue
                }
            }
        }
        $openWith = "$RegClasses\$ext\OpenWithProgids"
        if (Test-Path $openWith) {
            Remove-ItemProperty -Path $openWith -Name $ProgId -ErrorAction SilentlyContinue
        }
    }

    foreach ($k in @("$RegClasses\$ProgId", "$RegClasses\Applications\$ExeName", "HKCU:\Software\SVG Organize")) {
        if (Test-Path $k) {
            Remove-Item -Path $k -Recurse -Force -ErrorAction SilentlyContinue
        }
    }

    if (Test-Path $RegRegApps) {
        Remove-ItemProperty -Path $RegRegApps -Name $AppName -ErrorAction SilentlyContinue
    }

    Update-ShellAssociation
}

function Switch-BrowserForSvg([string]$browserName, [string]$targetProgId) {
    # Clear SVG Organize entries first, and clear .svgz association
    Clear-SvgOrganize -clearDefaults $true

    # Set .svg to browser ProgID
    Remove-UserChoice ".svg"
    Set-KeyDefault "$RegClasses\.svg" $targetProgId
    Set-KeyValue "$RegClasses\.svg\OpenWithProgids" $targetProgId ""

    Update-ShellAssociation
}

# 2. Check current registry state
$isRegistered = Test-Path "$RegClasses\$ProgId"

if ($isRegistered) {
    $chrome = Find-Browser "chrome.exe" "ChromeHTML" @(
        "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
        "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe"
    )
    $edge = Find-Browser "msedge.exe" "MSEdgeHTM" @(
        "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
        "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe"
    )

    Write-Host (Msg "检测到注册表中已挂载 SVG Organize 默认打开方式（.svg / .svgz）。" "SVG Organize file association (.svg / .svgz) is currently registered.") -ForegroundColor Green
    Write-Host (Msg "是否要清除或切换默认打开方式？" "Do you want to clear or switch the default handler?") -ForegroundColor White
    Write-Host ""
    Write-Host (Msg "  [1] 清除 SVG Organize 的默认打开方式（移除 .svg 与 .svgz 关联）" "  [1] Clear SVG Organize association (removes .svg & .svgz)")

    if ($chrome.Installed) {
        Write-Host (Msg "  [2] 换成 Google Chrome 打开 .svg（注意：同时会清除 .svgz 关联）" "  [2] Switch .svg to Google Chrome (Note: .svgz association will be cleared)")
    } else {
        Write-Host (Msg "  [2] 换成 Google Chrome 打开 [未检测到 Chrome]" "  [2] Switch .svg to Google Chrome [Chrome not detected]") -ForegroundColor DarkGray
    }

    if ($edge.Installed) {
        Write-Host (Msg "  [3] 换成 Microsoft Edge 打开 .svg（注意：同时会清除 .svgz 关联）" "  [3] Switch .svg to Microsoft Edge (Note: .svgz association will be cleared)")
    } else {
        Write-Host (Msg "  [3] 换成 Microsoft Edge 打开 [未检测到 Edge]" "  [3] Switch .svg to Microsoft Edge [Edge not detected]") -ForegroundColor DarkGray
    }

    Write-Host (Msg "  [0] 退出不修改" "  [0] Exit without changes")
    Write-Host ""

    $choice = (Read-Host (Msg "请输入选项编号 (0-3)" "Enter your choice (0-3)")).Trim()
    Write-Host ""

    switch ($choice) {
        "1" {
            Clear-SvgOrganize -clearDefaults $true
            Write-Host (Msg "[完成] 已清除 SVG Organize 的 .svg 与 .svgz 注册表关联。" "[Done] Cleared SVG Organize associations for .svg and .svgz.") -ForegroundColor Green
        }
        "2" {
            if (-not $chrome.Installed) {
                Write-Host (Msg "[提示] 当前系统未检测到 Google Chrome，未做修改。" "[Info] Google Chrome was not detected on this system. No changes made.") -ForegroundColor Yellow
            } else {
                Switch-BrowserForSvg "Google Chrome" $chrome.ProgId
                Write-Host (Msg "[完成] 已将 .svg 切换为 Google Chrome 打开，并已清除 .svgz 关联。" "[Done] Switched .svg to Google Chrome and cleared .svgz association.") -ForegroundColor Green
                Write-Host (Msg "提示：若 Win10/11 首次双击仍弹出选择框，勾选“始终使用”即可。" "Tip: If Windows asks once on next double-click, select 'Always' to lock it in.") -ForegroundColor DarkGray
            }
        }
        "3" {
            if (-not $edge.Installed) {
                Write-Host (Msg "[提示] 当前系统未检测到 Microsoft Edge，未做修改。" "[Info] Microsoft Edge was not detected on this system. No changes made.") -ForegroundColor Yellow
            } else {
                Switch-BrowserForSvg "Microsoft Edge" $edge.ProgId
                Write-Host (Msg "[完成] 已将 .svg 切换为 Microsoft Edge 打开，并已清除 .svgz 关联。" "[Done] Switched .svg to Microsoft Edge and cleared .svgz association.") -ForegroundColor Green
                Write-Host (Msg "提示：若 Win10/11 首次双击仍弹出选择框，勾选“始终使用”即可。" "Tip: If Windows asks once on next double-click, select 'Always' to lock it in.") -ForegroundColor DarkGray
            }
        }
        default {
            Write-Host (Msg "已取消操作，未做任何修改。" "Cancelled. No changes made.") -ForegroundColor DarkGray
        }
    }
} else {
    Write-Host (Msg "当前注册表中尚未挂载 SVG Organize 的默认打开方式。" "SVG Organize file association is NOT currently registered.") -ForegroundColor Yellow
    Write-Host (Msg "程序路径: $ExePath" "Executable: $ExePath") -ForegroundColor DarkGray
    Write-Host ""
    Write-Host (Msg "  [1] 应用到注册表（为当前用户关联 .svg 与 .svgz）" "  [1] Apply to registry (associate .svg & .svgz for current user)")
    Write-Host (Msg "  [其他] 退出" "  [Other] Exit")
    Write-Host ""

    $choice = (Read-Host (Msg "按 1 应用到注册表，其他键退出" "Press 1 to apply to registry, or any other key to exit")).Trim()
    Write-Host ""

    if ($choice -eq "1") {
        Register-SvgOrganize
        Write-Host (Msg "[完成] 已为当前用户注册 .svg 与 .svgz 的默认打开方式！" "[Done] Registered .svg and .svgz association for the current user!") -ForegroundColor Green
        Write-Host (Msg "提示：若此前已设置过其他默认应用，Win10/11 首次双击时可能提示确认，选择“SVG Organize”并勾选“始终”即可。" "Tip: If another default app was previously set, Windows may ask once on double-click—choose 'SVG Organize' and select 'Always'.") -ForegroundColor DarkGray
    } else {
        Write-Host (Msg "已退出，未做任何修改。" "Exited. No changes made.") -ForegroundColor DarkGray
    }
}

Write-Host ""
