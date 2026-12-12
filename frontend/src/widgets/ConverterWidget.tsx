import { useState } from "react";
import { UNITS, convertValue } from "./unitConversion";

export function ConverterWidget() {
  const [family, setFamily] = useState("长度");
  const [value, setValue] = useState("1");
  const [from, setFrom] = useState(0);
  const [to, setTo] = useState(1);
  const units = UNITS[family];
  const output = convertValue(value, units[from], units[to]);
  const options = units.map((u, i) => (
    <option key={u.symbol} value={i}>
      {u.symbol}
    </option>
  ));
  return (
    <div className="desk-card desk-converter">
      <div className="dc-layout">
        <div className="dc-head">
          <strong>单位换算</strong>
          <select
            aria-label="换算类型"
            value={family}
            onChange={(e) => {
              setFamily(e.target.value);
              setFrom(0);
              setTo(1);
            }}
          >
            {Object.keys(UNITS).map((name) => (
              <option key={name}>{name}</option>
            ))}
          </select>
        </div>
        <div className="dc-field">
          <input
            value={value}
            onChange={(e) => setValue(e.target.value)}
            inputMode="decimal"
            aria-label="待换算数值"
            placeholder="0"
          />
          <select
            value={from}
            aria-label="原单位"
            onChange={(e) => setFrom(Number(e.target.value))}
          >
            {options}
          </select>
        </div>
        <button
          className="dc-swap"
          aria-label="交换单位"
          onClick={() => {
            setFrom(to);
            setTo(from);
            if (output) setValue(output);
          }}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            stroke="currentColor"
            strokeWidth="2"
            fill="none"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden
          >
            <path d="M4 8h16l-4-4M20 16H4l4 4" />
          </svg>
        </button>
        <div className="dc-field">
          <input
            readOnly
            value={output}
            placeholder="—"
            aria-label="换算结果"
            onFocus={(e) => e.currentTarget.select()}
          />
          <select
            value={to}
            aria-label="目标单位"
            onChange={(e) => setTo(Number(e.target.value))}
          >
            {options}
          </select>
        </div>
      </div>
    </div>
  );
}
