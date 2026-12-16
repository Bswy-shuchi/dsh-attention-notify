# popup v3 - Linear-style compact card (348x76, hairline border, single accent)
param(
  [string]$req = '',
  [string]$ack = '',
  [string]$log = ''
)

# Visual language: Linear-style restraint, mapped onto DSH theme tokens.
# - 12px radius card on a single surface, 1px hairline border drawn INSIDE the region
# - one accent only (status dot + the single action), never decorative colour
# - dense type scale: 13px semibold title, 12px secondary caption, 12px medium action
# - hierarchy from the surface ladder and spacing, not from drop shadows

function Note([string]$line) {
  try {
    $enc = New-Object System.Text.UTF8Encoding($false)
    [System.IO.File]::AppendAllText($log, $line + [Environment]::NewLine, $enc)
  } catch { }
}

function HexColor([string]$value, [string]$fallback) {
  $v = $value
  if ([string]::IsNullOrWhiteSpace($v)) { $v = $fallback }
  if ($v -notmatch '^#[0-9a-fA-F]{6}$') { $v = $fallback }
  return [System.Drawing.ColorTranslator]::FromHtml($v)
}

function Lum([System.Drawing.Color]$c) {
  return (0.2126 * $c.R + 0.7152 * $c.G + 0.0722 * $c.B) / 255.0
}

function Mix([System.Drawing.Color]$a, [System.Drawing.Color]$b, [double]$t) {
  return [System.Drawing.Color]::FromArgb(
    [int][math]::Round($a.R + ($b.R - $a.R) * $t),
    [int][math]::Round($a.G + ($b.G - $a.G) * $t),
    [int][math]::Round($a.B + ($b.B - $a.B) * $t))
}

function RoundPath([int]$x, [int]$y, [int]$w, [int]$h, [int]$r) {
  $p = New-Object System.Drawing.Drawing2D.GraphicsPath
  $d = $r * 2
  $p.AddArc($x, $y, $d, $d, 180, 90)
  $p.AddArc($x + $w - $d, $y, $d, $d, 270, 90)
  $p.AddArc($x + $w - $d, $y + $h - $d, $d, $d, 0, 90)
  $p.AddArc($x, $y + $h - $d, $d, $d, 90, 90)
  $p.CloseFigure()
  return $p
}

# The click happens while this popup is the foreground window, so Windows lets it
# hand the foreground to another process - that is the one moment we can raise DSH.
function Raise-App([string]$procName) {
  if ([string]::IsNullOrWhiteSpace($procName)) { $procName = 'DeepSeek Harness' }
  $best = [IntPtr]::Zero
  try {
    $best = [DshWin]::Find($procName)
  } catch {
    Note ('raise find error ' + $_.Exception.Message)
    return
  }
  if ($best -eq [IntPtr]::Zero) { Note ('raise none ' + $procName); return }

  try {
    if ([DshWin]::IsIconic($best)) {
      [void][DshWin]::ShowWindow($best, 9)
      Start-Sleep -Milliseconds 150
    }
    [void][DshWin]::SetWindowPos($best, [IntPtr](-1), 0, 0, 0, 0, 0x0043)
    [void][DshWin]::SetWindowPos($best, [IntPtr](-2), 0, 0, 0, 0, 0x0003)
    $ok = [DshWin]::SetForegroundWindow($best)
    Note ('raise step1 ok=' + $ok + ' fg=' + [DshWin]::GetForegroundWindow())
    if (-not $ok) {
      [void][DshWin]::BringWindowToTop($best)
      $ok = [DshWin]::Force($best)
      Note ('raise step2 ok=' + $ok + ' fg=' + [DshWin]::GetForegroundWindow())
    }
    if (-not $ok) {
      $f = New-Object DshWin+FLASHWINFO
      $f.cbSize = [System.Runtime.InteropServices.Marshal]::SizeOf($f)
      $f.hwnd = $best
      $f.dwFlags = 0x0000000E
      $f.uCount = 3
      $f.dwTimeout = 0
      [void][DshWin]::FlashWindowEx([ref]$f)
    }
    Note ('raise ' + $ok + ' hwnd=' + $best)
  } catch {
    Note ('raise error ' + $_.Exception.Message)
  }
}

$form = $null
$script:rid = 'x'

try {
  Add-Type -AssemblyName System.Windows.Forms
  Add-Type -AssemblyName System.Drawing
  [System.Windows.Forms.Application]::EnableVisualStyles()

  $j = Get-Content -Raw -Path $req -Encoding UTF8 | ConvertFrom-Json
  $script:rid = [string]$j.id
  $title = [string]$j.title
  $detail = [string]$j.detail
  $slot = [int]$j.slot
  $script:app = [string]$j.appName

  $colors = $j.colors
  $bgValue = ''; $borderValue = ''; $textValue = ''; $subValue = ''; $brandValue = ''; $layerValue = ''
  if ($null -ne $colors) {
    $bgValue = [string]$colors.bg
    $borderValue = [string]$colors.border
    $textValue = [string]$colors.text
    $subValue = [string]$colors.textSecondary
    $brandValue = [string]$colors.brand
    $layerValue = [string]$colors.layer
  }

  $bg = HexColor $bgValue '#ffffff'
  $border = HexColor $borderValue '#e4e4e7'
  $text = HexColor $textValue '#18181b'
  $sub = HexColor $subValue '#71717a'
  $brand = HexColor $brandValue '#2563eb'
  $layer = HexColor $layerValue '#f4f4f5'

  if (-not ([System.Management.Automation.PSTypeName]'DshWin').Type) {
    Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class DshWin {
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [StructLayout(LayoutKind.Sequential)]
  public struct POINT { public int X; public int Y; }
  [StructLayout(LayoutKind.Sequential)]
  public struct WINDOWPLACEMENT {
    public int length; public int flags; public int showCmd;
    public POINT ptMinPosition; public POINT ptMaxPosition; public RECT rcNormalPosition;
  }
  [StructLayout(LayoutKind.Sequential)]
  public struct FLASHWINFO { public uint cbSize; public IntPtr hwnd; public uint dwFlags; public uint uCount; public uint dwTimeout; }
  public delegate bool EnumProc(IntPtr h, IntPtr l);

  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
  [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
  [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint attachTo, uint attachFrom, bool attach);
  [DllImport("user32.dll")] public static extern void SwitchToThisWindow(IntPtr h, bool altTab);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr after, int x, int y, int cx, int cy, uint flags);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool GetWindowPlacement(IntPtr h, ref WINDOWPLACEMENT p);
  [DllImport("user32.dll")] public static extern bool FlashWindowEx(ref FLASHWINFO f);

  static int Area(IntPtr h) {
    var wp = new WINDOWPLACEMENT();
    wp.length = Marshal.SizeOf(wp);
    if (GetWindowPlacement(h, ref wp)) {
      int w = wp.rcNormalPosition.Right - wp.rcNormalPosition.Left;
      int ht = wp.rcNormalPosition.Bottom - wp.rcNormalPosition.Top;
      if (w > 0 && ht > 0) return w * ht;
    }
    RECT r;
    if (GetWindowRect(h, out r)) return (r.Right - r.Left) * (r.Bottom - r.Top);
    return 0;
  }

  // Windows only lets the foreground process hand over the foreground, and a popup
  // that was just clicked usually qualifies - but not always, so keep two fallbacks.
  public static bool Force(IntPtr h) {
    if (SetForegroundWindow(h)) return true;
    IntPtr fg = GetForegroundWindow();
    uint fgThread = 0;
    if (fg != IntPtr.Zero) GetWindowThreadProcessId(fg, out fgThread);
    uint self = GetCurrentThreadId();
    bool ok = false;
    try {
      if (fgThread != 0) AttachThreadInput(self, fgThread, true);
      ok = SetForegroundWindow(h);
      if (fgThread != 0) AttachThreadInput(self, fgThread, false);
    } catch { }
    if (!ok) {
      try { SwitchToThisWindow(h, true); ok = true; } catch { }
    }
    return ok;
  }

  // The app window is sometimes minimized and its owner process name is not always
  // readable, so match on the window title first and fall back to the process name.
  public static IntPtr Find(string appName) {
    IntPtr best = IntPtr.Zero;
    int bestArea = 0;
    EnumWindows((h, l) => {
      if (!IsWindowVisible(h)) return true;
      var cls = new StringBuilder(256);
      GetClassName(h, cls, 256);
      if (cls.ToString().StartsWith("WindowsForms10")) return true;
      var txt = new StringBuilder(512);
      GetWindowText(h, txt, 512);
      bool match = txt.ToString().IndexOf(appName, StringComparison.OrdinalIgnoreCase) >= 0;
      if (!match) {
        uint pid;
        GetWindowThreadProcessId(h, out pid);
        try {
          var p = System.Diagnostics.Process.GetProcessById((int)pid);
          if (p.ProcessName.IndexOf(appName, StringComparison.OrdinalIgnoreCase) >= 0) match = true;
        } catch { }
      }
      if (!match) return true;
      int area = Area(h);
      if (area > bestArea) { bestArea = area; best = h; }
      return true;
    }, IntPtr.Zero);
    return best;
  }
}
"@
  }

  $wa = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
  $w = 348
  $h = 76
  $radius = 12

  $form = New-Object System.Windows.Forms.Form
  $form.FormBorderStyle = [System.Windows.Forms.FormBorderStyle]::None
  $form.StartPosition = [System.Windows.Forms.FormStartPosition]::Manual
  $form.TopMost = $true
  $form.ShowInTaskbar = $false
  $form.Width = $w
  $form.Height = $h
  $form.BackColor = $bg
  $form.ForeColor = $text
  $form.KeyPreview = $true
  $form.Cursor = [System.Windows.Forms.Cursors]::Hand
  $dbProp = $form.GetType().GetProperty('DoubleBuffered', [System.Reflection.BindingFlags]'Instance,NonPublic')
  if ($dbProp) { $dbProp.SetValue($form, $true) }

  $regionPath = RoundPath 0 0 $w $h $radius
  $form.Region = New-Object System.Drawing.Region($regionPath)

  $x = $wa.Right - $w - 16
  $y = $wa.Bottom - 16 - $h - ($slot * ($h + 10))
  $form.Location = New-Object System.Drawing.Point($x, $y)

  $dotSize = 6
  $dotX = 18
  $dotY = [int](($h - $dotSize) / 2)

  # Hover surface = brand wash (token surface-hover). Tool tier allows colour
  # only for state, and "can be clicked" is a state: the wash ties the whole card
  # to the same accent as the dot and the cross instead of introducing a second
  # neutral ramp. 6% in light / 12% in dark lands just under the layer that reads
  # as "selected", so the card never looks pressed or urgent.
  $hoverBase = $layer
  if ([math]::Abs((Lum $layer) - (Lum $bg)) -lt 0.05) {
    $hoverBase = $bg
  }
  $hoverStrength = 0.08
  if ((Lum $bg) -lt 0.5) {
    $hoverStrength = 0.14
  }
  $hover = Mix $hoverBase $brand $hoverStrength

  $fontTitle = New-Object System.Drawing.Font("Microsoft YaHei UI", 9.75, [System.Drawing.FontStyle]::Bold)
  $fontCaption = New-Object System.Drawing.Font("Microsoft YaHei UI", 8.25)
  $fontCross = New-Object System.Drawing.Font("Microsoft YaHei UI", 11)

  $tfLeft = [System.Windows.Forms.TextFormatFlags]::SingleLine -bor [System.Windows.Forms.TextFormatFlags]::EndEllipsis -bor [System.Windows.Forms.TextFormatFlags]::VerticalCenter -bor [System.Windows.Forms.TextFormatFlags]::NoPadding
  $tfRight = $tfLeft -bor [System.Windows.Forms.TextFormatFlags]::Right

  $form.Add_Paint({
    $g = $_.Graphics
    $g.SmoothingMode = [System.Drawing.Drawing2D.SmoothingMode]::AntiAlias
    if ($script:hovering) {
      $fill = RoundPath 1 1 ($form.Width - 2) ($form.Height - 2) ($radius - 1)
      $fb = New-Object System.Drawing.SolidBrush($hover)
      $g.FillPath($fb, $fill)
      $fb.Dispose()
      $fill.Dispose()
      [System.Windows.Forms.TextRenderer]::DrawText($g, "×", $fontCross, (New-Object System.Drawing.Rectangle(310, 20, 24, 36)), $sub, $tfRight)
    }
    $pen = New-Object System.Drawing.Pen($border, 1)
    $edge = RoundPath 1 1 ($form.Width - 2) ($form.Height - 2) ($radius - 1)
    $g.DrawPath($pen, $edge)
    $edge.Dispose()
    $pen.Dispose()
    $brush = New-Object System.Drawing.SolidBrush($brand)
    $g.FillEllipse($brush, $dotX, $dotY, $dotSize, $dotSize)
    $brush.Dispose()
    [System.Windows.Forms.TextRenderer]::DrawText($g, $title, $fontTitle, (New-Object System.Drawing.Rectangle(32, 15, 268, 20)), $text, $tfLeft)
    [System.Windows.Forms.TextRenderer]::DrawText($g, $detail, $fontCaption, (New-Object System.Drawing.Rectangle(32, 40, 268, 18)), $sub, $tfLeft)
  })

  $form.Add_Click({
    # Two intents share the card: clicking the body opens the session, clicking the
    # close mark only dismisses. The mark sits where the hover cross is painted.
    $onCross = ($_.X -ge 306 -and $_.X -le 340 -and $_.Y -ge 14 -and $_.Y -le 62)
    $action = 'dismiss'
    $form.Hide()
    if (-not $onCross) {
      # Hide first: a window that disappears hands the foreground back to whoever was
      # active before, which would undo the raise if the card were still on screen.
      Raise-App $script:app
      $action = 'open'
    }
    try {
      $enc = New-Object System.Text.UTF8Encoding($false)
      [System.IO.File]::WriteAllText($ack, '{"id":"' + $script:rid + '","action":"' + $action + '"}', $enc)
    } catch { }
    $form.Close()
  })

  $script:hovering = $false
  $hoverTimer = New-Object System.Windows.Forms.Timer
  $hoverTimer.Interval = 100
  $hoverTimer.Add_Tick({
    $p = $form.PointToClient([System.Windows.Forms.Cursor]::Position)
    $inside = $form.ClientRectangle.Contains($p)
    if ($inside -ne $script:hovering) {
      $script:hovering = $inside
      $form.Invalidate()
    }
  })
  $form.Add_Closed({ $hoverTimer.Stop() })
  $hoverTimer.Start()

  $form.Add_KeyDown({
    if ($_.KeyCode -eq [System.Windows.Forms.Keys]::Escape) { $form.Close() }
  })

  Note ("shown " + $script:rid + " slot=" + $slot + " x=" + $x + " y=" + $y)

  [System.Windows.Forms.Application]::Run($form)
  Note ("closed " + $script:rid)
} catch {
  Note ("error " + $_.Exception.ToString())
  exit 1
}
