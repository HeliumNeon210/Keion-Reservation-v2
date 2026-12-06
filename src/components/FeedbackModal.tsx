import { useState } from "react";
import type { FeedbackContext, FeedbackType } from "../types";
import { submitFeedback } from "../services/api";

const TYPES: FeedbackType[] = ["要望", "不具合・エラー", "その他"];

interface Props {
  // エラー報告の導線から開いたときは種別と文脈が入っている。
  // フッターのボタンから開いたときは両方 null（手動の要望）。
  initialType: FeedbackType | null;
  context: FeedbackContext | null;
  // 端末に保存済みのバンド名（あればバンド名欄の初期値にする）
  savedBandName: string;
  onClose: () => void;
}

// 要望・不具合報告のフォーム。
// エラー画面の「管理者に報告する」から開くと、エラーの文脈（操作名・
// メッセージ・パラメータ概要・発生時刻・ブラウザ情報）が自動で付き、
// 種別は「不具合・エラー」になる。本人はひとこと添えるだけで送れる。
export default function FeedbackModal({
  initialType,
  context,
  savedBandName,
  onClose,
}: Props) {
  const [type, setType] = useState<FeedbackType>(
    initialType ?? (context ? "不具合・エラー" : "要望")
  );
  const [body, setBody] = useState("");
  const [bandName, setBandName] = useState(savedBandName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  const submit = async () => {
    if (body.trim() === "") {
      setError("内容を入力してください");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await submitFeedback({
        type,
        body: body.trim(),
        bandName: bandName.trim(),
        context: context ? JSON.stringify(context) : "",
      });
      setSent(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "送信に失敗しました");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stage top" onClick={onClose}>
      <div className="modal" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>要望・不具合報告</h2>
        <div className="msub">サイト管理者へ送られます</div>

        {sent ? (
          <>
            <div className="okmsg big">
              送信しました。ありがとうございます。
            </div>
            <button className="submit" onClick={onClose}>
              閉じる
            </button>
          </>
        ) : (
          <>
            {context && (
              <div className="ctxbox">
                <div className="ctxtitle">エラーの情報が自動で含まれます</div>
                <div className="ctxdetail">
                  操作：{context.operation} ／ {context.message}
                </div>
                {context.params && (
                  <div className="ctxdetail">{context.params}</div>
                )}
                <div className="ctxdetail">発生：{context.at}</div>
              </div>
            )}
            <label className="f">種別</label>
            <select
              value={type}
              onChange={(e) => setType(e.target.value as FeedbackType)}
              aria-label="種別"
            >
              {TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
            <label className="f">内容</label>
            <textarea
              rows={5}
              maxLength={1000}
              placeholder={
                context
                  ? "状況をひとこと添えてください（何をしていたら出たか、など）"
                  : "要望や気づいたことを書いてください"
              }
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
            <label className="f">バンド名・名前・学年（任意）</label>
            <input
              type="text"
              placeholder="例：〇〇バンド／名前（2年）"
              value={bandName}
              onChange={(e) => setBandName(e.target.value)}
            />
            <div className="hint">バンド名でも、個人の名前＋学年でもOK</div>
            {error && <div className="err">{error}</div>}
            <button className="submit" onClick={submit} disabled={busy}>
              {busy ? "送信中…" : "送信する"}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
