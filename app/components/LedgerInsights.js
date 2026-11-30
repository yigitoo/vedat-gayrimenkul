"use client";

import { ChartBar, Crown, Notebook, TrendDown, TrendUp } from "@phosphor-icons/react";
import { formatCurrency } from "../lib/client";
import { categoryInfo, categoryOf } from "../lib/ledgerCategories";

const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

function share(value, total) {
  return total > 0 ? Math.round((value / total) * 100) : 0;
}

/* Seçili ayın gider özeti: toplam ve geçen aya göre fark, alanlara göre
   dağılım (en çok giden alan en üstte), en büyük beş harcama. Alana
   dokununca liste o alana süzülür. */
export default function LedgerInsights({ year, month, entries, previousTotal, activeCategory, onCategory }) {
  const total = entries.reduce((sum, entry) => sum + entry.amount, 0);
  const label = MONTHS[month - 1] + " " + year;

  if (!entries.length) {
    return (
      <section className="ledger-insights glass is-empty" aria-label={label + " gider özeti"}>
        <div className="empty">
          <Notebook weight="duotone" />
          <strong>{label} için gider notu yok</strong>
          <span>Aşağıdan harcama ekledikçe burada nereye gittiği ve en büyük harcamalar görünür.</span>
        </div>
      </section>
    );
  }

  const byCategory = new Map();
  for (const entry of entries) {
    const key = categoryOf(entry);
    const item = byCategory.get(key) || { key, total: 0, count: 0 };
    item.total += entry.amount;
    item.count += 1;
    byCategory.set(key, item);
  }
  const categories = [...byCategory.values()].sort((a, b) => b.total - a.total);
  const top = categories[0];
  const topInfo = categoryInfo(top.key);
  const TopIcon = topInfo.icon;

  const biggest = entries.slice().sort((a, b) => b.amount - a.amount).slice(0, 5);

  const dayTotals = new Map();
  for (const entry of entries) dayTotals.set(entry.day, (dayTotals.get(entry.day) || 0) + entry.amount);
  const [busyDay, busyTotal] = [...dayTotals.entries()].sort((a, b) => b[1] - a[1])[0];
  const daysInMonth = new Date(year, month, 0).getDate();
  const today = new Date();
  const isCurrent = today.getFullYear() === year && today.getMonth() + 1 === month;
  const elapsed = isCurrent ? today.getDate() : daysInMonth;

  const diff = previousTotal > 0 ? total - previousTotal : null;
  const diffPct = previousTotal > 0 ? Math.round((Math.abs(diff) / previousTotal) * 100) : 0;

  return (
    <section className="ledger-insights glass" aria-label={label + " gider özeti"}>
      <div className="li-summary">
        <span className="eyebrow">{label} · harcanan</span>
        <strong className="li-total num">{formatCurrency(total)}</strong>
        {diff === null ? (
          <span className="li-diff">Geçen ay kayıt yok</span>
        ) : (
          <span className={"li-diff " + (diff > 0 ? "tone-bad" : "tone-ok")}>
            {diff > 0 ? <TrendUp weight="bold" /> : <TrendDown weight="bold" />}
            Geçen aya göre {diff > 0 ? "%" + diffPct + " fazla" : diff < 0 ? "%" + diffPct + " az" : "aynı"}
            <small className="num">({diff > 0 ? "+" : diff < 0 ? "−" : ""}{formatCurrency(Math.abs(diff))})</small>
          </span>
        )}
        <div className="li-top">
          <span className="li-top-icon"><TopIcon weight="fill" /></span>
          <span>
            <small>En çok buraya gitti</small>
            <strong>{topInfo.label}</strong>
            <span className="num">{formatCurrency(top.total)} · %{share(top.total, total)}</span>
          </span>
        </div>
        <dl className="li-facts">
          <div><dt>Kayıt</dt><dd className="num">{entries.length}</dd></div>
          <div><dt>Günlük ort.</dt><dd className="num">{formatCurrency(total / elapsed)}</dd></div>
          <div><dt>En yoğun gün</dt><dd className="num">{busyDay} {MONTHS[month - 1]} · {formatCurrency(busyTotal)}</dd></div>
        </dl>
      </div>

      <div className="li-block">
        <h3 className="eyebrow"><ChartBar weight="bold" />Alanlara göre</h3>
        <ul className="li-cats">
          {categories.map((item, index) => {
            const info = categoryInfo(item.key);
            const Icon = info.icon;
            const pct = share(item.total, total);
            const active = activeCategory === item.key;
            return (
              <li key={item.key}>
                <button
                  type="button"
                  className={"li-cat" + (index === 0 ? " is-top" : "") + (active ? " is-active" : "")}
                  onClick={() => onCategory(active ? "" : item.key)}
                  aria-pressed={active}
                  title={active ? "Süzmeyi kaldır" : info.label + " kayıtlarını göster"}
                >
                  <span className="li-cat-icon"><Icon weight="fill" /></span>
                  <span className="li-cat-name">
                    {info.label}
                    <small>{item.count} kayıt</small>
                  </span>
                  <span className="li-cat-value">
                    <strong className="num">{formatCurrency(item.total)}</strong>
                    <small className="num">%{pct}</small>
                  </span>
                  <span className="li-bar" aria-hidden="true"><i style={{ width: Math.max(pct, 2) + "%" }} /></span>
                </button>
              </li>
            );
          })}
        </ul>
      </div>

      <div className="li-block">
        <h3 className="eyebrow"><Crown weight="bold" />En büyük harcamalar</h3>
        <ol className="li-biggest">
          {biggest.map((entry, index) => {
            const info = categoryInfo(categoryOf(entry));
            return (
              <li key={entry.id}>
                <span className={"li-rank" + (index === 0 ? " is-first" : "")}>{index + 1}</span>
                <span className="li-big-name">
                  <strong>{entry.title}</strong>
                  <small>{entry.day} {MONTHS[month - 1]} · {info.label}</small>
                </span>
                <span className="li-big-value">
                  <strong className="num">{formatCurrency(entry.amount)}</strong>
                  <small className="num">ayın %{share(entry.amount, total)}</small>
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
