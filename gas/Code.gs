/**
 * 軽音班 講堂予約システム v2 - GAS バックエンド（初稿）
 *
 * 仕様の正本は docs/SPEC.md。
 * - 時刻は一旦「何時ぴったり」の1時間単位で統一する
 * - バンド名 + パスワード方式（ログイン画面なし、初回入力で登録）
 * - パスワードは仕様決定により平文で保存する
 * - 管理者は共有パスコード1つ（スクリプトプロパティ ADMIN_PASSCODE）
 *
 * シート構成:
 *   reservations    id, date, startTime, bandName, memberCount, groupId
 *   available_slots weekday, startTime            （毎週枠）
 *   extra_slots     date, startTime               （臨時枠）
 *   blocked_slots   date, startTime               （その日だけ消す）
 *   bands           bandName, password, memberCount, createdAt
 *   history         timestamp, action, actor, detail
 */

var TZ = "Asia/Tokyo";
var SHEETS = {
  reservations: ["id", "date", "startTime", "bandName", "memberCount", "groupId"],
  available_slots: ["weekday", "startTime"],
  extra_slots: ["date", "startTime"],
  blocked_slots: ["date", "startTime"],
  bands: ["bandName", "password", "memberCount", "createdAt"],
  history: ["timestamp", "action", "actor", "detail"],
};
// 元の依頼文の基本時間: 月(1)・火(2)・木(4) は16時台と17時台、金(5)は17時台
var DEFAULT_WEEKLY = [
  [1, "16:00"], [1, "17:00"],
  [2, "16:00"], [2, "17:00"],
  [4, "16:00"], [4, "17:00"],
  [5, "17:00"],
];

/* ================= セットアップ ================= */

// 初回にエディタから手動で1回実行する。シートと見出しを作り、
// bands・history を含む不足分を追加する。毎週枠が空なら基本時間を入れる。
function setup() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(SHEETS).forEach(function (name) {
    var sh = ss.getSheetByName(name);
    if (!sh) sh = ss.insertSheet(name);
    if (sh.getLastRow() === 0) {
      sh.appendRow(SHEETS[name]);
    }
  });
  var weekly = readRows_("available_slots");
  if (weekly.length === 0) {
    DEFAULT_WEEKLY.forEach(function (w) {
      appendRow_("available_slots", w);
    });
  }
}

// 管理者パスコードは、プロジェクトの設定 > スクリプトプロパティに
// ADMIN_PASSCODE として登録しておく（コードやシートには書かない）。

/* ================= HTTP 入口 ================= */

function doGet() {
  return json_({
    ok: true,
    reservations: readRows_("reservations").map(function (r) {
      return {
        id: String(r.id),
        date: fmtDate_(r.date),
        startTime: fmtTime_(r.startTime),
        bandName: String(r.bandName),
        memberCount: Number(r.memberCount),
        groupId: String(r.groupId || ""),
      };
    }),
    weeklySlots: readRows_("available_slots").map(function (r) {
      return { weekday: Number(r.weekday), startTime: fmtTime_(r.startTime) };
    }),
    extraSlots: readRows_("extra_slots").map(function (r) {
      return { date: fmtDate_(r.date), startTime: fmtTime_(r.startTime) };
    }),
    blockedSlots: readRows_("blocked_slots").map(function (r) {
      return { date: fmtDate_(r.date), startTime: fmtTime_(r.startTime) };
    }),
  });
}

function doPost(e) {
  try {
    var req = JSON.parse(e.postData.contents);
    var result;
    switch (req.action) {
      case "addReservations":
        result = addReservations_(req);
        break;
      case "deleteReservations":
        result = deleteReservations_(req);
        break;
      case "admin":
        result = admin_(req);
        break;
      default:
        throw new Error("不明な action です: " + req.action);
    }
    return json_({ ok: true, result: result });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

/* ================= 予約 ================= */

// 複数枠の一括予約。バンドが未登録なら登録し、同名の既存予約を引き取る。
// どれか1枠でも埋まっていれば全体を中止する（二重予約防止、LockService 使用）。
function addReservations_(req) {
  var bandName = String(req.bandName || "").trim();
  var password = String(req.password || "");
  var date = fmtDate_(req.date);
  var hours = req.startHours || [];
  if (!bandName) throw new Error("バンド名が空です");
  if (!password) throw new Error("パスワードが空です");
  if (!hours.length) throw new Error("枠が選ばれていません");
  hours.forEach(function (h) {
    if (!isHour_(h)) throw new Error("時刻は「何時ぴったり」で指定してください: " + h);
  });
  var memberCount = checkMemberCount_(req.memberCount);

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var band = verifyOrRegisterBand_(bandName, password, memberCount);

    var slots = computeSlots_(date);
    var taken = slots.filter(function (s) {
      return s.reservation && hours.indexOf(hourOf_(s.startTime)) >= 0;
    });
    if (taken.length) {
      throw new Error(
        "すでに予約が入っています: " +
          taken.map(function (s) { return s.startTime; }).join(", ")
      );
    }
    var available = slots
      .filter(function (s) { return !s.reservation; })
      .map(function (s) { return hourOf_(s.startTime); });
    var notOpen = hours.filter(function (h) { return available.indexOf(h) < 0; });
    if (notOpen.length) {
      throw new Error("その時間は予約可能枠ではありません: " + notOpen.join(", "));
    }

    var groupId = String(Date.now());
    var created = hours.map(function (h) {
      var id = groupId + "-" + h;
      appendRow_("reservations", [
        id, date, hourStr_(h), bandName, memberCount || band.memberCount, groupId,
      ]);
      return id;
    });
    logHistory_("reserve", bandName, {
      date: date, hours: hours, ids: created, groupId: groupId,
    });
    return { ids: created, groupId: groupId };
  } finally {
    lock.releaseLock();
  }
}

// 削除。バンド本人（パスワード確認）か、管理者（共有パスコード）のみ。
// まとめ予約の「1枠だけ」「全部」は、フロントが ids の選び方で表現する。
function deleteReservations_(req) {
  var ids = req.ids || [];
  if (!ids.length) throw new Error("削除する予約が選ばれていません");

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    var rows = readRowsWithRowNum_("reservations");
    var targets = rows.filter(function (r) { return ids.indexOf(String(r.id)) >= 0; });
    if (targets.length !== ids.length) throw new Error("見つからない予約があります");

    var actor;
    if (req.adminPasscode) {
      checkAdmin_(req.adminPasscode);
      actor = "管理者:" + String(req.adminName || "");
    } else {
      var bandName = String(req.bandName || "").trim();
      var band = findBand_(bandName);
      if (!band) throw new Error("バンドが登録されていません");
      if (String(band.password) !== String(req.password || "")) {
        throw new Error("パスワードが違います");
      }
      var others = targets.filter(function (r) { return String(r.bandName) !== bandName; });
      if (others.length) throw new Error("他のバンドの予約は消せません");
      actor = bandName;
    }

    // 下の行から消すと行番号がずれない
    targets
      .slice()
      .sort(function (a, b) { return b._row - a._row; })
      .forEach(function (r) {
        sheet_("reservations").deleteRow(r._row);
      });
    logHistory_("delete", actor, {
      ids: ids,
      removed: targets.map(function (r) {
        return { date: fmtDate_(r.date), startTime: fmtTime_(r.startTime), bandName: String(r.bandName) };
      }),
    });
    return { deleted: ids };
  } finally {
    lock.releaseLock();
  }
}

/* ================= バンド ================= */

function findBand_(bandName) {
  var rows = readRows_("bands");
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].bandName) === bandName) return rows[i];
  }
  return null;
}

// 未登録なら登録して既存予約を引き取る。登録済みならパスワードを確認する。
function verifyOrRegisterBand_(bandName, password, memberCount) {
  var band = findBand_(bandName);
  if (band) {
    if (String(band.password) !== password) throw new Error("パスワードが違います");
    return band;
  }
  appendRow_("bands", [bandName, password, memberCount || "", new Date()]);
  // 引き取り: 同じバンド名で入っている既存予約を、このバンドのものとして記録する
  var existing = readRows_("reservations").filter(function (r) {
    return String(r.bandName) === bandName;
  });
  logHistory_("registerBand", bandName, {
    claimedReservations: existing.map(function (r) { return String(r.id); }),
  });
  return { bandName: bandName, password: password, memberCount: memberCount || "" };
}

/* ================= 管理者 ================= */

function checkAdmin_(passcode) {
  var expected = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSCODE");
  if (!expected) throw new Error("管理者パスコードが未設定です（スクリプトプロパティ ADMIN_PASSCODE）");
  if (String(passcode) !== expected) throw new Error("管理者パスコードが違います");
}

// 管理者操作。req.op で分岐する。範囲入力は1時間単位に割って保存する。
// op: addWeeklyRange {weekday, startHour, endHour}
//     removeWeekly {weekday, startTime}
//     addExtraRange {date, startHour, endHour} / removeExtra {date, startTime}
//     addBlockedRange {date, startHour, endHour} / removeBlocked {date, startTime}
//     resetBandPassword {bandName, newPassword}
//     deleteBand {bandName}
function admin_(req) {
  checkAdmin_(req.adminPasscode);
  var actor = "管理者:" + String(req.adminName || "");
  var op = req.op;

  switch (op) {
    case "addWeeklyRange":
      addSlots_("available_slots", ["weekday", "startTime"], Number(req.weekday), req);
      break;
    case "removeWeekly":
      removeSlot_("available_slots", { weekday: Number(req.weekday), startTime: fmtTime_(req.startTime) });
      break;
    case "addExtraRange":
      addSlots_("extra_slots", ["date", "startTime"], fmtDate_(req.date), req);
      break;
    case "removeExtra":
      removeSlot_("extra_slots", { date: fmtDate_(req.date), startTime: fmtTime_(req.startTime) });
      break;
    case "addBlockedRange":
      addSlots_("blocked_slots", ["date", "startTime"], fmtDate_(req.date), req);
      break;
    case "removeBlocked":
      removeSlot_("blocked_slots", { date: fmtDate_(req.date), startTime: fmtTime_(req.startTime) });
      break;
    case "resetBandPassword": {
      var rows = readRowsWithRowNum_("bands");
      var target = rows.filter(function (r) { return String(r.bandName) === String(req.bandName); })[0];
      if (!target) throw new Error("バンドが見つかりません");
      sheet_("bands").getRange(target._row, 2).setValue(String(req.newPassword || ""));
      break;
    }
    case "deleteBand": {
      var rows2 = readRowsWithRowNum_("bands");
      var target2 = rows2.filter(function (r) { return String(r.bandName) === String(req.bandName); })[0];
      if (!target2) throw new Error("バンドが見つかりません");
      sheet_("bands").deleteRow(target2._row);
      break;
    }
    default:
      throw new Error("不明な op です: " + op);
  }
  logHistory_("admin:" + op, actor, req);
  return { op: op };
}

// startHour〜endHour の範囲を1時間ずつに割って、重複しない分だけ追加する
function addSlots_(sheetName, _cols, keyValue, req) {
  var start = Number(req.startHour);
  var end = Number(req.endHour);
  if (!isHour_(start) || !isHour_(end) || end <= start) {
    throw new Error("範囲は「何時ぴったり」で、開始 < 終了にしてください");
  }
  var keyCol = sheetName === "available_slots" ? "weekday" : "date";
  var existing = readRows_(sheetName);
  for (var h = start; h < end; h++) {
    var dup = existing.some(function (r) {
      var key = keyCol === "weekday" ? Number(r.weekday) : fmtDate_(r.date);
      return key === keyValue && fmtTime_(r.startTime) === hourStr_(h);
    });
    if (!dup) appendRow_(sheetName, [keyValue, hourStr_(h)]);
  }
}

function removeSlot_(sheetName, match) {
  var rows = readRowsWithRowNum_(sheetName);
  var target = rows.filter(function (r) {
    return Object.keys(match).every(function (k) {
      var v = k === "weekday" ? Number(r[k]) : k === "date" ? fmtDate_(r[k]) : fmtTime_(r[k]);
      return v === match[k];
    });
  })[0];
  if (target) sheet_(sheetName).deleteRow(target._row);
}

/* ================= 枠の合成 ================= */

// その日の枠 = 毎週枠 − ブロック ＋ 臨時枠（現行ルール）
function computeSlots_(date) {
  var weekday = new Date(date + "T00:00:00+09:00").getDay();
  var blocked = readRows_("blocked_slots")
    .filter(function (r) { return fmtDate_(r.date) === date; })
    .map(function (r) { return fmtTime_(r.startTime); });
  var hours = {};
  readRows_("available_slots")
    .filter(function (r) { return Number(r.weekday) === weekday; })
    .forEach(function (r) {
      var t = fmtTime_(r.startTime);
      if (blocked.indexOf(t) < 0) hours[t] = { startTime: t, extra: false };
    });
  readRows_("extra_slots")
    .filter(function (r) { return fmtDate_(r.date) === date; })
    .forEach(function (r) {
      var t = fmtTime_(r.startTime);
      hours[t] = { startTime: t, extra: true };
    });
  var reservations = readRows_("reservations").filter(function (r) {
    return fmtDate_(r.date) === date;
  });
  return Object.keys(hours)
    .sort()
    .map(function (t) {
      var found = reservations.filter(function (r) { return fmtTime_(r.startTime) === t; })[0];
      return {
        startTime: t,
        extra: hours[t].extra,
        reservation: found
          ? { id: String(found.id), bandName: String(found.bandName), memberCount: Number(found.memberCount) }
          : null,
      };
    });
}

/* ================= 共通 ================= */

function sheet_(name) {
  var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
  if (!sh) throw new Error("シートがありません: " + name + "（setup() を実行してください）");
  return sh;
}

function readRows_(name) {
  return readRowsWithRowNum_(name).map(function (r) {
    delete r._row;
    return r;
  });
}

function readRowsWithRowNum_(name) {
  var sh = sheet_(name);
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return [];
  var head = values[0];
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var row = { _row: i + 1 };
    head.forEach(function (h, j) {
      row[h] = values[i][j];
    });
    rows.push(row);
  }
  return rows;
}

function appendRow_(name, values) {
  sheet_(name).appendRow(values);
}

function logHistory_(action, actor, detail) {
  appendRow_("history", [new Date(), action, actor, JSON.stringify(detail || {})]);
}

function checkMemberCount_(n) {
  if (n === undefined || n === null || n === "") return "";
  var v = Number(n);
  if (!isFinite(v) || v < 1 || v > 20) throw new Error("人数は1〜20で入力してください");
  return v;
}

function isHour_(h) {
  var v = Number(h);
  return isFinite(v) && Math.floor(v) === v && v >= 0 && v <= 23;
}

function hourStr_(h) {
  return (h < 10 ? "0" : "") + h + ":00";
}

function hourOf_(timeStr) {
  return Number(String(timeStr).split(":")[0]);
}

// シートが日付型に変換した値も "YYYY-MM-DD" にそろえる
function fmtDate_(v) {
  if (Object.prototype.toString.call(v) === "[object Date]") {
    return Utilities.formatDate(v, TZ, "yyyy-MM-dd");
  }
  return String(v).slice(0, 10);
}

// "16:00" / 時刻型 / "16" などを "HH:00" にそろえる
function fmtTime_(v) {
  if (Object.prototype.toString.call(v) === "[object Date]") {
    return Utilities.formatDate(v, TZ, "HH:00");
  }
  var s = String(v);
  var m = s.match(/^(\d{1,2})(?::(\d{2}))?/);
  if (!m) return s;
  return (m[1].length === 1 ? "0" : "") + m[1] + ":00";
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
