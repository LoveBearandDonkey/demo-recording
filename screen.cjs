const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const { randomUUID } = require("node:crypto");
const { createInterface } = require("node:readline");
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

function startWindows() {
  const child = spawn("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-File", path.join(__dirname, "screen-windows.ps1"), "-Batch",
  ], { windowsHide: true });
  let pending;
  let failure;
  let stderr = "";
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (data) => { stderr = (stderr + data).slice(0, 2048); });

  function finish(error, line) {
    if (!pending) return;
    const { timer, reject, resolve } = pending;
    pending = undefined;
    clearTimeout(timer);
    if (error) reject(error);
    else resolve(line);
  }

  child.on("error", (error) => { failure = error; finish(error); });
  child.stdin.on("error", (error) => {
    if (error.code !== "EPIPE" && error.code !== "ERR_STREAM_DESTROYED") finish(error);
  });
  child.on("close", (code) => {
    failure ??= new Error(stderr.trim().split(/\r?\n/).slice(0, 2).join(" ") ||
      `Windows screen helper stopped (exit code ${code}).`);
    finish(failure);
  });
  const output = createInterface({ input: child.stdout });
  output.on("line", (line) => finish(null, line));

  async function run(action, data) {
    if (failure) throw failure;
    const request = JSON.stringify({ action, ...data });
    const line = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        failure = new Error(`Windows did not finish ${action} within 30 seconds.`);
        finish(failure);
        child.kill();
      }, 30_000);
      pending = { timer, reject, resolve };
      child.stdin.write(request + "\n", "utf8");
    });
    const { result, error } = JSON.parse(line);
    if (error) throw new Error(error);
    const counts = { maximize: 1, measure: 5, viewport: 5, "prepared-viewport": 5, select: 4 };
    const numbers = result?.trim().split(",").map(Number);
    if (!result?.trim() || numbers.length !== counts[action] || !numbers.every(Number.isSafeInteger)) {
      throw new Error("Windows did not report physical screen coordinates.");
    }
    return numbers;
  }
  return { run, close: () => child.stdin.end() };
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

async function connect(target, connectionTimeout = 5000) {
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  const pending = new Map();
  let nextId = 0;
  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("Chrome DevTools connection timed out."));
    }, connectionTimeout);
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
  function send(method, params, sessionId) {
    if (socket.readyState !== WebSocket.OPEN) throw new Error("Chrome DevTools disconnected.");
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new Error(`Chrome did not respond to ${method}.`));
      }, 8000);
      pending.set(id, { timer, resolve, reject });
      socket.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
  function session(sessionId) {
    const call = (method, params = {}) => send(method, params, sessionId);
    return {
      call,
      async evaluate(expression) {
        const { result, exceptionDetails } = await call("Runtime.evaluate", {
          expression, awaitPromise: true, returnByValue: true,
        });
        if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
        return result.value;
      },
    };
  }
  async function close() {
    if (socket.readyState === WebSocket.CLOSED) return;
    const closed = new Promise((resolve) => socket.addEventListener("close", resolve, { once: true }));
    socket.close();
    await Promise.race([closed, delay(1500, undefined, { ref: false })]);
  }
  return { ...session(), session, close };
}

async function connectExistingChrome() {
  const profile = process.env.DEMO_CHROME_USER_DATA_DIR ||
    path.join(process.env.LOCALAPPDATA, "Google", "Chrome", "User Data");
  const portFile = path.join(profile, "DevToolsActivePort");
  let portInfo;
  try {
    portInfo = fs.readFileSync(portFile, "utf8");
  } catch (error) {
    if (error.code !== "ENOENT") throw new Error(`Could not read the Chrome debugging endpoint: ${error.message}`);
    throw new Error(`No Chrome debugging endpoint in ${profile}. ` +
      "To keep recording the current tab, configure Chrome's device toolbar and use --prepared-tab. " +
      "If remote debugging is already enabled, verify that this is the window's user data directory.");
  }
  const [port, endpoint] = portInfo.trim().split(/\r?\n/);
  if (!/^\d+$/.test(port) || Number(port) < 1 || Number(port) > 65535 ||
      !/^\/devtools\/browser(?:\/[a-f\d-]+)?$/i.test(endpoint)) {
    throw new Error(`Chrome's debugging endpoint file is invalid: ${portFile}.`);
  }
  console.log("Connecting to the open Chrome session. If Chrome asks for permission, click Allow.");
  try {
    return await connect({ webSocketDebuggerUrl: `ws://127.0.0.1:${port}${endpoint}` }, 45_000);
  } catch (error) {
    throw new Error(`${error.message} A debugging endpoint was found in ${profile}. ` +
      "Check that the Chrome window is still open, and click Allow if Chrome asks to connect.");
  }
}

async function attach(browser, targetId) {
  const { sessionId } = await browser.call("Target.attachToTarget", { targetId, flatten: true });
  return browser.session(sessionId);
}

async function enableDeviceToolbar(frontend, width, height, responsive = false) {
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
    globalThis.demoRecordingView = { app, model, UA: DeviceModeModel.UA, Type: DeviceModeModel.Type };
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
    const { app, model, UA, Type } = demoRecordingView;
    if (!app.toolboxWindow) throw new Error('Chrome could not undock DevTools.');
    if (${responsive} && model.type() !== Type.Responsive) model.emulate(Type.Responsive, null, null);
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

async function fittedViewport(frontend, [width, height], measure) {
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
    const expectedWidth = multiple * (width / divisor);
    const expectedHeight = multiple * (height / divisor);
    const [handle, x, y, measuredWidth, measuredHeight] = await measure(expectedWidth, expectedHeight);
    if (measuredWidth === expectedWidth && measuredHeight === expectedHeight) {
      const layout = await frontend.evaluate(viewportLayout);
      return { handle, x, y, width: measuredWidth, height: measuredHeight, layout, zoom };
    }
  }
  throw new Error("Chrome did not display an exact-ratio pixel rectangle at the fitted zoom on this screen.");
}

async function verifyViewport(page, frontend, size, frame) {
  const viewport = await page.evaluate("[innerWidth, innerHeight]");
  const layout = await frontend.evaluate(viewportLayout);
  if (size.some((value, index) => viewport[index] !== value) ||
      layout.some((value, index) => value !== frame.layout[index])) {
    throw new Error(`Chrome did not keep the requested viewport or display layout. ` +
      `Expected viewport ${size.join("×")}, got ${viewport.join("×")}. ` +
      `DevTools layout changed from [${frame.layout}] to [${layout}].`);
  }
}

async function prepareNewChrome(url, size, profile, openFolder, windows) {
  const session = await openChrome(profile, openFolder);
  const page = await connect(session.page);
  let frontend;
  try {
    frontend = await connect(session.devtools);
    await enableDeviceToolbar(frontend, ...size, true);
    const marker = `Demo Recording ${randomUUID()}`;
    await page.evaluate(`(() => {
      document.title = ${JSON.stringify(marker)};
      document.documentElement.style.background = '#15dbb9';
    })()`);
    await page.call("Page.bringToFront");
    await windows("maximize", { marker });
    let frame = await fittedViewport(frontend, size, () => windows("measure", { marker }));
    const navigation = await page.call("Page.navigate", { url });
    if (navigation.errorText) throw new Error(`Chrome could not open the page: ${navigation.errorText}`);
    for (let attempt = 0; attempt < 60; attempt++) {
      const loaded = await page.evaluate("document.readyState === 'complete' && location.href !== 'about:blank'").catch(() => false);
      if (loaded) break;
      if (attempt === 59) throw new Error("The recording page did not finish loading.");
      await delay(250);
    }
    const handle = frame.handle;
    const measure = (width, height) => windows("viewport", { handle, width, height, settle: false });
    const [, x, y, actualWidth, actualHeight] = await measure(frame.width, frame.height);
    const [scale, dpi] = await frontend.evaluate("[demoRecordingView.model.fitScale(), demoRecordingView.app.toolboxWindow.devicePixelRatio]");
    const divisor = gcd(...size);
    const fitsCurrentWindow = x === frame.x && y === frame.y &&
      actualWidth === frame.width && actualHeight === frame.height &&
      Math.floor(scale * dpi * divisor + 1e-7) === Math.round(frame.zoom * dpi * divisor);
    if (!fitsCurrentWindow) frame = await fittedViewport(frontend, size, measure);
    await verifyViewport(page, frontend, size, frame);
    return {
      frame,
      close: async () => {
        await frontend.close();
        await page.close();
      },
      cancel: () => page.call("Browser.close"),
    };
  } catch (error) {
    await page.call("Browser.close").catch(() => {});
    await frontend?.close();
    await page.close();
    throw error;
  }
}

async function prepareExistingChrome(url, size, openFolder, windows) {
  const browser = await connectExistingChrome();
  let frame;
  try {
    const { targetInfos } = await browser.call("Target.getTargets");
    const matches = targetInfos.filter((target) => target.type === "page" && target.url === url);
    if (matches.length === 0) {
      throw new Error("No open Chrome tab matches this URL. Use the full address of the open tab, or use --new to open a separate window.");
    }
    if (matches.length !== 1) {
      throw new Error("More than one open Chrome tab matches this URL. Leave the intended tab as the only match and retry.");
    }
    const { targetId } = matches[0];
    await openFolder();
    const page = await attach(browser, targetId);
    const originalPage = await page.evaluate(
      "[location.href, performance.timeOrigin, window.scrollX, window.scrollY]",
    );
    if (originalPage[0] !== url) throw new Error("The recording tab changed address before preparation.");
    const { targetId: devtoolsId } = await browser.call("Target.openDevTools", { targetId });
    const frontend = await attach(browser, devtoolsId);
    await enableDeviceToolbar(frontend, ...size);
    await page.call("Page.bringToFront");
    const { targetInfo: { title } } = await browser.call("Target.getTargetInfo", { targetId });
    const [handle] = await windows("maximize", { marker: title || url });
    frame = await fittedViewport(frontend, size, (width, height) => windows("viewport", { handle, width, height }));
    await verifyViewport(page, frontend, size, frame);
    const isOriginalDocument = await page.evaluate(`(() => {
      const [address, timeOrigin, left, top] = ${JSON.stringify(originalPage)};
      if (location.href !== address || performance.timeOrigin !== timeOrigin) return false;
      if (window.scrollX !== left || window.scrollY !== top) {
        window.scrollTo({ left, top, behavior: "instant" });
      }
      return true;
    })()`);
    if (!isOriginalDocument) {
      throw new Error("The original page changed during Chrome viewport preparation.");
    }
  } finally {
    await browser.close();
  }
  // Chrome removes the debugging banner when the connection closes, which can move the viewport.
  const { handle, width, height } = frame;
  const [, x, y, actualWidth, actualHeight] = await windows("viewport", { handle, width, height, settle: true });
  if (actualWidth !== width || actualHeight !== height) {
    throw new Error("Could not verify the existing Chrome viewport after disconnecting DevTools.");
  }
  return { frame: { ...frame, x, y } };
}

async function prepareScreen(target, size, profile, folder, openFolder, preparedTab) {
  const url = target.is_local_file ? pathToFileURL(target.local_file).href : target.url;
  const { run: windows, close } = startWindows();
  let session;
  try {
    if (preparedTab) {
      const [width, height] = size;
      const [handle, x, y, actualWidth, actualHeight] = await windows("prepared-viewport", { title: preparedTab, width, height });
      console.log(`Measured Chrome area: ${actualWidth}×${actualHeight} physical pixels at (${x}, ${y}).`);
      await openFolder();
      session = { frame: { handle, x, y, width: actualWidth, height: actualHeight } };
    } else {
      session = profile
        ? await prepareNewChrome(url, size, profile, openFolder, windows)
        : await prepareExistingChrome(url, size, openFolder, windows);
    }
    const { layout: _, zoom, ...selection } = session.frame;
    const [x, y, width, height] = await windows("select", { ...selection, live: true, title: preparedTab });
    if (x !== selection.x || y !== selection.y || width !== selection.width || height !== selection.height ||
        width * size[1] !== height * size[0]) {
      throw new Error("The recording selection does not match Chrome's physical viewport and aspect ratio.");
    }
    console.log(profile ? "Chrome route: new recording window." : "Chrome route: reused open tab.");
    console.log(preparedTab
      ? `Chrome viewport supplied from the device toolbar: ${size.join("×")}.`
      : `Chrome viewport: ${size.join("×")}, DevTools zoom: ${(zoom * 100).toFixed(2)}%.`);
    console.log(`Verified Snipping Tool selection: ${width}×${height} physical pixels at (${x}, ${y}). Click Start to record.`);
    console.log(`Recording folder: ${folder}`);
  } catch (error) {
    if (session?.cancel) await session.cancel().catch(() => {});
    throw error;
  } finally {
    close();
    await session?.close?.();
  }
}

module.exports = { prepareScreen };
