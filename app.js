const APPS_SCRIPT_URL =
  "https://script.google.com/macros/s/AKfycbxWgV__IgjjrtbRQ7F-N3-UzsQWHY94ihQ1VcMFB3qcVAGme8AKWlCVjkIh9RYQSmqR/exec";
const LIFT_SHEETS = ["Squat", "Bench Press", "Deadlift"];
const VIEW_META = {
  search: { eyebrow: "검색 · WEIGHT", title: "중량 검색" },
  weights: { eyebrow: "기록 · BY WEIGHT", title: "중량별" },
  cycle: { eyebrow: "사이클 · TM", title: "중량표" },
  input: { eyebrow: "새 기록 · NEW ENTRY", title: "기록 추가" },
  convert: { eyebrow: "환산 · KG ↔ LB", title: "단위 환산" },
};
const CONVERT_KG_PRESETS = [20, 40, 60, 80, 100, 120, 140, 160];
const CONVERT_LB_PRESETS = [45, 95, 135, 185, 225, 315, 405, 495];
const TOP_SET_PERCENTAGES = [85, 90, 95];
const FSL_RULES = {
  85: "70% x 5x10",
  90: "65-70% x 5x10",
  95: "60-65% x 5x8-10",
};
const LB_IN_KG = 0.45359237;
const TM_STORAGE_KEY = "strength-log-tm-overrides";
const PLATE_STORAGE_KEY = "strength-log-plate-calc";
const PLATE_BARS = [
  { id: "20kg", label: "20kg", value: 20, unit: "kg" },
  { id: "15kg", label: "15kg", value: 15, unit: "kg" },
  { id: "45lb", label: "45lb", value: 45, unit: "lb" },
  { id: "35lb", label: "35lb", value: 35, unit: "lb" },
  { id: "none", label: "없음", value: 0, unit: "kg" },
];
const KG_PLATES = [25, 20, 15, 10, 5, 2.5, 1.25];
const LB_PLATES = [45, 35, 25, 10, 5, 2.5];
const KEY_STORAGE_KEY = "strength-log-sheet-key";
const RECORDS_STORAGE_KEY = "strength-log-saved-records";
const INSTALL_DISMISSED_KEY = "strength-log-install-dismissed";
const RESUME_REFRESH_MS = 5 * 60 * 1000;
const UPDATE_CHECK_MS = 60 * 60 * 1000;
const UNDATED_SORT_KEY = "9999-12-31";
const WAVE_PLAN = {
  1: { early: 85, late: 90 },
  2: { early: 95, late: 85 },
  3: { early: 90, late: 95 },
  4: { early: null, late: null },
};

const state = {
  selectedLift: "Squat",
  activeView: "search",
  sheetRecords: [],
  lastSync: null,
  // "none": 아직 없음, "saved": 휴대폰에 저장해 둔 기록, "sheet": 방금 시트에서 불러온 기록
  recordsFrom: "none",
  syncFailed: false,
  sheetKey: "",
  keyRejected: false,
  autoDate: "",
  tmOverrides: loadTmOverrides(),
  plateCalc: loadPlateCalc(),
  tmDrafts: {},
  refreshSeq: 0,
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));
const setText = (selector, value) => {
  const element = $(selector);
  if (element) {
    element.textContent = value;
  }
};

document.addEventListener("DOMContentLoaded", () => {
  state.sheetKey = parseKey(readStorage(KEY_STORAGE_KEY));
  takeKeyFromAddress();
  setDefaultDates();
  bindEvents();
  applyInitialFilters();
  updateSearchStep();
  renderConvertPresets();
  renderPlateCalc();
  loadSavedRecords();
  refreshSheetData();
  render();
  bindAppLifecycle();
  setupInstallNotice();
  setupServiceWorker();
});

function bindEvents() {
  $("#refreshButton").addEventListener("click", refreshSheetData);
  $("#clearSearchButton").addEventListener("click", () => {
    $("#weightSearch").value = "";
    render();
  });
  $("#weightSearch").addEventListener("input", render);
  $("#weightUnit").addEventListener("change", () => {
    updateSearchStep();
    render();
  });
  $("#strengthWeight").addEventListener("input", renderE1rmPreview);
  $("#strengthReps").addEventListener("input", renderE1rmPreview);
  $("#strengthForm").addEventListener("submit", addStrengthRecord);
  $("#connectForm").addEventListener("submit", connectFromInput);
  window.addEventListener("hashchange", () => {
    if (takeKeyFromAddress()) {
      refreshSheetData();
    }
  });

  $("#convertKg").addEventListener("input", () => syncConvert("kg"));
  $("#convertLb").addEventListener("input", () => syncConvert("lb"));
  bindPlateCalcEvents();

  $$("[data-view-tab]").forEach((button) => {
    button.addEventListener("click", () => {
      setActiveView(button.dataset.viewTab);
    });
  });

  $$(".segmented button").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedLift = button.dataset.lift;
      updateLiftButtons();
      $("#strengthMovement").value = state.selectedLift;
      updateSearchStep();
      render();
    });
  });
}

function setActiveView(view) {
  if (view === "e1rm") {
    view = "cycle";
  }

  state.activeView = view;

  $$("[data-view-tab]").forEach((button) => {
    button.classList.toggle("active", button.dataset.viewTab === view);
  });
  $$("[data-view]").forEach((section) => {
    section.classList.toggle("active", section.dataset.view === view);
  });
}

function applyInitialFilters() {
  const params = new URLSearchParams(window.location.search);
  const lift = params.get("lift");
  const weight = params.get("weight");
  const viewParam = params.get("view");
  const view = viewParam === "progress" || viewParam === "e1rm" ? "cycle" : viewParam;
  const unit = params.get("unit");

  if (LIFT_SHEETS.includes(lift)) {
    state.selectedLift = lift;
    $("#strengthMovement").value = lift;
    updateLiftButtons();
  }

  if (weight) {
    $("#weightSearch").value = weight;
  }

  if (unit === "kg" || unit === "lb") {
    $("#weightUnit").value = unit;
  }

  if (view === "crossfit") {
    setActiveView("search");
  } else if (["search", "weights", "cycle", "input", "convert"].includes(view)) {
    setActiveView(view);
  }
}

function updateLiftButtons() {
  $$("[data-lift]").forEach((button) => {
    button.classList.toggle("active", button.dataset.lift === state.selectedLift);
  });
}

function updateSearchStep() {
  const input = $("#weightSearch");
  if (!input) {
    return;
  }

  const unit = getSearchUnit();
  const kgStep = state.selectedLift === "Bench Press" ? 2.5 : 5;

  input.step = unit === "lb" ? "5" : String(kgStep);
  input.placeholder = unit === "lb" ? "295" : kgStep === 2.5 ? "97.5" : "130";
  setText("#searchUnitLabel", unit);
  setText("#searchRangeHint", `같은 중량 우선 · ${formatKg(getAutoTolerance())} 주변 기록 포함`);
  renderConversionHint();
}

function setDefaultDates() {
  state.autoDate = getLocalDateValue();
  $("#strengthDate").value = state.autoDate;
}

function getLocalDateValue() {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

async function refreshSheetData() {
  const seq = ++state.refreshSeq;
  if (!state.sheetKey) {
    $("#syncStatus").textContent = "아직 연결되지 않았어요.";
    renderConnection();
    return false;
  }
  $("#syncStatus").textContent = "시트 데이터를 불러오는 중입니다.";
  $("#syncStatus").classList.remove("error-text");

  try {
    const { sheets } = await callSheetScript({ action: "read" });
    const results = LIFT_SHEETS.map((sheetName) =>
      (sheets?.[sheetName] || []).map((row, index) => normalizeSheetRow(row, sheetName, index)).filter(Boolean),
    );

    if (seq !== state.refreshSeq) {
      return false;
    }
    state.sheetRecords = results.flat();
    state.lastSync = new Date();
    state.recordsFrom = "sheet";
    state.syncFailed = false;
    saveRecords();
    render();
    return true;
  } catch (error) {
    if (seq !== state.refreshSeq) {
      return false;
    }
    state.syncFailed = true;
    $("#syncStatus").textContent = isOffline()
      ? "인터넷에 연결돼 있지 않아요."
      : `시트 동기화 실패: ${error.message}`;
    $("#syncStatus").classList.add("error-text");
    renderConnection();
    renderStaleNotice();
    return false;
  }
}

function isOffline() {
  return navigator.onLine === false;
}

// 마지막으로 불러온 기록을 휴대폰에 남겨, 인터넷이 끊겨도 볼 수 있게 함
function saveRecords() {
  try {
    localStorage.setItem(
      RECORDS_STORAGE_KEY,
      JSON.stringify({ savedAt: state.lastSync.toISOString(), records: state.sheetRecords }),
    );
  } catch (error) {
    // 저장 공간이 없으면 남기지 않고 그대로 씀
  }
}

function loadSavedRecords() {
  if (!state.sheetKey) {
    return;
  }

  try {
    const saved = JSON.parse(localStorage.getItem(RECORDS_STORAGE_KEY) || "null");
    const savedAt = new Date(saved?.savedAt);
    if (!Array.isArray(saved?.records) || !saved.records.length || Number.isNaN(savedAt.getTime())) {
      return;
    }
    // 저장된 값이 깨져 있어도 화면이 멈추지 않게 쓸 수 있는 줄만 고름
    state.sheetRecords = saved.records.filter(
      (record) =>
        record &&
        LIFT_SHEETS.includes(record.movement) &&
        typeof record.date === "string" &&
        typeof record.sortDate === "string" &&
        Number.isFinite(record.weight) &&
        Number.isFinite(record.reps),
    );
    state.lastSync = savedAt;
    state.recordsFrom = "saved";
  } catch (error) {
    // 읽을 수 없으면 저장된 기록이 없는 것으로 봄
  }
}

function renderStaleNotice() {
  const show = state.syncFailed && !state.keyRejected;
  $("#staleNotice").hidden = !show;
  if (!show) {
    return;
  }

  const reason = isOffline() ? "인터넷이 끊겨 있어요." : "시트를 불러오지 못했어요.";
  $("#staleNoticeText").textContent = state.lastSync
    ? `${reason} ${formatSyncTime(state.lastSync)}에 불러온 기록이라 최근 기록이 빠져 있을 수 있어요.`
    : `${reason} 원판 계산기와 환산은 지금도 쓸 수 있고, 기록은 연결되면 보여요.`;
}

function formatSyncTime(date) {
  return date.toLocaleString("ko-KR", {
    month: "long",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

// 홈 화면 앱은 며칠씩 켜져 있을 수 있어, 다시 열 때 날짜와 기록을 새로 맞춤
function bindAppLifecycle() {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState !== "visible") {
      return;
    }
    refreshDefaultDate();
    const isOld = !state.lastSync || Date.now() - state.lastSync.getTime() > RESUME_REFRESH_MS;
    if (!isSubmitting() && (state.syncFailed || isOld)) {
      refreshSheetData();
    }
  });
  window.addEventListener("online", () => {
    if (!isSubmitting()) {
      refreshSheetData();
    }
  });
  window.addEventListener("offline", () => {
    if (state.syncFailed) {
      renderStaleNotice();
    }
  });
}

function refreshDefaultDate() {
  const today = getLocalDateValue();
  if (today === state.autoDate) {
    return;
  }
  // 직접 고른 날짜는 그대로 두고, 자동으로 채운 어제 날짜만 오늘로 바꿈
  if ($("#strengthDate").value === state.autoDate) {
    $("#strengthDate").value = today;
  }
  state.autoDate = today;
  render();
}

function isSubmitting() {
  return $("#strengthForm button[type='submit']").disabled;
}

function hasUnsavedEntry() {
  return ["#strengthWeight", "#strengthReps", "#strengthTm", "#strengthNote"].some(
    (selector) => $(selector).value.trim() !== "",
  );
}

function isInstalledApp() {
  return window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
}

function setupInstallNotice() {
  const notice = $("#installNotice");
  const button = $("#installButton");
  let installPrompt = null;

  // 이미 앱으로 열었거나, 안내를 닫았거나, 컴퓨터에서 열면 보이지 않음
  const isTouch = window.matchMedia?.("(pointer: coarse)").matches;
  if (!isTouch || isInstalledApp() || readStorage(INSTALL_DISMISSED_KEY)) {
    return;
  }

  const isIos =
    /iPhone|iPad|iPod/.test(navigator.userAgent) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  if (isIos) {
    $("#installNoticeText").textContent = "공유 버튼을 누르고 '홈 화면에 추가'를 고르면 앱처럼 열려요.";
    notice.hidden = false;
  }

  window.addEventListener("beforeinstallprompt", (event) => {
    event.preventDefault();
    installPrompt = event;
    $("#installNoticeText").textContent = "홈 화면에 넣으면 앱처럼 바로 열려요.";
    button.hidden = false;
    notice.hidden = false;
  });
  button.addEventListener("click", async () => {
    if (!installPrompt) {
      return;
    }
    const prompt = installPrompt;
    installPrompt = null;
    notice.hidden = true;
    await prompt.prompt();
  });
  window.addEventListener("appinstalled", () => {
    notice.hidden = true;
  });
  $("#installCloseButton").addEventListener("click", () => {
    notice.hidden = true;
    writeStorage(INSTALL_DISMISSED_KEY, "1");
  });
}

function readStorage(key) {
  try {
    return localStorage.getItem(key);
  } catch (error) {
    return null;
  }
}

function writeStorage(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch (error) {
    // 저장이 막힌 브라우저에서는 이번에만 적용됨
  }
}

function setupServiceWorker() {
  if (!("serviceWorker" in navigator) || !window.isSecureContext) {
    return;
  }

  let applying = false;
  let lastCheck = Date.now();

  navigator.serviceWorker.addEventListener("controllerchange", () => {
    // 처음 설치될 때는 그대로 두고, 업데이트를 눌렀을 때만 새로 엶
    if (applying) {
      applying = false;
      window.location.reload();
    }
  });

  navigator.serviceWorker
    .register("./sw.js", { updateViaCache: "none" })
    .then((registration) => {
      const apply = () => {
        if (!registration.waiting) {
          return;
        }
        applying = true;
        registration.waiting.postMessage({ type: "skip-waiting" });
      };
      const offer = () => {
        if (!registration.waiting || !navigator.serviceWorker.controller) {
          return;
        }
        $("#updateNotice").hidden = false;
      };

      $("#updateButton").addEventListener("click", () => {
        if (hasUnsavedEntry() && !window.confirm("입력 중인 기록이 지워져요. 지금 업데이트할까요?")) {
          return;
        }
        apply();
      });

      offer();
      registration.addEventListener("updatefound", () => {
        const worker = registration.installing;
        worker?.addEventListener("statechange", () => {
          if (worker.state === "installed") {
            offer();
          }
        });
      });
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState !== "visible" || Date.now() - lastCheck < UPDATE_CHECK_MS) {
          return;
        }
        lastCheck = Date.now();
        registration.update().catch(() => {});
      });
    })
    .catch(() => {
      // 오프라인 준비가 안 돼도 페이지는 그대로 동작함
    });
}

// 연결 키는 주소의 # 뒤에 붙어 오거나 붙여 넣은 값이고, 이 기기에만 저장한다. 공개된 코드에는 키가 없다.
function takeKeyFromAddress() {
  const key = parseKey(window.location.hash);
  if (!key) {
    return false;
  }
  state.sheetKey = key;
  writeStorage(KEY_STORAGE_KEY, key);
  window.history.replaceState(null, "", window.location.pathname + window.location.search);
  return true;
}

function parseKey(value) {
  const text = String(value || "").trim();
  const match = text.match(/[#&]key=([A-Za-z0-9]{31,})/) || text.match(/^([A-Za-z0-9]{31,})$/);
  return match ? match[1] : "";
}

function connectFromInput(event) {
  event.preventDefault();
  const key = parseKey($("#connectInput").value);
  if (!key) {
    $("#connectMessage").textContent = "연결 링크가 아니에요. 링크를 통째로 붙여 넣어 주세요.";
    return;
  }
  state.sheetKey = key;
  writeStorage(KEY_STORAGE_KEY, key);
  $("#connectInput").value = "";
  refreshSheetData();
}

function renderConnection() {
  const connected = Boolean(state.sheetKey) && !state.keyRejected;
  document.body.classList.toggle("not-connected", !connected);
  $("#connectMessage").textContent = state.keyRejected
    ? "연결 링크가 맞지 않아요. 지금 쓰는 링크를 붙여 넣어 주세요."
    : "기록은 연결된 휴대폰에서만 보고 저장할 수 있어요.";
}

async function callSheetScript(params) {
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 25000);

  try {
    const response = await fetch(APPS_SCRIPT_URL, {
      method: "POST",
      body: new URLSearchParams({ ...params, key: state.sheetKey }),
      signal: controller.signal,
    });
    const result = await response.json();
    if (!result.ok) {
      state.keyRejected = result.error === "bad key";
      throw new Error(state.keyRejected ? "연결 링크가 맞지 않아요" : result.error || "알 수 없는 오류");
    }
    state.keyRejected = false;
    return result;
  } catch (error) {
    if (error.name === "AbortError") {
      throw Object.assign(new Error("응답이 늦어요"), { isTimeout: true });
    }
    throw error;
  } finally {
    window.clearTimeout(timeout);
  }
}

function normalizeDateValue(value) {
  const raw = String(value || "").trim();
  if (!raw) {
    return "";
  }

  const match = raw.match(/^(\d{4})\s*[./-]\s*(\d{1,2})\s*[./-]\s*(\d{1,2})/);
  if (!match) {
    // 해석할 수 없는 날짜는 "날짜 없음"으로 취급해 정렬·사이클 계산이 깨지지 않게 함
    return "";
  }

  return `${match[1]}-${String(match[2]).padStart(2, "0")}-${String(match[3]).padStart(2, "0")}`;
}

function normalizeSheetRow(row, sheetName, index) {
  const date = normalizeDateValue(row["날짜"]);
  const movement = row["종목"] || sheetName;
  const weight = toNumber(row["중량(kg)"]);
  const reps = toNumber(row["반복수"]);

  if (!movement || weight <= 0 || reps <= 0) {
    return null;
  }

  return {
    id: `sheet-${sheetName}-${index}`,
    date,
    sortDate: date || UNDATED_SORT_KEY,
    movement,
    weight,
    reps,
    e1rm: toNumber(row["추정1RM(kg)"]) || estimateE1rm(weight, reps),
    tm: toNumber(row["TM(kg)"]),
    note: row["메모"] || "",
    source: "sheet",
  };
}

async function addStrengthRecord(event) {
  event.preventDefault();
  if (!state.sheetKey) {
    return;
  }

  const form = event.currentTarget;
  const submitButton = form.querySelector("button[type='submit']");
  const weight = toNumber($("#strengthWeight").value);
  const reps = toNumber($("#strengthReps").value);
  const record = {
    date: $("#strengthDate").value || getLocalDateValue(),
    movement: $("#strengthMovement").value,
    weight,
    reps,
    e1rm: estimateE1rm(weight, reps),
    tm: $("#strengthTm").value.trim() === "" ? "" : toNumber($("#strengthTm").value),
    note: $("#strengthNote").value.trim(),
    source: "app",
  };

  submitButton.disabled = true;
  submitButton.textContent = "전송 중";
  $("#syncStatus").textContent = "구글 시트에 기록하는 중입니다.";
  $("#syncStatus").classList.remove("error-text");

  const matchesBefore = countMatchingRecords(record);

  try {
    await submitStrengthRecord(record);
    state.selectedLift = record.movement;
    updateLiftButtons();
    $("#weightSearch").value = record.weight;
    $("#weightUnit").value = "kg";
    $("#strengthForm").reset();
    setDefaultDates();
    $("#strengthMovement").value = state.selectedLift;
    updateSearchStep();
    setActiveView("search");
    $("#syncStatus").textContent = "기록했습니다. 시트를 다시 불러오는 중입니다.";
    await wait(1800);
    const refreshed = await refreshSheetData();
    if (!refreshed && state.syncFailed) {
      $("#syncStatus").textContent = "기록은 보냈지만 시트를 다시 불러오지 못했습니다. 잠시 후 새로고침해 확인해 주세요.";
    }
    if (refreshed && countMatchingRecords(record) <= matchesBefore) {
      // 시트에 실제로 들어왔는지 다시 불러와 한 번 더 확인
      $("#syncStatus").textContent = "시트에서 방금 기록을 찾지 못했습니다. 잠시 후 새로고침해 확인해 주세요.";
      $("#syncStatus").classList.add("error-text");
    }
  } catch (error) {
    if (error.isTimeout) {
      // 시트에는 이미 들어갔을 수 있어, 같은 기록을 두 번 넣지 않게 먼저 확인하도록 알림
      $("#syncStatus").textContent = "저장됐는지 확인하지 못했어요. 새로고침해 기록이 있는지 먼저 봐 주세요.";
    } else {
      $("#syncStatus").textContent = isOffline()
        ? "인터넷이 끊겨 저장하지 못했어요. 적은 내용은 그대로 있어요."
        : `시트 기록 실패: ${error.message}`;
    }
    $("#syncStatus").classList.add("error-text");
    renderConnection();
  } finally {
    submitButton.disabled = false;
    submitButton.textContent = "기록 추가";
  }
}

function countMatchingRecords(record) {
  return state.sheetRecords.filter(
    (item) =>
      item.movement === record.movement &&
      Math.abs(item.weight - record.weight) < 0.05 &&
      item.reps === record.reps &&
      item.date === record.date,
  ).length;
}

async function submitStrengthRecord(record) {
  const date = record.date || getLocalDateValue();
  const params = {};
  const payload = {
    ...record,
    date: toSheetDateValue(date),
    날짜: date,
  };

  Object.entries(payload).forEach(([key, value]) => {
    if (value !== undefined && value !== null) {
      params[key] = String(value);
    }
  });

  await callSheetScript(params);
}

function toSheetDateValue(value) {
  const match = String(value || "").match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    return value || getLocalDateValue();
  }

  return `${match[1]}/${match[2]}/${match[3]}`;
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function render() {
  const records = getStrengthRecords();
  const selectedRecords = records.filter((record) => record.movement === state.selectedLift);
  const searchedRecords = getSearchResults(selectedRecords);

  renderSummary(records);
  renderCycleWeights(records);
  renderStatus();
  renderSearchSummary(selectedRecords, searchedRecords);
  renderWeightGroups(selectedRecords);
  renderTable(searchedRecords);
  renderConversionHint();
  renderE1rmPreview();
}

function getStrengthRecords() {
  return [...state.sheetRecords].sort((a, b) => b.sortDate.localeCompare(a.sortDate));
}

function getSearchValue() {
  const value = toNumber($("#weightSearch").value);
  return getSearchUnit() === "lb" ? lbToKg(value) : value;
}

function getRawSearchValue() {
  return toNumber($("#weightSearch").value);
}

function getSearchUnit() {
  return $("#weightUnit")?.value || "kg";
}

function getSearchResults(records) {
  const target = getSearchValue();

  if (!target) {
    return records;
  }

  const tolerance = getAutoTolerance();

  return records
    .filter((record) => record.weight && Math.abs(record.weight - target) <= tolerance)
    .sort((a, b) => {
      const diffA = Math.abs(a.weight - target);
      const diffB = Math.abs(b.weight - target);
      return diffA - diffB || b.sortDate.localeCompare(a.sortDate);
    });
}

function getAutoTolerance() {
  return getPlateStep(state.selectedLift);
}

function renderSummary(records) {
  const bestByLift = Object.fromEntries(LIFT_SHEETS.map((lift) => [lift, getBestRecord(records, lift)]));
  const firstByLift = Object.fromEntries(LIFT_SHEETS.map((lift) => [lift, getFirstRecord(records, lift)]));

  renderBestLift("squat", bestByLift.Squat, firstByLift.Squat);
  renderBestLift("bench", bestByLift["Bench Press"], firstByLift["Bench Press"]);
  renderBestLift("deadlift", bestByLift.Deadlift, firstByLift.Deadlift);
}

function renderBestLift(prefix, record, firstRecord) {
  $(`#${prefix}Best`).textContent = record ? formatKg(record.e1rm) : "-";
  $(`#${prefix}Meta`).textContent = record
    ? `${formatKg(record.weight)} x ${record.reps || "-"} · TM ${record.tm ? formatKg(record.tm) : "-"} · ${formatDotDate(record.date)}`
    : "기록 없음";

  const deltaElement = $(`#${prefix}Delta`);
  if (!deltaElement) {
    return;
  }

  const delta = record && firstRecord ? roundOne(record.e1rm - firstRecord.e1rm) : 0;
  deltaElement.textContent = record && firstRecord ? formatDeltaKg(delta) : "-";
  deltaElement.classList.toggle("negative", delta < 0);
  deltaElement.classList.toggle("flat", Math.abs(delta) < 0.05);
}

function getBestRecord(records, lift) {
  return records
    .filter((record) => record.movement === lift)
    .reduce((best, record) => (!best || (record.e1rm || 0) > (best.e1rm || 0) ? record : best), null);
}

function getFirstRecord(records, lift) {
  return records
    .filter((record) => record.movement === lift && record.e1rm)
    .sort((a, b) => a.sortDate.localeCompare(b.sortDate))[0];
}

function computeCycle(records) {
  const tmRecords = records
    .filter((record) => record.date && record.tm)
    .sort((a, b) => a.date.localeCompare(b.date));

  if (!tmRecords.length) {
    return { cycle: 1, week: 1 };
  }

  const anchorDate = tmRecords[0].date;
  const lastTmByLift = {};
  const boundaryDates = [];

  tmRecords.forEach((record) => {
    const previousTm = lastTmByLift[record.movement];
    if (previousTm && record.tm > previousTm) {
      boundaryDates.push(record.date);
    }
    lastTmByLift[record.movement] = record.tm;
  });

  const uniqueBoundaries = Array.from(new Set(boundaryDates)).sort();
  const cycle = 1 + uniqueBoundaries.length;
  const cycleStart = uniqueBoundaries.at(-1) || anchorDate;
  const days = Math.max(0, Math.floor((parseLocalDate(getLocalDateValue()) - parseLocalDate(cycleStart)) / 86400000));
  const week = Math.min(4, Math.floor(days / 7) + 1);

  return { cycle, week };
}

function renderCycleWeights(records) {
  const { week } = computeCycle(records);
  const percent = getTodayTopSetPercent(week);

  const latestTmByLift = getLatestTmByLift(records);
  $("#cycleWeights").innerHTML = LIFT_SHEETS.map((lift) => {
    const tmRecord = latestTmByLift[lift];
    const overrideTm = state.tmOverrides[lift] || 0;
    const draftTm = state.tmDrafts[lift];
    const tm = overrideTm || tmRecord?.tm || 0;
    const tmSource = overrideTm
      ? "앱에서 수정한 TM"
      : tmRecord
        ? `${tmRecord.date ? escapeHtml(formatDotDate(tmRecord.date)) : "최근"} TM 기준`
        : "TM 기록 없음";
    const percentages = TOP_SET_PERCENTAGES.map((item) => {
      const weight = roundTrainingWeight(tm * (item / 100), lift);
      const isToday = item === percent;
      return `
        <button class="percent-chip ${isToday ? "active" : ""}" type="button" data-cycle-lift="${lift}" data-cycle-weight="${weight}" ${tm ? "" : "disabled"}>
          <span>${item}%</span>
          <strong>${tm ? formatKg(weight) : "-"}</strong>
        </button>
      `;
    }).join("");

    return `
      <article class="cycle-weight-card">
        <div class="cycle-weight-head">
          <div>
            <span>${koreanMovement(lift)}</span>
            <small>${escapeHtml(shortMovement(lift))}</small>
          </div>
          <strong>${tm ? formatKg(tm) : "-"}</strong>
        </div>
        <div class="tm-edit-row">
          <input class="tm-input" type="number" min="0" step="${getPlateStep(lift)}" value="${draftTm ?? (tm || "")}" data-tm-input="${lift}" aria-label="${koreanMovement(lift)} TM" />
          <button class="tm-save-button" type="button" data-tm-save="${lift}">TM 저장</button>
        </div>
        <div class="percent-grid">${percentages}</div>
        <div class="fsl-row">
          <span>FSL</span>
          <strong>${percent ? getFslText(tm, percent, lift) : "디로드 또는 보조운동"}</strong>
        </div>
        <p>${tmSource}</p>
      </article>
    `;
  }).join("");

  $$("[data-tm-save]").forEach((button) => {
    button.addEventListener("click", () => {
      saveTmOverride(button.dataset.tmSave);
    });
  });

  $$("[data-tm-input]").forEach((input) => {
    input.addEventListener("input", () => {
      state.tmDrafts[input.dataset.tmInput] = input.value;
    });
    input.addEventListener("keydown", (event) => {
      if (event.key === "Enter") {
        event.preventDefault();
        saveTmOverride(input.dataset.tmInput);
      }
    });
  });

  $$("[data-cycle-weight]").forEach((button) => {
    button.addEventListener("click", () => {
      state.selectedLift = button.dataset.cycleLift;
      $("#weightSearch").value = button.dataset.cycleWeight;
      $("#weightUnit").value = "kg";
      updateLiftButtons();
      updateSearchStep();
      setActiveView("search");
      render();
    });
  });
}

function saveTmOverride(lift) {
  const input = $(`[data-tm-input="${cssEscape(lift)}"]`);
  const tm = roundTrainingWeight(toNumber(input.value), lift);
  delete state.tmDrafts[lift];

  if (!tm) {
    delete state.tmOverrides[lift];
  } else {
    state.tmOverrides[lift] = tm;
  }

  saveTmOverrides();
  render();
}

function getLatestTmByLift(records) {
  return Object.fromEntries(
    LIFT_SHEETS.map((lift) => [
      lift,
      records
        .filter((record) => record.movement === lift && record.tm)
        .sort((a, b) => b.sortDate.localeCompare(a.sortDate))[0],
    ]),
  );
}

function getTodayTopSetPercent(week) {
  const plan = WAVE_PLAN[week];
  if (!plan) {
    return null;
  }

  const day = new Date().getDay();
  if (day >= 1 && day <= 3) {
    return plan.early;
  }
  if (day >= 4 && day <= 6) {
    return plan.late;
  }
  return plan.early;
}

function getFslText(tm, percent, lift) {
  if (!tm) {
    return "-";
  }

  if (percent === 85) {
    return `${formatKg(roundTrainingWeight(tm * 0.7, lift))} · ${FSL_RULES[percent]}`;
  }
  if (percent === 90) {
    return `${formatKg(roundTrainingWeight(tm * 0.65, lift))}-${formatKg(roundTrainingWeight(tm * 0.7, lift))} · ${FSL_RULES[percent]}`;
  }
  if (percent === 95) {
    return `${formatKg(roundTrainingWeight(tm * 0.6, lift))}-${formatKg(roundTrainingWeight(tm * 0.65, lift))} · ${FSL_RULES[percent]}`;
  }
  return "-";
}

function loadTmOverrides() {
  try {
    return JSON.parse(localStorage.getItem(TM_STORAGE_KEY) || "{}");
  } catch (error) {
    return {};
  }
}

function saveTmOverrides() {
  localStorage.setItem(TM_STORAGE_KEY, JSON.stringify(state.tmOverrides));
}

function renderStatus() {
  renderConnection();
  renderStaleNotice();
  if (!state.lastSync || state.syncFailed) {
    // 불러오지 못했을 때는 실패 안내를 지우지 않음
    return;
  }

  const sheetCount = state.sheetRecords.length;
  if (state.recordsFrom === "saved") {
    $("#syncStatus").textContent = `저장해 둔 기록 ${sheetCount}개 · 새로 불러오는 중`;
    return;
  }
  $("#syncStatus").textContent = `시트 ${sheetCount}개 · ${state.lastSync.toLocaleTimeString(
    "ko-KR",
    { hour: "2-digit", minute: "2-digit" },
  )} 동기화`;
}

function renderSearchSummary(selectedRecords, searchedRecords) {
  const target = getSearchValue();
  const rawTarget = getRawSearchValue();
  const searchUnit = getSearchUnit();
  const records = target ? searchedRecords : selectedRecords;
  const latest = records[0];

  const title = target
    ? `${koreanMovement(state.selectedLift)} ${formatSearchWeight(rawTarget, searchUnit, target)} 검색 결과`
    : `${koreanMovement(state.selectedLift)} 전체 기록`;
  $("#historyTitle").textContent = title;

  const summaryItems = target
    ? [
        {
          label: "최근 수행",
          value: latest ? formatDisplayWeight(latest.weight, searchUnit) : "-",
          detail: latest
            ? `${latest.reps || "-"}회 · ${latest.date || "날짜 없음"} · 검색 ${records.length}개`
            : "기록 없음",
        },
        {
          label: searchUnit === "lb" ? "킬로그램 환산" : "파운드 환산",
          value: formatDisplayWeight(target, searchUnit),
          detail: searchUnit === "lb" ? `${rawTarget}lb 입력` : `${formatKg(target)} 입력`,
        },
      ]
    : [
        {
          label: "전체 기록",
          value: `${records.length}개`,
          detail: state.selectedLift,
        },
        {
          label: "최근 수행",
          value: latest ? formatDisplayWeight(latest.weight, searchUnit) : "-",
          detail: latest ? `${latest.reps || "-"}회 · ${latest.date || "날짜 없음"}` : "기록 없음",
        },
      ];

  $("#searchSummary").innerHTML = summaryItems
    .map(
      (item) => `
        <article class="result-card">
          <span>${escapeHtml(item.label)}</span>
          <strong>${escapeHtml(item.value)}</strong>
          <p>${escapeHtml(item.detail)}</p>
        </article>
      `,
    )
    .join("");
}

function renderWeightGroups(records) {
  const groups = new Map();

  records.forEach((record) => {
    if (!record.weight) {
      return;
    }

    const key = String(record.weight);
    const group = groups.get(key) || {
      weight: record.weight,
      count: 0,
      bestReps: 0,
      bestE1rm: 0,
      latest: "",
    };

    group.count += 1;
    group.bestReps = Math.max(group.bestReps, record.reps || 0);
    group.bestE1rm = Math.max(group.bestE1rm, record.e1rm || 0);
    group.latest = !group.latest || record.date > group.latest ? record.date : group.latest;
    groups.set(key, group);
  });

  const sortedGroups = Array.from(groups.values()).sort((a, b) => b.weight - a.weight);
  $("#weightGroupCount").textContent = `${sortedGroups.length}개`;
  $("#weightGroupsTitle").textContent = `${koreanMovement(state.selectedLift)} 중량별 기록`;
  $("#weightGroups").innerHTML = sortedGroups.length
    ? sortedGroups
        .map(
          (group) => `
          <button class="weight-card" type="button" data-weight="${group.weight}">
            <span>${formatKg(group.weight)}</span>
            <strong>${group.bestReps}회</strong>
            <small>${formatLb(group.weight)} · ${group.count}회 수행 · 최고 ${formatKg(group.bestE1rm)}</small>
          </button>
        `,
        )
        .join("")
    : `<div class="empty-state">중량 기록이 없습니다.</div>`;

  $$(".weight-card").forEach((button) => {
    button.addEventListener("click", () => {
      $("#weightSearch").value = button.dataset.weight;
      $("#weightUnit").value = "kg";
      updateSearchStep();
      setActiveView("search");
      render();
    });
  });
}

function renderTable(records) {
  $("#recordCount").textContent = `${records.length}개`;
  $("#recordsTable").innerHTML = records.length
    ? records
        .map((record) => {
          const target = getSearchValue();
          const isExact = target && Math.abs(record.weight - target) < 0.05;
          return `
            <tr class="${isExact ? "exact-row" : ""}">
              <td><span class="record-date">${escapeHtml(formatShortDate(record.date))}</span></td>
              <td class="record-set">
                <strong>${formatDisplayWeight(record.weight, getSearchUnit())} x ${record.reps || "-"}</strong>
                <span>${escapeHtml(record.note || koreanMovement(record.movement))}</span>
              </td>
              <td><span class="record-e1rm">${formatKg(record.e1rm)}</span></td>
            </tr>
          `;
        })
        .join("")
    : `<tr><td colspan="3">조건에 맞는 기록이 없습니다.</td></tr>`;
}

function renderConversionHint() {
  const conversionHint = $("#conversionHint");
  if (!conversionHint) {
    return;
  }

  const target = getSearchValue();
  const unit = getSearchUnit();
  const hint = target
    ? unit === "lb"
      ? `≈ <span>${formatKg(target)}</span>`
      : `≈ <span>${formatNearestLb(target)}</span>`
    : "≈ -";
  conversionHint.innerHTML = hint;
}

function renderE1rmPreview() {
  const weight = toNumber($("#strengthWeight").value);
  const reps = toNumber($("#strengthReps").value);
  $("#e1rmPreview").textContent = formatKg(estimateE1rm(weight, reps));
}

function syncConvert(source) {
  const kgInput = $("#convertKg");
  const lbInput = $("#convertLb");
  if (!kgInput || !lbInput) {
    return;
  }

  if (source === "lb") {
    const raw = lbInput.value.trim();
    kgInput.value = raw === "" ? "" : String(roundTwo(toNumber(raw) * LB_IN_KG));
  } else {
    const raw = kgInput.value.trim();
    lbInput.value = raw === "" ? "" : String(roundTwo(toNumber(raw) / LB_IN_KG));
  }
}

function renderConvertPresets() {
  const kgWrap = $("#convertKgPresets");
  const lbWrap = $("#convertLbPresets");

  if (kgWrap) {
    kgWrap.innerHTML = CONVERT_KG_PRESETS.map(
      (kg) => `
        <button class="preset-chip" type="button" data-preset-kg="${kg}">
          <strong>${kg}<span>kg</span></strong>
          <em>${roundOne(kg / LB_IN_KG)} lb</em>
        </button>
      `,
    ).join("");
  }

  if (lbWrap) {
    lbWrap.innerHTML = CONVERT_LB_PRESETS.map(
      (lb) => `
        <button class="preset-chip" type="button" data-preset-lb="${lb}">
          <strong>${lb}<span>lb</span></strong>
          <em>${roundOne(lb * LB_IN_KG)} kg</em>
        </button>
      `,
    ).join("");
  }

  $$("[data-preset-kg]").forEach((button) => {
    button.addEventListener("click", () => {
      $("#convertKg").value = button.dataset.presetKg;
      syncConvert("kg");
    });
  });

  $$("[data-preset-lb]").forEach((button) => {
    button.addEventListener("click", () => {
      $("#convertLb").value = button.dataset.presetLb;
      syncConvert("lb");
    });
  });
}

function bindPlateCalcEvents() {
  $("#plateBars").addEventListener("click", (event) => {
    const button = event.target.closest("[data-plate-bar]");
    if (!button) {
      return;
    }
    state.plateCalc.bar = button.dataset.plateBar;
    updatePlateCalc();
  });

  [$("#plateKgButtons"), $("#plateLbButtons")].forEach((wrap) => {
    wrap.addEventListener("click", (event) => {
      const button = event.target.closest("[data-plate-add]");
      if (!button) {
        return;
      }
      const key = button.dataset.plateAdd;
      state.plateCalc.plates[key] = (state.plateCalc.plates[key] || 0) + 1;
      updatePlateCalc();
    });
  });

  $("#plateLoaded").addEventListener("click", (event) => {
    const button = event.target.closest("[data-plate-remove]");
    if (!button) {
      return;
    }
    const key = button.dataset.plateRemove;
    const count = (state.plateCalc.plates[key] || 0) - 1;
    if (count > 0) {
      state.plateCalc.plates[key] = count;
    } else {
      delete state.plateCalc.plates[key];
    }
    updatePlateCalc();
  });

  $("#plateResetButton").addEventListener("click", () => {
    state.plateCalc.plates = {};
    updatePlateCalc();
  });

  $("#plateSearchButton").addEventListener("click", () => {
    const totalKg = roundOne(getPlateTotalKg());
    if (!totalKg) {
      return;
    }
    $("#weightSearch").value = totalKg;
    $("#weightUnit").value = "kg";
    updateSearchStep();
    setActiveView("search");
    render();
  });
}

function updatePlateCalc() {
  savePlateCalc();
  renderPlateCalc();
}

function plateKey(value, unit) {
  return `${value}${unit}`;
}

function parsePlateKey(key) {
  const match = String(key).match(/^([\d.]+)(kg|lb)$/);
  return match ? { value: Number(match[1]), unit: match[2] } : null;
}

function toKg(value, unit) {
  return unit === "lb" ? value * LB_IN_KG : value;
}

function getPlateBar() {
  return PLATE_BARS.find((bar) => bar.id === state.plateCalc.bar) || PLATE_BARS[0];
}

function getLoadedPlates() {
  return Object.entries(state.plateCalc.plates)
    .map(([key, count]) => ({ key, count, ...parsePlateKey(key) }))
    .filter((plate) => plate.unit && plate.count > 0)
    .sort((a, b) => toKg(b.value, b.unit) - toKg(a.value, a.unit));
}

function getPlateTotalKg() {
  const bar = getPlateBar();
  const perSide = getLoadedPlates().reduce((sum, plate) => sum + toKg(plate.value, plate.unit) * plate.count, 0);
  return toKg(bar.value, bar.unit) + perSide * 2;
}

function renderPlateCalc() {
  const bar = getPlateBar();
  const loaded = getLoadedPlates();
  const totalKg = getPlateTotalKg();

  $("#plateBars").innerHTML = PLATE_BARS.map(
    (item) => `
      <button class="plate-bar-chip ${item.id === bar.id ? "active" : ""}" type="button" data-plate-bar="${item.id}">${item.label}</button>
    `,
  ).join("");

  const plateButton = (value, unit) => {
    const key = plateKey(value, unit);
    const count = state.plateCalc.plates[key] || 0;
    return `
      <button class="plate-chip plate-${unit}" type="button" data-plate-add="${key}">
        <strong>${value}</strong>
        <span>${unit}</span>
        ${count ? `<em>×${count}</em>` : ""}
      </button>
    `;
  };
  $("#plateKgButtons").innerHTML = KG_PLATES.map((value) => plateButton(value, "kg")).join("");
  $("#plateLbButtons").innerHTML = LB_PLATES.map((value) => plateButton(value, "lb")).join("");

  $("#plateLoaded").innerHTML = loaded.length
    ? loaded
        .map(
          (plate) => `
          <button class="plate-loaded-chip plate-${plate.unit}" type="button" data-plate-remove="${plate.key}">
            ${plate.value}${plate.unit} ×${plate.count}
          </button>
        `,
        )
        .join("")
    : `<span class="plate-empty">아직 올린 원판이 없어요</span>`;

  setText("#plateTotalKg", totalKg ? `${roundTwo(totalKg)}kg` : "-");
  setText("#plateTotalLb", totalKg ? `${roundOne(totalKg / LB_IN_KG)}lb` : "-");

  const kgSide = loaded.filter((p) => p.unit === "kg").reduce((sum, p) => sum + p.value * p.count, 0);
  const lbSide = loaded.filter((p) => p.unit === "lb").reduce((sum, p) => sum + p.value * p.count, 0);
  const sideParts = [kgSide ? `${roundTwo(kgSide)}kg` : "", lbSide ? `${roundTwo(lbSide)}lb` : ""].filter(Boolean);
  setText(
    "#plateBreakdown",
    sideParts.length
      ? `바 ${bar.label} + 한쪽 ${sideParts.join(" + ")} × 2`
      : `바 ${bar.label} · 원판을 탭하세요 (한쪽 기준)`,
  );
  $("#plateSearchButton").disabled = !totalKg;
}

function loadPlateCalc() {
  try {
    const saved = JSON.parse(localStorage.getItem(PLATE_STORAGE_KEY) || "{}");
    return {
      bar: typeof saved.bar === "string" ? saved.bar : "20kg",
      plates: saved.plates && typeof saved.plates === "object" ? saved.plates : {},
    };
  } catch (error) {
    return { bar: "20kg", plates: {} };
  }
}

function savePlateCalc() {
  localStorage.setItem(PLATE_STORAGE_KEY, JSON.stringify(state.plateCalc));
}

function toNumber(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function estimateE1rm(weight, reps) {
  return weight > 0 && reps > 0 ? roundOne(weight * (1 + reps / 30)) : 0;
}

function roundOne(value) {
  return Math.round(value * 10) / 10;
}

function roundTwo(value) {
  return Math.round(value * 100) / 100;
}

function getPlateStep(lift) {
  return lift === "Bench Press" ? 2.5 : 5;
}

function roundTrainingWeight(value, lift) {
  const step = getPlateStep(lift);
  return Math.round(value / step) * step;
}

function formatKg(value) {
  return value ? `${roundOne(value)}kg` : "-";
}

function formatLb(value) {
  return value ? `${Math.round(value / LB_IN_KG)}lb` : "-";
}

function formatSearchWeight(rawValue, unit, kgValue) {
  return unit === "lb" ? `${rawValue}lb (${formatKg(kgValue)})` : formatKg(kgValue);
}

function formatDisplayWeight(kgValue, inputUnit) {
  return inputUnit === "lb"
    ? `${formatLbExact(kgValue)} (${formatKg(kgValue)})`
    : `${formatKg(kgValue)} (${formatLbExact(kgValue)})`;
}

function formatLbExact(value) {
  return value ? `${roundOne(value / LB_IN_KG)}lb` : "-";
}

function nearestLb(value) {
  return Math.round(value / LB_IN_KG / 5) * 5;
}

function formatNearestLb(value) {
  return value ? `약 ${nearestLb(value)}lb` : "-";
}

function formatDeltaKg(value) {
  if (Math.abs(value) < 0.05) {
    return "+0kg";
  }

  return value > 0 ? `+${formatKg(value)}` : formatKg(value);
}

function lbToKg(value) {
  return roundOne(value * LB_IN_KG);
}

function formatShortDate(value) {
  return value ? value.slice(5).replace("-", ".") : "-";
}

function formatDotDate(value) {
  return value ? value.replaceAll("-", ".") : "-";
}

function shortMovement(value) {
  return value === "Bench Press" ? "Bench" : value;
}

function koreanMovement(value) {
  if (value === "Squat") {
    return "스쿼트";
  }
  if (value === "Bench Press") {
    return "벤치";
  }
  if (value === "Deadlift") {
    return "데드리프트";
  }
  return value;
}

function parseLocalDate(value) {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function cssEscape(value) {
  return window.CSS?.escape ? CSS.escape(value) : String(value).replaceAll('"', '\\"');
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}
