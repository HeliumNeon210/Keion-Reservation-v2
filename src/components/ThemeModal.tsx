import { THEMES } from "../services/theme";

interface Props {
  current: string;
  // 選んだら即反映して閉じる
  onSelect: (id: string) => void;
  onClose: () => void;
}

// テーマを選ぶ小さなモーダル。色見本（スウォッチ）から1つ選ぶ。
export default function ThemeModal({ current, onSelect, onClose }: Props) {
  return (
    <div className="stage" onClick={onClose}>
      <div className="modal narrow" onClick={(e) => e.stopPropagation()}>
        <button className="x" onClick={onClose} aria-label="閉じる">
          ×
        </button>
        <h2>テーマ</h2>
        <div className="msub">色を選ぶと、この端末の表示だけ変わります</div>
        <div className="themepanel">
          {THEMES.map((t) => (
            <button
              key={t.id}
              className={t.id === current ? "themeopt on" : "themeopt"}
              onClick={() => onSelect(t.id)}
            >
              <span
                className="themeswatch"
                style={{ background: t.accent }}
              />
              {t.name}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
