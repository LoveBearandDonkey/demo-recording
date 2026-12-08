local obs = obslua
local ffi = require("ffi")

ffi.cdef[[
char *obs_frontend_get_last_recording(void);
void bfree(void *ptr);
int MultiByteToWideChar(unsigned int codepage, unsigned long flags, const char *input,
                       int input_size, wchar_t *output, int output_size);
void *ShellExecuteW(void *window, const wchar_t *operation, const wchar_t *file,
                    const wchar_t *parameters, const wchar_t *directory, int show);
]]

local frontend = ffi.load("obs-frontend-api")
local libobs = ffi.load("obs")
local shell = ffi.load("shell32")
local kernel = ffi.load("kernel32")
local CP_UTF8 = 65001
local SW_SHOWNORMAL = 1
local recording_started = false

local function open_folder(folder)
    local length = kernel.MultiByteToWideChar(CP_UTF8, 0, folder, -1, nil, 0)
    if length == 0 then
        return false
    end
    local wide_folder = ffi.new("wchar_t[?]", length)
    kernel.MultiByteToWideChar(CP_UTF8, 0, folder, -1, wide_folder, length)
    local result = shell.ShellExecuteW(nil, nil, wide_folder, nil, nil, SW_SHOWNORMAL)
    return tonumber(ffi.cast("intptr_t", result)) > 32
end

local function recording_event(event)
    if event == obs.OBS_FRONTEND_EVENT_RECORDING_STARTED then
        recording_started = true
    elseif event == obs.OBS_FRONTEND_EVENT_RECORDING_STOPPED and recording_started then
        recording_started = false
        local recording = frontend.obs_frontend_get_last_recording()
        if recording == nil then
            return
        end
        local folder = ffi.string(recording):match("^(.*)[/\\][^/\\]+$")
        libobs.bfree(recording)
        if folder and not open_folder(folder:gsub("/", "\\")) then
            obs.script_log(obs.LOG_WARNING, "Could not open the recording folder: " .. folder)
        end
    end
end

function script_description()
    return "Opens the finished recording's folder in File Explorer."
end

function script_load()
    obs.obs_frontend_add_event_callback(recording_event)
end

function script_unload()
    obs.obs_frontend_remove_event_callback(recording_event)
end
