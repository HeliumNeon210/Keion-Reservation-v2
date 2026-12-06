// 管理者モードの状態（パスコード＋操作者の名前＋役割）。
// 仕様決定: 管理者は顧問と生徒の役職者が兼務し、パスコードは全員で共有する。
// 誰が操作したかは、入るときに入力した名前を履歴に残すことで分かるようにする。
// 役割（role）はログイン時に GAS 側で照合して決まる: 入力したパスコードが
// 管理者用なら "admin"、サイト管理者用なら "siteAdmin"（管理者の上位互換）。
// sessionStorage に保持するので、タブを閉じれば管理者モードも終わる。
export type AdminRole = "admin" | "siteAdmin";

export interface AdminSession {
  passcode: string;
  name: string;
  role: AdminRole;
}

const KEY = "keion-admin";

export function loadAdminSession(): AdminSession | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminSession;
    if (!parsed.passcode || !parsed.name) return null;
    // role が無い（旧形式の）セッションは、権限の狭い "admin" として扱う
    return {
      passcode: parsed.passcode,
      name: parsed.name,
      role: parsed.role === "siteAdmin" ? "siteAdmin" : "admin",
    };
  } catch {
    return null;
  }
}

export function saveAdminSession(session: AdminSession): void {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(session));
  } catch {
    // 保存できなくても、その画面を開いている間は使える
  }
}

export function clearAdminSession(): void {
  try {
    sessionStorage.removeItem(KEY);
  } catch {
    // 何もしない
  }
}
