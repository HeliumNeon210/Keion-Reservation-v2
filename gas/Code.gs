/**
 * 軽音班 講堂予約システム v2 - GAS バックエンド
 *
 * 仕様の正本は docs/SPEC.md。
 * - 時刻は一旦「何時ぴったり」の1時間単位で統一する
 * - バンド名 + パスワード方式（ログイン画面なし、初回入力で登録）
 * - パスワードは仕様決定により平文で保存する
 * - 管理者は共有パスコード1つ（スクリプトプロパティ ADMIN_PASSCODE）
 *
 * 壊れにくさの工夫（現行GAS改良版から取り込み）:
 * - 日付・時刻は normalizeDateString / normalizeTimeString で必ず
 *   "yyyy-MM-dd" / "HH:mm" にそろえてから読み書き・比較する。
 *   スプレッドシートがセルを Date 型に変換しても壊れない。
 * - スプレッドシートは getSs() で使う瞬間に取得する（先頭で掴まない）。
 *   SPREADSHEET_ID を入れれば、紐付きでないシートにも向けられる。
 * - リクエストは data / reservation などの包み方の揺れを吸収して読む。
 * - ID はすべて Utilities.getUuid() で作る（時刻ベースのIDは使わない）。
 *
 * シート構成:
 *   reservations    id, date, startTime, bandName, memberCount, groupId
 *   available_slots weekday, startTime            （毎週枠）
 *   extra_slots     date, startTime               （臨時枠）
 *   blocked_slots   date, startTime               （その日だけ消す）
 *   bands           bandName, password, memberCount, createdAt
 *   history         timestamp, action, actor, detail
 *   news            id, createdAt, text, author, official, important, expiresAt
 *                   （お知らせ。タブが無ければ初回アクセス時に自動で作る）
 */

// 向け先のスプレッドシートID。空ならスクリプトに紐付いたシートを使う。
// テスト用コピーで試すときは、ここにコピー先のIDを入れるとそちらを向く。
var SPREADSHEET_ID = "";

var TZ = "Asia/Tokyo";
var SHEETS = {
  reservations: ["id", "date", "startTime", "bandName", "memberCount", "groupId"],
  available_slots: ["weekday", "startTime"],
  extra_slots: ["date", "startTime"],
  blocked_slots: ["date", "startTime"],
  bands: ["bandName", "password", "memberCount", "createdAt"],
  history: ["timestamp", "action", "actor", "detail"],
  news: ["id", "createdAt", "text", "author", "official", "important", "expiresAt"],
};
// 元の依頼文の基本時間: 月(1)・火(2)・木(4) は16時台と17時台、金(5)は17時台
var DEFAULT_WEEKLY = [
  [1, "16:00"], [1, "17:00"],
  [2, "16:00"], [2, "17:00"],
  [4, "16:00"], [4, "17:00"],
  [5, "17:00"],
];

/* ================= スプレッドシート取得 ================= */

// 使う瞬間に取得する。ファイル先頭では呼ばない
// （先頭で getActiveSpreadsheet() を呼ぶと、状況によっては
//   リクエスト処理が始まる前に落ちて全滅する）。
function getSs() {
  return SPREADSHEET_ID
    ? SpreadsheetApp.openById(SPREADSHEET_ID)
    : SpreadsheetApp.getActiveSpreadsheet();
}

/* ================= セットアップ ================= */

// 初回にエディタから手動で1回実行する。シートと見出しを作り、
// bands・history を含む不足分を追加する。毎週枠が空なら基本時間を入れる。
function setup() {
  var ss = getSs();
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

// 管理者パスコードの初期登録は、プロジェクトの設定 > スクリプトプロパティに
// ADMIN_PASSCODE として登録しておく（コードやシートには書かない）。
// 登録後の変更はサイトの管理パネルからできる（admin op: changePasscode）。

/* ================= HTTP 入口 ================= */

function doGet() {
  return json_({
    ok: true,
    reservations: readRows_("reservations").map(function (r) {
      return {
        id: String(r.id),
        date: normalizeDateString(r.date),
        startTime: normalizeTimeString(r.startTime),
        bandName: String(r.bandName),
        memberCount: Number(r.memberCount),
        groupId: String(r.groupId || ""),
      };
    }),
    weeklySlots: readRows_("available_slots").map(function (r) {
      return { weekday: Number(r.weekday), startTime: normalizeTimeString(r.startTime) };
    }),
    extraSlots: readRows_("extra_slots").map(function (r) {
      return { date: normalizeDateString(r.date), startTime: normalizeTimeString(r.startTime) };
    }),
    blockedSlots: readRows_("blocked_slots").map(function (r) {
      return { date: normalizeDateString(r.date), startTime: normalizeTimeString(r.startTime) };
    }),
    // お知らせは期限切れでないものだけを、新しい順で返す
    news: listActiveNews_(),
  });
}

function doPost(e) {
  try {
    var raw = JSON.parse(e.postData.contents);
    var req = unwrapRequest_(raw);
    var action = req.action;
    var result;
    switch (action) {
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
        throw new Error("不明な action です: " + action);
    }
    return json_({ ok: true, result: result });
  } catch (err) {
    return json_({ ok: false, error: String(err && err.message ? err.message : err) });
  }
}

// フロント側の包み方の揺れを吸収する。
// {action, ...フラット} でも、{action, data: {...}} でも、
// {action, reservation: {...}} でも、data の中にさらに data があっても読める。
// 外側（トップレベル）に書かれた値を優先し、内側は不足分の補完に使う。
function unwrapRequest_(raw) {
  var req = {};
  var layers = [];
  var inner = raw && (raw.data || raw.reservation || raw.payload);
  if (inner && typeof inner === "object") {
    layers.push(inner);
    var deeper = inner.data || inner.reservation || inner.payload;
    if (deeper && typeof deeper === "object") layers.push(deeper);
  }
  // 深い層から先に敷いて、浅い層→トップレベルで上書きする
  for (var i = layers.length - 1; i >= 0; i--) {
    Object.keys(layers[i]).forEach(function (k) {
      req[k] = layers[i][k];
    });
  }
  if (raw && typeof raw === "object") {
    Object.keys(raw).forEach(function (k) {
      req[k] = raw[k];
    });
  }
  delete req.data;
  delete req.reservation;
  delete req.payload;
  return req;
}

/* ================= 予約 ================= */

// 複数枠の一括予約。バンドが未登録なら登録し、同名の既存予約を引き取る。
// どれか1枠でも埋まっていれば全体を中止する（二重予約防止、LockService 使用）。
function addReservations_(req) {
  var bandName = String(req.bandName || "").trim();
  var password = String(req.password || "");
  var date = normalizeDateString(req.date);
  var hours = req.startHours || req.hours || [];
  if (!bandName) throw new Error("バンド名が空です");
  if (!password) throw new Error("パスワードが空です");
  if (!date) throw new Error("日付が空です");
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

    var groupId = Utilities.getUuid();
    var created = hours.map(function (h) {
      var id = Utilities.getUuid();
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
  var ids = req.ids || (req.id ? [req.id] : []);
  ids = ids.map(function (id) { return String(id); });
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
        return {
          date: normalizeDateString(r.date),
          startTime: normalizeTimeString(r.startTime),
          bandName: String(r.bandName),
        };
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

/* ================= 認証の総当たり対策 ================= */

// 遅延式: パスコードの照合に連続で失敗した対象について、照合の前に
// Utilities.sleep で応答を遅らせる。失敗回数が増えるほど遅延は伸び
// （上限あり）、総当たりは時間的に成立しなくなる。ロック（正しい
// パスコードでも拒否）はしない。成功するとカウントはリセットされる。
// 失敗回数は CacheService（スクリプトキャッシュ）に持ち、保持期間が
// 切れれば自然にリセットされる、という割り切り。
var AUTH_DELAY_START = 3; // 溜まっている失敗がこの回数以上なら遅延する
var AUTH_DELAY_STEP_SECONDS = 5; // 失敗が1回増えるごとの遅延の伸び
var AUTH_DELAY_MAX_SECONDS = 30; // 遅延の上限
var AUTH_COUNT_SECONDS = 600; // 失敗カウントの保持期間（失敗のたびに延長）

// 対象を区別するキャッシュキー。対象名はそのままキーに使わず
// エンコードして、キーの長さ上限や特殊文字の影響を受けないようにする。
function authFailKey_(scope, subject) {
  return "authfail:" + scope + ":" + Utilities.base64EncodeWebSafe(String(subject || ""));
}

// 溜まっている失敗回数から遅延秒数を決める。
// AUTH_DELAY_START 未満は 0、以降は失敗1回ごとに STEP 秒ずつ伸びて MAX で頭打ち。
function authDelaySeconds_(count) {
  if (count < AUTH_DELAY_START) return 0;
  var sec = (count - AUTH_DELAY_START + 1) * AUTH_DELAY_STEP_SECONDS;
  return Math.min(sec, AUTH_DELAY_MAX_SECONDS);
}

// 照合の前に必ず呼ぶ。失敗が溜まっている対象は応答を遅らせる。
function applyAuthDelay_(key) {
  var count = Number(CacheService.getScriptCache().get(key) || 0);
  var sec = authDelaySeconds_(count);
  if (sec > 0) Utilities.sleep(sec * 1000);
}

// 失敗を1回分記録する。保持期間は失敗のたびに張り直す
// （間隔を空けると自然にリセットされる）。
function noteAuthFailure_(key) {
  var cache = CacheService.getScriptCache();
  var count = Number(cache.get(key) || 0) + 1;
  cache.put(key, String(count), AUTH_COUNT_SECONDS);
}

// 成功したらカウントを消す。
function clearAuthFailures_(key) {
  CacheService.getScriptCache().remove(key);
}

// 照合失敗を履歴に残す。detail は文脈（どの操作での失敗か）だけで、
// パスコード類は絶対に入れない。記録自体の失敗で本来の認証エラーを
// 潰さないよう、例外は飲む。
function logAuthFailure_(actor, context) {
  try {
    logHistory_("authFailed", actor, { context: String(context || "") });
  } catch (ignore) {}
}

// 照合失敗のエラーに印を付ける（将来の汎用 "failed" 記録で、
// authFailed として記録済みのものを二重に残さないための印）。
function authError_(message) {
  var err = new Error(message);
  err.authFailedLogged = true;
  return err;
}

/* ================= お知らせ ================= */

// お知らせ1件をフロント向けの形にそろえる。
// official / important はシート上で TRUE/FALSE の表示文字列になるため、
// ここで真偽値に戻す。createdAt は投稿時に日本時間の文字列で保存してある。
function newsItem_(r) {
  return {
    id: String(r.id),
    createdAt: String(r.createdAt || ""),
    text: String(r.text || ""),
    author: String(r.author || ""),
    official: String(r.official).toLowerCase() === "true",
    important: String(r.important).toLowerCase() === "true",
    expiresAt: normalizeDateString(r.expiresAt),
  };
}

// 全お知らせを新しい順で返す（管理パネルの一覧用。期限切れも含む）。
function readNews_() {
  return readRows_("news")
    .map(newsItem_)
    .sort(function (a, b) {
      return a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0;
    });
}

// 表示中のお知らせ（期限切れでないもの）を新しい順で返す。
// 期限判定は日本時間の日付で行い、expiresAt 当日までは表示する。
function listActiveNews_() {
  var today = Utilities.formatDate(new Date(), TZ, "yyyy-MM-dd");
  return readNews_().filter(function (n) {
    return !n.expiresAt || today <= n.expiresAt;
  });
}

// サイト管理者パスコードの照合。共有の管理者パスコードとは別に、
// スクリプトプロパティ SITE_ADMIN_PASSCODE で持つ（サイト管理者だけが知る）。
// 「サイト管理者」名義の投稿・削除にだけ要求する。総当たり対策として
// 遅延式カウント（キー: siteAdmin）と authFailed の履歴記録の対象にする。
function checkSiteAdmin_(passcode, context) {
  var expected = PropertiesService.getScriptProperties().getProperty("SITE_ADMIN_PASSCODE");
  if (!expected) {
    throw new Error("サイト管理者パスコードが未設定です（スクリプトプロパティ SITE_ADMIN_PASSCODE）");
  }
  var key = authFailKey_("siteAdmin", "");
  applyAuthDelay_(key);
  if (String(passcode || "") !== expected) {
    noteAuthFailure_(key);
    logAuthFailure_("サイト管理者", context);
    throw authError_("サイト管理者パスコードが違います");
  }
  clearAuthFailures_(key);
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
//     changePasscode {newPasscode} … スクリプトプロパティを書き換える
//     listBands … 全バンド（パスワード含む）を返す。管理者がサイト上で完結させるため
//     getHistory … 履歴の最新100件を新しい順で返す
//     addNews {text, official, important, expiresAt, siteAdminPasscode} … お知らせ投稿
//     deleteNews {id, siteAdminPasscode} … お知らせ削除（公式分はサイト管理者パスコード必須）
//     listNews … お知らせ全件（期限切れ含む）を新しい順で返す
function admin_(req) {
  checkAdmin_(req.adminPasscode);
  var actor = "管理者:" + String(req.adminName || "");
  var op = req.op;
  var result = { op: op };

  switch (op) {
    case "addWeeklyRange":
      addSlots_("available_slots", Number(req.weekday), req);
      break;
    case "removeWeekly":
      removeSlot_("available_slots", { weekday: Number(req.weekday), startTime: normalizeTimeString(req.startTime) });
      break;
    case "addExtraRange":
      addSlots_("extra_slots", normalizeDateString(req.date), req);
      break;
    case "removeExtra":
      removeSlot_("extra_slots", { date: normalizeDateString(req.date), startTime: normalizeTimeString(req.startTime) });
      break;
    case "addBlockedRange":
      addSlots_("blocked_slots", normalizeDateString(req.date), req);
      break;
    case "removeBlocked":
      removeSlot_("blocked_slots", { date: normalizeDateString(req.date), startTime: normalizeTimeString(req.startTime) });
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
    case "changePasscode": {
      // 認証は冒頭の checkAdmin_ で済んでいる。新しいパスコードを
      // スクリプトプロパティに保存すれば、エディタを開かずに変更できる。
      var newPasscode = String(req.newPasscode || "");
      if (!newPasscode) throw new Error("新しいパスコードが空です");
      PropertiesService.getScriptProperties().setProperty("ADMIN_PASSCODE", newPasscode);
      break;
    }
    case "listBands":
      // パスワードも返す。忘れたバンドに管理者が教えるためで、
      // パスワードの平文保存という仕様決定とセットの挙動。
      result.bands = readRows_("bands").map(function (r) {
        return {
          bandName: String(r.bandName),
          password: String(r.password),
          memberCount: r.memberCount === "" ? "" : Number(r.memberCount),
          createdAt: String(r.createdAt || ""),
        };
      });
      break;
    case "getHistory": {
      var hrows = readRows_("history");
      result.history = hrows
        .slice(-100)
        .reverse()
        .map(function (r) {
          return {
            timestamp: String(r.timestamp || ""),
            action: String(r.action || ""),
            actor: String(r.actor || ""),
            detail: String(r.detail || ""),
          };
        });
      break;
    }
    case "addNews": {
      var text = String(req.text || "").trim();
      if (!text) throw new Error("お知らせの本文が空です");
      if (text.length > 200) throw new Error("お知らせは200字以内にしてください");
      var official = req.official === true || String(req.official) === "true";
      var important = req.important === true || String(req.important) === "true";
      // 「重要」はアップデート等の公式告知のためのもので、サイト管理者だけが出せる
      if (important && !official) {
        throw new Error("「重要」にできるのはサイト管理者のお知らせだけです");
      }
      if (official) checkSiteAdmin_(req.siteAdminPasscode, "news");
      var expiresAt = "";
      if (req.expiresAt) {
        expiresAt = normalizeDateString(req.expiresAt);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(expiresAt)) {
          throw new Error("掲載期限の日付が不正です");
        }
      }
      var newsId = Utilities.getUuid();
      appendRow_("news", [
        newsId,
        Utilities.formatDate(new Date(), TZ, "yyyy/MM/dd HH:mm:ss"),
        text,
        official ? "サイト管理者" : String(req.adminName || ""),
        official,
        important,
        expiresAt,
      ]);
      result.newsId = newsId;
      break;
    }
    case "deleteNews": {
      var nrows = readRowsWithRowNum_("news");
      var ntarget = nrows.filter(function (r) { return String(r.id) === String(req.id); })[0];
      if (!ntarget) throw new Error("お知らせが見つかりません");
      // 公式のお知らせは、投稿と同じくサイト管理者パスコードがないと消せない
      if (String(ntarget.official).toLowerCase() === "true") {
        checkSiteAdmin_(req.siteAdminPasscode, "news");
      }
      sheet_("news").deleteRow(ntarget._row);
      break;
    }
    case "listNews":
      result.news = readNews_();
      break;
    default:
      throw new Error("不明な op です: " + op);
  }
  // 履歴にパスコード類（現在のもの・新しいもの・バンドの新しいパスワード・
  // サイト管理者パスコード）は残さない
  var detail = {};
  Object.keys(req).forEach(function (k) {
    if (
      k === "adminPasscode" ||
      k === "newPasscode" ||
      k === "newPassword" ||
      k === "siteAdminPasscode"
    )
      return;
    detail[k] = req[k];
  });
  logHistory_("admin:" + op, actor, detail);
  return result;
}

// startHour〜endHour の範囲を1時間ずつに割って、重複しない分だけ追加する
function addSlots_(sheetName, keyValue, req) {
  var start = Number(req.startHour);
  var end = Number(req.endHour);
  if (!isHour_(start) || !isHour_(end) || end <= start) {
    throw new Error("範囲は「何時ぴったり」で、開始 < 終了にしてください");
  }
  var keyCol = sheetName === "available_slots" ? "weekday" : "date";
  var existing = readRows_(sheetName);
  for (var h = start; h < end; h++) {
    var dup = existing.some(function (r) {
      var key = keyCol === "weekday" ? Number(r.weekday) : normalizeDateString(r.date);
      return key === keyValue && normalizeTimeString(r.startTime) === hourStr_(h);
    });
    if (!dup) appendRow_(sheetName, [keyValue, hourStr_(h)]);
  }
}

function removeSlot_(sheetName, match) {
  var rows = readRowsWithRowNum_(sheetName);
  var target = rows.filter(function (r) {
    return Object.keys(match).every(function (k) {
      var v = k === "weekday" ? Number(r[k]) : k === "date" ? normalizeDateString(r[k]) : normalizeTimeString(r[k]);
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
    .filter(function (r) { return normalizeDateString(r.date) === date; })
    .map(function (r) { return normalizeTimeString(r.startTime); });
  var hours = {};
  readRows_("available_slots")
    .filter(function (r) { return Number(r.weekday) === weekday; })
    .forEach(function (r) {
      var t = normalizeTimeString(r.startTime);
      if (blocked.indexOf(t) < 0) hours[t] = { startTime: t, extra: false };
    });
  readRows_("extra_slots")
    .filter(function (r) { return normalizeDateString(r.date) === date; })
    .forEach(function (r) {
      var t = normalizeTimeString(r.startTime);
      hours[t] = { startTime: t, extra: true };
    });
  var reservations = readRows_("reservations").filter(function (r) {
    return normalizeDateString(r.date) === date;
  });
  return Object.keys(hours)
    .sort()
    .map(function (t) {
      var found = reservations.filter(function (r) { return normalizeTimeString(r.startTime) === t; })[0];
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
  var sh = getSs().getSheetByName(name);
  if (!sh && name === "news") {
    // お知らせタブは後から追加された機能なので、既存のシートでも
    // setup() をやり直さずに使えるよう、無ければここで作る（遅延作成）。
    sh = getSs().insertSheet(name);
    sh.appendRow(SHEETS[name]);
    return sh;
  }
  if (!sh) throw new Error("シートがありません: " + name + "（setup() を実行してください）");
  return sh;
}

function readRows_(name) {
  return readRowsWithRowNum_(name).map(function (r) {
    delete r._row;
    return r;
  });
}

// 行をオブジェクトで読む。date / startTime 列は、ここで正規化してから返す
// （シート側で Date 型に化けていても、以降の比較は文字列同士で一致する）。
function readRowsWithRowNum_(name) {
  var sh = sheet_(name);
  // 表示値で読む。getValues() だと時刻が Date 型で返り、タイムゾーン変換で
  // 9時間ずれることがある。表示値ならシートに見えている文字列そのまま。
  var values = sh.getDataRange().getDisplayValues();
  if (values.length < 2) return [];
  var head = values[0];
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var row = { _row: i + 1 };
    head.forEach(function (h, j) {
      var val = values[i][j];
      if (h === "date") val = normalizeDateString(val);
      if (h === "startTime") val = normalizeTimeString(val);
      row[h] = val;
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
  return Number(normalizeTimeString(timeStr).split(":")[0]);
}

/* ================= 正規化 ================= */

// 日付を "yyyy-MM-dd" にそろえる。
// Date 型、"2026-12-07"、"2026/12/7"、"2026-12-7"、日時文字列にも対応する。
function normalizeDateString(d) {
  if (d === null || d === undefined || d === "") return "";
  if (Object.prototype.toString.call(d) === "[object Date]") {
    return Utilities.formatDate(d, TZ, "yyyy-MM-dd");
  }
  var s = String(d).trim();
  var m = s.match(/^(\d{4})[-\/](\d{1,2})[-\/](\d{1,2})/);
  if (m) {
    return m[1] + "-" + ("0" + m[2]).slice(-2) + "-" + ("0" + m[3]).slice(-2);
  }
  return s;
}

// 時刻を "HH:mm" にそろえる。
// Date 型（シートが時刻セルを Date 化したもの）、"16:00"、"16:00:00"、
// "16"、数値の 16 にも対応する。
function normalizeTimeString(t) {
  if (t === null || t === undefined || t === "") return "";
  if (Object.prototype.toString.call(t) === "[object Date]") {
    return Utilities.formatDate(t, TZ, "HH:mm");
  }
  if (typeof t === "number") {
    return (t < 10 ? "0" : "") + t + ":00";
  }
  var s = String(t).trim();
  var m = s.match(/^(\d{1,2}):(\d{1,2})/);
  if (m) {
    return ("0" + m[1]).slice(-2) + ":" + ("0" + m[2]).slice(-2);
  }
  if (/^\d{1,2}$/.test(s)) {
    return ("0" + s).slice(-2) + ":00";
  }
  return s;
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}
