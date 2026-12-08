const { execFileSync, spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");
const { pathToFileURL } = require("node:url");

function chromeExecutable() {
  const candidates = [
    process.env.DEMO_CHROME_EXE,
    ...[process.env.LOCALAPPDATA, process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]
      .filter(Boolean).map((root) => path.join(root, "Google", "Chrome", "Application", "chrome.exe")),
  ];
  const executable = candidates.find((file) => file && fs.existsSync(file));
  if (!executable) throw new Error("Google Chrome was not found. Install Chrome or set DEMO_CHROME_EXE.");
  return executable;
}

function windows(action, data) {
  try {
    const output = execFileSync("powershell.exe", [
      "-NoProfile", "-NonInteractive", "-File", path.join(__dirname, "screen-windows.ps1"),
    ], {
      env: { ...process.env, DEMO_SCREEN_REQUEST: JSON.stringify({ action, ...data }) },
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      windowsHide: true,
      timeout: 30_000,
    });
    const numbers = output.trim().split(",").map(Number);
    const counts = { maximize: 1, measure: 5, select: 4 };
    if (numbers.length !== counts[action] || !numbers.every(Number.isSafeInteger)) {
      throw new Error("Windows did not report physical screen coordinates.");
    }
    return numbers;
  } catch (error) {
    throw new Error(error.stderr?.trim().split(/\r?\n/).slice(0, 2).join(" ") || error.message);
  }
}

function devToolsPort(profile) {
  const portFile = path.join(profile, "DevToolsActivePort");
  if (!fs.existsSync(portFile)) return 0;
  return Number(fs.readFileSync(portFile, "utf8").split(/\r?\n/, 1)[0]);
}

async function targets(port) {
  if (!port) return [];
  try {
    const response = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(750) });
    return response.ok ? await response.json() : [];
  } catch {
    return [];
  }
}

async function openChrome(profile, beforeLaunch) {
  const executable = chromeExecutable();
  fs.mkdirSync(profile, { recursive: true });
  const existing = await targets(devToolsPort(profile));
  if (existing.length) throw new Error("Close the previous Demo Recording Chrome window and its DevTools window first.");
  await beforeLaunch();
  const browser = spawn(executable, [
    `--user-data-dir=${profile}`, "--remote-debugging-port=0", "--auto-open-devtools-for-tabs",
    "--no-first-run", "--no-default-browser-check", "--window-position=0,0", "--start-maximized", "about:blank",
  ], { detached: true, stdio: "ignore", windowsHide: false });
  await new Promise((resolve, reject) => {
    browser.once("error", reject);
    browser.once("spawn", resolve);
  });
  browser.unref();
  for (let attempt = 0; attempt < 60; attempt++) {
    const list = await targets(devToolsPort(profile));
    const page = list.find((item) => item.type === "page" && item.url === "about:blank");
    const devtools = list.find((item) => item.url.startsWith("devtools://") && item.url.includes("/devtools_app.html"));
    if (page && devtools) return { page, devtools };
    await delay(250);
  }
  throw new Error("Chrome did not open a DevTools session in the recording profile.");
}

async function connect(target) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 0;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("Chrome DevTools connection timed out."));
    }, 5000);
    socket.addEventListener("open", () => { clearTimeout(timer); resolve(); }, { once: true });
    socket.addEventListener("error", () => {
      clearTimeout(timer);
      reject(new Error("Could not connect to Chrome DevTools."));
    }, { once: true });
  });
  socket.addEventListener("message", ({ data }) => {
    const { id, result, error } = JSON.parse(data);
    const request = pending.get(id);
    if (!request) return;
    pending.delete(id);
    clearTimeout(request.timer);
    if (error) request.reject(new Error(error.message));
    else request.resolve(result);
  });
  socket.addEventListener("close", () => {
    for (const request of pending.values()) {
      clearTimeout(request.timer);
      request.reject(new Error("Chrome DevTools disconnected."));
    }
    pending.clear();
  });
  function call(method, params = {}) {
    if (socket.readyState !== WebSocket.OPEN) throw new Error("Chrome DevTools disconnected.");
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Chrome did not respond to ${method}.`));
      }, 8000);
      pending.set(id, { timer, resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  return {
    call,
    async evaluate(expression) {
      const { result, exceptionDetails } = await call("Runtime.evaluate", {
        expression, awaitPromise: true, returnByValue: true,
      });
      if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
      return result.value;
    },
    close: () => socket.close(),
  };
}

async function enableDeviceToolbar(frontend, width, height) {
  // This runs in Chrome's own DevTools frontend, separate from the demo page.
  const setup = `(async () => {
    const { AdvancedApp } = await import('./panels/emulation/emulation.js');
    const { DeviceModeModel } = await import('./models/emulation/emulation.js');
    const { DockController, ActionRegistry } = await import('./ui/legacy/legacy.js');
    const actions = ActionRegistry.ActionRegistry.instance();
    if (!actions.hasAction('emulation.toggle-device-mode')) throw new Error('Chrome is initializing DevTools.');
    const dock = DockController.DockController.instance();
    const app = AdvancedApp.AdvancedApp.instance();
    const model = DeviceModeModel.DeviceModeModel.instance();
    if (!model.isDeviceModeOn()) {
      await actions.getAction('emulation.toggle-device-mode').execute();
    }
    if (dock.dockSide() !== 'undocked') dock.setDockSide('undocked');
    globalThis.demoRecordingView = { app, model, UA: DeviceModeModel.UA };
  })()`;
  for (let attempt = 0; ; attempt++) {
    try {
      await frontend.evaluate(setup);
      break;
    } catch (error) {
      if (attempt === 29) throw error;
      await delay(200);
    }
  }
  for (let attempt = 0; attempt < 30; attempt++) {
    if (await frontend.evaluate("demoRecordingView.app.toolboxWindow?.document?.readyState === 'complete'")) break;
    await delay(150);
  }
  await frontend.evaluate(`(() => {
    const { app, model, UA } = demoRecordingView;
    if (!app.toolboxWindow) throw new Error('Chrome could not undock DevTools.');
    model.uaSetting().set(UA.DESKTOP ?? UA.Desktop);
    model.setSizeAndScaleToFit(${width}, ${height});
    const size = model.appliedDeviceSize();
    if (size.width !== ${width} || size.height !== ${height}) throw new Error('Chrome did not apply the requested viewport.');
  })()`);
}

const viewportLayout = `(() => {
  const { app, model } = demoRecordingView;
  const element = app.inspectedPagePlaceholder.element;
  const rect = element.getBoundingClientRect();
  const { width, height } = model.visiblePageRect();
  return [rect.x, rect.y, width, height, app.toolboxWindow.devicePixelRatio, model.scale()];
})()`;

function gcd(a, b) {
  while (b) [a, b] = [b, a % b];
  return a;
}

async function fittedViewport(page, frontend, marker, [width, height]) {
  await enableDeviceToolbar(frontend, width, height);
  await page.evaluate(`(() => {
    document.title = ${JSON.stringify(marker)};
    document.documentElement.style.background = '#15dbb9';
  })()`);
  await page.call("Page.bringToFront");
  windows("maximize", { marker });
  const { scale, dpi } = await frontend.evaluate(`(() => {
    const { app, model } = demoRecordingView;
    model.setSizeAndScaleToFit(${width}, ${height});
    return { scale: model.fitScale(), dpi: app.toolboxWindow.devicePixelRatio };
  })()`);
  if (!(scale > 0 && dpi > 0)) throw new Error("Chrome did not report the available viewport scale.");
  const divisor = gcd(width, height);
  // A pixel rectangle at the exact aspect ratio must be an integer multiple of the reduced ratio.
  const largest = Math.floor(scale * dpi * divisor + 1e-7);
  for (let multiple = largest; multiple > 0 && multiple > largest - 3; multiple--) {
    const zoom = multiple / (dpi * divisor);
    await frontend.evaluate(`demoRecordingView.model.setScale(${zoom})`);
    await delay(250);
    const [handle, x, y, measuredWidth, measuredHeight] = windows("measure", { marker });
    const layout = await frontend.evaluate(viewportLayout);
    if (measuredWidth === multiple * (width / divisor) && measuredHeight === multiple * (height / divisor)) {
      return { handle, x, y, width: measuredWidth, height: measuredHeight, layout, zoom };
    }
  }
  throw new Error("Chrome did not display an exact-ratio pixel rectangle at the fitted zoom on this screen.");
}

async function prepareScreen(target, size, profile, folder, openFolder) {
  const session = await openChrome(profile, openFolder);
  const page = await connect(session.page);
  let frontend;
  try {
    frontend = await connect(session.devtools);
    const frame = await fittedViewport(page, frontend, `Demo Recording ${randomUUID()}`, size);
    const url = target.is_local_file ? pathToFileURL(target.local_file).href : target.url;
    const navigation = await page.call("Page.navigate", { url });
    if (navigation.errorText) throw new Error(`Chrome could not open the page: ${navigation.errorText}`);
    for (let attempt = 0; attempt < 60; attempt++) {
      const loaded = await page.evaluate("document.readyState === 'complete' && location.href !== 'about:blank'").catch(() => false);
      if (loaded) break;
      if (attempt === 59) throw new Error("The recording page did not finish loading.");
      await delay(250);
    }
    const viewport = await page.evaluate("[innerWidth, innerHeight]");
    const layout = await frontend.evaluate(viewportLayout);
    if (size.some((value, index) => viewport[index] !== value) ||
        layout.some((value, index) => value !== frame.layout[index])) {
      throw new Error(`Chrome's viewport or display layout changed after loading the page. ` +
        `Expected viewport ${size.join("×")}, got ${viewport.join("×")}. ` +
        `DevTools layout changed from [${frame.layout}] to [${layout}].`);
    }
    const { layout: _, zoom, ...selection } = frame;
    const [x, y, width, height] = windows("select", selection);
    if (x !== selection.x || y !== selection.y || width !== selection.width || height !== selection.height ||
        width * size[1] !== height * size[0]) {
      throw new Error("The recording selection does not match Chrome's physical viewport and aspect ratio.");
    }
    console.log(`Chrome viewport: ${size.join("×")}, DevTools zoom: ${(zoom * 100).toFixed(2)}%.`);
    console.log(`Verified Snipping Tool selection: ${width}×${height} physical pixels at (${x}, ${y}). Click Start to record.`);
    console.log(`Recording folder: ${folder}`);
  } catch (error) {
    await page.call("Browser.close").catch(() => {});
    throw error;
  } finally {
    frontend?.close();
    page.close();
  }
}

module.exports = { prepareScreen };
