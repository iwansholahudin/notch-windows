# Test helper for e2e-packaged: a real window under the notch, plus a click-through probe.
# Reads one command per line from stdin, answers one JSON line per command:
#   normal | max | top  : place the test window (middle of screen / maximized / dragged to the top)
#   probe               : which process is hit at the probe point
#   click               : real left click there, ONLY if the hit window is the test window; mouse is put back
#   hover | back        : move the real mouse to the probe point / back to where it was
#   clickstay           : instant click and leave the mouse there
#   hold | release      : press at the probe point and keep it down / let go
#   glide               : move up to the probe point with real mouse input (fast, then very slow)
#   glideclick          : same, then a normal click shortly after stopping
#   quit
param([int]$OffsetX = 0, [int]$OffsetY = 40)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class Probe {
  [StructLayout(LayoutKind.Sequential)] public struct P { public int X; public int Y; }
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  [DllImport("user32.dll")] public static extern IntPtr WindowFromPoint(P p);
  [DllImport("user32.dll")] public static extern IntPtr GetAncestor(IntPtr h, uint flags);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool attach);
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool GetCursorPos(out P p);
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint flags, uint dx, uint dy, uint data, UIntPtr extra);
}
'@
[Probe]::SetProcessDPIAware() | Out-Null

$script:clicks = 0
$form = New-Object System.Windows.Forms.Form
$form.Text = 'Notch uji topEdge'
$form.BackColor = [System.Drawing.Color]::SteelBlue
$form.StartPosition = 'Manual'
# A normal title bar on purpose: a borderless maximized window covers the taskbar and counts as
# fullscreen. The probe point must be below the title bar, or MouseDown is not raised.
$form.Add_MouseDown({ $script:clicks++ })
$work = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
$form.Bounds = New-Object System.Drawing.Rectangle ($work.X + 100), ($work.Y + 200), 600, 300
$form.Show()

function Wait-Pump([int]$ms) {
    $end = (Get-Date).AddMilliseconds($ms)
    while ((Get-Date) -lt $end) { [System.Windows.Forms.Application]::DoEvents(); Start-Sleep -Milliseconds 10 }
}

# A background process may not take the foreground; borrow the input queue of the current one.
function Set-Active {
    $current = [Probe]::GetForegroundWindow()
    $other = [uint32]0
    $thread = [Probe]::GetWindowThreadProcessId($current, [ref]$other)
    $mine = [Probe]::GetCurrentThreadId()
    [Probe]::AttachThreadInput($mine, $thread, $true) | Out-Null
    [Probe]::SetForegroundWindow($form.Handle) | Out-Null
    [Probe]::AttachThreadInput($mine, $thread, $false) | Out-Null
    $form.Activate()
}

$point = New-Object Probe+P
$point.X = [int]($work.X + $work.Width / 2) + $OffsetX
$point.Y = $work.Y + $OffsetY
$script:saved = $null

function Get-Hit {
    $root = [Probe]::GetAncestor([Probe]::WindowFromPoint($point), 2)
    $owner = [uint32]0
    [Probe]::GetWindowThreadProcessId($root, [ref]$owner) | Out-Null
    @{ pid = [int]$owner; test = ($root -eq $form.Handle) }
}

function Send-Button([uint32]$flag) { [Probe]::mouse_event($flag, 0, 0, 0, [UIntPtr]::Zero) }
$script:held = $false
function Release-Button { if ($script:held) { Send-Button 4; $script:held = $false } }

# Real mouse movement (counts as input, unlike SetCursorPos): absolute move on the primary screen.
$screen = [System.Windows.Forms.Screen]::PrimaryScreen.Bounds
function Send-Move([int]$x, [int]$y) {
    $dx = [uint32][math]::Ceiling($x * 65535 / ($screen.Width - 1))
    $dy = [uint32][math]::Ceiling($y * 65535 / ($screen.Height - 1))
    [Probe]::mouse_event(0x8001, $dx, $dy, 0, [UIntPtr]::Zero)
}
function Move-Glide {
    for ($y = $point.Y + 120; $y -gt $point.Y + 12; $y -= 8) { Send-Move $point.X $y; Wait-Pump 15 }
    for ($y = $point.Y + 12; $y -ge $point.Y; $y -= 1) { Send-Move $point.X $y; Wait-Pump 30 }
}

function Save-Mouse { $p = New-Object Probe+P; [Probe]::GetCursorPos([ref]$p) | Out-Null; $script:saved = $p }
function Restore-Mouse { if ($script:saved) { [Probe]::SetCursorPos($script:saved.X, $script:saved.Y) | Out-Null; $script:saved = $null } }

try {
    [Console]::Out.WriteLine('{"ready":true}')
    while ($true) {
        $read = [Console]::In.ReadLineAsync()
        while (-not $read.IsCompleted) { Wait-Pump 20 }
        $command = $read.Result
        if (($null -eq $command) -or ($command -eq 'quit')) { break }
        $answer = @{}
        switch ($command) {
            'normal' { $form.WindowState = 'Normal'; $form.Bounds = New-Object System.Drawing.Rectangle ($work.X + 100), ($work.Y + 200), 600, 300; Set-Active }
            'max' { $form.WindowState = 'Maximized'; Set-Active }
            'top' { $form.WindowState = 'Normal'; $form.Bounds = New-Object System.Drawing.Rectangle ([int]($work.X + $work.Width / 2 - 350)), $work.Y, 700, 400; Set-Active }
            'probe' { $answer = Get-Hit }
            'click' {
                $answer = Get-Hit
                $answer.clicked = $false
                if ($answer.test) {
                    $before = $script:clicks
                    Save-Mouse
                    [Probe]::SetCursorPos($point.X, $point.Y) | Out-Null
                    [Probe]::mouse_event(2, 0, 0, 0, [UIntPtr]::Zero)
                    [Probe]::mouse_event(4, 0, 0, 0, [UIntPtr]::Zero)
                    Wait-Pump 120
                    Restore-Mouse
                    $answer.clicked = ($script:clicks -gt $before)
                }
            }
            'hover' { Save-Mouse; [Probe]::SetCursorPos($point.X, $point.Y) | Out-Null }
            'back' { Restore-Mouse }
            { $_ -in 'clickstay', 'hold' } {
                # Press only when the test window is what gets hit.
                $answer.done = (Get-Hit).test
                if ($answer.done) {
                    Save-Mouse
                    [Probe]::SetCursorPos($point.X, $point.Y) | Out-Null
                    Wait-Pump 250
                    Send-Button 2
                    $script:held = $true
                    # An instant tap (touchpad): down and up with nothing in between.
                    if ($command -eq 'clickstay') { Release-Button }
                }
            }
            { $_ -in 'glide', 'glideclick' } {
                $answer.done = (Get-Hit).test
                if ($answer.done) {
                    Save-Mouse
                    Move-Glide
                    if ($command -eq 'glideclick') {
                        Wait-Pump 150
                        Send-Button 2
                        $script:held = $true
                        Wait-Pump 90
                        Release-Button
                    }
                }
            }
            'release' { Release-Button }
        }
        Wait-Pump 100
        $answer.foreground = ([Probe]::GetForegroundWindow() -eq $form.Handle)
        [Console]::Out.WriteLine(($answer | ConvertTo-Json -Compress))
    }
} finally {
    Release-Button
    Restore-Mouse
    $form.Close()
}
