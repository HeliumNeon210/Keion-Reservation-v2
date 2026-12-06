import { useState } from "react";
import type { AdminSession } from "../services/admin";
import { verifyAdminLogin } from "../services/api";

// 管理者モードに入るための入力モーダル。
// パスコードはこの場で GAS 側に照合し、どちらのパスコードに一致したかで
// 役割が決まる（管理者パスコード → 管理者、サイト管理者パスコード →
// サイト管理者）。どちらにも一致しなければエラーになり、入室できない。
// 名前は操作履歴に残すための自己申告。
// 照合に失敗が続くと GAS 側の総当たり対策で応答が遅れることがあるため、
// 照合中は処理中表示を出す。
interface Props {
  onEnter: (session: AdminSession) => void;
  onClose: () => void;
}

export default function AdminLogin({ onEnter, onClose }: Props) {
  const [passcode, setPasscode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (passcode === "" || name.trim() === "") {
      setError("パスコードと名前の両方を入力してください");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const res = await verifyAdminLogin({
        passcode,
        name: name.trim(),
      });
      onEnter({ passcode, name: name.trim(), role: res.role });
    } catch (e) {
      setError(e instanceof Error ? e.message : "ログインに失敗しました");
      setBusy(false);
    }
  };

  return (
    <div className="stage" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>管理者モード</h2>
        <div className="msub">枠の管理やバンドの管理ができます</div>

        <label className="f">パスコード</label>
        <input
          type="password"
          placeholder="管理者またはサイト管理者のパスコード"
          value={passcode}
          disabled={busy}
          onChange={(e) => setPasscode(e.target.value)}
        />
        <label className="f">あなたの名前</label>
        <input
          type="text"
          placeholder="操作履歴に残ります"
          value={name}
          disabled={busy}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="hint">
          パスコードはこの場で確認します。サイト管理者パスコードで入ると、サイト管理者として扱われます
        </div>
        {error && <div className="err">{error}</div>}
        <button className="submit" onClick={submit} disabled={busy}>
          {busy ? "確認中…" : "管理者モードに入る"}
        </button>
      </div>
    </div>
  );
}
