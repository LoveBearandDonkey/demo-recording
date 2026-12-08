using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text;
using System.Threading;
using System.Windows.Automation;
using System.Windows.Forms;

namespace DemoRecording
{
    public static class ScreenCapture
    {
        private delegate bool WindowCallback(IntPtr window, IntPtr data);

        [DllImport("user32.dll")]
        private static extern IntPtr SetThreadDpiAwarenessContext(IntPtr context);
        [DllImport("user32.dll")]
        private static extern bool EnumWindows(WindowCallback callback, IntPtr data);
        [DllImport("user32.dll")]
        private static extern bool IsWindowVisible(IntPtr window);
        [DllImport("user32.dll", CharSet = CharSet.Unicode)]
        private static extern int GetWindowText(IntPtr window, StringBuilder title, int capacity);
        [DllImport("user32.dll")]
        private static extern uint GetWindowThreadProcessId(IntPtr window, out int process);
        [DllImport("user32.dll")]
        private static extern IntPtr GetForegroundWindow();
        [DllImport("user32.dll")]
        private static extern bool SetForegroundWindow(IntPtr window);
        [DllImport("user32.dll")]
        private static extern bool ShowWindow(IntPtr window, int command);
        [DllImport("user32.dll")]
        private static extern bool SetPhysicalCursorPos(int x, int y);
        [DllImport("user32.dll")]
        private static extern bool GetPhysicalCursorPos(out Point point);
        [DllImport("user32.dll")]
        private static extern void mouse_event(uint flags, uint x, uint y, uint data, UIntPtr extraInfo);
        [DllImport("user32.dll")]
        private static extern void keybd_event(byte key, byte scan, uint flags, UIntPtr extraInfo);

        private const int Marker = 0x15DBB9;
        private const string SelectionControl = "RecordingSelectionRect";

        public static void UsePhysicalPixels()
        {
            if (SetThreadDpiAwarenessContext(new IntPtr(-4)) == IntPtr.Zero)
                throw new InvalidOperationException("Could not use per-monitor physical coordinates.");
        }

        private static string WindowTitle(IntPtr window)
        {
            var title = new StringBuilder(512);
            GetWindowText(window, title, title.Capacity);
            return title.ToString();
        }

        private static string ProcessName(IntPtr window)
        {
            int process;
            GetWindowThreadProcessId(window, out process);
            if (process == 0) return "";
            try
            {
                using (var owner = Process.GetProcessById(process)) return owner.ProcessName;
            }
            catch (ArgumentException)
            {
                return "";
            }
        }

        private static List<IntPtr> VisibleWindows()
        {
            var windows = new List<IntPtr>();
            EnumWindows((window, data) =>
            {
                if (IsWindowVisible(window)) windows.Add(window);
                return true;
            }, IntPtr.Zero);
            return windows;
        }

        private static IntPtr ChromeWindow(string marker)
        {
            return VisibleWindows().Find(window => ProcessName(window) == "chrome" &&
                WindowTitle(window).StartsWith(marker + " - ", StringComparison.Ordinal));
        }

        private static void ActivateChrome(IntPtr chrome)
        {
            if (chrome == IntPtr.Zero) throw new InvalidOperationException("The recording Chrome window was not found.");
            ShowWindow(chrome, 3);
            SetForegroundWindow(chrome);
            Thread.Sleep(150);
            if (GetForegroundWindow() == chrome) return;
            // Windows can deny a background process the foreground until it receives input.
            keybd_event(0x12, 0, 0, UIntPtr.Zero);
            try { SetForegroundWindow(chrome); }
            finally { keybd_event(0x12, 0, 2, UIntPtr.Zero); }
            Thread.Sleep(150);
            if (GetForegroundWindow() != chrome)
                throw new InvalidOperationException("Chrome did not come to the foreground.");
        }

        private static AutomationElement Find(AutomationElement root, string automationId)
        {
            return root.FindFirst(TreeScope.Descendants,
                new PropertyCondition(AutomationElement.AutomationIdProperty, automationId));
        }

        public static string Measure(string marker)
        {
            var chrome = ChromeWindow(marker);
            ActivateChrome(chrome);
            var bounds = Screen.FromHandle(chrome).Bounds;
            for (int attempt = 0; attempt < 15; attempt++)
            {
                var frame = MeasureMarker(bounds);
                if (!frame.IsEmpty && GetForegroundWindow() == chrome)
                    return String.Format("{0},{1},{2},{3},{4}", chrome.ToInt64(), frame.X, frame.Y, frame.Width, frame.Height);
                Thread.Sleep(120);
            }
            throw new InvalidOperationException("Could not measure the Chrome viewport in physical pixels.");
        }

        public static long Maximize(string marker)
        {
            var chrome = ChromeWindow(marker);
            ActivateChrome(chrome);
            return chrome.ToInt64();
        }

        private static Rectangle MeasureMarker(Rectangle bounds)
        {
            using (var image = new Bitmap(bounds.Width, bounds.Height, PixelFormat.Format32bppRgb))
            {
                using (var graphics = Graphics.FromImage(image))
                    graphics.CopyFromScreen(bounds.Location, Point.Empty, bounds.Size);

                var data = image.LockBits(new Rectangle(Point.Empty, bounds.Size), ImageLockMode.ReadOnly, image.PixelFormat);
                try
                {
                    var pixels = new int[bounds.Width];
                    int left = bounds.Width, right = -1, top = bounds.Height, bottom = -1, count = 0;
                    for (int y = 0; y < bounds.Height; y++)
                    {
                        Marshal.Copy(IntPtr.Add(data.Scan0, y * data.Stride), pixels, 0, pixels.Length);
                        for (int x = 0; x < pixels.Length; x++)
                        {
                            if ((pixels[x] & 0xFFFFFF) != Marker) continue;
                            left = Math.Min(left, x);
                            right = Math.Max(right, x);
                            top = Math.Min(top, y);
                            bottom = y;
                            count++;
                        }
                    }
                    int width = right - left + 1, height = bottom - top + 1;
                    if (width < 32 || height < 32 || count != width * height) return Rectangle.Empty;
                    return new Rectangle(bounds.Left + left, bounds.Top + top, width, height);
                }
                finally { image.UnlockBits(data); }
            }
        }

        private static AutomationElement FindSnippingControl(string id)
        {
            IntPtr window;
            return FindSnippingControl(id, out window);
        }

        private static AutomationElement FindSnippingControl(string id, out IntPtr ownerWindow, Rectangle? screen = null)
        {
            foreach (var window in VisibleWindows())
            {
                if (screen.HasValue && Screen.FromHandle(window).Bounds != screen.Value) continue;
                var item = SnippingControlIn(window, id);
                if (item == null) continue;
                ownerWindow = window;
                return item;
            }
            ownerWindow = IntPtr.Zero;
            return null;
        }

        private static AutomationElement SnippingControlIn(IntPtr window, string id)
        {
            var owner = ProcessName(window);
            if (owner != "SnippingTool" && owner != "ScreenClippingHost") return null;
            try
            {
                var item = Find(AutomationElement.FromHandle(window), id);
                if (item != null && (id == SelectionControl || !item.Current.IsOffscreen)) return item;
            }
            catch (ElementNotAvailableException)
            {
                // The main window can disappear while the selection overlay is opening.
            }
            return null;
        }

        private static void Click(AutomationElement button)
        {
            ((InvokePattern)button.GetCurrentPattern(InvokePattern.Pattern)).Invoke();
        }

        private static IntPtr WaitForSelectionFocus(Rectangle screen)
        {
            IntPtr overlay = IntPtr.Zero;
            bool requestedFocus = false;
            for (int attempt = 0; attempt < 30; attempt++)
            {
                var foreground = GetForegroundWindow();
                if (foreground != IntPtr.Zero && Screen.FromHandle(foreground).Bounds == screen &&
                    SnippingControlIn(foreground, SelectionControl) != null) return foreground;

                // Snipping Tool can expose the selection before Windows transfers focus to it.
                if (attempt >= 4 && !requestedFocus &&
                    FindSnippingControl(SelectionControl, out overlay, screen) != null)
                {
                    SetForegroundWindow(overlay);
                    requestedFocus = true;
                }
                Thread.Sleep(150);
            }
            throw new InvalidOperationException(overlay == IntPtr.Zero
                ? "Snipping Tool did not open the recording overlay on Chrome's display."
                : "The Snipping Tool overlay did not become the foreground window.");
        }

        private static AutomationElement WaitForControl(IntPtr overlay, string id)
        {
            for (int attempt = 0; attempt < 30; attempt++)
            {
                var control = SnippingControlIn(overlay, id);
                if (control != null) return control;
                Thread.Sleep(150);
            }
            throw new InvalidOperationException("Snipping Tool did not expose " + id + ".");
        }

        private static void MoveCursor(Point point)
        {
            Point actual;
            if (!SetPhysicalCursorPos(point.X, point.Y) || !GetPhysicalCursorPos(out actual) || actual != point)
                throw new InvalidOperationException("The pointer could not reach the selection boundary.");
        }

        public static string Select(long handle, int x, int y, int width, int height)
        {
            var chrome = new IntPtr(handle);
            if (ProcessName(chrome) != "chrome")
                throw new InvalidOperationException("The recording Chrome window has closed.");
            if (FindSnippingControl(SelectionControl) != null ||
                FindSnippingControl("StopButton") != null)
                throw new InvalidOperationException("Close the existing Snipping Tool capture before preparing a new one.");

            ActivateChrome(chrome);
            const string uri = "ms-screenclip://capture/video?api-version=1.2&user-agent=DemoRecording&auto-save";
            using (Process.Start(uri)) {}
            bool verified = false;
            try
            {
                for (int attempt = 0; attempt < 30; attempt++)
                {
                    if (FindSnippingControl(SelectionControl) != null) break;
                    var newCapture = FindSnippingControl("NewCaptureButton");
                    if (newCapture != null)
                    {
                        if (FindSnippingControl("WinShiftRTipText") == null)
                            throw new InvalidOperationException("Snipping Tool did not enter video mode.");
                        Click(newCapture);
                        break;
                    }
                    Thread.Sleep(150);
                }
                var overlay = WaitForSelectionFocus(Screen.FromHandle(chrome).Bounds);
                var requested = new Rectangle(x, y, width, height);
                MoveCursor(requested.Location);
                if (GetForegroundWindow() != overlay)
                    throw new InvalidOperationException("The Snipping Tool overlay lost focus before selection.");
                mouse_event(2, 0, 0, 0, UIntPtr.Zero);
                try
                {
                    Thread.Sleep(75);
                    if (GetForegroundWindow() != overlay)
                        throw new InvalidOperationException("The Snipping Tool overlay lost focus during selection.");
                    MoveCursor(new Point(requested.Right, requested.Bottom));
                    Thread.Sleep(100);
                }
                finally { mouse_event(4, 0, 0, 0, UIntPtr.Zero); }

                var start = WaitForControl(overlay, "StartButton");
                var selected = WaitForControl(overlay, "CenterHandle").Current.BoundingRectangle;
                if (!start.Current.IsEnabled || selected.X != x || selected.Y != y ||
                    selected.Width != width || selected.Height != height)
                    throw new InvalidOperationException(String.Format(
                        "Snipping Tool selected ({0}), expected {1},{2},{3},{4}.", selected, x, y, width, height));
                verified = true;
                return String.Format("{0},{1},{2},{3}", selected.X, selected.Y, selected.Width, selected.Height);
            }
            finally
            {
                if (!verified)
                {
                    var cancel = FindSnippingControl("CancelButton") ?? FindSnippingControl("CloseButton");
                    if (FindSnippingControl(SelectionControl) != null && cancel != null)
                        Click(cancel);
                }
            }
        }
    }
}
