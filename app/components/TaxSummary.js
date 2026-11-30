"use client";

import { useEffect, useState } from "react";
import { CaretLeft, CaretRight, CheckCircle, Info, Receipt, Scales, WarningCircle } from "@phosphor-icons/react";
import { apiRequest, formatCurrency, isPrivate, parseMoney } from "../lib/client";

/* Kira geliri vergi özeti (konut, nakit esası). Yıl içinde tahsil edilen
   kira → istisna düşülür → götürü gider (%15) ile gerçek gider karşılaştırılır.
   Gerçek giderde istisnaya düşen pay indirilemez (gider × vergiye tabi kısım
   / brüt). Hesap bilgilendirme amaçlıdır; beyan öncesi mali müşavire teyit
   ettirilmelidir. İşyeri kirası (stopajlı) bu hesaba girmez. */

function pct(value) {
  return "%" + new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 1 }).format(value);
}

export default function TaxSummary({ token, onFlash }) {
  const thisYear = new Date().getFullYear();
  // Beyan, bir önceki yılın geliri için yapılır (Mart).
  const [year, setYear] = useState(thisYear - 1);
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [exemptionInput, setExemptionInput] = useState("");
  const [deductible, setDeductible] = useState(null);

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
  const better = realBase < lumpBase ? "real" : "lump";
  const saving = Math.abs(lumpBase - realBase);
  const exemptionUnknown = data.exemption === null || data.exemption === undefined;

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
          <span className="tax-hero-sub">{data.tenants.length} kiracıdan tahsil edilen (ödeme tarihine göre)</span>
        </div>
        {noFiling ? (
          <p className="tax-verdict is-ok"><CheckCircle weight="fill" />Gelir istisna tutarının altında: yalnız konut kirası varsa beyan gerekmez.</p>
        ) : gross > 0 ? (
          <p className="tax-verdict">
            <Scales weight="fill" />
            Daha düşük matrah: <strong>{better === "real" ? "Gerçek gider" : "Götürü gider"}</strong>
            {!isPrivate() && saving > 0 ? <> · fark {formatCurrency(saving)}</> : null}
          </p>
        ) : (
          <p className="tax-verdict"><Info weight="fill" />Bu yıl için tahsil edilmiş kira yok.</p>
        )}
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
          <p className="field-hint">Belge gerekmez. Gerçek gidere geçen 2 yıl geçmeden götürüye dönemez.</p>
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

      {data.tenants.length ? (
        <section className="tax-card glass" aria-labelledby="tax-tenants">
          <h2 id="tax-tenants" className="eyebrow">Kiracı bazında tahsilat · {year}</h2>
          <ul className="tax-tenants">
            {data.tenants.map((row) => (
              <li key={row.id}>
                <span className="tax-tenant-name">
                  <strong>{row.name}</strong>
                  <small>{row.address}{row.isActive ? "" : " · arşiv"}</small>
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
