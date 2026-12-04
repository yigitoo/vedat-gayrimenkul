"use client";

import { Archive, ArrowsClockwise, CheckCircle, DownloadSimple, SignOut } from "@phosphor-icons/react";
import { cleanNote, downloadCsv, formatCurrency, formatDate, initials, matchesSearch, normalizeSearch } from "../lib/client";

/* Kira arşivi. Zam girilince kapanan kira yılları ve arşive alınan
   kiracıların dönemleri; dönem başına toplam ve aylık ortalama, kiracı
   başına genel toplam. Muhasebeye sunmak için Excel (CSV) çıktısı. */

const REASON = {
  raise: { label: "Zamla kapandı", tone: "ok", icon: ArrowsClockwise },
  completed: { label: "Kira yılı bitti", tone: "ok", icon: CheckCircle },
  archived: { label: "Arşive alındı", tone: "warn", icon: SignOut },
};

function PeriodRow({ period }) {
  const reason = REASON[period.closedBy] || REASON.completed;
  const Icon = reason.icon;
  return (
    <details className="ra-period">
      <summary>
        <span className="ra-period-main">
          <strong>{period.label}</strong>
          <span className={"pill pill-" + reason.tone}>
            <Icon weight="fill" />
            {reason.label}
          </span>
        </span>
        <span className="ra-figures">
          <span>
            <small>Aylık kira</small>
            <strong className="num">
              {period.rent ? formatCurrency(period.rent) : period.rents.map((v) => formatCurrency(v)).join(" / ")}
            </strong>
          </span>
          <span>
            <small>Ödenen ay</small>
            <strong className="num">{period.paidMonths}/{period.monthCount}</strong>
          </span>
          <span>
            <small>Toplam alınan</small>
            <strong className="num">{formatCurrency(period.total)}</strong>
          </span>
          <span>
            <small>Aylık ortalama</small>
            <strong className="num">{formatCurrency(period.average)}</strong>
          </span>
        </span>
      </summary>
      <ul className="ra-months">
        {period.months.map((m) => (
          <li key={m.year + "-" + m.month} className={m.isPaid ? "is-paid" : m.paid > 0 ? "is-partial" : "is-empty"}>
            <span>{m.label}</span>
            <strong className="num">{m.paid > 0 ? formatCurrency(m.paid) : "—"}</strong>
          </li>
        ))}
      </ul>
    </details>
  );
}

function TenantBlock({ item }) {
  return (
    <article className="ra-tenant glass">
      <header className="ra-head">
        <span className="avatar">{initials(item.name)}</span>
        <span className="who-copy">
          <strong>{item.name}</strong>
          <span>
            {cleanNote(item.address)}
            {item.archivedAt ? " · arşive alındı " + formatDate(item.archivedAt) : ""}
          </span>
        </span>
      </header>
      <div className="ra-periods">
        {item.periods.map((period) => (
          <PeriodRow key={period.label} period={period} />
        ))}
      </div>
      <footer className="ra-foot">
        <span>
          <small>Toplam alınan</small>
          <strong className="num">{formatCurrency(item.total)}</strong>
        </span>
        <span>
          <small>Aylık ortalama</small>
          <strong className="num">{formatCurrency(item.average)}</strong>
        </span>
        <span>
          <small>Süre</small>
          <strong className="num">{item.monthCount} ay</strong>
        </span>
      </footer>
    </article>
  );
}

export default function RentArchive({ data, busy, query = "" }) {
  if (!data) {
    return (
      <div className="view" aria-busy="true">
        <div className="empty">
          <Archive weight="duotone" />
          <strong>Arşiv hazırlanıyor</strong>
          <span>Kapanan kira yılları ve arşive alınan kiracılar toplanıyor.</span>
        </div>
      </div>
    );
  }

  const needle = normalizeSearch(query);
  const match = (item) => matchesSearch(needle, item.name, item.address);
  const active = data.active.filter(match);
  const archived = data.archived.filter(match);
  const all = [...active, ...archived];
  const total = all.reduce((sum, item) => sum + item.total, 0);

  function exportCsv() {
    const rows = [];
    for (const item of all) {
      for (const period of item.periods) {
        rows.push([
          item.name,
          item.address,
          period.label,
          (REASON[period.closedBy] || REASON.completed).label,
          period.rent || period.rents.join(" / "),
          period.paidMonths + "/" + period.monthCount,
          period.total,
          period.average,
        ]);
      }
    }
    downloadCsv(
      "kira-arsivi.csv",
      ["Kiracı", "Adres", "Dönem", "Durum", "Aylık kira (TL)", "Ödenen ay", "Toplam (TL)", "Aylık ortalama (TL)"],
      rows
    );
  }

  return (
    <div className="view ra-view" data-busy={busy} aria-busy={busy}>
      <div className="view-bar">
        <p className="view-summary">
          {all.length} kiracı · {all.reduce((sum, item) => sum + item.periods.length, 0)} dönem ·{" "}
          {formatCurrency(total)} toplam
        </p>
        <div className="view-actions">
          <button className="btn btn-glass btn-sm" type="button" onClick={exportCsv} disabled={!all.length}>
            <DownloadSimple weight="bold" />
            Excel
          </button>
        </div>
      </div>

      <p className="setting-lead">
        Zam girildiğinde kiracının dolan 12 ayı buraya taşınır, kartı yeni fiyatla 12 boş kutuyla başlar. Arşive
        alınan kiracının dönemleri de burada durur. Ödeme kayıtları silinmez; vergi ve raporlar aynen sayar.
      </p>

      {active.length ? (
        <section className="ra-section" aria-labelledby="ra-active">
          <h2 id="ra-active" className="eyebrow">Aktif kiracılar · önceki kira yılları</h2>
          {active.map((item) => (
            <TenantBlock key={item.tenantId} item={item} />
          ))}
        </section>
      ) : null}

      {archived.length ? (
        <section className="ra-section" aria-labelledby="ra-archived">
          <h2 id="ra-archived" className="eyebrow">Arşive alınan kiracılar</h2>
          {archived.map((item) => (
            <TenantBlock key={item.tenantId} item={item} />
          ))}
        </section>
      ) : null}

      {!all.length ? (
        <div className="empty">
          <Archive weight="duotone" />
          <strong>{needle ? "Eşleşen arşiv kaydı yok" : "Arşiv boş"}</strong>
          <span>
            {needle
              ? "Aramayı temizleyip tekrar bak."
              : "Bir kiracının 12 ayı dolup zam girildiğinde ya da kiracı arşive alındığında burada görünür."}
          </span>
        </div>
      ) : null}
    </div>
  );
}
