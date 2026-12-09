const { execFileSync } = require("node:child_process");
const { createHash, randomBytes, randomInt, randomUUID } = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath } = require("node:url");
const { setTimeout: delay } = require("node:timers/promises");
const { parseArgs } = require("node:util");
const { prepareScreen } = require("./screen.cjs");

const profile = "Demo Recording";
const scene = "Demo";
const input = "Demo Browser";
const fps = 30;
const recordingQuality = 16;
const folderScript = "open-recording-folder.lua";
const help = 'Usage: node record.cjs "<URL or HTML path>" [--size 1920x1080|screen-16:9] [--new | --obs | --prepared-tab "<page title>"]\n' +
  'Chrome reuses the matching open tab by default. Use --new to open a separate Chrome window. ' +
  'Use --prepared-tab after verifying the address and device toolbar size in an open Chrome tab.';

function powershell(command, env = {}) {
  return execFileSync("powershell.exe", [
    "-NoProfile", "-NonInteractive", "-Command",
    "[Console]::OutputEncoding = [Text.UTF8Encoding]::new($false); " + command,
  ], { encoding: "utf8", env: { ...process.env, ...env }, windowsHide: true }).trim();
}

function openScreenRecordingFolderAfterSave(folder, since, storage) {
  fs.mkdirSync(storage, { recursive: true });
  const lease = path.join(storage, "screen-recording-watcher");
  const token = randomUUID();
  fs.writeFileSync(lease, token);
  powershell(
    "$script = '\"' + $env:DEMO_SCREEN_SCRIPT + '\"'; " +
    "Start-Process -FilePath (Join-Path $PSHOME 'powershell.exe') " +
    "-ArgumentList @('-NoProfile', '-NonInteractive', '-File', $script) -WindowStyle Hidden",
    {
      DEMO_SCREEN_SCRIPT: path.join(__dirname, "screen-windows.ps1"),
      DEMO_SCREEN_REQUEST: JSON.stringify({ action: "open-after-save", folder, since, lease, token }),
    },
  );
}

function displaySize() {
  const resolution = powershell(
    "Add-Type -AssemblyName System.Windows.Forms; " +
    "$native = Add-Type -Name DPI -Namespace DemoRecording -MemberDefinition " +
    "'[System.Runtime.InteropServices.DllImport(\"user32.dll\")] public static extern bool SetProcessDPIAware();' -PassThru; " +
    "$null = $native::SetProcessDPIAware(); " +
    "$bounds = [Windows.Forms.Screen]::PrimaryScreen.Bounds; \"$($bounds.Width)x$($bounds.Height)\"",
  );
  const [width, height] = resolution.split("x").map(Number);
  const scale = Math.floor(Math.min(width / 16, height / 9) / 2) * 2;
  if (!scale) throw new Error("Could not read the primary display resolution.");
  return [16 * scale, 9 * scale];
}

function recordingSize(option) {
  if (option === "screen-16:9") return displaySize();
  const match = /^(\d+)\s*[xX×*]\s*(\d+)$/.exec(option);
  const size = match?.slice(1).map(Number);
  if (!size || !size.every((dimension) => dimension >= 128 && dimension <= 4096 && dimension % 2 === 0)) {
    throw new Error("Use two even dimensions between 128 and 4096, or screen-16:9.");
  }
  return size;
}

async function recordingTarget(value, resolveLocalUrl) {
  if (/^https?:\/\//i.test(value)) return { is_local_file: false, url: new URL(value).href };
  const file = /^file:/i.test(value) ? fileURLToPath(value) : path.resolve(value);
  if (!/\.html?$/i.test(file) || !fs.statSync(file, { throwIfNoEntry: false })?.isFile()) {
    throw new Error("Expected an HTTP(S) URL or an existing HTML file: " + value);
  }
  const url = await resolveLocalUrl?.(file);
  return url ? { is_local_file: false, url } : { is_local_file: true, local_file: file };
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + "\n");
}

function prepareObs(stage, recordings, [width, height]) {
  const config = path.join(stage, "config", "obs-studio");
  const socketFile = path.join(config, "plugin_config", "obs-websocket", "config.json");
  if (fs.existsSync(socketFile)) return JSON.parse(fs.readFileSync(socketFile, "utf8"));

  const candidates = [process.env.DEMO_OBS_ROOT, process.env.ProgramFiles, process.env["ProgramFiles(x86)"]]
    .filter(Boolean)
    .map((root) => root === process.env.DEMO_OBS_ROOT ? root : path.join(root, "obs-studio"));
  const installed = candidates.find((root) => fs.existsSync(path.join(root, "bin", "64bit", "obs64.exe")));
  if (!installed) throw new Error("OBS Studio was not found. Install OBS Studio or set DEMO_OBS_ROOT.");
  for (const folder of ["bin", "data", "obs-plugins"]) {
    const link = path.join(stage, folder);
    if (!fs.existsSync(link)) fs.symlinkSync(path.join(installed, folder), link, "junction");
  }

  const adapter = powershell("(Get-CimInstance Win32_VideoController).Name");
  const quickSync = /Intel/i.test(adapter);
  const profilePath = path.join(config, "basic", "profiles", profile);
  fs.mkdirSync(profilePath, { recursive: true });
  fs.writeFileSync(path.join(profilePath, "basic.ini"), [
    "[General]", `Name=${profile}`,
    "[Output]", "Mode=Advanced", "FilenameFormatting=Demo %CCYY-%MM-%DD %hh-%mm-%ss",
    "[AdvOut]", "RecType=Standard", `RecFilePath=${recordings.replaceAll("\\", "/")}`,
    "RecFormat2=hybrid_mp4", "RecUseRescale=false", "RecTracks=1",
    `RecEncoder=${quickSync ? "obs_qsv11_v2" : "obs_x264"}`, "RecAudioEncoder=ffmpeg_aac", "Track1Bitrate=128",
    "[Video]", `BaseCX=${width}`, `BaseCY=${height}`, `OutputCX=${width}`, `OutputCY=${height}`,
    "FPSType=0", `FPSCommon=${fps}`, "ColorFormat=NV12", "ColorSpace=709", "ColorRange=Partial",
    "[Hotkeys]",
    'OBSBasic.StartRecording={"bindings":[{"control":true,"shift":true,"key":"OBS_KEY_F9"}]}',
    'OBSBasic.StopRecording={"bindings":[{"control":true,"shift":true,"key":"OBS_KEY_F10"}]}', "",
  ].join("\n"));
  writeJson(path.join(profilePath, "recordEncoder.json"), quickSync
    ? { rate_control: "ICQ", icq_quality: recordingQuality, target_usage: "TU4", profile: "high", keyint_sec: 2 }
    : { rate_control: "CRF", crf: recordingQuality, preset: "veryfast", profile: "high", keyint_sec: 2 });
  writeJson(path.join(config, "basic", "scenes", profile + ".json"), {
    name: profile,
    current_scene: scene,
    current_program_scene: scene,
    sources: [{ name: scene, uuid: randomUUID(), id: "scene", versioned_id: "scene", settings: { items: [] } }],
  });
  fs.appendFileSync(path.join(config, "global.ini"), "\n[InteractionWindow]\ncx=1220\ncy=720\n");
  fs.writeFileSync(path.join(config, "user.ini"), [
    "[General]", "FirstRun=true", "ConfirmOnExit=false",
    "[Basic]", "ConfigOnNewProfile=false", `Profile=${profile}`, `ProfileDir=${profile}`,
    `SceneCollection=${profile}`, `SceneCollectionFile=${profile}.json`, "",
  ].join("\n"));
  const settings = {
    first_load: false, server_enabled: true, alerts_enabled: false,
    server_port: randomInt(30000, 62000), auth_required: true, server_password: randomBytes(32).toString("hex"),
  };
  writeJson(socketFile, settings);
  return settings;
}

function connectObs(settings) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://127.0.0.1:${settings.server_port}`);
    const timer = setTimeout(() => {
      reject(new Error("Timed out connecting to OBS."));
      socket.close();
    }, 2500);
    const sha = (value) => createHash("sha256").update(value).digest("base64");
    socket.onmessage = ({ data }) => {
      const { op, d } = JSON.parse(data);
      if (op === 0) {
        if (!d.authentication) {
          socket.close();
          reject(new Error("The OBS WebSocket listener did not request authentication."));
          return;
        }
        const { salt, challenge } = d.authentication;
        socket.send(JSON.stringify({
          op: 1, d: { rpcVersion: 1, eventSubscriptions: 0, authentication: sha(sha(settings.server_password + salt) + challenge) },
        }));
      }
      if (op === 2) {
        clearTimeout(timer);
        resolve(socket);
      }
    };
    socket.onclose = socket.onerror = () => {
      clearTimeout(timer);
      reject(new Error("Could not connect to the Demo Recording OBS instance."));
    };
  });
}

function request(socket, requestType, requestData = {}) {
  const requestId = randomUUID();
  return new Promise((resolve, reject) => {
    const finish = () => {
      clearTimeout(timer);
      socket.removeEventListener("message", receive);
    };
    const receive = ({ data }) => {
      const { op, d } = JSON.parse(data);
      if (op !== 7 || d.requestId !== requestId) return;
      finish();
      const status = d.requestStatus;
      if (status.result) resolve(d.responseData ?? {});
      else reject(new Error(`${requestType}: ${status.comment || status.code}`));
    };
    const timer = setTimeout(() => {
      finish();
      reject(new Error(`OBS did not answer ${requestType}.`));
    }, 8000);
    socket.addEventListener("message", receive);
    socket.send(JSON.stringify({ op: 6, d: { requestType, requestId, requestData } }));
  });
}

async function openObs(stage, settings) {
  const existing = await connectObs(settings).catch(() => null);
  if (existing) return existing;
  const bin = path.join(stage, "bin", "64bit");
  const obs = path.join(bin, "obs64.exe");
  powershell(
    "$running = Get-Process obs64 -ErrorAction SilentlyContinue | Where-Object Path -eq $env:DEMO_RECORD_OBS; " +
    "if (!$running) { Start-Process -FilePath $env:DEMO_RECORD_OBS -WorkingDirectory $env:DEMO_RECORD_BIN " +
    "-ArgumentList '--portable','--multi','--disable-updater','--only-bundled-plugins' -WindowStyle Normal }",
    { DEMO_RECORD_OBS: obs, DEMO_RECORD_BIN: bin },
  );
  for (let attempt = 0; attempt < 40; attempt++) {
    const socket = await connectObs(settings).catch(() => null);
    if (socket) return socket;
    await delay(500);
  }
  throw new Error(`OBS did not become ready. Check its window and logs in ${path.join(stage, "config", "obs-studio", "logs")}.`);
}

async function prepareRecording(socket, target, [width, height], recordings) {
  const call = (type, data) => request(socket, type, data);
  if ((await call("GetRecordStatus")).outputActive) {
    throw new Error("Stop the current demo recording before loading another page.");
  }
  const { currentProfileName } = await call("GetProfileList");
  const { currentSceneCollectionName } = await call("GetSceneCollectionList");
  if (currentProfileName !== profile || currentSceneCollectionName !== profile) {
    throw new Error(`Select the ${profile} profile and scene collection in the portable OBS window.`);
  }
  const { parameterValue: outputMode } = await call("GetProfileParameter", {
    parameterCategory: "Output", parameterName: "Mode",
  });
  if (outputMode !== "Advanced") {
    throw new Error("The Demo Recording profile must use Advanced output mode to apply the recording encoder settings.");
  }
  const { recordDirectory } = await call("GetRecordDirectory");
  if (path.resolve(recordDirectory).toLowerCase() !== path.resolve(recordings).toLowerCase()) {
    await call("SetRecordDirectory", { recordDirectory: recordings });
  }
  const video = await call("GetVideoSettings");
  if (video.baseWidth !== width || video.baseHeight !== height || video.outputWidth !== width || video.outputHeight !== height
    || video.fpsNumerator !== fps || video.fpsDenominator !== 1) {
    await call("SetVideoSettings", {
      baseWidth: width, baseHeight: height, outputWidth: width, outputHeight: height,
      fpsNumerator: fps, fpsDenominator: 1,
    });
  }
  if ((await call("GetStudioModeEnabled")).studioModeEnabled) {
    await call("SetStudioModeEnabled", { studioModeEnabled: false });
  }
  await call("SetCurrentProgramScene", { sceneName: scene });
  const inputSettings = { ...target, width, height, reroute_audio: true, css: "", webapi_permissions: 0 };
  const { sceneItems } = await call("GetSceneItemList", { sceneName: scene });
  let item = sceneItems.find(({ sourceName }) => sourceName === input);
  if (item) {
    await call("SetInputSettings", { inputName: input, inputSettings, overlay: false });
    await call("SetSceneItemEnabled", { sceneName: scene, sceneItemId: item.sceneItemId, sceneItemEnabled: true });
  } else {
    item = await call("CreateInput", {
      sceneName: scene, inputName: input, inputKind: "browser_source", inputSettings, sceneItemEnabled: true,
    });
  }
  await call("SetSceneItemTransform", {
    sceneName: scene, sceneItemId: item.sceneItemId,
    sceneItemTransform: {
      positionX: 0, positionY: 0, alignment: 5, scaleX: 1, scaleY: 1, rotation: 0,
      cropLeft: 0, cropTop: 0, cropRight: 0, cropBottom: 0, boundsType: "OBS_BOUNDS_NONE",
    },
  });
  const actual = await call("GetVideoSettings");
  if (actual.baseWidth !== width || actual.baseHeight !== height || actual.outputWidth !== width
    || actual.outputHeight !== height || actual.fpsNumerator !== fps || actual.fpsDenominator !== 1) {
    throw new Error("OBS video settings do not match the requested recording dimensions and frame rate.");
  }
  await call("OpenInputInteractDialog", { inputName: input });
}

async function waitForObs(socket) {
  for (let attempt = 0; ; attempt++) {
    try {
      await request(socket, "GetRecordStatus");
      return;
    } catch (error) {
      if (attempt === 39 || !error.message.includes("OBS is not ready")) throw error;
      await delay(250);
    }
  }
}

async function updateObsSetup(stage, settings) {
  const config = path.join(stage, "config", "obs-studio");
  const collectionFile = path.join(config, "basic", "scenes", profile + ".json");
  const encoderFile = path.join(config, "basic", "profiles", profile, "recordEncoder.json");
  const scriptPath = path.join(stage, folderScript).replaceAll("\\", "/");
  const script = fs.readFileSync(path.join(__dirname, folderScript), "utf8");
  const read = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
  const scripts = (collection) => collection.modules?.["scripts-tool"] ?? [];
  const isFolderScript = (item) => item.path === scriptPath;
  const needsQualityUpdate = (encoder) =>
    (encoder.rate_control === "ICQ" && encoder.icq_quality === 22) ||
    (encoder.rate_control === "CRF" && encoder.crf === 22);

  if (scripts(read(collectionFile)).some(isFolderScript) &&
      fs.existsSync(scriptPath) && fs.readFileSync(scriptPath, "utf8") === script &&
      !needsQualityUpdate(read(encoderFile))) return;

  const obs = path.join(stage, "bin", "64bit", "obs64.exe");
  const running = powershell(
    "$p = Get-Process obs64 -ErrorAction SilentlyContinue | Where-Object Path -eq $env:DEMO_RECORD_OBS; " +
    "Write-Output $p.Id",
    { DEMO_RECORD_OBS: obs },
  );
  if (running) {
    const socket = await connectObs(settings);
    try {
      await waitForObs(socket);
      const { outputs } = await request(socket, "GetOutputList");
      const statuses = await Promise.all(outputs.map(({ outputName }) =>
        request(socket, "GetOutputStatus", { outputName })));
      if (statuses.some(({ outputActive }) => outputActive)) {
        throw new Error("Stop the active OBS output before updating the Demo Recording setup.");
      }
    } finally {
      if (socket.readyState !== WebSocket.CLOSED) {
        const disconnected = new Promise((resolve) => socket.addEventListener("close", resolve, { once: true }));
        socket.close();
        await Promise.race([disconnected, delay(2500, undefined, { ref: false })]);
      }
    }
    powershell(
      "$p = Get-Process -Id ([int]$env:DEMO_RECORD_PID) -ErrorAction SilentlyContinue; " +
      "if ($p) { $null = $p.CloseMainWindow(); " +
      "if (!$p.WaitForExit(45000)) { " +
      "throw 'Close the idle Demo Recording OBS window and run the command again.' } }",
      { DEMO_RECORD_PID: running },
    );
  }

  // OBS saves these files on exit, so read its latest settings before applying the update.
  const collection = read(collectionFile);
  if (!scripts(collection).some(isFolderScript)) {
    collection.modules ??= {};
    collection.modules["scripts-tool"] = [...scripts(collection), { path: scriptPath, settings: {} }];
    writeJson(collectionFile, collection);
  }
  fs.writeFileSync(scriptPath, script);
  const encoder = read(encoderFile);
  if (needsQualityUpdate(encoder)) {
    encoder[encoder.rate_control === "ICQ" ? "icq_quality" : "crf"] = recordingQuality;
    writeJson(encoderFile, encoder);
  }
}

async function run({ args = process.argv.slice(2), resolveLocalUrl, usage = help } = {}) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      help: { type: "boolean" },
      size: { type: "string", default: "1920x1080" },
      new: { type: "boolean" },
      obs: { type: "boolean" },
      "prepared-tab": { type: "string" },
    },
  });
  if (values.help) return console.log(usage);
  if (positionals.length !== 1) throw new Error(usage);
  if (values.new && values.obs) throw new Error("Use either --new or --obs.");
  const preparedTab = values["prepared-tab"];
  if (preparedTab !== undefined && (!preparedTab.trim() || values.new || values.obs)) {
    throw new Error("--prepared-tab requires the current page title and uses the existing Chrome tab route.");
  }
  if (process.platform !== "win32" || !globalThis.WebSocket) throw new Error("Requires Windows and Node.js 22+.");
  const size = recordingSize(values.size);
  const target = await recordingTarget(positionals[0], resolveLocalUrl);
  const storage = path.join(process.env.LOCALAPPDATA, "DemoRecording");
  const videos = powershell("[Environment]::GetFolderPath('MyVideos')") || path.join(process.env.USERPROFILE, "Videos");
  if (!values.obs) {
    const recordings = path.join(videos, "Screen Recordings");
    const since = Date.now();
    await prepareScreen(target, size, values.new ? path.join(storage, "chrome") : undefined, recordings, () => {
      powershell(
        "if (!(Get-AppxPackage -Name Microsoft.ScreenSketch)) { throw 'Install Windows Snipping Tool before preparing a screen recording.' }; " +
        "$null = [IO.Directory]::CreateDirectory($env:DEMO_RECORD_FOLDER); " +
        "$shell = New-Object -ComObject Shell.Application; $shell.Explore($env:DEMO_RECORD_FOLDER)",
        { DEMO_RECORD_FOLDER: recordings },
      );
    }, preparedTab);
    openScreenRecordingFolderAfterSave(recordings, since, storage);
    console.log("File Explorer will open the recording folder when Snipping Tool finishes saving.");
    return;
  }
  const stage = path.join(storage, "portable");
  const recordings = path.join(videos, "Demo Recordings");
  fs.mkdirSync(stage, { recursive: true });
  fs.mkdirSync(recordings, { recursive: true });
  const settings = prepareObs(stage, recordings, size);
  await updateObsSetup(stage, settings);
  const socket = await openObs(stage, settings);
  try {
    await waitForObs(socket);
    await prepareRecording(socket, target, size, recordings);
    console.log(`OBS ready: ${size.join("×")} at ${fps} fps. Start recording in OBS or press Ctrl+Shift+F9. Stop with Ctrl+Shift+F10.`);
    console.log(`Recording folder: ${recordings}`);
  } finally {
    socket.close();
  }
}

module.exports = { run };

if (require.main === module) {
  run().catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
