const SHEET_ID = "1vJrBXlVso_zSf7xR71I91cK2nswdYe9KoUi0udtDnUo";
const LIFT_SHEETS = ["Squat", "Bench Press", "Deadlift"];

function doGet() {
  return json_({
    ok: true,
    message: "Strength531 Apps Script is running",
  });
}

function doPost(e) {
  const p = (e && e.parameter) || {};
  const movement = String(p.movement || "").trim();
  const sheet = getSheet_(movement);
  const date = parseDate_(p.date || p["날짜"]);

  sheet.appendRow([
    date,
    movement,
    toNumber_(p.weight),
    toNumber_(p.reps),
    toNumber_(p.e1rm) || "",
    p.tm === "" || p.tm == null ? "" : toNumber_(p.tm),
    p.note || "",
  ]);

  return json_({ ok: true });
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
