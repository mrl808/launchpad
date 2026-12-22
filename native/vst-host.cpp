// Gospodarz wtyczek VST3 dla procesu dźwięku (Node-API).
// Dwa wątki: Node woła `note` i `process`, a osobny wątek okien tworzy wtyczki, pokazuje ich okna i czyta ustawienia.
#include <windows.h>
#include <ole2.h>
#include <xmmintrin.h>
#include <node_api.h>

#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstring>
#include <functional>
#include <map>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

#include "pluginterfaces/gui/iplugview.h"
#include "pluginterfaces/gui/iplugviewcontentscalesupport.h"
#include "pluginterfaces/vst/ivstaudioprocessor.h"
#include "pluginterfaces/vst/ivstcomponent.h"
#include "pluginterfaces/vst/ivsteditcontroller.h"
#include "pluginterfaces/vst/ivstprocesscontext.h"
#include "public.sdk/source/common/memorystream.h"
#include "public.sdk/source/vst/hosting/connectionproxy.h"
#include "public.sdk/source/vst/hosting/eventlist.h"
#include "public.sdk/source/vst/hosting/hostclasses.h"
#include "public.sdk/source/vst/hosting/module.h"
#include "public.sdk/source/vst/hosting/parameterchanges.h"
#include "public.sdk/source/vst/hosting/processdata.h"

using namespace Steinberg;
using namespace Steinberg::Vst;
namespace Steinberg {
DEF_CLASS_IID(IPlugFrame)
DEF_CLASS_IID(IPlugViewContentScaleSupport)
}

// --- Node-API bez biblioteki importu: plik exe nazywa się inaczej w każdym programie
#define NAPI_FUNCTIONS(X) X(napi_create_function) X(napi_set_named_property) X(napi_get_cb_info) X(napi_get_value_string_utf8) \
  X(napi_get_value_int32) X(napi_get_value_double) X(napi_get_value_bool) X(napi_get_typedarray_info) X(napi_create_string_utf8) \
  X(napi_create_object) X(napi_create_array) X(napi_set_element) X(napi_get_boolean) X(napi_create_buffer_copy) X(napi_throw_error) \
  X(napi_get_undefined) X(napi_typeof) X(napi_get_buffer_info)
namespace api {
#define X(f) static decltype(&::f) f;
NAPI_FUNCTIONS(X)
#undef X
static bool load() {
  HMODULE exe = GetModuleHandleW(nullptr);
  // w Node i Electronie funkcje eksportuje sam program
#define X(f) if (!(f = reinterpret_cast<decltype(f)>(GetProcAddress(exe, #f)))) return false;
  NAPI_FUNCTIONS(X)
#undef X
  return true;
}
}

namespace {
constexpr int32 MAX_BLOCK = 8192;
HINSTANCE self() {
  HMODULE m = nullptr;
  GetModuleHandleExW(GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT, reinterpret_cast<LPCWSTR>(&self), &m);
  return m;
}
std::wstring wide(const std::string& s) {
  std::wstring w(MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), nullptr, 0), L'\0');
  MultiByteToWideChar(CP_UTF8, 0, s.data(), int(s.size()), w.data(), int(w.size()));
  return w;
}

// --- wiadomości dla programu, odbierane przez `poll`
struct Note { std::string id, type, message; std::vector<char> state; };
std::mutex outLock;
std::vector<Note> out;
void tell(Note n) { std::lock_guard g(outLock); out.push_back(std::move(n)); }

// --- wątek okien
constexpr UINT WM_TASK = WM_APP + 1;
HWND hub = nullptr;
std::mutex taskLock;
std::vector<std::function<void()>> tasks;
void onUi(std::function<void()> f) {
  { std::lock_guard g(taskLock); tasks.push_back(std::move(f)); }
  PostMessageW(hub, WM_TASK, 0, 0);
}

HostApplication& hostApp() { static auto* a = new HostApplication; return *a; }
/** Biblioteki zostają w pamięci do końca procesu: wiele wtyczek źle znosi wyładowanie. */
VST3::Hosting::Module::Ptr module(const std::string& path, std::string& error) {
  static std::map<std::string, VST3::Hosting::Module::Ptr> known;
  auto& m = known[path];
  if (!m) {
    // SDK gubi polskie litery w ścieżce wtyczki-folderu, więc dostaje od razu plik ze środka
    std::string file = path;
    const DWORD attr = GetFileAttributesW(wide(path).c_str());
    if (attr != INVALID_FILE_ATTRIBUTES && (attr & FILE_ATTRIBUTE_DIRECTORY)) file += "/Contents/x86_64-win/" + path.substr(path.find_last_of("/\\") + 1);
    m = VST3::Hosting::Module::create(file, error); if (m) m->getFactory().setHostContext(static_cast<IHostApplication*>(&hostApp()));
  }
  return m;
}

class Plugin : public IComponentHandler, public IComponentHandler2, public IPlugFrame {
public:
  std::string id;
  std::atomic<bool> ready{false};

  explicit Plugin(std::string i) : id(std::move(i)) {}

  // ---- wątek okien
  bool create(const std::string& path, const std::string& cid, double rate, bool offline, const std::vector<char>& state, std::string& error) {
    auto m = module(path, error);
    if (!m) return false;
    auto uid = VST3::UID::fromString(cid);
    if (!uid) { error = "Invalid plugin id"; return false; }
    auto& factory = m->getFactory();
    component = factory.createInstance<IComponent>(*uid);
    if (!component || component->initialize(static_cast<IHostApplication*>(&hostApp())) != kResultOk) { component = nullptr; error = "The plugin did not start"; return false; }
    if (component->queryInterface(IEditController::iid, reinterpret_cast<void**>(&controller)) == kResultTrue) single = true;
    else {
      controller = nullptr;
      TUID c;
      if (component->getControllerClassId(c) == kResultTrue) {
        controller = factory.createInstance<IEditController>(VST3::UID(c));
        if (controller && controller->initialize(static_cast<IHostApplication*>(&hostApp())) != kResultOk) controller = nullptr;
      }
    }
    if (controller) controller->setComponentHandler(this);
    if (controller && !single) {
      FUnknownPtr<IConnectionPoint> a(component), b(controller);
      if (a && b) {
        left = owned(new ConnectionProxy(a)); right = owned(new ConnectionProxy(b));
        left->connect(b); right->connect(a);
      }
    }
    processor = FUnknownPtr<IAudioProcessor>(component);
    if (!processor || processor->canProcessSampleSize(kSample32) != kResultTrue) { error = "The plugin does not support this audio format"; return false; }
    restore(state);

    std::vector<SpeakerArrangement> in(std::max<int32>(0, component->getBusCount(kAudio, kInput)), SpeakerArr::kStereo), outs(std::max<int32>(0, component->getBusCount(kAudio, kOutput)), SpeakerArr::kStereo);
    for (size_t i = 1; i < in.size(); i++) processor->getBusArrangement(kInput, int32(i), in[i]);
    for (size_t i = 1; i < outs.size(); i++) processor->getBusArrangement(kOutput, int32(i), outs[i]);
    processor->setBusArrangements(in.data(), int32(in.size()), outs.data(), int32(outs.size()));
    ProcessSetup setup{offline ? kOffline : kRealtime, kSample32, MAX_BLOCK, rate};
    if (processor->setupProcessing(setup) != kResultOk && processor->setupProcessing(setup) == kInvalidArgument) { error = "The plugin does not support this audio format"; return false; }
    for (auto dir : {kInput, kOutput}) for (auto type : {kAudio, kEvent})
      for (int32 i = 0, n = component->getBusCount(type, dir); i < n; i++) component->activateBus(type, dir, i, i == 0);
    mode = setup.processMode; sampleRate = rate;
    start();
    ready = true;
    return true;
  }

  void destroy() {
    ready = false;
    closeEditor();
    std::lock_guard g(lock);
    stop();
    if (left) { left->disconnect(); right->disconnect(); left = nullptr; right = nullptr; }
    if (controller) { controller->setComponentHandler(nullptr); if (!single) controller->terminate(); }
    if (component) component->terminate();
    processor = nullptr; controller = nullptr; component = nullptr;
  }

  std::vector<char> state() {
    MemoryStream a, b;
    if (component) component->getState(&a);
    if (controller) controller->getState(&b);
    uint32 n = uint32(a.getSize());
    std::vector<char> s(4 + n + size_t(b.getSize()));
    memcpy(s.data(), &n, 4);
    if (n) memcpy(s.data() + 4, a.getData(), n);
    if (b.getSize()) memcpy(s.data() + 4 + n, b.getData(), size_t(b.getSize()));
    return s;
  }

  void openEditor(const std::string& title) {
    if (window) { ShowWindow(window, SW_RESTORE); SetForegroundWindow(window); return; }
    if (controller) view = owned(controller->createView(ViewType::kEditor));
    if (!view || view->isPlatformTypeSupported(kPlatformTypeHWND) != kResultTrue) { view = nullptr; tell({id, "note", "This plugin has no window of its own"}); return; }
    view->setFrame(this);
    ViewRect r;
    view->getSize(&r);
    DWORD style = WS_OVERLAPPED | WS_CAPTION | WS_SYSMENU | WS_MINIMIZEBOX | WS_CLIPCHILDREN;
    if (view->canResize() == kResultTrue) style |= WS_THICKFRAME | WS_MAXIMIZEBOX;
    window = CreateWindowExW(0, L"LaunchpadVst", wide(title).c_str(), style, CW_USEDEFAULT, CW_USEDEFAULT, 600, 400, nullptr, nullptr, self(), this);
    scale();
    if (view->getSize(&r) == kResultTrue) fit(r);
    if (view->attached(window, kPlatformTypeHWND) != kResultTrue) { closeEditor(); tell({id, "note", "The plugin window did not open"}); return; }
    if (view->getSize(&r) == kResultTrue) fit(r);
    ShowWindow(window, SW_SHOWNORMAL);
    SetForegroundWindow(window);
  }

  void closeEditor() {
    if (!window) return;
    HWND w = window;
    window = nullptr;
    if (view) { view->setFrame(nullptr); view->removed(); view = nullptr; }
    SetWindowLongPtrW(w, GWLP_USERDATA, 0);
    DestroyWindow(w);
  }

  /** Co 30 ms: wskaźniki w oknie i zapis ustawień chwilę po ostatniej zmianie. */
  void tick() {
    if (!ready) return;
    std::vector<std::pair<ParamID, ParamValue>> list;
    { std::lock_guard g(paramLock); list.swap(shown); }
    if (controller) for (auto& [p, v] : list) controller->setParamNormalized(p, v);
    if (restart.exchange(false)) { std::lock_guard g(lock); stop(); start(); }
    uint64_t at = dirty;
    if (at && GetTickCount64() - at > 700) { dirty = 0; tell({id, "state", "", state()}); }
  }

  LRESULT message(HWND w, UINT m, WPARAM a, LPARAM b) {
    switch (m) {
      case WM_CLOSE: closeEditor(); tell({id, "state", "", state()}); return 0;
      case WM_ERASEBKGND: return 1;
      case WM_SIZE:
        if (view && !fitting && a != SIZE_MINIMIZED) { ViewRect r(0, 0, LOWORD(b), HIWORD(b)); view->onSize(&r); }
        return 0;
      case WM_SIZING:
        if (view) {
          auto* s = reinterpret_cast<RECT*>(b);
          RECT f = frame(0, 0);
          ViewRect r(0, 0, s->right - s->left - (f.right - f.left), s->bottom - s->top - (f.bottom - f.top));
          if (view->checkSizeConstraint(&r) == kResultTrue) {
            LONG W = r.getWidth() + f.right - f.left, H = r.getHeight() + f.bottom - f.top;
            if (a == WMSZ_LEFT || a == WMSZ_TOPLEFT || a == WMSZ_BOTTOMLEFT) s->left = s->right - W; else s->right = s->left + W;
            if (a == WMSZ_TOP || a == WMSZ_TOPLEFT || a == WMSZ_TOPRIGHT) s->top = s->bottom - H; else s->bottom = s->top + H;
          }
        }
        return TRUE;
      case WM_DPICHANGED: {
        auto* s = reinterpret_cast<RECT*>(b);
        scale();
        SetWindowPos(w, nullptr, s->left, s->top, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
        ViewRect r;
        if (view && view->getSize(&r) == kResultTrue) fit(r);
        return 0;
      }
    }
    return DefWindowProcW(w, m, a, b);
  }

  // ---- wątek dźwięku
  void note(bool on, int16 pitch, float velocity, int32 offset) {
    if (!ready) return;
    Event e{};
    e.sampleOffset = offset;
    e.flags = Event::kIsLive;
    if (on) { e.type = Event::kNoteOnEvent; e.noteOn.pitch = pitch; e.noteOn.velocity = velocity; e.noteOn.noteId = -1; }
    else { e.type = Event::kNoteOffEvent; e.noteOff.pitch = pitch; e.noteOff.velocity = 0; e.noteOff.noteId = -1; }
    pending.push_back(e);
  }
  /** Dźwięk w miejscu: efekt przetwarza L i R, instrument je nadpisuje. */
  bool process(float* L, float* R, int32 n, double frameNo, double tempo) {
    if (!ready) return false;
    std::unique_lock g(lock, std::try_to_lock);
    if (!g || !running) return false;
    const unsigned csr = _mm_getcsr();
    _mm_setcsr(csr | 0x8040); // bardzo małe liczby jako zero
    for (int32 from = 0; from < n; from += MAX_BLOCK) block(L + from, R + from, std::min(MAX_BLOCK, n - from), from, frameNo + from, tempo);
    pending.clear();
    _mm_setcsr(csr);
    return true;
  }
  void reset() {
    std::lock_guard g(lock);
    pending.clear();
    if (running) { processor->setProcessing(false); processor->setProcessing(true); }
  }

  // ---- IComponentHandler
  tresult PLUGIN_API beginEdit(ParamID) override { return kResultOk; }
  tresult PLUGIN_API performEdit(ParamID p, ParamValue v) override { std::lock_guard g(paramLock); if (edits.size() < 4096) edits.push_back({p, v}); touch(); return kResultOk; }
  tresult PLUGIN_API endEdit(ParamID) override { touch(); return kResultOk; }
  tresult PLUGIN_API restartComponent(int32 flags) override {
    if (flags & (kReloadComponent | kIoChanged | kLatencyChanged)) restart = true;
    if (flags & (kParamValuesChanged | kReloadComponent)) touch();
    return kResultOk;
  }
  tresult PLUGIN_API setDirty(TBool state) override { if (state) touch(); return kResultOk; }
  tresult PLUGIN_API requestOpenEditor(FIDString) override { return kNotImplemented; }
  tresult PLUGIN_API startGroupEdit() override { return kResultOk; }
  tresult PLUGIN_API finishGroupEdit() override { return kResultOk; }
  tresult PLUGIN_API resizeView(IPlugView* v, ViewRect* r) override {
    if (!r || v != view.get() || !window) return kInvalidArgument;
    fit(*r);
    view->onSize(r);
    return kResultTrue;
  }
  tresult PLUGIN_API queryInterface(const TUID iid, void** obj) override {
    QUERY_INTERFACE(iid, obj, FUnknown::iid, IComponentHandler)
    QUERY_INTERFACE(iid, obj, IComponentHandler::iid, IComponentHandler)
    QUERY_INTERFACE(iid, obj, IComponentHandler2::iid, IComponentHandler2)
    QUERY_INTERFACE(iid, obj, IPlugFrame::iid, IPlugFrame)
    *obj = nullptr;
    return kNoInterface;
  }
  // życiem obiektu zarządza shared_ptr
  uint32 PLUGIN_API addRef() override { return 1000; }
  uint32 PLUGIN_API release() override { return 1000; }

private:
  std::mutex lock, paramLock;
  IPtr<IComponent> component;
  IPtr<IEditController> controller;
  IPtr<IAudioProcessor> processor;
  IPtr<ConnectionProxy> left, right;
  IPtr<IPlugView> view;
  HWND window = nullptr;
  bool single = false, running = false, fitting = false;
  int32 mode = kRealtime;
  double sampleRate = 48000;
  HostProcessData data;
  EventList events{512};
  ParameterChanges inParams, outParams;
  ProcessContext context{};
  std::vector<Event> pending;
  std::vector<std::pair<ParamID, ParamValue>> edits, shown;
  std::atomic<uint64_t> dirty{0};
  std::atomic<bool> restart{false};

  void touch() { dirty = GetTickCount64(); }
  void start() {
    data.unprepare();
    data.prepare(*component, MAX_BLOCK, kSample32);
    data.processMode = mode;
    data.inputEvents = &events; data.inputParameterChanges = &inParams; data.outputParameterChanges = &outParams; data.processContext = &context;
    component->setActive(true);
    processor->setProcessing(true);
    running = true;
  }
  void stop() {
    if (!running) return;
    running = false;
    processor->setProcessing(false);
    component->setActive(false);
  }
  void restore(const std::vector<char>& s) {
    uint32 n = 0;
    if (s.size() >= 4) memcpy(&n, s.data(), 4);
    if (s.size() < 4 || n > s.size() - 4) {
      // świeża wtyczka: okno ma pokazywać to, co gra
      MemoryStream a;
      if (controller && component->getState(&a) == kResultTrue) { a.seek(0, IBStream::kIBSeekSet, nullptr); controller->setComponentState(&a); }
      return;
    }
    char* p = const_cast<char*>(s.data());
    if (n) {
      MemoryStream a(p + 4, n), b(p + 4, n);
      component->setState(&a);
      if (controller) controller->setComponentState(&b);
    }
    if (controller && s.size() > 4 + size_t(n)) { MemoryStream c(p + 4 + n, TSize(s.size() - 4 - n)); controller->setState(&c); }
  }
  void block(float* L, float* R, int32 n, int32 from, double frameNo, double tempo) {
    data.numSamples = n;
    events.clear();
    for (auto& e : pending) if (e.sampleOffset >= from && e.sampleOffset < from + MAX_BLOCK) { Event x = e; x.sampleOffset -= from; events.addEvent(x); }
    inParams.clearQueue(); outParams.clearQueue();
    {
      std::lock_guard g(paramLock);
      for (auto& [p, v] : edits) { int32 i; if (auto* q = inParams.addParameterData(p, i)) q->addPoint(0, v, i); }
      edits.clear();
    }
    context = {};
    context.state = ProcessContext::kPlaying | ProcessContext::kTempoValid | ProcessContext::kProjectTimeMusicValid | ProcessContext::kTimeSigValid | ProcessContext::kContTimeValid;
    context.sampleRate = sampleRate; context.tempo = tempo;
    context.projectTimeSamples = context.continousTimeSamples = TSamples(frameNo);
    context.projectTimeMusic = frameNo / sampleRate * tempo / 60;
    context.timeSigNumerator = context.timeSigDenominator = 4;
    for (int32 b = 0; b < data.numInputs; b++) {
      auto& bus = data.inputs[b];
      bus.silenceFlags = b ? HostProcessData::kAllChannelsSilent : 0;
      for (int32 c = 0; c < bus.numChannels; c++) {
        float* x = bus.channelBuffers32[c];
        if (b || c > 1) memset(x, 0, n * sizeof(float));
        else if (bus.numChannels == 1) for (int32 i = 0; i < n; i++) x[i] = (L[i] + R[i]) * 0.5f;
        else memcpy(x, c ? R : L, n * sizeof(float));
      }
    }
    for (int32 b = 0; b < data.numOutputs; b++) { data.outputs[b].silenceFlags = 0; for (int32 c = 0; c < data.outputs[b].numChannels; c++) memset(data.outputs[b].channelBuffers32[c], 0, n * sizeof(float)); }
    processor->process(data);
    if (data.numOutputs && data.outputs[0].numChannels) {
      auto& bus = data.outputs[0];
      const float* l = bus.channelBuffers32[0], * r = bus.channelBuffers32[bus.numChannels > 1 ? 1 : 0];
      // uszkodzona wtyczka nie może zepsuć reszty dźwięku na stałe
      for (int32 i = 0; i < n; i++) { L[i] = std::isfinite(l[i]) ? l[i] : 0; R[i] = std::isfinite(r[i]) ? r[i] : 0; }
    }
    if (int32 count = outParams.getParameterCount()) {
      std::lock_guard g(paramLock);
      for (int32 i = 0; i < count && shown.size() < 1024; i++) {
        auto* q = outParams.getParameterData(i);
        int32 at; ParamValue v;
        if (q && q->getPointCount() && q->getPoint(q->getPointCount() - 1, at, v) == kResultTrue) shown.push_back({q->getParameterId(), v});
      }
    }
  }
  RECT frame(int w, int h) {
    RECT r{0, 0, w, h};
    AdjustWindowRectExForDpi(&r, GetWindowLongW(window, GWL_STYLE), FALSE, 0, GetDpiForWindow(window));
    return r;
  }
  void fit(const ViewRect& v) {
    if (v.getWidth() <= 0 || v.getHeight() <= 0) return;
    RECT r = frame(v.right - v.left, v.bottom - v.top);
    fitting = true;
    SetWindowPos(window, nullptr, 0, 0, r.right - r.left, r.bottom - r.top, SWP_NOMOVE | SWP_NOZORDER | SWP_NOACTIVATE);
    fitting = false;
  }
  void scale() {
    FUnknownPtr<IPlugViewContentScaleSupport> s(view);
    if (s) s->setContentScaleFactor(GetDpiForWindow(window) / 96.f);
  }
};

std::map<std::string, std::shared_ptr<Plugin>> plugins;            // tylko wątek Node
std::map<std::string, std::shared_ptr<Plugin>> alive;              // tylko wątek okien

LRESULT CALLBACK editorProc(HWND w, UINT m, WPARAM a, LPARAM b) {
  if (m == WM_NCCREATE) SetWindowLongPtrW(w, GWLP_USERDATA, LONG_PTR(reinterpret_cast<CREATESTRUCTW*>(b)->lpCreateParams));
  auto* p = reinterpret_cast<Plugin*>(GetWindowLongPtrW(w, GWLP_USERDATA));
  return p && m != WM_NCCREATE ? p->message(w, m, a, b) : DefWindowProcW(w, m, a, b);
}
LRESULT CALLBACK hubProc(HWND w, UINT m, WPARAM a, LPARAM b) {
  if (m == WM_TASK) {
    std::vector<std::function<void()>> list;
    { std::lock_guard g(taskLock); list.swap(tasks); }
    for (auto& f : list) f();
    return 0;
  }
  if (m == WM_TIMER) { auto copy = alive; for (auto& [_, p] : copy) p->tick(); return 0; }
  return DefWindowProcW(w, m, a, b);
}
void startUi() {
  if (hub) return;
  HANDLE up = CreateEventW(nullptr, TRUE, FALSE, nullptr);
  std::thread([up] {
    SetThreadDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2);
    OleInitialize(nullptr);
    WNDCLASSW c{};
    c.hInstance = self(); c.lpfnWndProc = editorProc; c.lpszClassName = L"LaunchpadVst"; c.hCursor = LoadCursorW(nullptr, IDC_ARROW);
    c.hIcon = LoadIconW(GetModuleHandleW(nullptr), MAKEINTRESOURCEW(1));
    RegisterClassW(&c);
    c = {}; c.hInstance = self(); c.lpfnWndProc = hubProc; c.lpszClassName = L"LaunchpadVstHub";
    RegisterClassW(&c);
    hub = CreateWindowExW(0, c.lpszClassName, L"", 0, 0, 0, 0, 0, HWND_MESSAGE, nullptr, self(), nullptr);
    SetTimer(hub, 1, 30, nullptr);
    SetEvent(up);
    MSG m;
    while (GetMessageW(&m, nullptr, 0, 0) > 0) { TranslateMessage(&m); DispatchMessageW(&m); }
  }).detach();
  WaitForSingleObject(up, INFINITE);
  CloseHandle(up);
}

// --- funkcje dla JavaScriptu
struct Args {
  napi_env env; napi_value v[8]{}; size_t n = 8;
  Args(napi_env e, napi_callback_info i) : env(e) { api::napi_get_cb_info(e, i, &n, v, nullptr, nullptr); }
  std::string str(int i) { size_t len = 0; api::napi_get_value_string_utf8(env, v[i], nullptr, 0, &len); std::string s(len, '\0'); api::napi_get_value_string_utf8(env, v[i], s.data(), len + 1, &len); return s; }
  double num(int i) { double x = 0; api::napi_get_value_double(env, v[i], &x); return x; }
  bool flag(int i) { bool x = false; api::napi_get_value_bool(env, v[i], &x); return x; }
  std::vector<char> bytes(int i) { void* d = nullptr; size_t len = 0; napi_valuetype t; api::napi_typeof(env, v[i], &t); if (t != napi_object || api::napi_get_buffer_info(env, v[i], &d, &len) != napi_ok) return {}; return {static_cast<char*>(d), static_cast<char*>(d) + len}; }
  float* floats(int i, size_t& len) { napi_typedarray_type t; void* d = nullptr; len = 0; if (api::napi_get_typedarray_info(env, v[i], &t, &len, &d, nullptr, nullptr) != napi_ok || t != napi_float32_array) { len = 0; return nullptr; } return static_cast<float*>(d); }
  std::shared_ptr<Plugin> plugin() { auto it = plugins.find(str(0)); return it == plugins.end() ? nullptr : it->second; }
};
napi_value text(napi_env e, const std::string& s) { napi_value v; api::napi_create_string_utf8(e, s.data(), s.size(), &v); return v; }
napi_value boolean(napi_env e, bool b) { napi_value v; api::napi_get_boolean(e, b, &v); return v; }
napi_value none(napi_env e) { napi_value v; api::napi_get_undefined(e, &v); return v; }

/** scan(plik) → [{cid, name, vendor, inst}] */
napi_value scan(napi_env e, napi_callback_info i) {
  Args a(e, i);
  OleInitialize(nullptr);
  std::string error;
  auto m = module(a.str(0), error);
  if (!m) { api::napi_throw_error(e, nullptr, error.empty() ? "The plugin did not load" : error.c_str()); return nullptr; }
  napi_value list;
  api::napi_create_array(e, &list);
  uint32_t n = 0;
  auto& f = m->getFactory();
  for (auto& c : f.classInfos()) {
    if (c.category() != kVstAudioEffectClass) continue;
    auto& s = c.subCategories();
    napi_value o;
    api::napi_create_object(e, &o);
    api::napi_set_named_property(e, o, "cid", text(e, c.ID().toString()));
    api::napi_set_named_property(e, o, "name", text(e, c.name()));
    api::napi_set_named_property(e, o, "vendor", text(e, c.vendor().empty() ? f.info().vendor() : c.vendor()));
    api::napi_set_named_property(e, o, "inst", boolean(e, std::find(s.begin(), s.end(), "Instrument") != s.end()));
    api::napi_set_element(e, list, n++, o);
  }
  return list;
}
/** create(id, plik, cid, częstotliwość, offline, stan?) — wynik przychodzi przez poll */
napi_value create(napi_env e, napi_callback_info i) {
  Args a(e, i);
  startUi();
  auto p = std::make_shared<Plugin>(a.str(0));
  plugins[p->id] = p;
  onUi([p, path = a.str(1), cid = a.str(2), rate = a.num(3), offline = a.flag(4), state = a.bytes(5)] {
    std::string error;
    if (p->create(path, cid, rate, offline, state, error)) { alive[p->id] = p; tell({p->id, "ready"}); }
    else { p->destroy(); tell({p->id, "failed", error.empty() ? "The plugin did not load" : error}); }
  });
  return none(e);
}
napi_value removePlugin(napi_env e, napi_callback_info i) {
  Args a(e, i);
  if (auto p = a.plugin()) {
    plugins.erase(p->id);
    p->ready = false;
    onUi([p] { auto it = alive.find(p->id); if (it != alive.end() && it->second == p) alive.erase(it); p->destroy(); });
  }
  return none(e);
}
napi_value note(napi_env e, napi_callback_info i) { Args a(e, i); if (auto p = a.plugin()) p->note(a.flag(1), int16(a.num(2)), float(a.num(3)), int32(a.num(4))); return none(e); }
/** process(id, L, R, n, klatka, tempo) → czy zagrała */
napi_value process(napi_env e, napi_callback_info i) {
  Args a(e, i);
  size_t l, r;
  float* L = a.floats(1, l), * R = a.floats(2, r);
  int32 n = int32(a.num(3));
  auto p = a.plugin();
  return boolean(e, p && L && R && n > 0 && size_t(n) <= l && size_t(n) <= r && p->process(L, R, n, a.num(4), a.num(5)));
}
napi_value reset(napi_env e, napi_callback_info i) { Args a(e, i); if (auto p = a.plugin()) p->reset(); return none(e); }
napi_value editor(napi_env e, napi_callback_info i) { Args a(e, i); if (auto p = a.plugin()) onUi([p, title = a.str(1)] { if (p->ready) p->openEditor(title); }); return none(e); }
napi_value poll(napi_env e, napi_callback_info) {
  std::vector<Note> list;
  { std::lock_guard g(outLock); list.swap(out); }
  napi_value v;
  api::napi_create_array(e, &v);
  uint32_t n = 0;
  for (auto& x : list) {
    napi_value o;
    api::napi_create_object(e, &o);
    api::napi_set_named_property(e, o, "id", text(e, x.id));
    api::napi_set_named_property(e, o, "type", text(e, x.type));
    if (!x.message.empty()) api::napi_set_named_property(e, o, "message", text(e, x.message));
    if (!x.state.empty()) { napi_value b; api::napi_create_buffer_copy(e, x.state.size(), x.state.data(), nullptr, &b); api::napi_set_named_property(e, o, "state", b); }
    api::napi_set_element(e, v, n++, o);
  }
  return v;
}
}

extern "C" __declspec(dllexport) napi_value napi_register_module_v1(napi_env env, napi_value exports) {
  if (!api::load()) return nullptr;
  const std::pair<const char*, napi_callback> list[] = {{"scan", scan}, {"create", create}, {"remove", removePlugin}, {"note", note}, {"process", process}, {"reset", reset}, {"editor", editor}, {"poll", poll}};
  for (auto& [name, f] : list) { napi_value v; api::napi_create_function(env, name, NAPI_AUTO_LENGTH, f, nullptr, &v); api::napi_set_named_property(env, exports, name, v); }
  return exports;
}
