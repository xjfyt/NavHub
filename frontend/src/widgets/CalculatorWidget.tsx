import { useState } from "react";
import { calculate } from "./toolMath";
import type { WidgetProps } from "./types";
import {
  baseValues,
  elapsedDays,
  estimateTax,
  mortgage,
  radices,
} from "./calculatorMath";
import "./calculator.css";

const keys = [
  "C",
  "⌫",
  "%",
  "÷",
  "7",
  "8",
  "9",
  "×",
  "4",
  "5",
  "6",
  "-",
  "1",
  "2",
  "3",
  "+",
  "0",
  ".",
  "=",
];
const labels: Record<string, string> = {
  C: "清空",
  "⌫": "退格",
  "%": "求余",
  "×": "乘",
  "÷": "除",
  "=": "计算结果",
};
const normalize = (input: string) =>
  input
    .replaceAll("*", "×")
    .replaceAll("/", "÷")
    .replaceAll("−", "-")
    .replace(/\s/g, "");
function Keypad({ detail = false }: { detail?: boolean }) {
  const [expr, setExpr] = useState("");
  const [previous, setPrevious] = useState("");
  const [error, setError] = useState(false);
  function change(next: string) {
    setExpr(normalize(next).slice(0, 120));
    setPrevious("");
    setError(false);
  }
  function press(key: string) {
    if (key === "=") {
      if (!expr || previous) return;
      const answer = calculate(expr);
      if (answer === "Err") {
        setError(true);
        return;
      }
      setPrevious(expr + " =");
      setExpr(answer);
      setError(false);
    } else if (key === "C") change("");
    else if (key === "⌫") change(expr.slice(0, -1));
    else change((previous && /^[\d.]$/.test(key) ? "" : expr) + key);
  }
  return (
    <div className="calc-pad">
      <div className="calc-top">
        {!detail && <strong>计算器</strong>}
        <span role="status">{error ? "请检查算式或除数" : previous}</span>
      </div>
      <div className="calc-screen">
        <input
          aria-label="算式"
          placeholder="0"
          value={expr}
          maxLength={120}
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => change(e.target.value)}
          onFocus={(e) => {
            if (previous) e.target.select();
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter" || e.key === "=") {
              e.preventDefault();
              press("=");
            }
          }}
        />
        {!detail && (
          <>
            <button type="button" aria-label="清空" onClick={() => press("C")}>
              C
            </button>
            <button
              type="button"
              aria-label="计算结果"
              onClick={() => press("=")}
            >
              =
            </button>
          </>
        )}
      </div>
      <div className="calc-keys">
        {keys.map((key) => (
          <button
            type="button"
            key={key}
            className={
              key === "=" ? "calc-equals" : /[+×÷%-]/.test(key) ? "calc-op" : ""
            }
            title={labels[key]}
            onClick={() => press(key)}
          >
            {key}
          </button>
        ))}
      </div>
      {detail && <small>可输入算式并按回车计算。% 表示求余。</small>}
    </div>
  );
}

export const CalculatorWidget = (_props: WidgetProps = {}) => (
  <div className="desk-card calc-tile">
    <Keypad />
  </div>
);

function dateText(offset: number) {
  const d = new Date();
  d.setDate(d.getDate() + offset);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, "0"),
    String(d.getDate()).padStart(2, "0"),
  ].join("-");
}
function Dates() {
  const [start, setStart] = useState(() => dateText(0));
  const [end, setEnd] = useState(() => dateText(7));
  const days = elapsedDays(start, end);
  return (
    <div className="calc-fields">
      <label>
        起始日期
        <input
          type="date"
          value={start}
          onChange={(e) => setStart(e.target.value)}
        />
      </label>
      <label>
        结束日期
        <input
          type="date"
          value={end}
          onChange={(e) => setEnd(e.target.value)}
        />
      </label>
      <output>
        {days === null
          ? "请选择两个日期"
          : days === 0
            ? "同一天 · 0 天"
            : days > 0
              ? `相隔 ${days} 天`
              : `结束日期早 ${Math.abs(days)} 天`}
      </output>
      <small>按自然日计算，不计入起始日。</small>
    </div>
  );
}
function Bases() {
  const [base, setBase] = useState(10);
  const [text, setText] = useState("255");
  const values = baseValues(text, base);
  return (
    <div className="calc-fields">
      <label>
        输入进制
        <select value={base} onChange={(e) => setBase(Number(e.target.value))}>
          {radices.map((r) => (
            <option key={r} value={r}>
              {r} 进制
            </option>
          ))}
        </select>
      </label>
      <label>
        整数
        <input
          maxLength={129}
          value={text}
          spellCheck={false}
          onChange={(e) => setText(e.target.value)}
        />
      </label>
      <output>
        {values
          ? values.map(({ radix, value }) => (
              <span key={radix}>
                <small>{radix} 进制</small>
                <b>{value}</b>
              </span>
            ))
          : `请输入最多 128 位的 ${base} 进制整数`}
      </output>
      <small>支持正负整数，直接输入数字或 A 至 F，不带前缀。</small>
    </div>
  );
}
function Numeric({
  title,
  value,
  set,
}: {
  title: string;
  value: string;
  set: (v: string) => void;
}) {
  return (
    <label>
      {title}
      <input
        type="text"
        inputMode="decimal"
        autoComplete="off"
        maxLength={18}
        value={value}
        placeholder="请输入"
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
const yuan = new Intl.NumberFormat("zh-CN", {
  style: "currency",
  currency: "CNY",
});
function Loan() {
  const [principal, setPrincipal] = useState("");
  const [term, setTerm] = useState("");
  const [annual, setAnnual] = useState("");
  const result = mortgage(principal, annual, term);
  return (
    <div className="calc-fields">
      <Numeric title="贷款本金（元）" value={principal} set={setPrincipal} />
      <Numeric title="还款期数（月）" value={term} set={setTerm} />
      <Numeric title="固定年利率（%）" value={annual} set={setAnnual} />
      <output>
        {result ? (
          <>
            <span>
              <small>等额本息 · 月供</small>
              <b>{yuan.format(result.fixed)}</b>
            </span>
            <span>
              <small>等额本息 · 总利息</small>
              <b>{yuan.format(result.fixedInterest)}</b>
            </span>
            <span>
              <small>等额本金 · 首月</small>
              <b>{yuan.format(result.first)}</b>
            </span>
            <span>
              <small>等额本金 · 末月</small>
              <b>{yuan.format(result.last)}</b>
            </span>
            <span>
              <small>等额本金 · 总利息</small>
              <b>{yuan.format(result.decliningInterest)}</b>
            </span>
          </>
        ) : (
          "请输入正数本金、1 至 1200 个月及 0 至 100 的年利率。"
        )}
      </output>
      <small>
        按月等间隔还款估算，未计利率变化、手续费及提前还款。请以贷款合同和还款计划为准。
      </small>
    </div>
  );
}
function Tax() {
  const [taxable, setTaxable] = useState("");
  const [rate, setRate] = useState("");
  const [quick, setQuick] = useState("");
  const amount = estimateTax(taxable, rate, quick);
  return (
    <div className="calc-fields">
      <Numeric title="应纳税所得额（元）" value={taxable} set={setTaxable} />
      <Numeric title="适用税率（%）" value={rate} set={setRate} />
      <Numeric title="速算扣除数（元）" value={quick} set={setQuick} />
      <output>
        {amount === null ? (
          "请输入非负金额及 0 至 100 的适用税率。"
        ) : (
          <span>
            <small>估算应纳税额</small>
            <b>{yuan.format(amount)}</b>
          </span>
        )}
      </output>
      <small>
        请按同一计税期间填写扣除后的应税所得、适用税率和速算扣除数。未计算减免或已预缴税额，申报以税务机关核定为准。
      </small>
    </div>
  );
}

const panels = [
  ["普通计算", () => <Keypad detail />],
  ["日期间隔", Dates],
  ["进制", Bases],
  ["房贷估算", Loan],
  ["个税估算", Tax],
] as const;
export function CalculatorDetail(_props: WidgetProps = {}) {
  const [index, setIndex] = useState(0);
  return (
    <div className="calc-detail">
      <div className="calc-choices" role="group" aria-label="计算类型">
        {panels.map(([label], i) => (
          <button
            key={label}
            type="button"
            aria-pressed={i === index}
            onClick={() => setIndex(i)}
          >
            {label}
          </button>
        ))}
      </div>
      {panels.map(([label, Panel], i) => (
        <div key={label} hidden={i !== index}>
          <Panel />
        </div>
      ))}
    </div>
  );
}
