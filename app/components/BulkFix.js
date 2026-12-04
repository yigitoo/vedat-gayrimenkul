"use client";

import { useState } from "react";
import { CheckCircle, WarningCircle } from "@phosphor-icons/react";
import { SheetFrame } from "./Sheets";
import MoneyField from "./MoneyField";
import { apiRequest, formatCurrency, parseMoney } from "../lib/client";

const MONTH_SHORT = ["Oca", "Şub", "Mar", "Nis", "May", "Haz", "Tem", "Ağu", "Eyl", "Eki", "Kas", "Ara"];
const MONTH_LONG = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

/* Toplu düzelt: yanlış girilmiş kira tutarını ve ay kayıtlarını tek adımda
   düzeltir. Seçilen ayların eski kayıtları silinir, her aya yazılan tutarda
   tek kayıt düşer. Varsayılan seçim: kaydı olan ya da sözleşme içindeki
   aylar, bu ay hariç (bu ayı kendin işaretlersin). */
/* Kutular kira yılına göre dizilir (ör. Ara 26 … Kas 27); her kutu kendi
   yılını taşır. Seçim "yıl-ay" anahtarlarıyla tutulur, istek { periods }. */
const keyOf = (cell) => (cell.year || 0) + "-" + cell.month;

export default function BulkFixSheet({ row, year, currentMonth, token, onClose, onDone }) {
  const isThisYear = year === new Date().getFullYear();
  const isNow = (cell) => cell.isCurrent || (!cell.year && isThisYear && cell.month === currentMonth);
  const [amountInput, setAmountInput] = useState(String(row.rentAmount || ""));
  const [months, setMonths] = useState(() =>
    row.months
      .filter((cell) => (cell.paid > 0 || cell.inside) && !isNow(cell))
      .map(keyOf)
  );
  const [correctRent, setCorrectRent] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const amount = amountInput.trim() ? parseMoney(amountInput) : NaN;
  const valid = Number.isFinite(amount) && amount > 0 && months.length > 0;
  const rentChanges = Number.isFinite(amount) && amount !== row.rentAmount;
  // Kira aynı görünse de eski aylar farklı tutar bekliyorsa (sarı) düzeltme gerekir.
  const staleMonths = Number.isFinite(amount)
    ? row.months.filter((cell) => months.includes(keyOf(cell)) && cell.expected !== amount)
    : [];
  const needsFix = rentChanges || staleMonths.length > 0;
  const left = row.months
    .filter((cell) => !months.includes(keyOf(cell)))
    .map((cell) => MONTH_LONG[cell.month - 1] + (cell.year ? " " + cell.year : ""));

  function toggle(month) {
    setMonths((current) =>
      current.includes(month) ? current.filter((item) => item !== month) : [...current, month]
    );
  }

  async function submit(event) {
    event.preventDefault();
    if (!valid) {
      setError(months.length ? "Geçerli bir tutar yaz." : "En az bir ay seç.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await apiRequest(
        "/api/payments",
        {
          method: "POST",
          body: JSON.stringify({
            tenantId: row.tenantId,
            bulk: {
              periods: row.months
                .filter((cell) => months.includes(keyOf(cell)))
                .map((cell) => ({ year: cell.year || year, month: cell.month })),
              amount,
              correctRent: needsFix && correctRent,
            },
          }),
        },
        token
      );
      onDone(row.name + " · " + months.length + " ay " + formatCurrency(amount) + " olarak düzeltildi.");
    } catch (requestError) {
      setError(requestError.message);
      setBusy(false);
    }
  }

  return (
    <SheetFrame eyebrow={"Toplu düzelt · " + (row.period ? row.period.label : year)} title={row.name} onClose={onClose}>
      <form className="sheet-form bulk-sheet" onSubmit={submit}>
        <p className="raise-lead">
          Seçtiğin aylar yazdığın tutarla ödendi olur; o aylardaki eski (yanlış) kayıtlar silinir. Seçmediğin aylara dokunulmaz.
        </p>

        <MoneyField
          id="bulk-amount"
          label="Aylık tutar"
          value={amountInput}
          onChange={setAmountInput}
          kind="rent"
          required
        />

        {needsFix ? (
          <label className="bulk-check">
            <input type="checkbox" checked={correctRent} onChange={(event) => setCorrectRent(event.target.checked)} />
            <span>
              {rentChanges ? (
                <>
                  Aylık kirayı da <strong className="num">{formatCurrency(amount)}</strong> olarak düzelt (şu an{" "}
                  <span className="num">{formatCurrency(row.rentAmount)}</span>).
                </>
              ) : (
                <>
                  {staleMonths.length} ay hâlâ eski tutarı bekliyor (ör.{" "}
                  <span className="num">{formatCurrency(staleMonths[0].expected)}</span>); hepsi{" "}
                  <strong className="num">{formatCurrency(amount)}</strong> beklesin, kutular yeşil olsun.
                </>
              )}{" "}
              Düzeltme zam sayılmaz; eski yanlış tutar kira geçmişinden silinir.
            </span>
          </label>
        ) : null}

        <fieldset className="bulk-months">
          <legend>Ödendi yapılacak aylar</legend>
          <div className="bulk-grid">
            {row.months.map((cell) => {
              const key = keyOf(cell);
              const on = months.includes(key);
              const label = cell.label || MONTH_SHORT[cell.month - 1];
              return (
                <button
                  key={key}
                  type="button"
                  className={"bulk-month" + (on ? " is-on" : "")}
                  aria-pressed={on}
                  aria-label={MONTH_LONG[cell.month - 1] + (cell.year ? " " + cell.year : "") + (on ? " seçili" : " seçili değil")}
                  onClick={() => toggle(key)}
                >
                  {on ? <CheckCircle weight="fill" /> : null}
                  {label}
                </button>
              );
            })}
          </div>
          <p className="bulk-left">
            {left.length ? "Boş kalacak: " + left.join(", ") : "12 ayın hepsi seçili."}
          </p>
        </fieldset>

        {error ? (
          <p className="form-error" role="alert">
            <WarningCircle weight="fill" />
            {error}
          </p>
        ) : null}

        <div className="sheet-actions">
          <button className="btn btn-quiet" type="button" onClick={onClose} disabled={busy}>
            Vazgeç
          </button>
          <button className={"btn btn-primary" + (busy ? " is-busy" : "")} type="submit" disabled={busy || !valid}>
            <CheckCircle weight="bold" />
            {months.length} ayı düzelt
          </button>
        </div>
      </form>
    </SheetFrame>
  );
}
