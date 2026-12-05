# Media reader (GSMTC) for Notch Windows. Prints one JSON object per line on stdout.
# Commands on stdin: prev | toggle | next | refresh | seek <whole seconds>. Exits when stdin closes.
# Keep this file ASCII only (Windows PowerShell 5.1 reads BOM-less files as ANSI).
$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'

$out = New-Object System.IO.StreamWriter([Console]::OpenStandardOutput(), (New-Object System.Text.UTF8Encoding($false)))
$out.AutoFlush = $true

function Send-Json($value) { $out.WriteLine((ConvertTo-Json -InputObject $value -Compress)) }

try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.IInputStream, Windows.Storage.Streams, ContentType = WindowsRuntime]

    $asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
    } | Select-Object -First 1
    $asStream = [System.IO.WindowsRuntimeStreamExtensions].GetMethod('AsStreamForRead', [type[]]@([Windows.Storage.Streams.IInputStream]))

    function Wait-Result($operation, [type]$type) {
        $task = $asTask.MakeGenericMethod($type).Invoke($null, @($operation))
        if (-not $task.Wait(5000)) { throw 'WinRT timeout' }
        $task.Result
    }

    $managerType = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]
    $manager = Wait-Result ($managerType::RequestAsync()) $managerType
} catch {
    Send-Json @{ type = 'error'; message = $_.Exception.Message }
    exit 1
}

# Fullscreen detection (so the notch stays away from games and videos).
# The Win32 calls are declared in memory: nothing is compiled to disk.
$native = $null
try {
    $assembly = [AppDomain]::CurrentDomain.DefineDynamicAssembly((New-Object System.Reflection.AssemblyName('NotchNative')), [System.Reflection.Emit.AssemblyBuilderAccess]::Run)
    $builder = $assembly.DefineDynamicModule('NotchNative').DefineType('Win32', 'Public, Class')
    function Add-Native($name, $dll, [type]$returns, [type[]]$parameters) {
        $method = $builder.DefinePInvokeMethod($name, $dll, 'Public, Static, PinvokeImpl', [System.Reflection.CallingConventions]::Standard, $returns, $parameters, [System.Runtime.InteropServices.CallingConvention]::Winapi, [System.Runtime.InteropServices.CharSet]::Auto)
        $method.SetImplementationFlags('PreserveSig')
    }
    Add-Native 'SHQueryUserNotificationState' 'shell32.dll' ([int]) @([int].MakeByRefType())
    Add-Native 'GetForegroundWindow' 'user32.dll' ([IntPtr]) @()
    Add-Native 'GetWindowRect' 'user32.dll' ([bool]) @([IntPtr], [IntPtr])
    Add-Native 'GetClassName' 'user32.dll' ([int]) @([IntPtr], [System.Text.StringBuilder], [int])
    Add-Native 'GetWindowLong' 'user32.dll' ([int]) @([IntPtr], [int])
    Add-Native 'MonitorFromWindow' 'user32.dll' ([IntPtr]) @([IntPtr], [int])
    Add-Native 'GetMonitorInfo' 'user32.dll' ([bool]) @([IntPtr], [IntPtr])
    $native = $builder.CreateType()
    $rectBuffer = [System.Runtime.InteropServices.Marshal]::AllocHGlobal(16)
    $monitorBuffer = [System.Runtime.InteropServices.Marshal]::AllocHGlobal(40)
} catch { $native = $null }

function Read-Int($buffer, $offset) { [System.Runtime.InteropServices.Marshal]::ReadInt32($buffer, $offset) }

function Test-Fullscreen {
    $state = 0
    $arguments = [object[]]@($state)
    if ($native.GetMethod('SHQueryUserNotificationState').Invoke($null, $arguments) -eq 0) {
        # 2 = full screen app, 3 = Direct3D full screen, 4 = presentation mode
        if (@(2, 3, 4) -contains $arguments[0]) { return $true }
    }
    $window = $native::GetForegroundWindow()
    if ($window -eq [IntPtr]::Zero) { return $false }
    $class = New-Object System.Text.StringBuilder 64
    $null = $native::GetClassName($window, $class, 64)
    if (@('Progman', 'WorkerW', 'Shell_TrayWnd') -contains $class.ToString()) { return $false }
    # Maximized windows with a title bar are not full screen (auto-hidden taskbar case).
    $style = $native::GetWindowLong($window, -16)
    if (($style -band 0x01000000) -and (($style -band 0x00C00000) -eq 0x00C00000)) { return $false }
    [System.Runtime.InteropServices.Marshal]::WriteInt32($monitorBuffer, 40)
    if (-not $native::GetMonitorInfo($native::MonitorFromWindow($window, 2), $monitorBuffer)) { return $false }
    if (((Read-Int $monitorBuffer 36) -band 1) -eq 0) { return $false }  # primary monitor only
    if (-not $native::GetWindowRect($window, $rectBuffer)) { return $false }
    return ((Read-Int $rectBuffer 0) -le (Read-Int $monitorBuffer 4)) -and ((Read-Int $rectBuffer 4) -le (Read-Int $monitorBuffer 8)) -and
        ((Read-Int $rectBuffer 8) -ge (Read-Int $monitorBuffer 12)) -and ((Read-Int $rectBuffer 12) -ge (Read-Int $monitorBuffer 16))
}

$script:fullscreen = $false
function Update-Fullscreen {
    if ($null -eq $native) { return }
    try {
        $value = [bool](Test-Fullscreen)
        if ($value -ne $script:fullscreen) {
            $script:fullscreen = $value
            Send-Json ([ordered]@{ type = 'fullscreen'; value = $value })
        }
    } catch {}
}

function Read-Thumbnail($reference) {
    if ($null -eq $reference) { return '' }
    try {
        $stream = Wait-Result ($reference.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
        $reader = $asStream.Invoke($null, @($stream))
        $memory = New-Object System.IO.MemoryStream
        try {
            $reader.CopyTo($memory)
            if ($memory.Length -eq 0 -or $memory.Length -gt 4MB) { return '' }
            $bytes = $memory.ToArray()
            $type = 'image/png'
            if ($bytes[0] -eq 0xFF -and $bytes[1] -eq 0xD8) { $type = 'image/jpeg' }
            return "data:$type;base64," + [Convert]::ToBase64String($bytes)
        } finally {
            $reader.Dispose()
            $memory.Dispose()
        }
    } catch { return '' }
}

$script:lastState = ''
$script:lastTrack = ''
$script:thumb = ''
$script:tries = 0

function Publish($value) {
    $json = ConvertTo-Json -InputObject $value -Compress
    if ($json -ne $script:lastState) {
        $script:lastState = $json
        $out.WriteLine($json)
    }
}

function Update-State {
    $session = $manager.GetCurrentSession()
    if ($null -eq $session) {
        $script:lastTrack = ''
        Publish ([ordered]@{ type = 'media'; active = $false })
        return
    }
    $props = Wait-Result ($session.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
    $info = $session.GetPlaybackInfo()
    $track = "$($session.SourceAppUserModelId)|$($props.Title)|$($props.Artist)|$($props.AlbumTitle)"
    if ($track -ne $script:lastTrack) { $script:lastTrack = $track; $script:thumb = ''; $script:tries = 0 }
    # The thumbnail often arrives late, so read it a few times.
    if ($script:tries -lt 6) {
        $script:tries++
        $fresh = Read-Thumbnail $props.Thumbnail
        if ($fresh) { $script:thumb = $fresh }
    }
    $time = $session.GetTimelineProperties()
    Publish ([ordered]@{
        type      = 'media'
        active    = $true
        position  = [math]::Round($time.Position.TotalSeconds, 1)
        duration  = [math]::Round(($time.EndTime - $time.StartTime).TotalSeconds, 1)
        updated   = $time.LastUpdatedTime.ToUnixTimeMilliseconds()
        app       = [string]$session.SourceAppUserModelId
        title     = [string]$props.Title
        artist    = [string]$props.Artist
        album     = [string]$props.AlbumTitle
        playing   = ([string]$info.PlaybackStatus -eq 'Playing')
        canPrev   = [bool]$info.Controls.IsPreviousEnabled
        canNext   = [bool]$info.Controls.IsNextEnabled
        canSeek   = ([bool]$info.Controls.IsPlaybackPositionEnabled -and $time.EndTime -gt $time.StartTime)
        thumbnail = $script:thumb
    })
}

function Invoke-Seek($session, [int]$seconds) {
    if (-not $session.GetPlaybackInfo().Controls.IsPlaybackPositionEnabled) { return }
    $time = $session.GetTimelineProperties()
    # The position is absolute, in 100 ns ticks.
    $target = $time.StartTime.Ticks + [long]$seconds * 10000000
    if ($target -gt $time.EndTime.Ticks) { return }
    $null = Wait-Result ($session.TryChangePlaybackPositionAsync($target)) ([bool])
}

function Invoke-MediaCommand($command) {
    $session = $manager.GetCurrentSession()
    if ($null -eq $session) { return }
    if ($command -match '^seek ([0-9]{1,6})$') {
        Invoke-Seek $session ([int]$Matches[1])
        # Publish again even if nothing changed, so a refused seek snaps back in the UI.
        $script:lastState = ''
        return
    }
    $operation = switch ($command) {
        'prev' { $session.TrySkipPreviousAsync() }
        'next' { $session.TrySkipNextAsync() }
        'toggle' { $session.TryTogglePlayPauseAsync() }
    }
    if ($operation) { $null = Wait-Result $operation ([bool]) }
}

$stdin = New-Object System.IO.StreamReader([Console]::OpenStandardInput())
$pending = $stdin.ReadLineAsync()
$round = 0
while ($true) {
    try {
        Update-Fullscreen
        if ($pending.Wait(500)) {
            $line = $pending.Result
            if ($null -eq $line) { break }
            $pending = $stdin.ReadLineAsync()
            if ($line.Trim() -eq 'refresh') { $script:lastState = ''; $script:lastTrack = '' }
            else { Invoke-MediaCommand $line.Trim(); Start-Sleep -Milliseconds 250 }
            $round = 0
        }
        # Fullscreen is checked every 500 ms, media state about once a second.
        if ($round++ % 2 -eq 0) { Update-State }
    } catch {
        # The session can vanish mid-read; try again on the next round.
        Start-Sleep -Milliseconds 1000
    }
}
