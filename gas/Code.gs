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
 * - ユーザー入力の文字列は sanitizeCell_ を通してからシートに書き、
 *   先頭の = + - @ による数式インジェクションを防ぐ。
 * - パスワード照合は CacheService で失敗回数を数え、失敗が溜まった対象は
 *   照合前に応答を遅らせて総当たりを防ぐ（遅延式。applyAuthDelay_ など）。
 *   ロックはしないので、正規の利用者が締め出されることはない。
 * - 失敗した操作も履歴に残す（照合失敗は authFailed、その他は failed）。
 *   どちらの detail にもパスワード類は入れない。
 * - 履歴の書き込みは失敗したら少し待って最大2回までやり直し、
 *   それでも失敗したら握りつぶして本来の操作を通す。握りつぶした
 *   事実は console.error で実行ログに残す（履歴シートには書けないため）。
 *   あわせてスクリプトプロパティ HISTORY_ALERT にアラートを残し、
 *   doGet の historyAlert として返して管理パネルに警告を出す。
 *   手動で消す手段は無く、警告は書き写しが成功したときにだけ消える。
 *   また、doGet / doPost のたびにアラートの履歴への書き写しを試みる
 *   （flushHistoryAlert_）。シートが回復していれば、誰かのアクセスの
 *   ついでに「記録漏れがあった」というエントリ（historyMissed）と
 *   して履歴に残り、アラートは自動で消える。
 *
 * シート構成:
 *   reservations    id, date, startTime, bandName, memberCount, groupId
 *   available_slots weekday, startTime            （毎週枠）
 *   extra_slots     date, startTime               （臨時枠）
 *   blocked_slots   date, startTime               （その日だけ消す）
 *   bands           bandName, password, memberCount, createdAt
 *   history         timestamp, action, actor, detail
 *   news            id, createdAt, text, author, official, important, expiresAt, title
 *                   （お知らせ。タブが無ければ初回アクセス時に自動で作る）
 *   feedback        id, createdAt, type, body, bandName, context, status
 *                   （要望・不具合報告。タブが無ければ初回利用時に自動作成する）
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
  news: ["id", "createdAt", "text", "author", "official", "important", "expiresAt", "title"],
  feedback: ["id", "createdAt", "type", "body", "bandName", "context", "status"],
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
  // 残っている履歴アラートがあれば、先に履歴への書き写しを試みる。
  // 成功すればアラートは消えるので、下の historyAlert も null になる。
  flushHistoryAlert_();
  return json_({
    ok: true,
    // 履歴の記録に失敗したアラート（無ければ null）。表示は管理パネル内だけ。
    historyAlert: readHistoryAlert_(),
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
    // 残っている履歴アラートがあれば、本来の処理の前に書き写しを試みる。
    flushHistoryAlert_();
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
      case "submitFeedback":
        result = submitFeedback_(req);
        break;
      case "admin":
        result = admin_(req);
        break;
      default:
        throw new Error("不明な action です: " + action);
    }
    return json_({ ok: true, result: result });
  } catch (err) {
    logFailedOperation_(req, err); // 失敗も履歴に残す（エラー自体はそのまま返す）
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
      memberCount: memberCount || band.memberCount,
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
      checkAdmin_(req.adminPasscode, "delete");
      actor = "管理者:" + String(req.adminName || "");
    } else {
      var bandName = String(req.bandName || "").trim();
      var band = findBand_(bandName);
      if (!band) throw new Error("バンドが登録されていません");
      verifyBandPassword_(band, String(req.password || ""), "delete");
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
          // 復元時に人数とまとめ予約の束ね直しができるよう、人数と groupId も残す
          memberCount:
            r.memberCount === "" || r.memberCount == null
              ? ""
              : Number(r.memberCount),
          groupId: String(r.groupId || ""),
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
    verifyBandPassword_(band, password, "reserve");
    return band;
  }
  appendRow_("bands", [bandName, password, memberCount || "", new Date()]);
  // 引き取り: 同じバンド名で入っている既存予約を、このバンドのものとして記録する
  var existing = readRows_("reservations").filter(function (r) {
    return String(r.bandName) === bandName;
  });
  logHistory_("registerBand", bandName, {
    claimedReservations: existing.map(function (r) { return String(r.id); }),
    memberCount: memberCount || "",
  });
  return { bandName: bandName, password: password, memberCount: memberCount || "" };
}

// バンドのパスワード照合（総当たり対策つき）。
// 失敗が溜まっているバンドは照合前に遅延がかかるが、正しいパスワードは
// いつでも通る。間違えれば失敗として履歴に残し、合っていればリセットする。
// context は履歴に残す文脈（"reserve" / "delete" など、操作の種類）。
function verifyBandPassword_(band, password, context) {
  var key = authFailKey_("band", String(band.bandName));
  applyAuthDelay_(key);
  if (String(band.password) !== String(password)) {
    noteAuthFailure_(key);
    logAuthFailure_(String(band.bandName), context);
    throw authError_("パスワードが違います");
  }
  clearAuthFailures_(key);
}

/* ================= 認証の総当たり対策 ================= */

// 遅延式: パスワード・パスコードの照合に連続で失敗した対象について、
// 照合の前に Utilities.sleep で応答を遅らせる。失敗回数が増えるほど
// 遅延は伸び（上限あり）、総当たりは時間的に成立しなくなる。
// ロック（正しいパスワードでも拒否）はしないので、正規の利用者が
// 嫌がらせで締め出されることはない。成功するとカウントはリセットされる。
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
// パスワード類は絶対に入れない。記録自体の失敗で本来の認証エラーを
// 潰さないよう、例外は飲む。
function logAuthFailure_(actor, context) {
  try {
    logHistory_("authFailed", actor, { context: String(context || "") });
  } catch (ignore) {}
}

// 照合失敗のエラーに印を付ける。doPost 側の汎用 "failed" 記録で、
// authFailed として記録済みのものを二重に残さないための印。
function authError_(message) {
  var err = new Error(message);
  err.authFailedLogged = true;
  return err;
}

/* ================= お知らせ ================= */

// news シートのヘッダー行に、SHEETS.news の列がすべて揃っているか確認し、
// 足りない列名を行1の空き位置（既存ヘッダーの後ろ）に追加する。
// readRows_ はシート実物のヘッダー行で列を対応付けるため、列が無いと
// その項目（例: 後から追加した title）が読み取れない。title 追加以前に
// 作られた既存シートでも、既存行のデータを壊さずに移行するための処理。
function ensureNewsHeaders_(sh) {
  var last = sh.getLastColumn();
  var head =
    last > 0
      ? sh
          .getRange(1, 1, 1, last)
          .getValues()[0]
          .map(function (v) {
            return String(v);
          })
      : [];
  var missing = SHEETS.news.filter(function (h) {
    return head.indexOf(h) < 0;
  });
  if (!missing.length) return;
  sh.getRange(1, head.length + 1, 1, missing.length).setValues([missing]);
}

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
    title: String(r.title || ""),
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

// サイト運営者パスコードの照合。共有の管理者パスコードとは別に、
// スクリプトプロパティ SITE_ADMIN_PASSCODE で持つ（サイト運営者だけが知る）。
// 「サイト運営者」名義の投稿・削除にだけ要求する。総当たり対策として
// 遅延式カウント（キー: siteAdmin）と authFailed の履歴記録の対象にする。
function checkSiteAdmin_(passcode, context) {
  var expected = PropertiesService.getScriptProperties().getProperty("SITE_ADMIN_PASSCODE");
  if (!expected) {
    throw new Error("サイト運営者パスコードが未設定です（スクリプトプロパティ SITE_ADMIN_PASSCODE）");
  }
  var key = authFailKey_("siteAdmin", "");
  applyAuthDelay_(key);
  if (String(passcode || "") !== expected) {
    noteAuthFailure_(key);
    logAuthFailure_("サイト運営者", context);
    throw authError_("サイト運営者パスコードが違います");
  }
  clearAuthFailures_(key);
}

/* ================= 要望・不具合報告 ================= */

var FEEDBACK_TYPES = ["要望", "不具合・エラー", "その他"];
var FEEDBACK_STATUSES = ["未対応", "対応済み"];
var FEEDBACK_BODY_MAX = 1000;
var FEEDBACK_CONTEXT_MAX = 2000;

// シートが無ければ見出し行つきで作る（遅延作成）。
// feedback のように後から増えたタブは、setup() を再実行しなくても
// 初回利用時に自動で用意できるようにする。
function ensureSheet_(name) {
  var sh = getSs().getSheetByName(name);
  if (!sh) {
    sh = getSs().insertSheet(name);
    sh.appendRow(SHEETS[name]);
  }
  return sh;
}

// 要望・不具合報告の投稿。誰でも送れるよう認証なし。
// type と body は必須で検証する。bandName / context は任意。
// context はエラー報告の文脈（JSON文字列）で、長すぎる場合は切り詰める
// （報告の導線を壊さないため、エラーにはしない）。
// 保存は共通の書き込み経路 appendRow_ を通す。
function submitFeedback_(req) {
  var type = String(req.type || "");
  if (FEEDBACK_TYPES.indexOf(type) < 0) {
    throw new Error("種別が不正です: " + type);
  }
  var body = String(req.body || "").trim();
  if (!body) throw new Error("内容が空です");
  if (body.length > FEEDBACK_BODY_MAX) {
    throw new Error("内容は" + FEEDBACK_BODY_MAX + "字までで入力してください");
  }
  var bandName = String(req.bandName || "").trim();
  var context = String(req.context || "");
  if (context.length > FEEDBACK_CONTEXT_MAX) {
    context = context.slice(0, FEEDBACK_CONTEXT_MAX);
  }
  ensureSheet_("feedback");
  var id = Utilities.getUuid();
  appendRow_("feedback", [
    id,
    Utilities.formatDate(new Date(), TZ, "yyyy/MM/dd HH:mm:ss"),
    type,
    body,
    bandName,
    context,
    "未対応",
  ]);
  return { id: id };
}

/* ================= 管理者 ================= */

function checkAdmin_(passcode, context) {
  var expected = PropertiesService.getScriptProperties().getProperty("ADMIN_PASSCODE");
  if (!expected) throw new Error("管理者パスコードが未設定です（スクリプトプロパティ ADMIN_PASSCODE）");
  var key = authFailKey_("admin", "");
  applyAuthDelay_(key);
  // サイト運営者は管理者の上位互換なので、サイト運営者パスコードでも通す
  if (String(passcode) !== expected && !passcodeMatches_("SITE_ADMIN_PASSCODE", passcode)) {
    noteAuthFailure_(key);
    logAuthFailure_("管理者", context);
    throw authError_("管理者パスコードが違います");
  }
  clearAuthFailures_(key);
}

// パスコードがスクリプトプロパティの期待値と一致するかだけを返す
// （エラーは投げない・未設定なら false）。ログイン時の役割判定に使う。
function passcodeMatches_(propName, passcode) {
  var expected = PropertiesService.getScriptProperties().getProperty(propName);
  if (!expected) return false;
  return String(passcode || "") === expected;
}

// 管理者ログインの照合。入室の時点でパスコードを照合し、どちらの
// パスコードに一致したかで役割（role）を決める:
//   サイト運営者パスコード → "siteAdmin"（管理者の機能も全部使える上位互換）
//   管理者パスコード       → "admin"
// どちらにも一致しなければエラーにし、入室させない（従来の
// 「間違ったパスコードでも入室できてしまう」制限はこれで解消）。
// 総当たり対策として、ログイン専用のキー（adminLogin）で遅延式
// カウントと authFailed の履歴記録を行う。正しいパスコードは
// 遅延がかかっても必ず通る。パスコード自体は履歴に残さない。
function verifyAdminLogin_(req) {
  var passcode = String(req.adminPasscode || "");
  var name = String(req.adminName || "").trim();
  var key = authFailKey_("adminLogin", "");
  applyAuthDelay_(key);
  var role = "";
  if (passcodeMatches_("SITE_ADMIN_PASSCODE", passcode)) role = "siteAdmin";
  else if (passcodeMatches_("ADMIN_PASSCODE", passcode)) role = "admin";
  if (!role) {
    noteAuthFailure_(key);
    logAuthFailure_(name || "管理者", "adminLogin");
    throw authError_("パスコードが違います");
  }
  clearAuthFailures_(key);
  logHistory_("adminLogin", role === "siteAdmin" ? "サイト運営者" : "管理者:" + name, {
    role: role,
  });
  return { role: role };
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
//     restoreReservations {items: [{date, startTime, bandName, memberCount, groupId}]}
//       … 削除した予約の復元。items は削除履歴の detail.removed から組み立てる
//     addNews {text, official, important, expiresAt, siteAdminPasscode} … お知らせ投稿
//     deleteNews {id, siteAdminPasscode} … お知らせ削除（公式分はサイト運営者パスコード必須）
//     listNews … お知らせ全件（期限切れ含む）を新しい順で返す
//     listFeedback … 要望・報告の最新100件を新しい順で返す（サイト運営者専用）
//     setFeedbackStatus {id, status} … 要望・報告の対応状況を切り替える（サイト運営者専用）
//     deleteFeedback {id} … 要望・報告を削除する（サイト運営者専用）
//     verifyLogin … ログイン照合。パスコードがどちらのものかで役割
//       （"admin" / "siteAdmin"）を返す。admin_ の冒頭で分岐し、
//       通常の管理者照合は通さない
function admin_(req) {
  var op = req.op;
  // ログイン照合は、役割（管理者／サイト運営者）を決めるための操作なので
  // 通常の管理者照合は通さない。照合・総当たり対策・履歴記録は
  // verifyAdminLogin_ が行い、ここでの共通の履歴記録も対象外にする。
  if (op === "verifyLogin") {
    var login = verifyAdminLogin_(req);
    return { op: op, role: login.role };
  }
  checkAdmin_(req.adminPasscode, "admin:" + String(op || ""));
  // 要望・報告の閲覧・対応・削除はサイト運営者専用。上の checkAdmin_ で
  // どちらかのパスコードであることは確認済みなので、ログイン時の役割判定と
  // 同じ passcodeMatches_ でサイト運営者パスコードかどうかだけを判定する。
  if (op === "listFeedback" || op === "setFeedbackStatus" || op === "deleteFeedback") {
    if (!passcodeMatches_("SITE_ADMIN_PASSCODE", req.adminPasscode)) {
      throw new Error("この操作はサイト運営者専用です");
    }
  }
  var actor = "管理者:" + String(req.adminName || "");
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
      sheet_("bands").getRange(target._row, 2).setValue(sanitizeCell_(String(req.newPassword || "")));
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
    case "restoreReservations":
      result.restoredIds = restoreReservations_(req);
      break;
    case "addNews": {
      var text = String(req.text || "").trim();
      if (!text) throw new Error("お知らせの本文が空です");
      if (text.length > 200) throw new Error("お知らせは200字以内にしてください");
      var official = req.official === true || String(req.official) === "true";
      var important = req.important === true || String(req.important) === "true";
      if (official) checkSiteAdmin_(req.siteAdminPasscode, "news");
      var title = String(req.title || "").trim();
      if (title.length > 50) throw new Error("タイトルは50字以内にしてください");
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
        official ? "サイト運営者" : String(req.adminName || ""),
        official,
        important,
        expiresAt,
        title,
      ]);
      result.newsId = newsId;
      break;
    }
    case "deleteNews": {
      var nrows = readRowsWithRowNum_("news");
      var ntarget = nrows.filter(function (r) { return String(r.id) === String(req.id); })[0];
      if (!ntarget) throw new Error("お知らせが見つかりません");
      // 公式のお知らせは、投稿と同じくサイト運営者パスコードがないと消せない
      if (String(ntarget.official).toLowerCase() === "true") {
        checkSiteAdmin_(req.siteAdminPasscode, "news");
      }
      sheet_("news").deleteRow(ntarget._row);
      break;
    }
    case "listNews":
      result.news = readNews_();
      break;
    case "listFeedback": {
      ensureSheet_("feedback");
      var frows = readRows_("feedback");
      result.feedback = frows
        .slice(-100)
        .reverse()
        .map(function (r) {
          return {
            id: String(r.id || ""),
            createdAt: String(r.createdAt || ""),
            type: String(r.type || ""),
            body: String(r.body || ""),
            bandName: String(r.bandName || ""),
            context: String(r.context || ""),
            status: String(r.status || ""),
          };
        });
      break;
    }
    case "setFeedbackStatus": {
      var newStatus = String(req.status || "");
      if (FEEDBACK_STATUSES.indexOf(newStatus) < 0) {
        throw new Error("status が不正です: " + newStatus);
      }
      ensureSheet_("feedback");
      var frows2 = readRowsWithRowNum_("feedback");
      var ftarget = frows2.filter(function (r) { return String(r.id) === String(req.id); })[0];
      if (!ftarget) throw new Error("要望・報告が見つかりません");
      var statusCol = SHEETS.feedback.indexOf("status") + 1;
      sheet_("feedback").getRange(ftarget._row, statusCol).setValue(newStatus);
      result.status = newStatus;
      break;
    }
    case "deleteFeedback": {
      ensureSheet_("feedback");
      var frows3 = readRowsWithRowNum_("feedback");
      var ftarget3 = frows3.filter(function (r) { return String(r.id) === String(req.id); })[0];
      if (!ftarget3) throw new Error("要望・報告が見つかりません");
      sheet_("feedback").deleteRow(ftarget3._row);
      break;
    }
    default:
      throw new Error("不明な op です: " + op);
  }
  // 履歴にパスコード類（現在のもの・新しいもの・バンドの新しいパスワード・
  // サイト運営者パスコード）は残さない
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

// 削除した予約の復元。items は削除履歴の detail.removed から組み立てたもの。
// 全枠が「存在して空いている」ことを先に確認し、1つでも埋まっていれば
// 全体を中止する（部分的に復元されて状態がちぐはぐになるのを防ぐ）。
// 履歴への記録は admin_ 側の共通処理（admin:restoreReservations）が行う。
// バンドが既に削除されていても、予約行はバンド名の文字列を持つだけなので
// 復元自体は許可する（bands に無いことをエラーにはしない）。
function restoreReservations_(req) {
  var items = req.items || [];
  if (!items.length) throw new Error("復元する予約が選ばれていません");
  var normalized = items.map(function (it) {
    var date = normalizeDateString(it && it.date);
    var startTime = normalizeTimeString(it && it.startTime);
    var bandName = String((it && it.bandName) || "").trim();
    if (!date) throw new Error("復元する予約の日付が不正です");
    if (!startTime || hourStr_(hourOf_(startTime)) !== startTime) {
      throw new Error("復元する予約の時刻が不正です: " + startTime);
    }
    if (!bandName) throw new Error("復元する予約のバンド名が空です");
    return {
      date: date,
      startTime: startTime,
      bandName: bandName,
      memberCount: checkMemberCount_(it.memberCount),
      groupId: String(it.groupId || ""),
    };
  });
  // 同じ枠が重なっていたら弾く
  var seen = {};
  normalized.forEach(function (it) {
    var key = it.date + " " + it.startTime;
    if (seen[key]) {
      throw new Error("復元する枠が重複しています: " + it.date + " " + it.startTime);
    }
    seen[key] = true;
  });

  var lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    // 日付ごとに枠を合成して、全部空いているか先に確認する
    var byDate = {};
    normalized.forEach(function (it) {
      if (!byDate[it.date]) byDate[it.date] = computeSlots_(it.date);
    });
    var notOpen = [];
    var taken = [];
    normalized.forEach(function (it) {
      var slot = byDate[it.date].filter(function (s) {
        return s.startTime === it.startTime;
      })[0];
      if (!slot) notOpen.push(it.date + " " + it.startTime);
      else if (slot.reservation) taken.push(it.date + " " + it.startTime);
    });
    if (notOpen.length) {
      throw new Error("その時間は予約可能枠ではありません: " + notOpen.join(", "));
    }
    if (taken.length) {
      throw new Error(
        "すでに予約が入っているため復元できません: " + taken.join(", ")
      );
    }

    // groupId が無い分は、今回の復元分を1つのまとめ予約として束ねる
    var fallbackGroupId = Utilities.getUuid();
    return normalized.map(function (it) {
      var id = Utilities.getUuid();
      appendRow_("reservations", [
        id,
        it.date,
        it.startTime,
        it.bandName,
        it.memberCount,
        it.groupId || fallbackGroupId,
      ]);
      return id;
    });
  } finally {
    lock.releaseLock();
  }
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
  }
  if (!sh) throw new Error("シートがありません: " + name + "（setup() を実行してください）");
  // 既存の news シートに後付けの列（title）が無い場合はヘッダーを補う。
  if (name === "news") ensureNewsHeaders_(sh);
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
  sheet_(name).appendRow(values.map(sanitizeCell_));
}

// シートへ書く文字列の無害化（数式インジェクション対策）。
// 先頭が = + - @ の文字列は、シートが数式として解釈してしまうため、
// 先頭に ' を付けて「文字列」として書く。' 自体で始まる文字列も同様
// （そのままだと ' がテキスト指定の印として消費され、値が変わってしまう）。
// 付けた ' はシート側で印として消費され、セルに残る値・表示値は元の文字列と
// 一致するので、読み取り側（getDisplayValues）の比較には影響しない。
function sanitizeCell_(v) {
  if (typeof v !== "string" || v === "") return v;
  var c = v.charAt(0);
  if (c === "=" || c === "+" || c === "-" || c === "@" || c === "'") {
    return "'" + v;
  }
  return v;
}

function logHistory_(action, actor, detail) {
  // 時刻は日本時間の文字列で記録する（Date のままだとシート側の表示がずれるため）
  var ts = Utilities.formatDate(new Date(), TZ, "yyyy/MM/dd HH:mm:ss");
  var row = [ts, action, actor, JSON.stringify(detail || {})];
  // 書き込みに失敗したら少し待って最大2回までやり直す。
  // それでも失敗したら例外は握りつぶして本来の操作を通す
  // （履歴のために本体機能を止めない）。握りつぶした事実は、
  // 履歴シートには書けないので実行ログに逃がす
  // （detail は載せない。パスコード類を含めないため）。
  var waits = [300, 1000];
  for (var attempt = 0; ; attempt++) {
    try {
      appendRow_("history", row);
      return;
    } catch (e) {
      if (attempt >= waits.length) {
        console.error(
          "履歴の書き込みに失敗しました: action=" + action +
          " actor=" + actor +
          " error=" + (e && e.message ? e.message : e)
        );
        saveHistoryAlert_(action, actor, e);
        return;
      }
      Utilities.sleep(waits[attempt]);
    }
  }
}

/* ================= 履歴アラート ================= */

// 履歴の書き込みがリトライ上限まで失敗した事実を残す置き場所。
// 履歴シート自体には書けないので、スクリプトプロパティに分けて持つ。
// doGet の応答（historyAlert）に載せて管理パネルに警告を出し、
// 手動で消す手段は無く、書き写し（flushHistoryAlert_）が成功した
// ときにだけ消える。
var HISTORY_ALERT_KEY = "HISTORY_ALERT";

// アラートを保存する。既存のアラートがあれば count を積み増し、
// at / action / actor / error は最新の失敗で上書きする。
// detail は持たないので、パスコード類が混ざることはない。
// 保存自体の失敗で本来の操作を潰さないよう、例外は飲んで実行ログに逃がす。
function saveHistoryAlert_(action, actor, err) {
  try {
    var prev = readHistoryAlert_();
    var alert = {
      at: Utilities.formatDate(new Date(), TZ, "yyyy/MM/dd HH:mm:ss"),
      action: String(action || ""),
      actor: String(actor || ""),
      error: String(err && err.message ? err.message : err).slice(0, 300),
      count: (prev && Number(prev.count) ? Number(prev.count) : 0) + 1,
    };
    PropertiesService.getScriptProperties().setProperty(
      HISTORY_ALERT_KEY,
      JSON.stringify(alert)
    );
  } catch (e) {
    console.error(
      "履歴アラートの保存にも失敗しました: " +
        (e && e.message ? e.message : e)
    );
  }
}

// アラートを読む。無ければ null。壊れていたら null として扱う。
function readHistoryAlert_() {
  var raw = PropertiesService.getScriptProperties().getProperty(HISTORY_ALERT_KEY);
  if (!raw) return null;
  try {
    var parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return {
      at: String(parsed.at || ""),
      action: String(parsed.action || ""),
      actor: String(parsed.actor || ""),
      error: String(parsed.error || ""),
      count: Number(parsed.count) || 1,
    };
  } catch (e) {
    return null;
  }
}

// アラートを消す（flushHistoryAlert_ が書き写し成功時に呼ぶ）。
function clearHistoryAlert_() {
  PropertiesService.getScriptProperties().deleteProperty(HISTORY_ALERT_KEY);
}

// 残っているアラートを履歴へ書き写す（フラッシュ）。
// doGet / doPost のたびに呼ばれ、シートが回復していれば、誰かの
// アクセスのついでにアラートが履歴へ移り、警告は自然に消える。
// 書き写したエントリは action = "historyMissed" とし、detail に
// 元のアラート（at / action / actor / error / count）をそのまま残す。
// パスコード類はアラート自体が持たないので、混ざることはない。
// 書き写しは logHistory_ を経由しない。logHistory_ は失敗時に
// saveHistoryAlert_ を呼ぶため、書き写し自体の失敗でアラートが
// 上書き・増加してしまう。ここでは appendRow_ を直接使い、
// 成功したときだけアラートを消す。失敗したらアラートはそのまま
// 残し、次回のアクセスで再試行する。
// 本来の処理の邪魔をしないよう、例外はすべて握りつぶす。
function flushHistoryAlert_() {
  try {
    var alert = readHistoryAlert_();
    if (!alert) return;
    var ts = Utilities.formatDate(new Date(), TZ, "yyyy/MM/dd HH:mm:ss");
    appendRow_("history", [
      ts,
      "historyMissed",
      String(alert.actor || ""),
      JSON.stringify({
        at: alert.at,
        action: alert.action,
        actor: alert.actor,
        error: alert.error,
        count: alert.count,
      }),
    ]);
    // 書き写しの最中に新しい失敗が積まれていたら、それは消さない。
    var after = readHistoryAlert_();
    if (
      after &&
      after.at === alert.at &&
      after.action === alert.action &&
      after.count === alert.count
    ) {
      clearHistoryAlert_();
    }
  } catch (e) {
    // 書き写しに失敗したらアラートは残す（次回再試行）。
    // ここでは saveHistoryAlert_ を呼ばない（count を増やさない）。
  }
}

// 失敗した操作を履歴に残す（doPost の catch から呼ぶ）。
// パスワード照合の失敗は照合地点で authFailed として記録済みなので、
// 印（authFailedLogged）の付いたエラーは二重に残さない。
// detail は操作の種類とエラーメッセージだけ。パスワード類は入れない。
// 記録自体の失敗で本来のエラーを潰さないよう、例外は飲む。
function logFailedOperation_(req, err) {
  try {
    if (err && err.authFailedLogged) return;
    if (!req) return;
    var actor = "";
    if (req.action === "admin" || req.adminPasscode) {
      actor = "管理者:" + String(req.adminName || "");
    } else if (req.bandName) {
      actor = String(req.bandName).trim();
    }
    var detail = {
      action: String(req.action || ""),
      error: String(err && err.message ? err.message : err),
    };
    if (req.action === "admin") detail.op = String(req.op || "");
    logHistory_("failed", actor, detail);
  } catch (ignore) {}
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
