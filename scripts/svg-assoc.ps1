#Requires -Version 5.1
[CmdletBinding()]
param()

$ErrorActionPreference = "Stop"

# Ensure UTF-8 console I/O for Chinese output
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
[Console]::InputEncoding = [System.Text.Encoding]::UTF8

$IsZh = (
    [System.Globalization.CultureInfo]::CurrentUICulture.TwoLetterISOLanguageName -eq "zh" -or
    [System.Globalization.CultureInfo]::InstalledUICulture.TwoLetterISOLanguageName -eq "zh" -or
    [System.Globalization.CultureInfo]::CurrentCulture.TwoLetterISOLanguageName -eq "zh"
)

function Msg([string]$zh, [string]$en) {
    if ($IsZh) { return $zh } else { return $en }
}

$ProgId = "SVGOrganize.svg"
$AppName = "SVG Organize"
$ExeName = "svg-organize.exe"
$ExePath = Join-Path $PSScriptRoot $ExeName

$ThumbDllName = "svg_thumbnail_provider.dll"
$ThumbDllPath = Join-Path $PSScriptRoot $ThumbDllName
$ThumbClsid = "{8F4B2D7A-9C3E-4A1B-B6E5-7D2F4C8A1E90}"
$ThumbProviderIid = "{E357FCCD-A995-4576-B01F-234630154E96}"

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

# Helper: Remove Explorer UserChoice override for an extension (no UAC needed when not kernel-locked)
function Remove-UserChoice([string]$ext) {
    $psPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Explorer\FileExts\$ext\UserChoice"
    if (-not (Test-Path -LiteralPath $psPath)) {
        return $true
    }
    try {
        # Current user is the owner of UserChoice; remove the Deny SetValue ACE first
        $acl = Get-Acl -LiteralPath $psPath
        $denyRules = $acl.GetAccessRules($true, $false, [System.Security.Principal.SecurityIdentifier]) |
            Where-Object { $_.AccessControlType -eq [System.Security.AccessControlType]::Deny }
        foreach ($rule in $denyRules) {
            $null = $acl.RemoveAccessRule($rule)
        }
        Set-Acl -LiteralPath $psPath -AclObject $acl -ErrorAction Stop
        Remove-Item -LiteralPath $psPath -Recurse -Force -ErrorAction Stop
        return $true
    } catch {
        return $false
    }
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

function Register-ThumbnailProvider {
    if (-not (Test-Path -LiteralPath $ThumbDllPath -PathType Leaf)) {
        return $false
    }

    $clsidKey = "$RegClasses\CLSID\$ThumbClsid"
    Set-KeyDefault $clsidKey "SVG Organize Thumbnail Provider"
    Set-KeyDefault "$clsidKey\InprocServer32" $ThumbDllPath
    Set-KeyValue "$clsidKey\InprocServer32" "ThreadingModel" "Apartment"

    foreach ($ext in @(".svg", ".svgz", $ProgId)) {
        Set-KeyDefault "$RegClasses\$ext\ShellEx\$ThumbProviderIid" $ThumbClsid
    }
    return $true
}

function Unregister-ThumbnailProvider {
    foreach ($ext in @(".svg", ".svgz")) {
        $thumbKey = "$RegClasses\$ext\ShellEx\$ThumbProviderIid"
        if (Test-Path $thumbKey) {
            $cur = (Get-ItemProperty -Path $thumbKey -ErrorAction SilentlyContinue).'(default)'
            if ($cur -eq $ThumbClsid) {
                Remove-Item -Path $thumbKey -Recurse -Force -ErrorAction SilentlyContinue
            }
        }
    }

    $clsidKey = "$RegClasses\CLSID\$ThumbClsid"
    if (Test-Path $clsidKey) {
        Remove-Item -Path $clsidKey -Recurse -Force -ErrorAction SilentlyContinue
    }
}

function Register-SvgOrganize([bool]$withThumbnail = $true) {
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
    $userChoiceBlocked = $false
    foreach ($ext in @(".svg", ".svgz")) {
        if (-not (Remove-UserChoice $ext)) {
            $userChoiceBlocked = $true
        }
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

    # 5) Explorer Thumbnail Provider (.svg / .svgz)
    if ($withThumbnail) {
        $thumbRegistered = Register-ThumbnailProvider
    } else {
        Unregister-ThumbnailProvider
        $thumbRegistered = $false
    }

    Update-ShellAssociation
    return [PSCustomObject]@{
        UserChoiceCleared  = (-not $userChoiceBlocked)
        ThumbnailRegistered = $thumbRegistered
    }
}

function Clear-SvgOrganize([bool]$clearDefaults = $true) {
    $userChoiceBlocked = $false
    foreach ($ext in @(".svg", ".svgz")) {
        if ($clearDefaults) {
            if (-not (Remove-UserChoice $ext)) {
                $userChoiceBlocked = $true
            }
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

    Unregister-ThumbnailProvider

    if (Test-Path $RegRegApps) {
        Remove-ItemProperty -Path $RegRegApps -Name $AppName -ErrorAction SilentlyContinue
    }

    Update-ShellAssociation
    return (-not $userChoiceBlocked)
}

function Switch-BrowserForSvg([string]$browserName, [string]$targetProgId) {
    # Clear SVG Organize entries first, and clear .svgz association
    $ok = Clear-SvgOrganize -clearDefaults $true

    # Set .svg to browser ProgID
    if (-not (Remove-UserChoice ".svg")) {
        $ok = $false
    }
    Set-KeyDefault "$RegClasses\.svg" $targetProgId
    Set-KeyValue "$RegClasses\.svg\OpenWithProgids" $targetProgId ""

    Update-ShellAssociation
    return $ok
}

function Prompt-OpenDefaultApps {
    Write-Host (Msg "[提示] Windows 锁定了 .svg 的 UserChoice 默认保护（即便管理员权限也无法直接绕过）。" "[Note] Windows locked the .svg UserChoice protection (even UAC/Admin cannot bypass it directly).") -ForegroundColor Yellow
    Write-Host (Msg "已在系统“打开方式 / 默认应用”中完成注册，只需在系统设置里点选一次即可生效。" "The app is now registered in Windows 'Open With / Default Apps'. Just select it once in Settings.") -ForegroundColor Yellow
    $openSettings = (Read-Host (Msg "是否立即打开 Windows“默认应用”设置？(Y/n)" "Open Windows 'Default apps' settings now? (Y/n)")).Trim()
    if ($openSettings -eq "" -or $openSettings -match "^[Yy]") {
        Start-Process "ms-settings:defaultapps"
    }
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

    Write-Host (Msg "  [4] 重新应用 SVG Organize 关联（并更新缩略图渲染组件）" "  [4] Re-apply SVG Organize association (and update thumbnail provider)")
    Write-Host (Msg "  [0] 退出不修改" "  [0] Exit without changes")
    Write-Host ""

    $choice = (Read-Host (Msg "请输入选项编号 (0-4)" "Enter your choice (0-4)")).Trim()
    Write-Host ""

    switch ($choice) {
        "1" {
            $ok = Clear-SvgOrganize -clearDefaults $true
            Write-Host (Msg "[完成] 已清除 SVG Organize 的 .svg 与 .svgz 注册表关联。" "[Done] Cleared SVG Organize associations for .svg and .svgz.") -ForegroundColor Green
            if (-not $ok) { Prompt-OpenDefaultApps }
        }
        "2" {
            if (-not $chrome.Installed) {
                Write-Host (Msg "[提示] 当前系统未检测到 Google Chrome，未做修改。" "[Info] Google Chrome was not detected on this system. No changes made.") -ForegroundColor Yellow
            } else {
                $ok = Switch-BrowserForSvg "Google Chrome" $chrome.ProgId
                Write-Host (Msg "[完成] 已将 .svg 切换为 Google Chrome 打开，并已清除 .svgz 关联。" "[Done] Switched .svg to Google Chrome and cleared .svgz association.") -ForegroundColor Green
                if (-not $ok) {
                    Prompt-OpenDefaultApps
                } else {
                    Write-Host (Msg "提示：若 Win10/11 首次双击仍弹出选择框，勾选“始终使用”即可。" "Tip: If Windows asks once on next double-click, select 'Always' to lock it in.") -ForegroundColor DarkGray
                }
            }
        }
        "3" {
            if (-not $edge.Installed) {
                Write-Host (Msg "[提示] 当前系统未检测到 Microsoft Edge，未做修改。" "[Info] Microsoft Edge was not detected on this system. No changes made.") -ForegroundColor Yellow
            } else {
                $ok = Switch-BrowserForSvg "Microsoft Edge" $edge.ProgId
                Write-Host (Msg "[完成] 已将 .svg 切换为 Microsoft Edge 打开，并已清除 .svgz 关联。" "[Done] Switched .svg to Microsoft Edge and cleared .svgz association.") -ForegroundColor Green
                if (-not $ok) {
                    Prompt-OpenDefaultApps
                } else {
                    Write-Host (Msg "提示：若 Win10/11 首次双击仍弹出选择框，勾选“始终使用”即可。" "Tip: If Windows asks once on next double-click, select 'Always' to lock it in.") -ForegroundColor DarkGray
                }
            }
        }
        "4" {
            $res = Register-SvgOrganize
            Write-Host (Msg "[完成] 已重新应用 SVG Organize 的 .svg 与 .svgz 关联！" "[Done] Re-applied SVG Organize association for .svg and .svgz!") -ForegroundColor Green
            if ($res.ThumbnailRegistered) {
                Write-Host (Msg "[完成] 已注册 Explorer 缩略图渲染组件 ($ThumbDllName)。" "[Done] Registered Explorer thumbnail provider ($ThumbDllName).") -ForegroundColor Green
            } else {
                Write-Host (Msg "[提示] 未找到 $ThumbDllName，已跳过缩略图渲染注册。" "[Note] $ThumbDllName not found; skipped thumbnail provider registration.") -ForegroundColor DarkGray
            }
            if (-not $res.UserChoiceCleared) { Prompt-OpenDefaultApps }
        }
        default {
            Write-Host (Msg "已取消操作，未做任何修改。" "Cancelled. No changes made.") -ForegroundColor DarkGray
        }
    }
} else {
    Write-Host (Msg "当前注册表中尚未挂载 SVG Organize 的默认打开方式。" "SVG Organize file association is NOT currently registered.") -ForegroundColor Yellow
    Write-Host (Msg "程序路径: $ExePath" "Executable: $ExePath") -ForegroundColor DarkGray
    Write-Host ""
    Write-Host (Msg "  [1] 应用到注册表（为当前用户关联 .svg 与 .svgz，并启用缩略图渲染）" "  [1] Apply to registry (associate .svg & .svgz and enable thumbnails)")
    Write-Host (Msg "  [2] 仅注册程序关联（不注册 DLL 缩略图）" "  [2] Register app association only (skip DLL thumbnail provider)")
    Write-Host (Msg "  [其他] 退出" "  [Other] Exit")
    Write-Host ""

    $choice = (Read-Host (Msg "请输入选项 (1-2)，其他键退出" "Enter choice (1-2), or any other key to exit")).Trim()
    Write-Host ""

    if ($choice -eq "1" -or $choice -eq "2") {
        $withThumbnail = ($choice -eq "1")
        $res = Register-SvgOrganize -withThumbnail $withThumbnail
        Write-Host (Msg "[完成] 已为当前用户注册 .svg 与 .svgz 的默认打开方式！" "[Done] Registered .svg and .svgz association for the current user!") -ForegroundColor Green
        if (-not $withThumbnail) {
            Write-Host (Msg "[提示] 已按选择跳过 Explorer 缩略图组件注册。" "[Note] Skipped Explorer thumbnail provider registration as requested.") -ForegroundColor DarkGray
        } elseif ($res.ThumbnailRegistered) {
            Write-Host (Msg "[完成] 已注册 Explorer 缩略图渲染组件 ($ThumbDllName)。" "[Done] Registered Explorer thumbnail provider ($ThumbDllName).") -ForegroundColor Green
        } else {
            Write-Host (Msg "[提示] 未找到 $ThumbDllName，已跳过缩略图渲染注册。" "[Note] $ThumbDllName not found; skipped thumbnail provider registration.") -ForegroundColor DarkGray
        }
        if (-not $res.UserChoiceCleared) {
            Prompt-OpenDefaultApps
        } else {
            Write-Host (Msg "提示：若此前已设置过其他默认应用，Win10/11 首次双击时可能提示确认，选择“SVG Organize”并勾选“始终”即可。" "Tip: If another default app was previously set, Windows may ask once on double-click—choose 'SVG Organize' and select 'Always'.") -ForegroundColor DarkGray
        }
    } else {
        Write-Host (Msg "已退出，未做任何修改。" "Exited. No changes made.") -ForegroundColor DarkGray
    }
}

Write-Host ""
