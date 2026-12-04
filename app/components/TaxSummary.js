"use client";

import { useEffect, useState } from "react";
import { Bank, CalendarCheck, CaretLeft, CaretRight, CheckCircle, Info, Receipt, Scales, WarningCircle } from "@phosphor-icons/react";
import { apiRequest, cleanNote, formatCurrency, isPrivate, parseMoney } from "../lib/client";
import { incomeTax, rentTax } from "../lib/tax";

/* Kira geliri vergi özeti (konut). Takvimde o yılın aylarına işaretlenen
   kira → istisna düşülür → götürü gider (%15) ile gerçek gider karşılaştırılır.
   Gerçek giderde istisnaya düşen pay indirilemez (gider × vergiye tabi kısım
   / brüt). Hesap bilgilendirme amaçlıdır; beyan öncesi mali müşavire teyit
   ettirilmelidir. İşyeri kirası (stopajlı) bu hesaba girmez.
   "Devlete ödenecek vergi" bölümü seçilen yöntemin matrahına o yılın gelir
   vergisi tarifesini uygular; vergi Mart ve Temmuz'da iki eşit taksitte
   ödenir. Başka gelir (ücret vb.) varsa matrah birleşir, vergi artar.
   "Ay ay vergi payı": yılın etkin vergi oranı (yıllık vergi ÷ brüt kira)
   her ayın tahsilatına uygulanır; ayların toplamı yıllık vergiye eşittir.
   İçinde bulunulan yıl bitmediği için oran, aktif kiraların Aralık'a kadar
   süreceği varsayılan yıl sonu tahmininden gelir. */

const MONTHS = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"];

// Türkiye saatiyle bugün (yıl, ay 1-12, gün).
function istanbulToday() {
  const now = new Date(Date.now() + 3 * 3600000);
  return { year: now.getUTCFullYear(), month: now.getUTCMonth() + 1, day: now.getUTCDate() };
}

function pct(value) {
  return "%" + new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 }).format(value);
}

export default function TaxSummary({ token, onFlash }) {
  const today = istanbulToday();
  const thisYear = today.year;
  // Mart sonuna kadar geçen yılın beyanı öncelikli; sonrasında bu yılın
  // kiraları (ertesi Mart'ta beyan edilecek) gösterilir.
  const [year, setYear] = useState(today.month <= 3 ? thisYear - 1 : thisYear);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [exemptionInput, setExemptionInput] = useState("");
  const [deductible, setDeductible] = useState(null);
  const [method, setMethod] = useState(null);
  // GVK 74: götürü gideri seçen 2 yıl geçmeden gerçek gidere dönemez.
  // Kullanıcı son iki yılda götürü seçtiyse gerçek gider kilitlenir.
  const [lumpLocked, setLumpLocked] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setBusy(true);
    apiRequest("/api/reports?scope=tax&year=" + year, {}, token)
      .then((payload) => {
        if (cancelled) return;
        setData(payload);
        const known = payload.exemption ?? null;
        const fallback = known ?? Object.entries(payload.knownExemptions || {}).sort((a, b) => b[0] - a[0])[0]?.[1] ?? 0;
        setExemptionInput(new Intl.NumberFormat("tr-TR").format(fallback));
        setDeductible(new Set(payload.defaultDeductible || []));
      })
      .catch((error) => {
        if (!cancelled) onFlash("bad", error.message);
      })
      .finally(() => {
        if (!cancelled) setBusy(false);
      });
    return () => {
      cancelled = true;
    };
  }, [year, token, onFlash]);

  useEffect(() => {
    setMethod(null);
    try {
      setLumpLocked(window.localStorage.getItem("tax-lump-locked-" + year) === "1");
    } catch {
      setLumpLocked(false);
    }
  }, [year]);

  function toggleLumpLock(next) {
    setLumpLocked(next);
    if (next) setMethod(null);
    try {
      window.localStorage.setItem("tax-lump-locked-" + year, next ? "1" : "0");
    } catch {
      /* depolama kapalı: yalnız bu oturumda geçerli */
    }
  }

  const header = (
    <div className="view-bar">
      <p className="view-summary">{year} yılında elde edilen konut kira geliri · {year + 1} Mart beyanı için</p>
      <div className="period glass glass--chip">
        <button type="button" onClick={() => setYear(year - 1)} aria-label="Önceki yıl"><CaretLeft weight="bold" /></button>
        <strong>{year}</strong>
        <button type="button" onClick={() => setYear(year + 1)} disabled={year >= thisYear} aria-label="Sonraki yıl"><CaretRight weight="bold" /></button>
      </div>
    </div>
  );

  if (!data || !deductible) {
    return (
      <div className="view" aria-busy="true">
        {header}
        <div className="empty"><Receipt weight="duotone" /><strong>Vergi özeti hazırlanıyor</strong><span>Yılın tahsilatları ve giderleri toplanıyor.</span></div>
      </div>
    );
  }

  const gross = data.gross;
  const exemptionValue = parseMoney(exemptionInput);
  const exemption = Number.isFinite(exemptionValue) && exemptionValue >= 0 ? exemptionValue : 0;
  const taxable = Math.max(gross - exemption, 0);
  const share = gross > 0 ? taxable / gross : 0;

  const lumpExpense = taxable * data.lumpRate;
  const lumpBase = taxable - lumpExpense;

  const realTotal = data.expenses.filter((item) => deductible.has(item.category)).reduce((sum, item) => sum + item.total, 0);
  const realDeductible = realTotal * share;
  const realBase = Math.max(taxable - realDeductible, 0);

  const noFiling = gross > 0 && gross <= exemption;
  const better = !lumpLocked && realBase < lumpBase ? "real" : "lump";
  const saving = Math.abs(lumpBase - realBase);
  const exemptionUnknown = data.exemption === null || data.exemption === undefined;

  // Devlete ödenecek vergi: seçilen (yoksa daha düşük matrahlı) yöntem.
  const chosen = lumpLocked ? "lump" : method || better;
  const base = noFiling ? 0 : chosen === "real" ? realBase : lumpBase;
  const due = incomeTax(base, data.tariff);
  const effective = gross > 0 ? (due.total / gross) * 100 : 0;
  const installment = Math.round((due.total / 2) * 100) / 100;
  const fmtLimit = (value) => new Intl.NumberFormat("tr-TR").format(value);

  const taxArgs = { exemption, method: chosen, lumpRate: data.lumpRate, tariff: data.tariff };
  const isCurrentYear = year === thisYear;
  const lastMonth = isCurrentYear ? today.month : 12;
  const monthGross = (data.months || []).map((item) => item.gross);

  // Yıl sonu tahmini (bu yıl): kalan aylar aktif kiralarla dolar.
  // Bu ay ve sonrası: her ay aktif kira toplamına tamamlanır (önceden
  // ödenmiş aylar fazlasıyla sayılmaz).
  const projectedGross = isCurrentYear
    ? gross + monthGross.slice(today.month - 1).reduce((sum, value) => sum + Math.max((data.expectedMonthly || 0) - (value || 0), 0), 0)
    : gross;
  const projected = isCurrentYear ? rentTax({ gross: projectedGross, deductibleExpenses: realTotal, ...taxArgs }) : { tax: due.total };
  const yearTax = projected.tax;
  const yearRate = projectedGross > 0 ? yearTax / projectedGross : 0;

  // Ay ay vergi payı: ayın kirası × yılın etkin oranı.
  let running = 0;
  const monthRows = (data.months || []).map((item) => {
    // Gelecek ay: henüz gelmedi ve önceden ödenmiş kira yok.
    const future = item.month > lastMonth && !item.gross;
    const monthTax = future ? 0 : Math.round(item.gross * yearRate * 100) / 100;
    running += monthTax;
    return { ...item, future, monthTax, cumTax: running };
  });
  const setAside = running;
  const maxMonthTax = Math.max(...monthRows.map((row) => row.monthTax), 1);
  const currentRow = isCurrentYear ? monthRows[today.month - 1] : null;

  // Beyan takvimi: 1–31 Mart (beyan + 1. taksit), 31 Temmuz (2. taksit).
  const filingDeadline = Date.UTC(year + 1, 2, 31);
  const daysLeft = Math.ceil((filingDeadline - Date.UTC(today.year, today.month - 1, today.day)) / 86400000);

  function toggle(category) {
    setDeductible((current) => {
      const next = new Set(current);
      if (next.has(category)) next.delete(category);
      else next.add(category);
      return next;
    });
  }

  return (
    <div className="view tax-view" data-busy={busy} aria-busy={busy}>
      {header}

      <section className="tax-hero glass" aria-label="Özet">
        <div>
          <span className="eyebrow">Brüt kira geliri · {year}</span>
          <strong className="tax-hero-value num">{formatCurrency(gross)}</strong>
          <span className="tax-hero-sub">{data.tenants.length} kiracıdan tahsil edilen (takvimde işaretlenen aylara göre)</span>
        </div>
        {yearTax <= 0 && gross > 0 ? (
          <p className="tax-verdict is-ok"><CheckCircle weight="fill" />Gelir istisna tutarının altında: yalnız konut kirası varsa beyan gerekmez.</p>
        ) : gross > 0 ? (
          <div className="tax-hero-due">
            <span className="eyebrow">{isCurrentYear ? "Mart–Temmuz " + (year + 1) + " ödenecek · tahmini" : "Devlete ödenecek vergi"}</span>
            <strong className="num">{formatCurrency(yearTax)}</strong>
            {isCurrentYear ? (
              <span className="tax-hero-sub">Şu ana kadar kenara ayır: <strong className="num">{formatCurrency(setAside)}</strong> · oran {pct(yearRate * 100)}</span>
            ) : null}
            <p className="tax-verdict">
              <Scales weight="fill" />
              {lumpLocked ? (
                <>Yöntem: <strong>Götürü gider</strong> (son 2 yıl seçimi)</>
              ) : (
                <>
                  Daha düşük matrah: <strong>{better === "real" ? "Gerçek gider" : "Götürü gider"}</strong>
                  {!isPrivate() && saving > 0 ? <> · fark {formatCurrency(saving)}</> : null}
                </>
              )}
            </p>
          </div>
        ) : (
          <p className="tax-verdict"><Info weight="fill" />Bu yıl için tahsil edilmiş kira yok.</p>
        )}
      </section>

      <section className="tax-card tax-months glass" aria-labelledby="tax-months">
        <div className="tax-due-head">
          <h2 id="tax-months" className="eyebrow"><CalendarCheck weight="fill" />Ay ay vergi payı · {year}</h2>
          <span className="tax-method-note">Her aya {pct(yearRate * 100)} · {chosen === "real" ? "gerçek gider" : "götürü gider"}</span>
        </div>

        <ol className="tax-timeline" aria-label="Ödeme takvimi">
          <li className="is-done">
            <span>Ocak–Aralık {year}</span>
            <strong>Kiralar toplanır</strong>
            <small>{isCurrentYear ? "Şu an " + MONTHS[today.month - 1] + " · vergi birikiyor" : "Yıl kapandı"}</small>
          </li>
          <li className={daysLeft >= 0 && daysLeft <= 120 ? "is-next" : ""}>
            <span>1–31 Mart {year + 1}</span>
            <strong>Beyan + 1. taksit</strong>
            <small className="num">{yearTax <= 0 ? "Ödeme yok" : formatCurrency(yearTax / 2) + (isCurrentYear ? " (tahmini)" : "")}</small>
          </li>
          <li>
            <span>31 Temmuz {year + 1}</span>
            <strong>2. taksit</strong>
            <small className="num">{yearTax <= 0 ? "Ödeme yok" : formatCurrency(yearTax / 2) + (isCurrentYear ? " (tahmini)" : "")}</small>
          </li>
        </ol>
        {daysLeft > 0 ? (
          <p className="tax-countdown"><CalendarCheck weight="bold" />Beyanın son günü 31 Mart {year + 1}: <strong className="num">{daysLeft} gün</strong> kaldı.</p>
        ) : daysLeft >= -122 && yearTax > 0 ? (
          <p className="tax-countdown"><CalendarCheck weight="bold" />Beyan süresi geçti; 2. taksitin son günü 31 Temmuz {year + 1}.</p>
        ) : null}

        <div className="tax-month-wrap">
          <table className="tax-month-table">
            <caption className="sr-only">{year} ay ay kira ve vergi payı</caption>
            <thead>
              <tr>
                <th scope="col">Ay</th>
                <th scope="col">Toplanan kira</th>
                <th scope="col">Bu ayın vergisi</th>
                <th scope="col">Birikmiş</th>
              </tr>
            </thead>
            <tbody>
              {monthRows.map((row) => (
                <tr
                  key={row.month}
                  className={(row.future ? "is-future" : "") + (currentRow && row.month === currentRow.month ? " is-now" : "")}
                >
                  <th scope="row">{MONTHS[row.month - 1]}</th>
                  <td className="num">{row.future ? "—" : formatCurrency(row.gross)}</td>
                  <td className="num tax-month-tax">
                    {row.future ? "—" : (
                      <>
                        <strong>{formatCurrency(row.monthTax)}</strong>
                        <span className="tax-month-bar" aria-hidden="true"><i style={{ width: (row.monthTax / maxMonthTax) * 100 + "%" }} /></span>
                      </>
                    )}
                  </td>
                  <td className="num">{row.future ? "—" : formatCurrency(row.cumTax)}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr>
                <th scope="row">{isCurrentYear ? "Şu ana kadar" : "Yıl toplamı"}</th>
                <td className="num">{formatCurrency(gross)}</td>
                <td className="num">{formatCurrency(setAside)}</td>
                <td className="num">{formatCurrency(setAside)}</td>
              </tr>
              {isCurrentYear ? (
                <tr className="is-projection">
                  <th scope="row">Yıl sonu tahmini</th>
                  <td className="num">{formatCurrency(projectedGross)}</td>
                  <td className="num">{formatCurrency(yearTax)}</td>
                  <td className="num">{formatCurrency(yearTax)}</td>
                </tr>
              ) : null}
            </tfoot>
          </table>
        </div>
        <p className="field-hint">
          Kira, takvimde hangi aya işaretlendiyse o aya yazılır (Aralık kirası Ocak'ta ödense de Aralık'ta görünür).
          Her ayın vergisi = o ayın kirası × yılın vergi oranı ({pct(yearRate * 100)}). Ayların toplamı yıllık vergiye eşittir;
          bu tutarları her ay kenara ayırırsan Mart ve Temmuz {year + 1}'de ödeme hazır olur.
          {isCurrentYear ? " Yıl bitmediği için oran tahminidir: aktif kiracıların aylık kirası (" + formatCurrency(data.expectedMonthly || 0) + ") Aralık'a kadar ödenirse geçerlidir; kira değiştikçe güncellenir." : ""}
        </p>
      </section>

      <div className="tax-grid">
        <section className="tax-card glass" aria-labelledby="tax-exemption">
          <h2 id="tax-exemption" className="eyebrow">1 · İstisna</h2>
          <div className="field">
            <label htmlFor="tax-exemption-input">{year} konut kira istisnası (TL)</label>
            <input
              id="tax-exemption-input"
              className="num"
              inputMode="decimal"
              value={exemptionInput}
              onChange={(event) => setExemptionInput(event.target.value)}
            />
            <p className={"field-hint" + (exemptionUnknown ? " tone-warn" : "")}>
              {exemptionUnknown
                ? year + " tutarı kayıtlı değil; son bilinen tutar yazıldı. Resmî tutarı kontrol edip düzelt."
                : "GVK 21. madde, " + year + " gelir yılı tutarı."}
            </p>
          </div>
          <dl className="tax-lines">
            <div><dt>Brüt gelir</dt><dd className="num">{formatCurrency(gross)}</dd></div>
            <div><dt>İstisna</dt><dd className="num">− {formatCurrency(Math.min(exemption, gross))}</dd></div>
            <div className="is-total"><dt>Vergiye tabi gelir</dt><dd className="num">{formatCurrency(taxable)}</dd></div>
          </dl>
        </section>

        <section className={"tax-card glass" + (better === "lump" && !noFiling ? " is-best" : "")} aria-labelledby="tax-lump">
          <h2 id="tax-lump" className="eyebrow">2 · Götürü gider</h2>
          <dl className="tax-lines">
            <div><dt>Vergiye tabi gelir</dt><dd className="num">{formatCurrency(taxable)}</dd></div>
            <div><dt>Götürü gider ({pct(data.lumpRate * 100)})</dt><dd className="num">− {formatCurrency(lumpExpense)}</dd></div>
            <div className="is-total"><dt>Matrah</dt><dd className="num">{formatCurrency(lumpBase)}</dd></div>
          </dl>
          <p className="field-hint">Belge gerekmez. Götürü gideri seçen 2 yıl geçmeden gerçek gidere dönemez.</p>
          <label className="tax-lock">
            <input type="checkbox" checked={lumpLocked} onChange={(event) => toggleLumpLock(event.target.checked)} />
            <span>Son 2 yılın beyanında götürü gider seçtim <small>(gerçek gider bu yıl kullanılamaz)</small></span>
          </label>
        </section>

        <section className={"tax-card glass" + (better === "real" && !noFiling ? " is-best" : "")} aria-labelledby="tax-real">
          <h2 id="tax-real" className="eyebrow">3 · Gerçek gider</h2>
          {data.expenses.length ? (
            <ul className="tax-cats">
              {data.expenses.map((item) => (
                <li key={item.category}>
                  <label>
                    <input type="checkbox" checked={deductible.has(item.category)} onChange={() => toggle(item.category)} />
                    <span>{item.label}</span>
                    <span className="num">{formatCurrency(item.total)}</span>
                  </label>
                </li>
              ))}
            </ul>
          ) : (
            <p className="field-hint">Bu yıl gider kaydı yok.</p>
          )}
          <dl className="tax-lines">
            <div><dt>Seçili giderler</dt><dd className="num">{formatCurrency(realTotal)}</dd></div>
            <div><dt>İndirilebilir pay ({pct(share * 100)})</dt><dd className="num">− {formatCurrency(realDeductible)}</dd></div>
            <div className="is-total"><dt>Matrah</dt><dd className="num">{formatCurrency(realBase)}</dd></div>
          </dl>
          <p className="field-hint">Giderin istisnaya düşen kısmı indirilemez. Belgeler saklanmalı.</p>
        </section>
      </div>

      <section className="tax-card tax-due glass" aria-labelledby="tax-due">
        <div className="tax-due-head">
          <h2 id="tax-due" className="eyebrow"><Bank weight="fill" />4 · Devlete ödenecek vergi</h2>
          {noFiling || gross <= 0 ? null : (
            <div className="tax-method" role="radiogroup" aria-label="Gider yöntemi">
              {[["lump", "Götürü gider"], ["real", "Gerçek gider"]].map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  role="radio"
                  aria-checked={chosen === key}
                  className={"tax-method-btn" + (chosen === key ? " is-on" : "")}
                  disabled={key === "real" && lumpLocked}
                  title={key === "real" && lumpLocked ? "Son 2 yılda götürü gider seçildiği için kullanılamaz" : undefined}
                  onClick={() => setMethod(key)}
                >
                  {label}
                  {better === key ? <small>önerilen</small> : null}
                </button>
              ))}
            </div>
          )}
        </div>

        {noFiling || gross <= 0 ? (
          <p className="tax-verdict is-ok">
            <CheckCircle weight="fill" />
            {gross > 0 ? "Gelir istisnanın altında: ödenecek vergi yok." : "Bu yıl tahsil edilmiş kira yok: ödenecek vergi yok."}
          </p>
        ) : (
          <div className="tax-due-body">
            <div className="tax-due-total">
              <strong className="num">{formatCurrency(due.total)}</strong>
              <span>
                Matrah {formatCurrency(base)} · brüt gelire oranı {pct(effective)}
              </span>
              <ul className="tax-installments">
                <li><span>1. taksit · Mart {year + 1}</span><strong className="num">{formatCurrency(installment)}</strong></li>
                <li><span>2. taksit · Temmuz {year + 1}</span><strong className="num">{formatCurrency(due.total - installment)}</strong></li>
              </ul>
            </div>
            <table className="tax-brackets">
              <caption className="sr-only">{year} gelir vergisi dilimleri</caption>
              <thead>
                <tr><th scope="col">Dilim</th><th scope="col">Oran</th><th scope="col" className="col-amount">Vergilenen</th><th scope="col">Vergi</th></tr>
              </thead>
              <tbody>
                {due.rows.map((row) => (
                  <tr key={row.from}>
                    <td className="num">{row.to === null ? fmtLimit(row.from) + " TL üstü" : fmtLimit(row.from) + " – " + fmtLimit(row.to)}</td>
                    <td className="num">{pct(row.rate * 100)}</td>
                    <td className="num col-amount">{formatCurrency(row.amount)}</td>
                    <td className="num">{formatCurrency(row.tax)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr><th scope="row" colSpan={2}>Toplam gelir vergisi</th><td className="col-amount" aria-hidden="true" /><td className="num">{formatCurrency(due.total)}</td></tr>
              </tfoot>
            </table>
          </div>
        )}
        {isCurrentYear && !noFiling && gross > 0 ? (
          <p className="field-hint">Yıl henüz bitmedi: bu bölüm bugüne kadar toplanan kiraya göredir. Yıl sonu tahmini {formatCurrency(yearTax)}.</p>
        ) : null}
        <p className={"field-hint" + (data.tariffKnown ? "" : " tone-warn")}>
          {data.tariffKnown
            ? year + " gelir vergisi tarifesi (GVK 103, ücret dışı gelirler)."
            : year + " tarifesi kayıtlı değil; " + data.tariffYear + " tarifesiyle hesaplandı, sonuç yaklaşıktır."}
          {" "}Yalnız kira geliri varsayıldı: maaş ya da başka gelirin varsa matrah birleşir ve vergi daha yüksek çıkar. Beyanname damga vergisi dahil değil.
        </p>
      </section>

      {data.tenants.length ? (
        <section className="tax-card glass" aria-labelledby="tax-tenants">
          <h2 id="tax-tenants" className="eyebrow">Kiracı bazında tahsilat · {year}</h2>
          <ul className="tax-tenants">
            {data.tenants.map((row) => (
              <li key={row.id}>
                <span className="tax-tenant-name">
                  <strong>{row.name}</strong>
                  <small>{cleanNote(row.address)}{row.isActive ? "" : (cleanNote(row.address) ? " · " : "") + "arşiv"}</small>
                </span>
                <span className="num">{row.count} ödeme</span>
                <strong className="num">{formatCurrency(row.total)}</strong>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <p className="tax-note">
        <WarningCircle weight="fill" />
        Bilgilendirme amaçlıdır. Yalnız konut kirasını kapsar; işyeri kirası (stopajlı), başka gelirler ve
        istisnanın uygulanmadığı durumlar hesaba girmez. Beyan öncesi mali müşavirine teyit ettir.
      </p>
    </div>
  );
}
