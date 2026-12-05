import { useState } from "react";

// 管理者モードに入るための入力モーダル。
// パスコードは全管理者で共有する1つ。名前は操作履歴に残すための自己申告。
// パスコードの正しさは GAS 側で操作のたびに確認される（ここでは照合しない）。
interface Props {
  onEnter: (passcode: string, name: string) => void;
  onClose: () => void;
}

export default function AdminLogin({ onEnter, onClose }: Props) {
  const [passcode, setPasscode] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const submit = () => {
    if (passcode === "" || name.trim() === "") {
      setError("パスコードと名前の両方を入力してください");
      return;
    }
    onEnter(passcode, name.trim());
  };

  return (
    <div className="stage" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>管理者モード</h2>
        <div className="msub">枠の管理やバンドの管理ができます</div>

        <label className="f">管理者パスコード</label>
        <input
          type="password"
          placeholder="共有パスコードを入力"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
        />
        <label className="f">あなたの名前</label>
        <input
          type="text"
          placeholder="操作履歴に残ります"
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
        <div className="hint">
          パスコードが違うと、操作したときにエラーになります
        </div>
        {error && <div className="err">{error}</div>}
        <button className="submit" onClick={submit}>
          管理者モードに入る
        </button>
      </div>
    </div>
  );
}
