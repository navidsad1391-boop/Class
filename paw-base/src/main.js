import "@fontsource/vazirmatn/400.css";
import "@fontsource/vazirmatn/700.css";
import "@fontsource/vazirmatn/900.css";
import "./style.css";
import { io } from "socket.io-client";
import {
  createIcons,
  Shield,
  Radio,
  Flame,
  Wind,
  Wrench,
  Waves,
  Snowflake,
  ArrowLeft,
  Plus,
  Users,
  Volume2,
  Camera,
  Move,
  Trash2,
  RotateCw,
  Maximize,
  Mic,
  MicOff,
  Check,
  MapPin,
  Wifi,
  WifiOff,
  Home,
  LifeBuoy,
  Send,
  Play,
  Box,
  ChevronLeft,
  Settings,
  LogOut,
  AlertTriangle,
  Save,
  Target,
  Headphones,
  CheckCheck,
} from "lucide";
import { RescueScene } from "./scene";
const icons = {
  Shield,
  Radio,
  Flame,
  Wind,
  Wrench,
  Waves,
  Snowflake,
  ArrowLeft,
  Plus,
  Users,
  Volume2,
  Camera,
  Move,
  Trash2,
  RotateCw,
  Maximize,
  Mic,
  MicOff,
  Check,
  MapPin,
  Wifi,
  WifiOff,
  Home,
  LifeBuoy,
  Send,
  Play,
  Box,
  ChevronLeft,
  Settings,
  LogOut,
  AlertTriangle,
  Save,
  Target,
  Headphones,
  CheckCheck,
};
const $ = (s) => document.querySelector(s),
  I = (name) => `<i data-lucide="${name}"></i>`;
const escape = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        c
      ],
  );
const fa = (n) => Number(n).toLocaleString("fa-IR");
const roles = {
  police: {
    name: "نگهبان شهر",
    icon: "shield",
    color: "#5baeff",
    animal: "راد • روباه",
    description: "دقت، مراقبت و پیدا کردن مسیر امن",
    tools: [
      ["net", "تور نجات"],
      ["hook", "قلاب"],
      ["speaker", "بلندگو"],
      ["siren", "آژیر همراه"],
    ],
  },
  fire: {
    name: "آتش‌نشان",
    icon: "flame",
    color: "#ff8268",
    animal: "آذر • خرس",
    description: "خاموش‌کردن آتش و کمک‌های اولیه",
    tools: [
      ["water", "آب‌پاش"],
      ["foam", "کپسول"],
      ["ladder", "نردبان"],
      ["medic", "کیف امداد"],
    ],
  },
  pilot: {
    name: "خلبان نجات",
    icon: "wind",
    color: "#b1a0ff",
    animal: "پرواز • خرگوش",
    description: "دید از بالا و نجات در ارتفاع",
    tools: [
      ["hook", "قلاب نجات"],
      ["camera", "دوربین"],
      ["flight", "بال پرواز"],
    ],
  },
  engineer: {
    name: "مهندس",
    icon: "wrench",
    color: "#ffce69",
    animal: "پیچک • سگ آبی",
    description: "تعمیر پل‌ها و باز کردن مسیر",
    tools: [
      ["drill", "دریل"],
      ["repair", "آچار"],
      ["ladder", "نردبان"],
    ],
  },
  sea: {
    name: "امدادگر دریا",
    icon: "waves",
    color: "#50d9c4",
    animal: "موج • سمور",
    description: "نجات در آب و ساحل",
    tools: [
      ["rescue", "حلقه نجات"],
      ["boat", "قایق"],
      ["hook", "قلاب"],
    ],
  },
  snow: {
    name: "امدادگر برف",
    icon: "snowflake",
    color: "#acdcec",
    animal: "برفک • گرگ",
    description: "پیدا کردن راه در برف و کولاک",
    tools: [
      ["snow", "برف‌روب"],
      ["hook", "قلاب"],
      ["medic", "کیف امداد"],
    ],
  },
};
const kinds = {
  house: ["خانه", "home"],
  fire: ["آتش و دود", "flame"],
  person: ["فرد نیازمند کمک", "users"],
  animal: ["حیوان", "shield"],
  tree: ["درخت", "wind"],
  rock: ["سنگ", "box"],
  truck: ["خودروی امداد", "radio"],
  water: ["آب", "waves"],
};
const commands = {
  ready: "همگی آماده!",
  go: "حرکت کنید!",
  help: "کمک لازم است!",
  done: "مأموریت تمام شد!",
};
let state = null,
  session = null,
  practice = false,
  socket = null,
  connected = false,
  page = "home",
  selectedRole = "fire",
  draft = { title: "", description: "", objects: [] },
  selectedObject = null,
  placement = "house",
  cameraStream = null,
  scene = null,
  soundEnabled = false,
  voiceConsent = false,
  audioContext = null,
  voiceStream = null,
  peers = new Map(),
  voiceSpeaking = false,
  sceneMission = "";
const configured = String(import.meta.env.VITE_PAW_SERVER_URL || "").replace(
  /\/$/,
  "",
);
const backend =
  import.meta.env.VITE_PAW_STATIC_ONLY === "true"
    ? ""
    : configured ||
      (location.protocol.startsWith("http") &&
      !location.hostname.endsWith("github.io") &&
      location.hostname !== "appassets.androidplatform.net"
        ? location.origin
        : "");
function toast(text, error = false) {
  const el = $("#toast");
  el.textContent = text;
  el.className = error ? "show error" : "show";
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (el.className = ""), 5000);
}
function sound(alarm = false, tool = "") {
  if (!soundEnabled) return;
  try {
    audioContext ??= new (window.AudioContext || window.webkitAudioContext)();
    audioContext.resume();
    const now = audioContext.currentTime;
    if (tool === "water" || tool === "foam") {
      const buffer = audioContext.createBuffer(
        1,
        audioContext.sampleRate * 0.55,
        audioContext.sampleRate,
      );
      const data = buffer.getChannelData(0);
      for (let i = 0; i < data.length; i++)
        data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
      const source = audioContext.createBufferSource(),
        gain = audioContext.createGain(),
        filter = audioContext.createBiquadFilter();
      source.buffer = buffer;
      filter.type = "lowpass";
      filter.frequency.value = tool === "water" ? 2200 : 850;
      gain.gain.value = 0.07;
      source.connect(filter);
      filter.connect(gain);
      gain.connect(audioContext.destination);
      source.start();
      return;
    }
    if (tool === "siren") alarm = true;
    for (let i = 0; i < (alarm ? 6 : 1); i++) {
      const o = audioContext.createOscillator(),
        g = audioContext.createGain();
      o.connect(g);
      g.connect(audioContext.destination);
      g.gain.setValueAtTime(0.035, now + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.18 + 0.16);
      o.frequency.setValueAtTime(
        alarm
          ? i % 2
            ? 750
            : 520
          : {
              net: 320,
              hook: 520,
              drill: 110,
              snow: 160,
              camera: 880,
              flight: 190,
              repair: 660,
              boat: 240,
              medic: 720,
              speaker: 570,
              rescue: 410,
            }[tool] || 440,
        now + i * 0.18,
      );
      o.start(now + i * 0.18);
      o.stop(now + i * 0.18 + 0.18);
    }
  } catch {}
}
function self() {
  return state?.members.find((m) => m.id === session?.id);
}
function isCommander() {
  return state?.commanderId === session?.id;
}
function render() {
  const app = $("#app");
  if (!$("#shell"))
    app.innerHTML = `<div id="shell"><aside id="rail"></aside><main><header id="topbar"></header><div id="body"></div><footer>بازیِ خیال‌انگیز، قهرمان‌های واقعیِ مهربانی <span>نسخهٔ آزمایشی ۰.۱ • هویت و مدل‌های مستقل</span></footer></main></div><div id="toast" role="status" aria-live="polite"></div><div id="alarm-layer" hidden><div class="alarm-pulse">${I("radio")}</div><h2>تیم نجات، آماده‌باش!</h2><p id="alarm-title"></p><button id="alarm-close" class="primary">دریافت شد ${I("check")}</button></div><dialog id="entry"><form id="entry-form"><button class="dialog-close" type="button" id="close-entry">×</button><span class="eyebrow">یک تیم، یک مأموریت</span><h2 id="entry-title">ساخت پایگاه</h2><label>نام کوچک یا نام مستعار<input id="player-name" required maxlength="24" autocomplete="off" placeholder="مثلاً امدادگر آبی"></label><label id="base-label">نام پایگاه<input id="base-name" maxlength="32" placeholder="پایگاه جنگل سبز"></label><label id="code-label" hidden>کد پایگاه<input id="base-code" inputmode="numeric" maxlength="6" placeholder="کد ۶ رقمی فرمانده" dir="ltr"></label><p class="privacy">نام واقعی، نشانی خانه یا شماره تماس وارد نکن. فقط با اعضای مورد اعتماد بازی کن. این یک بازی است، نه ابزار درخواست امداد واقعی.</p><p id="entry-error" role="alert"></p><button class="primary full" id="entry-submit">شروع عملیات ${I("arrow-left")}</button></form></dialog>`;
  $("#rail").innerHTML =
    `<a class="brand" href="#" aria-label="خانه پایگاه"><span class="brand-icon">${I("shield")}</span><strong>پنجه‌ها<span>پایگاه امداد و نجات</span></strong></a><span class="nav-label">مرکز عملیات</span><button data-page="home" class="nav-item ${page === "home" ? "active" : ""}">${I("home")} نمای پایگاه <span>۰۱</span></button><button data-page="team" class="nav-item ${page === "team" ? "active" : ""}">${I("users")} گروه امداد <span>۰۲</span></button><button data-page="mission" class="nav-item ${page === "mission" ? "active" : ""}">${I("target")} مأموریت‌ها <span>۰۳</span></button><button data-page="field" class="nav-item ${page === "field" ? "active" : ""}">${I("camera")} میدان نجات <span>۰۴</span></button><div class="rail-bottom"><div class="beacon"></div><strong>همه برای نجات،<br>نجات برای همه.</strong><p>هر نقش مهم است.<br>هیچ امدادگری تنها نیست.</p><div class="badge">${I("shield")} ایمن بازی کنیم</div></div>`;
  $("#topbar").innerHTML =
    `<div class="breadcrumb">مرکز فرماندهی <span>/</span> <b>${{ home: "نمای پایگاه", team: "گروه امداد", mission: "مأموریت‌ها", field: "میدان نجات" }[page]}</b></div><div class="top-actions"><span id="connection" class="connection ${connected ? "online" : ""}">${I(connected ? "wifi" : "wifi-off")}${practice ? "تمرین تک‌نفره" : connected ? "متصل به پایگاه" : state ? "ارتباط قطع است" : "هنوز به گروه وصل نیستی"}</span><button id="sound-toggle" class="icon-btn" aria-label="${soundEnabled ? "خاموش کردن صدا" : "فعال کردن صدا"}">${I(soundEnabled ? "volume-2" : "headphones")}</button>${state ? `<button id="leave" class="icon-btn" aria-label="خروج از پایگاه">${I("log-out")}</button>` : '<span class="avatar">پ</span>'}</div>`;
  stopCamera();
  disposeScene();
  if (page === "home") renderHome();
  if (page === "team") renderTeam();
  if (page === "mission") renderMission();
  if (page === "field") renderField();
  document
    .querySelectorAll("[data-page]")
    .forEach((b) => (b.onclick = () => navigate(b.dataset.page)));
  $(".brand").onclick = (e) => {
    e.preventDefault();
    navigate("home");
  };
  $("#sound-toggle").onclick = () => {
    soundEnabled = !soundEnabled;
    sound();
    toast(soundEnabled ? "صدای بازی فعال شد." : "صدای بازی خاموش شد.");
    updateTop();
  };
  $("#leave")?.addEventListener("click", () => {
    if (confirm("از پایگاه خارج می‌شوی؟")) {
      stopVoice();
      socket?.disconnect();
      socket = null;
      state = null;
      session = null;
      practice = false;
      connected = false;
      sessionStorage.removeItem("paw_session");
      navigate("home");
    }
  });
  $("#alarm-close").onclick = () => ($("#alarm-layer").hidden = true);
  $("#close-entry").onclick = () => $("#entry").close();
  createIcons({ icons });
}
function updateTop() {
  const c = $("#connection");
  if (c) {
    c.classList.toggle("online", connected);
    c.innerHTML = `${I(connected ? "wifi" : "wifi-off")}${practice ? "تمرین تک‌نفره" : connected ? "متصل به پایگاه" : state ? "ارتباط قطع است" : "هنوز به گروه وصل نیستی"}`;
    createIcons({ icons });
  }
}
function navigate(next) {
  if (voiceSpeaking) stopVoice();
  page = next;
  render();
  window.scrollTo({ top: 0, behavior: "smooth" });
}
function disposeScene() {
  if (scene) {
    scene.resize.disconnect();
    scene.renderer.setAnimationLoop(null);
    scene.canvas.removeEventListener("pointerdown", scene.pointer);
    scene.scene.traverse((m) => {
      m.geometry?.dispose();
      m.material?.dispose?.();
    });
    scene.renderer.dispose();
    scene = null;
  }
}
function sceneInto(id, edit = false) {
  disposeScene();
  try {
    scene = new RescueScene(
      $(id),
      (position) => {
        if (edit) addObject(position);
      },
      (id) => {
        if (edit) {
          selectedObject = id;
          updateEditor();
        }
      },
    );
  } catch (e) {
    $(id).replaceWith(
      Object.assign(document.createElement("p"), {
        textContent:
          "نمای سه‌بعدی در دسترس نیست؛ WebGL یا شتاب‌دهی گرافیکی دستگاه را بررسی کن.",
      }),
    );
    toast("گرافیک سه‌بعدی روی این دستگاه آماده نیست.", true);
  }
  return scene;
}
function renderHome() {
  $("#body").innerHTML =
    `${!backend ? '<section class="panel" role="note"><strong>نسخهٔ تمرینی وب</strong><p>این سایت روی GitHub Pages میزبانی می‌شود. تمرین سه‌بعدی و طراحی مأموریت تک‌نفره فعال است؛ بازی گروهی تا اتصال سرور جداگانه فعال نیست.</p></section>' : ""}<section class="welcome"><div><div class="eyebrow"><span class="green-dot"></span> به مرکز فرماندهی خوش آمدی</div><h1>قهرمانِ مأموریت بعدی<br><em>تو هستی.</em></h1><p>تیمت را جمع کن، تجهیزات را آماده کن و<br class="desktop"> با هم، یک داستان نجات تازه بسازید.</p><div class="hero-buttons"><button class="primary" id="create-base">${I("plus")} ساخت پایگاه جدید</button><button class="secondary" id="join-base">${I("radio")} ورود با کد</button></div><div class="hero-note">${I("shield")} بدون تبلیغ • بدون نام واقعی • با همراهی یک بزرگ‌تر</div></div><div class="hero-scene"><div class="scene-top"><span><span class="green-dot"></span> شبیه‌ساز پایگاه</span><b>BASE / ۰۱</b></div><canvas id="hero-canvas" aria-label="ماکت سه‌بعدی مرکز امداد و خودروی نجات"></canvas><div class="orbit-ring"></div><div class="scene-bottom"><span>${I("map-pin")} منطقهٔ تمرینی جنگل سبز</span><span>۳D LIVE</span></div><div class="floating-tag">${I("radio")} آماده برای ماجراجویی</div></div></section><section class="overview"><div class="section-heading"><div><span class="eyebrow">گام بعدی تو</span><h2>یک تیم کوچک، کارهای بزرگ</h2></div><span class="muted">از اینجا شروع کن ${I("arrow-left")}</span></div><div class="action-grid"><button class="action-card" id="start-team"><div class="number">۰۱</div><span class="tile-icon blue">${I("users")}</span><h3>تیمت را بساز</h3><p>یک کد مشترک، چند امدادگر<br>و یک پایگاه برای همه.</p><span class="card-link">ساخت یا پیوستن ${I("arrow-left")}</span></button><button class="action-card" id="start-mission"><div class="number">۰۲</div><span class="tile-icon orange">${I("target")}</span><h3>مأموریت طراحی کن</h3><p>صحنه را با مدل‌های سه‌بعدی بساز<br>و آژیر آماده‌باش را به صدا درآور.</p><span class="card-link">میز فرماندهی ${I("arrow-left")}</span></button><button class="action-card" id="practice"><div class="number">۰۳</div><span class="tile-icon mint">${I("camera")}</span><h3>اول یک تمرین؟</h3><p>بدون سرور، ابزارها را کشف کن.<br>این حالت فقط تک‌نفره است.</p><span class="card-link">شروع تمرین تک‌نفره ${I("arrow-left")}</span></button></div></section><section class="roles-preview"><div><span class="eyebrow">هیچ نقشی کوچک نیست</span><h2>جای تو در تیم کجاست؟</h2></div><div class="role-strip">${Object.entries(
      roles,
    )
      .map(
        ([id, r]) =>
          `<button data-role-preview="${id}" style="--role:${r.color}"><span>${I(r.icon)}</span><b>${r.name}</b></button>`,
      )
      .join(
        "",
      )}</div></section><div class="safety-strip">${I("alert-triangle")} این یک بازیِ تخیلی است. از آتش، آب عمیق، خیابان و ارتفاع واقعی فاصله بگیر. هنگام دوربین‌گرفتن، به اطرافت توجه کن.</div>`;
  sceneInto("#hero-canvas");
  $("#create-base").onclick = () => openEntry(true);
  $("#join-base").onclick = () => openEntry(false);
  $("#start-team").onclick = () => (state ? navigate("team") : openEntry(true));
  $("#start-mission").onclick = () =>
    state ? navigate("mission") : startPractice("mission");
  $("#practice").onclick = () =>
    state ? navigate("field") : startPractice("team");
  document.querySelectorAll("[data-role-preview]").forEach(
    (b) =>
      (b.onclick = () => {
        selectedRole = b.dataset.rolePreview;
        state ? navigate("team") : startPractice("team");
      }),
  );
}
function startPractice(next) {
  practice = true;
  connected = false;
  session = { id: "local", code: "تمرین" };
  state = {
    code: "تمرین",
    name: "پایگاه تمرینی من",
    commanderId: "local",
    members: [
      {
        id: "local",
        name: "امدادگر من",
        role: selectedRole,
        online: true,
        arrived: false,
      },
    ],
    mission: null,
    status: "waiting",
  };
  toast("تمرین تک‌نفره شروع شد؛ گوشی دیگری به این حالت وصل نمی‌شود.");
  navigate(next);
}
function noBase() {
  if (state) return false;
  $("#body").innerHTML =
    `<div class="empty"><span class="tile-icon mint">${I("radio")}</span><h1>اول به پایگاه بپیوند</h1><p>برای گروهی بازی کردن، فرمانده یک پایگاه می‌سازد.<br>اگر سرور نداری، تمرین تک‌نفره را امتحان کن.</p><button class="primary" id="open-create">ساخت پایگاه</button><button class="secondary" id="open-join">ورود با کد</button><button class="text-btn" id="open-practice">تمرین تک‌نفره</button></div>`;
  $("#open-create").onclick = () => openEntry(true);
  $("#open-join").onclick = () => openEntry(false);
  $("#open-practice").onclick = () => startPractice(page);
  return true;
}
function renderTeam() {
  disposeScene();
  if (noBase()) return;
  $("#body").innerHTML =
    `<div class="section-heading"><div><span class="eyebrow">${practice ? "تمرین تک‌نفره؛ بدون ارتباط گروهی" : "پایگاه مشترک"}</span><h1>${escape(state.name)}</h1><p class="muted">نقش خودت را انتخاب کن؛ هر نقش ابزار متفاوتی دارد.</p></div><div class="code-card"><small>${practice ? "این کد قابل اشتراک نیست" : "کد ورود دوستان"}</small><b dir="ltr">${escape(state.code)}</b><button class="text-btn" id="copy-code">${practice ? "فقط روی همین دستگاه" : "کپی کد پایگاه"}</button></div></div><div class="team-layout"><section><h2 class="small-heading">لباس امدادگری خودت را انتخاب کن</h2><div class="role-grid">${Object.entries(
      roles,
    )
      .map(
        ([id, r]) =>
          `<button class="role-card ${self()?.role === id ? "selected" : ""}" data-role="${id}" style="--role:${r.color}"><span class="role-symbol">${I(r.icon)}</span><span class="role-animal">${r.animal}</span><h3>${r.name}</h3><p>${r.description}</p><span class="role-status">${self()?.role === id ? `${I("check")} نقش تو` : "انتخاب نقش"}</span></button>`,
      )
      .join(
        "",
      )}</div></section><aside class="panel"><div class="section-heading"><h2>اعضای پایگاه</h2><span class="count">${fa(state.members.length)} / ۸</span></div><div id="members-list">${membersHTML()}</div><p class="privacy">کد را فقط به دوستان مورد اعتماد بده. نقش‌ها می‌توانند تکراری باشند تا همه بتوانند بازی کنند.</p><button id="team-next" class="primary full">${isCommander() ? "طراحی مأموریت" : "رفتن به میدان"} ${I("arrow-left")}</button></aside></div>`;
  document.querySelectorAll("[data-role]").forEach(
    (b) =>
      (b.onclick = async () => {
        await action("role", { role: b.dataset.role });
        renderTeam();
        createIcons({ icons });
      }),
  );
  $("#copy-code").onclick = () => {
    if (!practice)
      navigator.clipboard
        ?.writeText(state.code)
        .then(() => toast("کد کپی شد."))
        .catch(() => toast("کد را از روی صفحه یادداشت کن."));
  };
  $("#team-next").onclick = () => navigate(isCommander() ? "mission" : "field");
}
function membersHTML() {
  return state.members
    .map(
      (m) =>
        `<div class="member"><span class="member-avatar" style="--role:${roles[m.role].color}">${I(roles[m.role].icon)}</span><div><b>${escape(m.name)} ${m.id === session.id ? "(تو)" : ""}</b><small>${m.id === state.commanderId ? "فرمانده • " : ""}${m.arrived ? "به مأموریت رسید" : roles[m.role].name}</small></div><span class="${m.online ? "green-dot" : "offline-dot"}" title="${m.online ? "متصل" : "قطع ارتباط"}"></span></div>`,
    )
    .join("");
}
function renderMission() {
  if (noBase()) return;
  if (!isCommander()) {
    disposeScene();
    $("#body").innerHTML =
      `<section class="empty"><span class="tile-icon orange">${I("target")}</span><h1>${escape(state.mission?.title || "منتظر فرمانده باش")}</h1><p>${escape(state.mission?.description || "فرمانده به‌زودی مأموریت را طراحی می‌کند.")}</p><button id="go-field" class="primary">رفتن به میدان ${I("arrow-left")}</button></section>`;
    $("#go-field").onclick = () => navigate("field");
    return;
  }
  draft = state.mission ? structuredClone(state.mission) : draft;
  $("#body").innerHTML =
    `<div class="section-heading"><div><span class="eyebrow">میز فرماندهی • ${practice ? "تمرین تک‌نفره" : "همگام با پایگاه"}</span><h1>داستان نجات را بساز</h1><p class="muted">یک وسیله انتخاب کن و روی زمینِ صحنه بزن.</p></div><button class="secondary" id="editor-camera">${I("camera")} دوربین صحنه</button></div><div class="editor-layout"><section class="editor-view"><canvas id="editor-canvas" aria-label="ویرایشگر سه‌بعدی مأموریت"></canvas><video id="camera-feed" autoplay playsinline muted hidden></video><span class="canvas-label" id="camera-label">نمای سه‌بعدی • برای افزودن روی زمین بزن</span><div class="palette">${Object.entries(
      kinds,
    )
      .map(
        ([id, [name, icon]]) =>
          `<button data-kind="${id}" class="${placement === id ? "selected" : ""}">${I(icon)}<span>${name}</span></button>`,
      )
      .join(
        "",
      )}</div></section><aside class="panel"><h2>اطلاعات مأموریت</h2><label>نام مأموریت<input id="mission-title" maxlength="80" value="${escape(draft.title)}" placeholder="مثلاً نجات گربه در جنگل"></label><label>پیام فرمانده<textarea id="mission-desc" maxlength="600" rows="3" placeholder="تیم باید چه کاری انجام دهد؟">${escape(draft.description)}</textarea></label><div id="object-editor"></div><button id="save-mission" class="secondary full">${I("save")} ذخیرهٔ مأموریت</button><button id="alarm" class="primary full orange-btn">${I("radio")} اعلام مأموریت و آژیر</button><p class="privacy">عکس یا فیلم دوربین آپلود نمی‌شود؛ فقط نوع و موقعیت نسبی مدل‌ها برای اعضا ارسال می‌شود. این صحنه، نقشهٔ واقعی محیط نیست.</p></aside></div><div class="panel commands"><h2>فرمان سریع</h2>${Object.entries(
      commands,
    )
      .map(
        ([id, title]) =>
          `<button class="secondary" data-command="${id}">${I(id === "done" ? "check-check" : "send")}${title}</button>`,
      )
      .join(
        "",
      )}<button id="voice-toggle" class="secondary">${I("mic")} صحبت فرمانده</button><span id="voice-state" class="muted">میکروفن خاموش</span></div><div class="panel"><h2>وضعیت تیم</h2><div id="members-list" class="members-row">${membersHTML()}</div></div>`;
  sceneInto("#editor-canvas", true)?.setObjects(draft.objects);
  $("#mission-title").oninput = (e) => (draft.title = e.target.value);
  $("#mission-desc").oninput = (e) => (draft.description = e.target.value);
  document.querySelectorAll("[data-kind]").forEach(
    (b) =>
      (b.onclick = () => {
        placement = b.dataset.kind;
        selectedObject = null;
        document
          .querySelectorAll("[data-kind]")
          .forEach((p) => p.classList.toggle("selected", p === b));
        updateEditor();
      }),
  );
  $("#editor-camera").onclick = () => enableCamera();
  $("#save-mission").onclick = async () => {
    if (await action("mission", draft))
      toast("مأموریت ذخیره شد؛ هنوز آژیر فعال نیست.");
  };
  $("#alarm").onclick = async () => {
    soundEnabled = true;
    if (await action("mission", draft)) await action("alarm");
  };
  document
    .querySelectorAll("[data-command]")
    .forEach(
      (b) =>
        (b.onclick = () => action("command", { command: b.dataset.command })),
    );
  $("#voice-toggle").onclick = toggleVoice;
  updateEditor();
}
function addObject(p) {
  if (draft.objects.length >= 40) {
    toast("حداکثر ۴۰ شیء در هر مأموریت.", true);
    return;
  }
  const o = {
    id: crypto.randomUUID(),
    kind: placement,
    x: p.x,
    z: p.z,
    scale: 1,
    rotation: 0,
  };
  draft.objects.push(o);
  selectedObject = o.id;
  scene.setObjects(draft.objects);
  updateEditor();
}
function updateEditor() {
  const el = $("#object-editor");
  if (!el) return;
  scene?.select(selectedObject);
  const o = draft.objects.find((o) => o.id === selectedObject);
  el.innerHTML = `<h3>چیدمان صحنه <span class="count">${fa(draft.objects.length)} / ۴۰</span></h3><div class="object-list">${draft.objects.map((a, i) => `<button class="object-row ${a.id === selectedObject ? "selected" : ""}" data-object="${escape(a.id)}">${I(kinds[a.kind][1])}${kinds[a.kind][0]} ${fa(i + 1)}</button>`).join("") || '<p class="muted">هنوز شیئی نچیده‌ای. از نوار صحنه انتخاب کن و روی زمین بزن.</p>'}</div>${o ? `<label>اندازه<input id="object-scale" type="range" min="0.3" max="3" step="0.1" value="${o.scale}"></label><label>چرخش<input id="object-rotation" type="range" min="-3.14" max="3.14" step="0.1" value="${o.rotation}"></label><div class="move-controls"><button data-move="0,-0.3" aria-label="جابه‌جایی به عقب">↑</button><button data-move="0,0.3" aria-label="جابه‌جایی به جلو">↓</button><button data-move="0.3,0" aria-label="جابه‌جایی به راست">→</button><button data-move="-0.3,0" aria-label="جابه‌جایی به چپ">←</button><button id="delete-object" aria-label="حذف شیء">${I("trash-2")}</button></div>` : ""}`;
  el.querySelectorAll("[data-object]").forEach(
    (b) =>
      (b.onclick = () => {
        selectedObject = b.dataset.object;
        updateEditor();
      }),
  );
  const refresh = () => {
    scene.setObjects(draft.objects);
    scene.select(selectedObject);
  };
  $("#object-scale")?.addEventListener("input", (e) => {
    o.scale = Number(e.target.value);
    refresh();
  });
  $("#object-rotation")?.addEventListener("input", (e) => {
    o.rotation = Number(e.target.value);
    refresh();
  });
  el.querySelectorAll("[data-move]").forEach(
    (b) =>
      (b.onclick = () => {
        const [x, z] = b.dataset.move.split(",").map(Number);
        o.x = Math.max(-3.5, Math.min(3.5, o.x + x));
        o.z = Math.max(-3.5, Math.min(3.5, o.z + z));
        refresh();
      }),
  );
  $("#delete-object")?.addEventListener("click", () => {
    draft.objects = draft.objects.filter((a) => a !== o);
    selectedObject = null;
    refresh();
    updateEditor();
  });
  createIcons({ icons });
}
function renderField() {
  if (noBase()) return;
  const r = roles[self()?.role || selectedRole];
  $("#body").innerHTML =
    `<div class="section-heading"><div><span class="eyebrow">${practice ? "تمرین تک‌نفره" : "مأموریت مشترک • جای‌گذاری مستقل"}</span><h1>${escape(state.mission?.title || "آمادهٔ اولین نجات؟")}</h1><p class="muted" id="field-description">${escape(state.mission?.description || "ابزارها را تمرین کن؛ برای مأموریت گروهی منتظر فرمانده باش.")}</p></div><button id="arrive" class="primary">${I("map-pin")} ${self()?.arrived ? "رسیدنت ثبت شد" : "رسیدم"}</button></div><div class="field-layout"><section class="field-view"><canvas id="field-canvas" aria-label="صحنهٔ مأموریت و ابزار متحرک"></canvas><video id="camera-feed" autoplay playsinline muted hidden></video><div class="field-hud"><span class="badge">${I(r.icon)} ${r.name}</span><span class="badge" id="camera-label">نمای سه‌بعدی تمرینی</span></div><div class="field-overlay"><button class="primary" id="use-tool">${I("play")} استفاده از ابزار</button><p>ابزارها برای بازی‌اند؛ روی محیط واقعی اثری ندارند.</p></div></section><aside class="panel"><h2>تجهیزات ${r.name}</h2><div class="tool-list">${r.tools.map(([id, name], i) => `<button class="tool-button ${i === 0 ? "selected" : ""}" data-tool="${id}"><span>${I(id === "water" ? "waves" : id === "medic" ? "plus" : r.icon)}</span><b>${name}</b>${I("chevron-left")}</button>`).join("")}</div><button id="field-camera" class="secondary full">${I("camera")} روشن‌کردن دوربین</button><button id="field-ar" class="secondary full">${I("box")} AR فضایی (اگر پشتیبانی شود)</button><button id="voice-listen" class="secondary full">${I("headphones")} اجازهٔ شنیدن فرمانده</button><p class="privacy">در حالت دوربین، مدل‌ها روی تصویر قرار می‌گیرند و به محیط قفل نمی‌شوند. در AR، هر بازیکن صحنه را مستقل روی سطح قرار می‌دهد؛ هم‌مکان‌سازی چند گوشی وجود ندارد.</p><p id="voice-state" class="muted"></p></aside></div><div class="panel"><h2>اعضای تیم</h2><div id="members-list" class="members-row">${membersHTML()}</div></div>`;
  sceneInto("#field-canvas")?.setObjects(
    state.mission?.objects || [
      { id: "practice", kind: "animal", x: 0, z: 0, scale: 1.5, rotation: 0 },
    ],
  );
  scene?.setTool(r.tools[0][0]);
  sceneMission = JSON.stringify(state.mission);
  document.querySelectorAll("[data-tool]").forEach(
    (b) =>
      (b.onclick = () => {
        scene?.setTool(b.dataset.tool);
        document
          .querySelectorAll("[data-tool]")
          .forEach((a) => a.classList.toggle("selected", a === b));
        sound();
      }),
  );
  $("#use-tool").onclick = () => {
    soundEnabled = true;
    scene?.useTool();
    sound(false, scene?.activeTool);
  };
  $("#field-camera").onclick = enableCamera;
  $("#field-ar").onclick = async () => {
    try {
      if (!scene) throw Error("نمای سه‌بعدی در دسترس نیست.");
      stopCamera();
      await scene.startAR();
      toast(
        "گوشی را آرام حرکت بده؛ با دیدن حلقه روی سطح، صفحه را لمس کن. هر گوشی مستقل است.",
      );
    } catch (e) {
      toast(e.message, true);
    }
  };
  $("#arrive").onclick = () => action("arrive");
  $("#voice-listen").onclick = () => {
    voiceConsent = true;
    soundEnabled = true;
    for (const a of document.querySelectorAll("audio"))
      a.play().catch(() => {});
    toast("آمادهٔ دریافت صدا؛ فرمانده می‌تواند صحبت را شروع کند.");
  };
}
async function enableCamera() {
  try {
    if (!navigator.mediaDevices?.getUserMedia)
      throw Error("دوربین به HTTPS معتبر و مرورگر پشتیبانی‌شده نیاز دارد.");
    stopCamera();
    cameraStream = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: "environment" } },
      audio: false,
    });
    const video = $("#camera-feed");
    if (!video) {
      stopCamera();
      return;
    }
    video.srcObject = cameraStream;
    video.hidden = false;
    await video.play();
    scene?.cameraView(true);
    $("#camera-label").textContent = "سه‌بعدی روی دوربین • نه AR فضایی";
    toast("دوربین فقط روی گوشی توست؛ تصویر ارسال نمی‌شود.");
  } catch (e) {
    toast(
      e.name === "NotAllowedError"
        ? "اجازهٔ دوربین داده نشد؛ می‌توانی در نمای تمرینی ادامه بدهی."
        : e.message,
      true,
    );
  }
}
function stopCamera() {
  cameraStream?.getTracks().forEach((t) => t.stop());
  cameraStream = null;
  const v = $("#camera-feed");
  if (v) {
    v.srcObject = null;
    v.hidden = true;
  }
  scene?.cameraView(false);
}
function openEntry(create) {
  if (state) {
    navigate("team");
    return;
  }
  const dialog = $("#entry");
  $("#entry-title").textContent = create
    ? "پایگاه جدیدت را بساز"
    : "به تیم نجات بپیوند";
  $("#base-label").hidden = !create;
  $("#code-label").hidden = create;
  $("#base-code").required = !create;
  $("#entry-error").textContent = "";
  dialog.showModal();
  $("#entry-form").onsubmit = async (e) => {
    e.preventDefault();
    const b = $("#entry-submit");
    b.disabled = true;
    $("#entry-error").textContent = "";
    try {
      await connect();
      const data = {
        name: $("#player-name").value,
        base: $("#base-name").value,
        code: $("#base-code").value.replace(/[۰-۹]/g, (d) =>
          "۰۱۲۳۴۵۶۷۸۹".indexOf(d),
        ),
      };
      const result = await emit(create ? "create" : "join", data);
      session = result.session;
      state = result.state;
      practice = false;
      sessionStorage.setItem("paw_session", JSON.stringify(session));
      dialog.close();
      navigate("team");
    } catch (e) {
      $("#entry-error").textContent = e.message;
    } finally {
      b.disabled = false;
    }
  };
}
async function connect() {
  if (!backend)
    throw Error(
      "این نسخه هنوز به سرور بازی متصل نشده است؛ تمرین تک‌نفره در دسترس است.",
    );
  if (socket?.connected) return;
  socket?.disconnect();
  socket = io(backend, {
    autoConnect: false,
    timeout: 7000,
    reconnectionAttempts: 6,
  });
  socket.on("state", (next) => {
    state = next;
    updateLive();
  });
  socket.on("alarm", (m) => {
    sound(true);
    $("#alarm-title").textContent = m.title;
    $("#alarm-layer").hidden = false;
  });
  socket.on("command", (m) => {
    toast(commands[m.command] || "پیام فرمانده");
    sound();
  });
  socket.on("voice", receiveVoice);
  socket.on("disconnect", () => {
    connected = false;
    updateTop();
    stopVoice();
    toast("ارتباط قطع شد؛ تغییرها تا اتصال دوباره ارسال نمی‌شوند.", true);
  });
  socket.on("connect", () => {
    connected = true;
    updateTop();
    if (session && !practice)
      emit("resume", session)
        .then((r) => {
          state = r.state;
          updateLive();
        })
        .catch((e) => {
          toast(e.message, true);
          sessionStorage.removeItem("paw_session");
        });
  });
  await new Promise((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", () =>
      reject(
        Error(
          "به سرور بازی وصل نشدیم؛ اینترنت، HTTPS و تنظیم سرور را بررسی کن.",
        ),
      ),
    );
    socket.connect();
  });
}
function emit(event, data = {}) {
  return new Promise((resolve, reject) => {
    if (!socket?.connected) {
      reject(Error("اتصال پایگاه قطع است."));
      return;
    }
    socket
      .timeout(6000)
      .emit(event, data, (err, result) =>
        err
          ? reject(Error("پاسخ سرور نرسید؛ دوباره تلاش کن."))
          : result?.ok
            ? resolve(result)
            : reject(Error(result?.error || "این کار انجام نشد.")),
      );
  });
}
async function action(event, data = {}) {
  try {
    if (!state) throw Error("اول وارد پایگاه شو.");
    if (practice) {
      if (event === "role") self().role = data.role;
      if (event === "mission") {
        if (!data.title.trim()) throw Error("عنوان مأموریت را بنویس.");
        state.mission = structuredClone(data);
        state.status = "waiting";
        self().arrived = false;
      }
      if (event === "alarm") {
        state.status = "active";
        sound(true);
        $("#alarm-title").textContent = state.mission.title;
        $("#alarm-layer").hidden = false;
      }
      if (event === "command") {
        toast(commands[data.command]);
        sound();
        if (data.command === "done") state.status = "done";
      }
      if (event === "arrive") {
        if (state.status !== "active")
          throw Error("اول از میز فرماندهی مأموریت را اعلام کن.");
        self().arrived = true;
      }
      updateLive();
    } else await emit(event, data);
    return true;
  } catch (e) {
    toast(e.message, true);
    return false;
  }
}
function updateLive() {
  updateTop();
  if (!state) return;
  const list = $("#members-list");
  if (list) {
    list.innerHTML = membersHTML();
    createIcons({ icons });
  }
  if (page === "field") {
    if (sceneMission !== JSON.stringify(state.mission)) {
      sceneMission = JSON.stringify(state.mission);
      scene?.setObjects(state.mission?.objects || []);
      const title = $("#body h1");
      if (title) title.textContent = state.mission?.title || "منتظر مأموریت";
      $("#field-description").textContent = state.mission?.description || "";
    }
    if ($("#arrive"))
      $("#arrive").innerHTML =
        `${I("map-pin")} ${self()?.arrived ? "رسیدنت ثبت شد" : "رسیدم"}`;
  }
  for (const [id] of peers)
    if (!state.members.some((m) => m.id === id && m.online)) {
      peers.get(id).close();
      peers.delete(id);
      document.querySelector(`audio[data-peer="${id}"]`)?.remove();
    }
  if (voiceSpeaking && isCommander())
    for (const m of state.members)
      if (m.online && m.id !== session.id && !peers.has(m.id)) offerVoice(m.id);
  createIcons({ icons });
}
async function peer(id) {
  if (peers.has(id)) return peers.get(id);
  const response = await fetch(`${backend}/api/ice`);
  if (!response.ok) throw Error("تنظیم صوت از سرور نرسید.");
  const config = await response.json();
  const pc = new RTCPeerConnection({ iceServers: config.iceServers || [] });
  peers.set(id, pc);
  pc.onicecandidate = (e) => {
    if (e.candidate)
      emit("voice", {
        to: id,
        type: "candidate",
        payload: e.candidate.toJSON(),
      }).catch(() => {});
  };
  pc.ontrack = (e) => {
    let a = document.querySelector(`audio[data-peer="${id}"]`);
    if (!a) {
      a = document.createElement("audio");
      a.dataset.peer = id;
      document.body.append(a);
    }
    a.srcObject = e.streams[0];
    if (voiceConsent)
      a.play().catch(() => toast("برای شنیدن صدا، دکمهٔ اجازهٔ شنیدن را بزن."));
  };
  pc.onconnectionstatechange = () => {
    if (["failed", "disconnected"].includes(pc.connectionState))
      toast("صدا قطع شد؛ اتصال و تنظیم STUN/TURN را بررسی کن.", true);
  };
  return pc;
}
async function offerVoice(id) {
  try {
    const pc = await peer(id);
    if (pc.getSenders().length) return;
    voiceStream.getTracks().forEach((track) => pc.addTrack(track, voiceStream));
    await pc.setLocalDescription(await pc.createOffer());
    await emit("voice", {
      to: id,
      type: "offer",
      payload: pc.localDescription.toJSON(),
    });
  } catch (e) {
    toast(e.message, true);
  }
}
async function toggleVoice() {
  if (voiceSpeaking) {
    stopVoice();
    toast("میکروفن خاموش شد.");
    return;
  }
  if (practice) {
    toast("پخش صوت گروهی در تمرین تک‌نفره وجود ندارد.", true);
    return;
  }
  try {
    voiceStream = await navigator.mediaDevices.getUserMedia({
      audio: { echoCancellation: true, noiseSuppression: true },
      video: false,
    });
    voiceSpeaking = true;
    for (const m of state.members)
      if (m.online && m.id !== session.id) await offerVoice(m.id);
    $("#voice-state").textContent = "میکروفن روشن • دوباره بزن تا خاموش شود";
    $("#voice-toggle").textContent = "خاموش‌کردن میکروفن";
  } catch (e) {
    stopVoice();
    toast("میکروفن فعال نشد؛ اجازه و HTTPS را بررسی کن.", true);
  }
}
const candidates = new Map();
async function receiveVoice(msg) {
  try {
    if (msg.type === "stop") {
      peers.get(msg.from)?.close();
      peers.delete(msg.from);
      candidates.delete(msg.from);
      document.querySelector(`audio[data-peer="${msg.from}"]`)?.remove();
      return;
    }
    if (msg.type === "offer" && !voiceConsent) {
      toast(
        "فرمانده صدا را شروع کرد؛ در میدان «اجازهٔ شنیدن» را بزن و بخواه دوباره شروع کند.",
      );
      return;
    }
    if (msg.type === "candidate" && !peers.get(msg.from)?.remoteDescription) {
      const queue = candidates.get(msg.from) || [];
      if (queue.length < 64) queue.push(msg.payload);
      candidates.set(msg.from, queue);
      return;
    }
    const pc = await peer(msg.from);
    if (msg.type === "offer") {
      await pc.setRemoteDescription(msg.payload);
      await pc.setLocalDescription(await pc.createAnswer());
      await emit("voice", {
        to: msg.from,
        type: "answer",
        payload: pc.localDescription.toJSON(),
      });
    }
    if (msg.type === "answer") await pc.setRemoteDescription(msg.payload);
    if (msg.type === "candidate") await pc.addIceCandidate(msg.payload);
    if (pc.remoteDescription && candidates.has(msg.from)) {
      for (const c of candidates.get(msg.from)) await pc.addIceCandidate(c);
      candidates.delete(msg.from);
    }
  } catch {
    toast("ارتباط صوتی کامل نشد؛ شبکه و STUN/TURN نیاز به بررسی دارند.", true);
  }
}
function stopVoice() {
  voiceStream?.getTracks().forEach((t) => t.stop());
  voiceStream = null;
  voiceSpeaking = false;
  for (const [id, pc] of peers) {
    if (socket?.connected)
      emit("voice", { to: id, type: "stop" }).catch(() => {});
    pc.close();
  }
  peers.clear();
  candidates.clear();
  document.querySelectorAll("audio[data-peer]").forEach((a) => a.remove());
  if ($("#voice-state")) $("#voice-state").textContent = "میکروفن خاموش";
  if ($("#voice-toggle")) $("#voice-toggle").textContent = "صحبت فرمانده";
}
window.addEventListener("pagehide", () => {
  stopCamera();
  stopVoice();
});
render();
try {
  const saved = JSON.parse(sessionStorage.getItem("paw_session") || "null");
  if (saved) {
    session = saved;
    connect().catch((e) => toast(e.message, true));
  }
} catch {
  sessionStorage.removeItem("paw_session");
}
