// 管理者モードの状態（共有パスコード＋操作者の名前）。
// 仕様決定: 管理者は顧問と生徒の役職者が兼務し、パスコードは全員で共有する。
// 誰が操作したかは、入るときに入力した名前を履歴に残すことで分かるようにする。
// sessionStorage に保持するので、タブを閉じれば管理者モードも終わる。
export interface AdminSession {
  passcode: string;
  name: string;
}

const KEY = "keion-admin";

export function loadAdminSession(): AdminSession | null {
  try {
    const raw = sessionStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as AdminSession;
    if (!parsed.passcode || !parsed.name) return null;
    return parsed;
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
