/* 5/3/1 기록 앱의 뒷단. 시트를 읽고 쓰는 일은 연결 키가 맞을 때만 한다.
 * 키는 코드가 아니라 스크립트 속성(APP_KEY)에 있다. 이 저장소는 공개라서 키를 여기에 적으면 안 된다.
 * makeAppLink  : 키를 만들고 연결 링크를 '5/3/1 앱 연결 링크' 시트에 적음 (다시 실행해도 같은 링크)
 * resetAppLink : 링크가 새어 나갔을 때 실행. 예전 링크는 바로 막힘 (새로 배포할 필요 없음) */
const SHEET_ID = "1vJrBXlVso_zSf7xR71I91cK2nswdYe9KoUi0udtDnUo";
const LIFT_SHEETS = ["Squat", "Bench Press", "Deadlift"];
const APP_PAGE = "https://usuu94152-collab.github.io/strength531/";

function doGet() {
  return json_({
    ok: true,
    message: "Strength531 Apps Script is running",
  });
}

function doPost(e) {
  try {
    const p = (e && e.parameter) || {};
    if (!isAllowed_(p.key)) {
      return json_({ ok: false, error: "bad key" });
    }
    if (p.action === "read") {
      return json_({ ok: true, sheets: readRecords_() });
    }
    addRecord_(p);
    return json_({ ok: true });
  } catch (error) {
    return json_({ ok: false, error: String((error && error.message) || error) });
  }
}

function isAllowed_(key) {
  const saved = PropertiesService.getScriptProperties().getProperty("APP_KEY");
  return Boolean(saved) && saved.length > 30 && key === saved;
}

function readRecords_() {
  const spreadsheet = SpreadsheetApp.openById(SHEET_ID);
  const timeZone = spreadsheet.getSpreadsheetTimeZone();
  const result = {};

  LIFT_SHEETS.forEach((name) => {
    const sheet = spreadsheet.getSheetByName(name);
    const values = sheet ? sheet.getDataRange().getValues() : [];
    const headers = (values.shift() || []).map((header) => String(header).trim());
    result[name] = values
      .filter((row) => row.some((cell) => cell !== ""))
      .map((row) => {
        const record = {};
        headers.forEach((header, index) => {
          if (!header) {
            return;
          }
          const cell = row[index];
          record[header] = cell instanceof Date ? Utilities.formatDate(cell, timeZone, "yyyy-MM-dd") : cell;
        });
        return record;
      });
  });
  return result;
}

function addRecord_(p) {
  const movement = String(p.movement || "").trim();
  const sheet = getSheet_(movement);
  const weight = toNumber_(p.weight);
  const reps = toNumber_(p.reps);
  if (weight <= 0 || reps <= 0) {
    throw new Error("Missing weight or reps");
  }

  sheet.appendRow([
    parseDate_(p.date || p["날짜"]),
    movement,
    weight,
    reps,
    toNumber_(p.e1rm) || "",
    p.tm === "" || p.tm == null ? "" : toNumber_(p.tm),
    p.note || "",
  ]);
}

function makeAppLink() {
  const props = PropertiesService.getScriptProperties();
  let key = props.getProperty("APP_KEY");
  if (!key) {
    key = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, "");
    props.setProperty("APP_KEY", key);
  }

  // 기록 시트는 링크로 공개돼 있을 수 있으므로, 링크는 나만 보는 새 시트에 적는다.
  let linkBook = null;
  const linkBookId = props.getProperty("APP_LINK_SHEET_ID");
  if (linkBookId) {
    try {
      linkBook = SpreadsheetApp.openById(linkBookId);
    } catch (error) {
      linkBook = null;
    }
  }
  if (!linkBook) {
    linkBook = SpreadsheetApp.create("5/3/1 앱 연결 링크");
    props.setProperty("APP_LINK_SHEET_ID", linkBook.getId());
  }

  const sheet = linkBook.getSheets()[0];
  sheet.setColumnWidth(1, 700);
  sheet
    .getRange("A1:A3")
    .setValues([
      ["내 휴대폰에서 이 링크를 한 번 열면 기록이 연결돼요. 아이폰 홈 화면 앱에는 링크를 복사해 붙여 넣으세요."],
      [APP_PAGE + "#key=" + key],
      ["이 링크를 아는 사람은 기록을 보고 저장할 수 있으니 보내지 마세요. 새어 나갔으면 resetAppLink를 실행하세요."],
    ])
    .setWrap(true);
  Logger.log("연결 링크 준비 완료");
}

function resetAppLink() {
  PropertiesService.getScriptProperties().deleteProperty("APP_KEY");
  makeAppLink();
}

function getSheet_(movement) {
  if (!LIFT_SHEETS.includes(movement)) {
    throw new Error("Unknown movement");
  }

  const spreadsheet = SpreadsheetApp.openById(SHEET_ID);
  const sheet = spreadsheet.getSheetByName(movement);
  if (!sheet) {
    throw new Error("Missing sheet: " + movement);
  }
  return sheet;
}

function parseDate_(value) {
  const raw = String(value || "").trim();
  const match = raw.match(/^(\d{4})[./-](\d{1,2})[./-](\d{1,2})/);
  if (match) {
    return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  }

  const now = new Date();
  return new Date(now.getFullYear(), now.getMonth(), now.getDate());
}

function toNumber_(value) {
  const number = Number(value);
  return Number.isFinite(number) ? number : 0;
}

function json_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(
    ContentService.MimeType.JSON,
  );
}
