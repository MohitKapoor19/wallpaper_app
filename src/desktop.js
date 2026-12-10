// Win32 glue: puts a window between the desktop background and the desktop icons.
//
// Two desktop layouts exist:
//  * Classic (Windows 10 / 11 before 24H2): sending 0x052C to Progman spawns a
//    top-level WorkerW behind the icon view; we parent our window to it.
//  * "Raised desktop" (Windows 11 24H2+): Progman itself hosts SHELLDLL_DefView
//    (the icons) and a WorkerW child. We parent our window to Progman, put it
//    directly below the icon view, and push WorkerW below us.

const koffi = require('koffi');

const user32 = koffi.load('user32.dll');

const RECT = koffi.struct('RECT', { left: 'long', top: 'long', right: 'long', bottom: 'long' });
const EnumWindowsProc = koffi.proto('bool __stdcall EnumWindowsProc(intptr_t hwnd, intptr_t lParam)');

const FindWindowW = user32.func('intptr_t __stdcall FindWindowW(str16 cls, str16 name)');
const FindWindowExW = user32.func('intptr_t __stdcall FindWindowExW(intptr_t parent, intptr_t after, str16 cls, str16 name)');
const SendMessageTimeoutW = user32.func(
  'intptr_t __stdcall SendMessageTimeoutW(intptr_t hwnd, uint32_t msg, uintptr_t wParam, intptr_t lParam, uint32_t flags, uint32_t timeout, void *result)'
);
const EnumWindows = user32.func('bool __stdcall EnumWindows(EnumWindowsProc *cb, intptr_t lParam)');
const SetParent = user32.func('intptr_t __stdcall SetParent(intptr_t child, intptr_t parent)');
const GetWindowLongPtrW = user32.func('intptr_t __stdcall GetWindowLongPtrW(intptr_t hwnd, int index)');
const SetWindowLongPtrW = user32.func('intptr_t __stdcall SetWindowLongPtrW(intptr_t hwnd, int index, intptr_t value)');
const SetLayeredWindowAttributes = user32.func(
  'bool __stdcall SetLayeredWindowAttributes(intptr_t hwnd, uint32_t key, uint8_t alpha, uint32_t flags)'
);
const SetWindowPos = user32.func(
  'bool __stdcall SetWindowPos(intptr_t hwnd, intptr_t after, int x, int y, int cx, int cy, uint32_t flags)'
);
const GetSystemMetrics = user32.func('int __stdcall GetSystemMetrics(int index)');
const GetForegroundWindow = user32.func('intptr_t __stdcall GetForegroundWindow()');
const GetAncestor = user32.func('intptr_t __stdcall GetAncestor(intptr_t hwnd, uint32_t flags)');
const GetWindowRect = user32.func('bool __stdcall GetWindowRect(intptr_t hwnd, _Out_ RECT *rect)');
const GetClassNameW = user32.func('int __stdcall GetClassNameW(intptr_t hwnd, void *buf, int max)');
const IsZoomed = user32.func('bool __stdcall IsZoomed(intptr_t hwnd)');
const IsIconic = user32.func('bool __stdcall IsIconic(intptr_t hwnd)');
const IsWindowVisible = user32.func('bool __stdcall IsWindowVisible(intptr_t hwnd)');
const IsWindow = user32.func('bool __stdcall IsWindow(intptr_t hwnd)');
const SystemParametersInfoW = user32.func('bool __stdcall SystemParametersInfoW(uint32_t action, uint32_t param, void *pv, uint32_t ini)');

const GWL_STYLE = -16;
const GWL_EXSTYLE = -20;
const WS_CHILD = 0x40000000;
const WS_POPUP = 0x80000000;
const WS_CAPTION = 0x00c00000;
const WS_THICKFRAME = 0x00040000;
const WS_EX_LAYERED = 0x00080000;
const WS_EX_APPWINDOW = 0x00040000;
const WS_EX_TOOLWINDOW = 0x00000080;
const WS_EX_NOACTIVATE = 0x08000000;
const LWA_ALPHA = 0x2;
const SWP_NOSIZE = 0x1;
const SWP_NOMOVE = 0x2;
const SWP_NOZORDER = 0x4;
const SWP_NOACTIVATE = 0x10;
const SWP_SHOWWINDOW = 0x40;
const SMTO_NORMAL = 0x0;
const SM_XVIRTUALSCREEN = 76;
const SM_YVIRTUALSCREEN = 77;
const GA_ROOT = 2;
const SPI_GETDESKWALLPAPER = 0x0073;
const SPI_SETDESKWALLPAPER = 0x0014;

/** Electron's getNativeWindowHandle() Buffer -> HWND number. */
function hwndOf(win) {
  const buf = win.getNativeWindowHandle();
  return buf.length >= 8 ? Number(buf.readBigUInt64LE(0)) : buf.readUInt32LE(0);
}

function className(hwnd) {
  const buf = Buffer.alloc(512);
  const n = GetClassNameW(hwnd, buf, 256);
  return n > 0 ? buf.toString('utf16le', 0, n * 2) : '';
}

function findLegacyWorkerW() {
  let workerw = 0;
  const cb = koffi.register((top) => {
    if (FindWindowExW(top, 0, 'SHELLDLL_DefView', null)) {
      workerw = FindWindowExW(0, top, 'WorkerW', null);
    }
    return true;
  }, koffi.pointer(EnumWindowsProc));
  try {
    EnumWindows(cb, 0);
  } finally {
    koffi.unregister(cb);
  }
  return workerw;
}

/**
 * Pin `win` behind the desktop icons.
 * @param win     Electron BrowserWindow
 * @param rect    target rect in *physical* screen pixels {x, y, width, height}
 * @returns 'raised' | 'classic' | null
 */
function attachToDesktop(win, rect) {
  const hwnd = hwndOf(win);
  const progman = FindWindowW('Progman', null);
  if (!progman) return null;

  // Ask Explorer to create the WorkerW layer behind the icons.
  SendMessageTimeoutW(progman, 0x052c, 0xd, 0x1, SMTO_NORMAL, 1000, null);
  SendMessageTimeoutW(progman, 0x052c, 0, 0, SMTO_NORMAL, 1000, null);

  // Turn the popup into a plain child window.
  let style = Number(GetWindowLongPtrW(hwnd, GWL_STYLE));
  style = (style & ~(WS_POPUP | WS_CAPTION | WS_THICKFRAME)) | WS_CHILD;
  SetWindowLongPtrW(hwnd, GWL_STYLE, style >>> 0);
  let ex = Number(GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
  ex = (ex & ~WS_EX_APPWINDOW) | WS_EX_TOOLWINDOW | WS_EX_NOACTIVATE;

  // Child coordinates are relative to the virtual-screen origin.
  const x = rect.x - GetSystemMetrics(SM_XVIRTUALSCREEN);
  const y = rect.y - GetSystemMetrics(SM_YVIRTUALSCREEN);

  const shellView = FindWindowExW(progman, 0, 'SHELLDLL_DefView', null);
  const childWorker = FindWindowExW(progman, 0, 'WorkerW', null);

  if (shellView && childWorker) {
    // 24H2+: Progman is DirectComposition-backed; children must be layered to show up.
    SetWindowLongPtrW(hwnd, GWL_EXSTYLE, (ex | WS_EX_LAYERED) >>> 0);
    SetLayeredWindowAttributes(hwnd, 0, 255, LWA_ALPHA);
    SetParent(hwnd, progman);
    SetWindowPos(hwnd, shellView, x, y, rect.width, rect.height, SWP_NOACTIVATE | SWP_SHOWWINDOW);
    SetWindowPos(childWorker, hwnd, 0, 0, 0, 0, SWP_NOMOVE | SWP_NOSIZE | SWP_NOACTIVATE);
    return 'raised';
  }

  const workerw = findLegacyWorkerW();
  if (!workerw) return null;
  SetWindowLongPtrW(hwnd, GWL_EXSTYLE, ex >>> 0);
  SetParent(hwnd, workerw);
  SetWindowPos(hwnd, 0, x, y, rect.width, rect.height, SWP_NOZORDER | SWP_NOACTIVATE | SWP_SHOWWINDOW);
  return 'classic';
}

/** Re-applies the static wallpaper so Explorer repaints after we leave. */
function refreshStaticWallpaper() {
  const buf = Buffer.alloc(2048);
  if (!SystemParametersInfoW(SPI_GETDESKWALLPAPER, 1024, buf, 0)) return;
  let len = 0;
  while (len < buf.length - 2 && (buf[len] !== 0 || buf[len + 1] !== 0)) len += 2;
  // Same path, no ini update: just forces Explorer to repaint the background.
  SystemParametersInfoW(SPI_SETDESKWALLPAPER, 0, buf.subarray(0, len + 2), 0);
}

const IGNORED_FOREGROUND = new Set(['Progman', 'WorkerW', 'Shell_TrayWnd', 'Shell_SecondaryTrayWnd', '']);

/**
 * Describes the foreground window if it is a "real" app window that could be
 * covering a monitor. Returns null for the desktop/taskbar/minimised windows.
 */
function foregroundWindowInfo(ownHwnds) {
  const fg = GetForegroundWindow();
  if (!fg || !IsWindow(fg)) return null;
  const root = GetAncestor(fg, GA_ROOT) || fg;
  if (ownHwnds.has(root) || !IsWindowVisible(root) || IsIconic(root)) return null;
  if (IGNORED_FOREGROUND.has(className(root))) return null;
  const r = {};
  if (!GetWindowRect(root, r)) return null;
  return { rect: { x: r.left, y: r.top, width: r.right - r.left, height: r.bottom - r.top }, maximized: IsZoomed(root) };
}

/** Current Progman handle (changes whenever Explorer restarts). */
function desktopHandle() {
  return FindWindowW('Progman', null);
}

module.exports = { attachToDesktop, refreshStaticWallpaper, foregroundWindowInfo, hwndOf, desktopHandle };
