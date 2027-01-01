using System;
using System.IO;
using System.Text.Json;
using BepInEx;
using ForgeCore;
using ForgeUI;
using TMPro;
using UnityEngine;
using UnityEngine.UI;
using Object = UnityEngine.Object;

namespace ForgeFrameGen;

/// <summary>Pixel-aligned screen overlay, using the game font without the helmet HUD camera.</summary>
internal static class FrameTelemetry
{
    private static GameObject? _overlay;
    private static TextMeshProUGUI[]? _lines;
    private static RectTransform[]? _cells;
    private static Image[]? _backgrounds;
    private static int _backgroundOpacity = -1;
    private static int _layoutWidth, _layoutHeight, _layoutScale;
    private static int _fgLatencyUs = -1, _pcLatencyUs = -1;
    private static float _nextLatencyLog;
    private static float _sampleAt, _elapsed;
    private static int _baseFrames;
    private static long _lastGenerated, _lastPresents;
    private static int _lastBackend;
    private static float _nextCuda;
    private static bool _sampleReady, _loggedBuild;
    private static int _loggedActiveBackends;
    private static readonly string StatusPath = Path.Combine(
        Path.GetDirectoryName(Environment.ProcessPath) ?? Paths.GameRootPath, "MFG-Unlocker", "RTXMFG-Universal.status.json");
    private static string _cuda = "CUDA: --";
    private static int _lastInputUs = -1, _lastInputBackend = -1;
    private static bool _lastInputWarp, _lastInputActive;

    internal static void Load()
    {
        Plugin.ShowTelemetry.SettingChanged += (_, _) =>
        {
            if (_overlay != null) _overlay.SetActive(Plugin.ShowTelemetry.Value);
            Plugin.Info.LogInfo("Forge FrameGen telemetry HUD " + (Plugin.ShowTelemetry.Value ? "enabled" : "disabled"));
            ResetSample();
        };
        Frame.OnUpdate(Plugin.Id, Update);
        Frame.OnQuit(Plugin.Id, () =>
        {
            if (_overlay != null) Object.Destroy(_overlay);
            _overlay = null;
        });
    }

    private static bool Build()
    {
        // Use the weapon list's original font asset, not its custom material or
        // transformed camera. Wait for the in-game HUD to supply the font.
        var inventory = GuiManager.PlayerLayer?.Inventory;
        if (inventory == null || inventory.WasCollected) return false;
        TMP_FontAsset? font = null;
        foreach (var pair in inventory.m_inventorySlots)
        {
            var item = pair.Value;
            if (item != null && item.m_slim_archetypeName != null)
            {
                font = item.m_slim_archetypeName.font;
                if (font != null) break;
            }
        }
        if (font == null) return false;

        var overlay = new GameObject("ForgeFrameGen.ScreenTelemetry");
        Object.DontDestroyOnLoad(overlay);
        try
        {
            var canvas = overlay.AddComponent<Canvas>();
            canvas.renderMode = RenderMode.ScreenSpaceOverlay;
            canvas.overrideSorting = true;
            canvas.sortingOrder = 32760;
            canvas.pixelPerfect = true;
            var scaler = overlay.AddComponent<CanvasScaler>();
            scaler.uiScaleMode = CanvasScaler.ScaleMode.ScaleWithScreenSize;
            scaler.referenceResolution = new Vector2(1920, 1080);
            scaler.screenMatchMode = CanvasScaler.ScreenMatchMode.MatchWidthOrHeight;
            scaler.matchWidthOrHeight = 1f; // same height-relative sizes at every resolution

            _cells = new RectTransform[7];
            _backgrounds = new Image[7];
            _lines = new TextMeshProUGUI[7];
            for (int i = 0; i < _lines.Length; i++)
            {
                var cell = new GameObject("Metric " + i);
                var background = cell.AddComponent<Image>();
                _backgrounds[i] = background;
                background.raycastTarget = false;
                var rect = background.rectTransform;
                rect.SetParent(overlay.transform, false);
                rect.anchorMin = rect.anchorMax = rect.pivot = Vector2.one;
                rect.localRotation = Quaternion.identity;
                _cells[i] = rect;

                var label = new GameObject("Value");
                var text = label.AddComponent<TextMeshProUGUI>();
                text.font = font;
                text.fontSharedMaterial = font.material;
                text.raycastTarget = false;
                text.enableWordWrapping = false;
                text.enableAutoSizing = true;
                text.fontSizeMin = 10f;
                text.fontSizeMax = 15f;
                text.fontSize = 15f;
                text.alignment = TextAlignmentOptions.Center;
                text.color = UIKitColors.Text;
                text.rectTransform.SetParent(rect, false);
                text.rectTransform.anchorMin = Vector2.zero;
                text.rectTransform.anchorMax = Vector2.one;
                text.rectTransform.offsetMin = new Vector2(4f, 1f);
                text.rectTransform.offsetMax = new Vector2(-4f, -1f);
                text.rectTransform.localRotation = Quaternion.identity;
                _lines[i] = text;
            }
            _overlay = overlay;
            Layout();
            ApplyOpacity();
            ResetSample();
            if (!_loggedBuild)
            {
                _loggedBuild = true;
                Plugin.Info.LogInfo("Forge FrameGen telemetry HUD constructed (screen-space overlay, no helmet tilt).");
            }
            return true;
        }
        catch
        {
            Object.Destroy(overlay);
            throw;
        }
    }

    private static void ResetSample()
    {
        _sampleReady = false;
        _sampleAt = Frame.UnscaledTime;
        _elapsed = 0;
        _baseFrames = 0;
        _nextCuda = 0;
        _nextLatencyLog = 0;
        _lastInputUs = -1;
    }

    private static void Update()
    {
        if (!Plugin.ShowTelemetry.Value) return;
        if (_overlay == null && !Build()) return;
        if (_overlay == null || _lines == null || _cells == null) return;
        if (Frame.ScreenWidth != _layoutWidth || Frame.ScreenHeight != _layoutHeight || _layoutScale != Plugin.TelemetryScale.Value) Layout();
        if (_backgroundOpacity != Plugin.TelemetryBackgroundOpacity.Value) ApplyOpacity();
        var now = Frame.UnscaledTime;
        _baseFrames++;
        _elapsed += Frame.UnscaledDeltaTime;
        if (now - _sampleAt < 0.5f) return;
        var status = DlssBridge.GenerationReadback();
        int backend = DlssBridge.FrameGenerationBackend;
        bool active = status.state == 2;
        var presents = DlssBridge.PresentCount();
        double baseFps = _elapsed > 0 ? _baseFrames / _elapsed : 0;
        if (_sampleReady && presents >= 0 && _lastPresents >= 0 && presents >= _lastPresents && _elapsed > 0)
            baseFps = (presents - _lastPresents) / _elapsed;
        double outputFps = baseFps;
        int latencyUs = DlssBridge.FrameLatency();
        int multiplier = active ? Math.Max(status.last, 1) : 1;
        if (active && backend == 3)
        {
            var metrics = DlssBridge.XeFgMetrics();
            if (metrics.baseFpsMilli > 0 && metrics.outputFpsMilli > 0)
            {
                baseFps = metrics.baseFpsMilli / 1000.0;
                outputFps = metrics.outputFpsMilli / 1000.0;
            }
            else outputFps = baseFps * multiplier;
            if (latencyUs < 0 && metrics.simToPresentUs >= 0) latencyUs = metrics.simToPresentUs;
        }
        else if (active && _sampleReady && _lastBackend == backend && status.generated >= _lastGenerated && _elapsed > 0)
            outputFps += (status.generated - _lastGenerated) / _elapsed;
        _lastGenerated = status.generated;
        _lastPresents = presents;
        _lastBackend = backend;
        _sampleReady = true;

        if (now >= _nextCuda)
        {
            _nextCuda = now + 1f;
            ReadCuda(backend, active);
        }
        if (!active || backend != 3)
        {
            _cuda = backend == 3 ? "CUDA: PAUSED" : "CUDA: OFF";
            _fgLatencyUs = _pcLatencyUs = -1;
            _nextCuda = 0;
        }

        var method = backend switch { 1 => "DLSS FG", 2 => "FSR FG", 3 => "XeFG", _ => "FG" };
        var upscaling = Plugin.UpscalerOn ? DlssBridge.Upscaler().Running : UpscalerMethod.Off;
        string upscale = upscaling switch { UpscalerMethod.DLSS => "DLSS SR", UpscalerMethod.FSR => "FSR SR", _ => "NATIVE" };
        var delay = DlssBridge.XeFgDelay();
        int fgUs = active && delay.fgSamples >= 3 ? delay.fgUs : -1;
        int pcUs = delay.Item2 >= 0 ? delay.Item2 : _pcLatencyUs;
        string latency = Milliseconds(latencyUs);
        bool warp = Plugin.FrameWarpOn;
        string fgLatency = Milliseconds(warp ? DlssBridge.FrameWarpGpuUs : fgUs);
        int gpuFallback = active && backend == 3 && pcUs < 0 && DlssBridge.XeFgLatencyReadback != 0 ? DlssBridge.XeFgRenderLatency : -1;
        string pcLatency = Milliseconds(pcUs);
        int language = GameLanguage();
        bool chinese = language != 0;
        string title = chinese
            ? (upscaling == UpscalerMethod.DLSS ? "DLSS 超分" : upscaling == UpscalerMethod.FSR ? "FSR 超分" : language == 2 ? "原生" : "原生")
                + " / " + (active ? method + $" {multiplier}X" : "补帧关闭")
            : upscale + " / " + (active ? method + $" {multiplier}X" : "FG OFF");
        if (warp) title = upscale + " / R2 WARP";
        if (language == 2) title = title.Replace("超分", "超解析").Replace("补帧关闭", "補幀關閉");
        string baseLabel = chinese ? $"{(language == 2 ? "基礎" : "基础")} {baseFps:0}" : $"BASE {baseFps:0}";
        string outputLabel = chinese ? $"{(language == 2 ? "輸出" : "输出")} {outputFps:0} FPS" : $"OUT {outputFps:0} FPS";
        int inputUs = DlssBridge.InputDisplayUs;
        if (_lastInputBackend != backend || _lastInputWarp != warp || _lastInputActive != active)
        {
            _lastInputUs = -1;
            _lastInputBackend = backend;
            _lastInputWarp = warp;
            _lastInputActive = active;
        }
        if (inputUs >= 0) _lastInputUs = inputUs;
        string gameLabel = (chinese ? language == 2 ? "遊戲延遲 " : "游戏延迟 " : "GAME ") + pcLatency;
        if (gpuFallback >= 0) gameLabel = "SIM→GPU " + Milliseconds(gpuFallback);
        string totalLabel = (inputUs < 0 && _lastInputUs >= 0
            ? (chinese ? language == 2 ? "前次總延遲 " : "前次总延迟 " : "LAST TOTAL ")
            : (chinese ? language == 2 ? "總延遲 " : "总延迟 " : "TOTAL ")) + Milliseconds(inputUs >= 0 ? inputUs : _lastInputUs);
        string fgLabel = warp ? "WARP " + fgLatency :
            (chinese ? language == 2 ? "補幀提交 " : "补帧提交 " : "FG SUBMIT ") + fgLatency;
        DrawStrip(title, baseLabel, outputLabel, gameLabel, fgLabel, totalLabel, CudaLabel(language));
        if (active && backend == 3 && now >= _nextLatencyLog)
        {
            _nextLatencyLog = now + 10f;
            Plugin.Info.LogInfo($"XeFG latency readback: FG={fgLatency} ({delay.Item3} ETW submission samples), PC={pcLatency} ({delay.Item4} DXGI samples), SIM={latency}, language={language}");
        }
        if (active && backend > 0 && (_loggedActiveBackends & (1 << backend)) == 0)
        {
            _loggedActiveBackends |= 1 << backend;
            Plugin.Info.LogInfo($"Forge FrameGen telemetry sample: {upscale} / {method} {multiplier}X, base={baseFps:0.0}, output={outputFps:0.0}, simulation-to-Present={latency}, {_cuda}");
        }
        _sampleAt = now;
        _elapsed = 0;
        _baseFrames = 0;
    }

    private static void ApplyOpacity()
    {
        if (_backgrounds == null) return;
        _backgroundOpacity = Plugin.TelemetryBackgroundOpacity.Value;
        foreach (var background in _backgrounds)
            background.color = new Color(0.40f, 0.43f, 0.43f, _backgroundOpacity / 100f);
    }

    private static void Layout()
    {
        if (_cells == null || Frame.ScreenWidth <= 0 || Frame.ScreenHeight <= 0) return;
        _layoutWidth = Frame.ScreenWidth;
        _layoutHeight = Frame.ScreenHeight;
        // CanvasScaler matches height, so these are 1080p reference pixels.
        float referenceWidth = 1080f * _layoutWidth / _layoutHeight;
        const float rightMargin = 126f;
        _layoutScale = Plugin.TelemetryScale.Value;
        float unit = Math.Min(_layoutScale / 100f, Math.Max(0.2f, (referenceWidth - rightMargin - 16f) / 880f));
        float right = rightMargin;
        float[] widths = { 205f, 91f, 117f, 111f, 111f, 123f, 108f };
        for (int i = widths.Length - 1; i >= 0; i--)
        {
            float width = widths[i] * unit;
            var rect = _cells[i];
            rect.sizeDelta = new Vector2(width, 24f * unit);
            _lines![i].fontSizeMin = 10f * unit;
            _lines[i].fontSizeMax = 15f * unit;
            _lines[i].fontSize = 15f * unit;
            _lines[i].rectTransform.offsetMin = new Vector2(4f * unit, unit);
            _lines[i].rectTransform.offsetMax = new Vector2(-4f * unit, -unit);
            rect.anchoredPosition = new Vector2(-right, -4f);
            right += width + 3f * unit;
        }
        Plugin.Info.LogInfo($"Forge FrameGen telemetry layout: {_layoutWidth}x{_layoutHeight}, horizontal screen overlay.");
    }

    private static void DrawStrip(string method, string baseFps, string outputFps, string simulation, string fgLatency, string pcLatency, string cuda)
    {
        string[] values = { method, baseFps, outputFps, simulation, fgLatency, pcLatency, cuda };
        for (int i = 0; i < values.Length; i++)
        {
            var text = _lines![i];
            if (text.text != values[i]) text.SetText(values[i]);
            text.color = i == 6 ? Color.white : i == 2 ? UIKitColors.Bright : UIKitColors.Text;
        }
    }

    private static string Milliseconds(int us) => us < 0 ? "--" : (us / 1000.0).ToString("0.0") + " ms";

    private static int GameLanguage()
    {
        try
        {
            var service = Localization.Text.TextLocalizationService;
            if (service != null)
            {
                var language = service.CurrentLanguage.ToString();
                if (language == "Chinese_Simplified") return 1;
                if (language == "Chinese_Traditional") return 2;
                return 0;
            }
        }
        catch (Exception) { /* Localization may not be ready while loading. */ }
        return UITexts.Language == "zh-hant" ? 2 : UITexts.Language.StartsWith("zh", StringComparison.Ordinal) ? 1 : 0;
    }

    private static string CudaLabel(int language)
    {
        if (language == 0) return _cuda;
        return _cuda switch
        {
            "CUDA: ACTIVE" => language == 2 ? "CUDA 啟用" : "CUDA 启用",
            "CUDA: WAIT" => language == 2 ? "CUDA 等待" : "CUDA 等待",
            "CUDA: OFF" => language == 2 ? "CUDA 關閉" : "CUDA 关闭",
            "CUDA: PAUSED" => language == 2 ? "CUDA 暫停" : "CUDA 暂停",
            "CUDA: MIXED" => language == 2 ? "CUDA 混合" : "CUDA 混合",
            "CUDA: SHADER" => language == 2 ? "CUDA 著色器" : "CUDA 着色器",
            _ => "CUDA --"
        };
    }

    private static void ReadCuda(int backend, bool active)
    {
        _cuda = "CUDA: --";
        _fgLatencyUs = _pcLatencyUs = -1;
        if (backend != 3 || !active) return;
        _cuda = "CUDA: WAIT";
        try
        {
            using var stream = new FileStream(StatusPath, FileMode.Open, FileAccess.Read, FileShare.ReadWrite | FileShare.Delete);
            using var document = JsonDocument.Parse(stream);
            var state = document.RootElement;
            if (!state.TryGetProperty("pid", out var pid) || pid.GetInt32() != Environment.ProcessId
                || !state.TryGetProperty("heartbeat", out var heartbeat)
                || Math.Abs(DateTimeOffset.UtcNow.ToUnixTimeSeconds() - heartbeat.GetInt64()) > 90) return;
            // The MFG estimator only publishes a usable FG stage interval after
            // matching real frames, output Presents and display timestamps.
            long statusAge = Math.Abs(DateTimeOffset.UtcNow.ToUnixTimeSeconds() - heartbeat.GetInt64());
            if (statusAge <= 2
                && state.TryGetProperty("latencyState", out var latencyState) && latencyState.GetInt32() == 2
                && state.TryGetProperty("latencyFrames", out var frames) && frames.GetInt32() >= 5
                && state.TryGetProperty("latencyAgeMs", out var age) && age.GetInt64() <= 2000
                && state.TryGetProperty("latencyFgUs", out var fgLatency) && fgLatency.GetInt64() is >= 0 and <= 250000)
            {
                _fgLatencyUs = fgLatency.GetInt32();
                if (state.TryGetProperty("latencyMeanUs", out var total) && total.GetInt64() is >= 1 and <= 250000)
                    _pcLatencyUs = total.GetInt32();
            }
            if (!state.TryGetProperty("xessTensorCores", out var cores)
                || !state.TryGetProperty("xessTensorCoreLaunches", out var launches)
                || !state.TryGetProperty("xessTensorCoreFallbacks", out var fallbacks)) return;
            // MFG v1.8.2: 0 NotAttempted, 1 Active, 2 Unavailable, 3 Disabled.
            int route = cores.GetInt32();
            if (route == 0 || (route == 1 && launches.GetInt64() <= 0))
            {
                _cuda = "CUDA: WAIT";
                return;
            }
            if (route != 1)
            {
                _cuda = "CUDA: SHADER";
                return;
            }
            _cuda = fallbacks.GetInt64() > 0 ? "CUDA: MIXED" : "CUDA: ACTIVE";
        }
        catch (IOException) { }
        catch (UnauthorizedAccessException) { }
        catch (JsonException) { }
        catch (InvalidOperationException) { }
        catch (FormatException) { }
    }
}
