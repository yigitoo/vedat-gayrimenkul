"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  ArrowCircleDown,
  ArrowCircleUp,
  Bus,
  CaretLeft,
  CaretRight,
  DownloadSimple,
  HouseLine,
  PencilSimple,
  Plus,
  Receipt,
  Trash,
  Vault,
  X,
} from "@phosphor-icons/react";
import { askConfirm } from "./Feedback";
import { apiRequest, downloadCsv, formatCurrency, isPrivate, toDateInput } from "../lib/client";

const MONTHS = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];
const WEEKDAYS = ["Paz", "Pzt", "Sal", "Çar", "Per", "Cum", "Cmt"];

function emptyForm(year, month) {
  const today = new Date();
  const sameMonth = today.getFullYear() === year && today.getMonth() + 1 === month;
  return { id: "", title: "", amount: "", date: toDateInput(sameMonth ? today : new Date(year, month - 1, 1)), note: "" };
}

function emptyYear(year) {
  return {
    year,
    months: MONTHS.map((_, index) => ({
      month: index + 1, rent: 0, rentCount: 0, bus: 0, busGross: 0, busDays: 0,
      expense: 0, expenseCount: 0, income: 0, balance: 0, cumulative: 0, empty: true,
    })),
    totals: { rent: 0, bus: 0, income: 0, expense: 0, balance: 0 },
    entries: [],
  };
}

const signed = (value) => (value < 0 ? "−" + formatCurrency(Math.abs(value)) : formatCurrency(value));
const balanceTone = (value) => (value < 0 ? "tone-bad" : value > 0 ? "tone-ok" : "");

/* Kasa: ay ay gelir (kira tahsilatı + otobüs kalanı), gider ve kalan.
   Üstte seçili ayın üç kutusu ve hızlı gider satırı, altında ayın dökümü
   (gelirler | giderler), en altta geçen aylar kutu kutu (dokununca seçilir). */
export default function CashbookView({ token, onFlash }) {
  const [year, setYear] = useState(() => new Date().getFullYear());
  const [month, setMonth] = useState(() => new Date().getMonth() + 1);
  const [data, setData] = useState(() => emptyYear(new Date().getFullYear()));
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(() => emptyForm(new Date().getFullYear(), new Date().getMonth() + 1));
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setData(await apiRequest("/api/cashbook?year=" + year, {}, token));
    } catch (error) {
      onFlash("bad", error.message);
    } finally {
      setLoading(false);
    }
  }, [year, token, onFlash]);

  useEffect(() => {
    load();
  }, [load]);

  const today = new Date();
  const isFuture = (m) => year > today.getFullYear() || (year === today.getFullYear() && m > today.getMonth() + 1);
  const current = data.months[month - 1] || emptyYear(year).months[month - 1];
  const monthEntries = useMemo(
    () => data.entries.filter((entry) => entry.month === month).sort((a, b) => b.day - a.day),
    [data.entries, month]
  );
  const spentShare = current.income ? Math.min(Math.round((current.expense / current.income) * 100), 100) : current.expense ? 100 : 0;
  const hidden = isPrivate();
  const maxIncome = Math.max(...data.months.map((row) => Math.max(row.income, row.expense)), 1);
  // Kutular: bu yılın gelmiş ayları, en yenisi başta.
  const pastMonths = data.months.filter((row) => !isFuture(row.month)).slice().reverse();

  function shiftMonth(delta) {
    const date = new Date(year, month - 1 + delta, 1);
    setYear(date.getFullYear());
    setMonth(date.getMonth() + 1);
    if (!form.id) setForm(emptyForm(date.getFullYear(), date.getMonth() + 1));
  }

  function pickMonth(value) {
    setMonth(value);
    if (!form.id) setForm(emptyForm(year, value));
  }

  function update(key, value) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function edit(entry) {
    setForm({
      id: entry.id,
      title: entry.title,
      amount: String(entry.amount),
      date: toDateInput(new Date(entry.year, entry.month - 1, entry.day)),
      note: entry.note,
    });
    const input = document.getElementById("kasa-title");
    if (input) { input.scrollIntoView({ behavior: "smooth", block: "center" }); input.focus({ preventScroll: true }); }
  }

  async function submit(event) {
    event.preventDefault();
    setSaving(true);
    try {
      const body = JSON.stringify({ title: form.title, amount: form.amount, date: form.date, note: form.note });
      if (form.id) await apiRequest("/api/cashbook?id=" + form.id, { method: "PATCH", body }, token);
      else await apiRequest("/api/cashbook", { method: "POST", body }, token);
      onFlash("ok", form.id ? "Gider güncellendi." : "Gider kasaya işlendi.");
      const [savedYear, savedMonth] = form.date.split("-").map(Number);
      setForm(emptyForm(savedYear, savedMonth));
      setMonth(savedMonth);
      if (savedYear !== year) setYear(savedYear);
      else await load();
    } catch (error) {
      onFlash("bad", error.message);
    } finally {
      setSaving(false);
    }
  }

  async function remove(entry) {
    const ok = await askConfirm({
      title: entry.title + " silinsin mi?",
      message: formatCurrency(entry.amount) + " bu ayın kalanına geri eklenir.",
      confirmLabel: "Sil",
      tone: "danger",
    });
    if (!ok) return;
    setRemoving(entry.id);
    try {
      await apiRequest("/api/cashbook?id=" + entry.id, { method: "DELETE" }, token);
      onFlash("ok", "Gider silindi.");
      if (form.id === entry.id) setForm(emptyForm(year, month));
      await load();
    } catch (error) {
      onFlash("bad", error.message);
    } finally {
      setRemoving("");
    }
  }

  function exportYear() {
    const rows = data.months.map((row) => [MONTHS[row.month - 1] + " " + year, row.rent, row.bus, row.income, row.expense, row.balance, row.cumulative]);
    rows.push(["Yıl toplamı", data.totals.rent, data.totals.bus, data.totals.income, data.totals.expense, data.totals.balance, ""]);
    downloadCsv("kasa-" + year + ".csv", ["Ay", "Kira (TL)", "Otobüs (TL)", "Gelir (TL)", "Gider (TL)", "Kalan (TL)", "Birikim (TL)"], rows);
  }

  return (
    <div className="view kasa" data-busy={loading} aria-busy={loading}>
      <div className="view-bar">
        <div className="cal-nav">
          <button type="button" className="icon-btn" onClick={() => shiftMonth(-1)} aria-label="Önceki ay">
            <CaretLeft weight="bold" />
          </button>
          <strong>{MONTHS[month - 1]} {year}</strong>
          <button type="button" className="icon-btn" onClick={() => shiftMonth(1)} aria-label="Sonraki ay">
            <CaretRight weight="bold" />
          </button>
        </div>
        <div className="view-actions">
          <button className="btn btn-glass btn-sm" type="button" onClick={exportYear}>
            <DownloadSimple weight="bold" />
            Excel
          </button>
        </div>
      </div>

      <section className="kasa-hero" aria-label={MONTHS[month - 1] + " " + year + " kasası"}>
        <article className="kasa-tile glass is-in">
          <span className="kasa-tile-icon"><ArrowCircleDown weight="fill" /></span>
          <p>Gelir</p>
          <strong className="num">{formatCurrency(current.income)}</strong>
          <small>Kira {formatCurrency(current.rent)} · Otobüs {formatCurrency(current.bus)}</small>
        </article>
        <article className="kasa-tile glass is-out">
          <span className="kasa-tile-icon"><ArrowCircleUp weight="fill" /></span>
          <p>Gider</p>
          <strong className="num">{formatCurrency(current.expense)}</strong>
          <small>{current.expenseCount ? current.expenseCount + " kalem" : "Bu ay gider yok"}{!hidden && current.income ? " · gelirin %" + spentShare + "'i" : ""}</small>
        </article>
        <article className={"kasa-tile glass is-left" + (current.balance < 0 ? " is-negative" : "")}>
          <span className="kasa-tile-icon"><Vault weight="fill" /></span>
          <p>Kalan</p>
          <strong className="num">{signed(current.balance)}</strong>
          <small>Yıl başından bu yana {signed(current.cumulative)}</small>
          {!hidden ? (
            <span className="kasa-meter" aria-hidden="true"><i style={{ transform: "scaleX(" + spentShare / 100 + ")" }} /></span>
          ) : null}
        </article>
      </section>

      <form className={"ledger-quick kasa-quick glass" + (form.id ? " is-editing" : "")} onSubmit={submit} aria-label={form.id ? "Gideri düzenle" : "Kasaya gider ekle"}>
        <input
          id="kasa-title"
          className="lq-title"
          value={form.title}
          onChange={(e) => update("title", e.target.value)}
          maxLength={120}
          placeholder="Gider (ör. tamir, vergi, maaş)"
          aria-label="Gider adı"
          autoComplete="off"
          required
        />
        <input
          className="lq-amount num"
          value={form.amount}
          onChange={(e) => update("amount", e.target.value)}
          inputMode="decimal"
          placeholder="Tutar"
          aria-label="Tutar (TL)"
          required
        />
        <input className="lq-date" type="date" value={form.date} onChange={(e) => update("date", e.target.value)} aria-label="Tarih" required />
        <input
          className="lq-note"
          value={form.note}
          onChange={(e) => update("note", e.target.value)}
          maxLength={240}
          placeholder="Not (isteğe bağlı)"
          aria-label="Not"
        />
        <button className={"btn btn-primary lq-save" + (saving ? " is-busy" : "")} type="submit">
          {form.id ? <PencilSimple weight="bold" /> : <Plus weight="bold" />}
          {form.id ? "Kaydet" : "Gider ekle"}
        </button>
        {form.id ? (
          <button className="icon-btn" type="button" onClick={() => setForm(emptyForm(year, month))} aria-label="Düzenlemeyi bırak">
            <X weight="bold" />
          </button>
        ) : null}
      </form>

      <article className="panel glass kasa-detail">
        <div className="panel-head">
          <div>
            <p className="eyebrow">{MONTHS[month - 1]} {year}</p>
            <h2>Ayın dökümü</h2>
          </div>
          <span className={"pill " + (current.balance < 0 ? "pill-bad" : "pill-ok")}>
            {current.balance < 0 ? <ArrowCircleUp weight="fill" /> : <Vault weight="fill" />}
            {current.balance < 0 ? "Eksi" : "Kalan"} {signed(current.balance)}
          </span>
        </div>
        <div className="kasa-detail-grid">
          <section aria-label="Gelirler">
            <h3 className="kasa-sub">Gelirler</h3>
            <div className="feed">
              <div className="feed-item">
                <span className="feed-mark tone-ok"><HouseLine weight="fill" /></span>
                <div className="feed-body">
                  <strong>Kira tahsilatı</strong>
                  <span>{current.rentCount ? current.rentCount + " ödeme · bu ay gelen para" : "Bu ay kira gelmedi"}</span>
                </div>
                <span className="feed-side num tone-ok">{formatCurrency(current.rent)}</span>
              </div>
              <div className="feed-item">
                <span className="feed-mark tone-ok"><Bus weight="fill" /></span>
                <div className="feed-body">
                  <strong>Otobüs kalanı</strong>
                  <span>{current.busDays ? current.busDays + " gün · masraflar düşülmüş" : "Bu ay otobüs kaydı yok"}</span>
                </div>
                <span className="feed-side num tone-ok">{formatCurrency(current.bus)}</span>
              </div>
            </div>
          </section>
          <section aria-label="Giderler">
            <h3 className="kasa-sub">Giderler</h3>
            <div className="feed">
              {monthEntries.length ? (
                monthEntries.map((entry) => (
                  <div className={"feed-item" + (form.id === entry.id ? " is-active" : "")} key={entry.id}>
                    <span className="feed-mark tone-bad"><Receipt weight="fill" /></span>
                    <div className="feed-body">
                      <strong>{entry.title}</strong>
                      <span>
                        {entry.day} {MONTHS[entry.month - 1]} · {WEEKDAYS[new Date(entry.year, entry.month - 1, entry.day).getDay()]}
                        {entry.note ? " · " + entry.note : ""}
                      </span>
                    </div>
                    <span className="feed-side num">−{formatCurrency(entry.amount)}</span>
                    <button className="icon-btn" type="button" onClick={() => edit(entry)} aria-label={entry.title + " giderini düzenle"}>
                      <PencilSimple weight="bold" />
                    </button>
                    <button
                      className={"icon-btn is-danger" + (removing === entry.id ? " is-busy" : "")}
                      type="button"
                      onClick={() => remove(entry)}
                      aria-label={entry.title + " giderini sil"}
                    >
                      <Trash weight="bold" />
                    </button>
                  </div>
                ))
              ) : (
                <div className="empty">
                  <Receipt weight="duotone" />
                  <strong>Bu ay gider yok</strong>
                  <span>Yukarıdaki satıra yaz; tutar bu ayın kalanından düşer.</span>
                </div>
              )}
            </div>
          </section>
        </div>
      </article>

      <section className="kasa-months" aria-label={year + " ayları"}>
        <div className="kasa-months-head">
          <div>
            <p className="eyebrow">{year} · ay ay</p>
            <h2>Geçen aylar</h2>
          </div>
          <div className="view-actions">
            <span className={"pill " + (data.totals.balance < 0 ? "pill-bad" : "pill-ok")}>
              Yıl kalanı {signed(data.totals.balance)}
            </span>
            <button className="icon-btn" type="button" onClick={() => setYear(year - 1)} aria-label="Önceki yıl">
              <CaretLeft weight="bold" />
            </button>
            <button className="icon-btn" type="button" onClick={() => setYear(year + 1)} aria-label="Sonraki yıl">
              <CaretRight weight="bold" />
            </button>
          </div>
        </div>
        {pastMonths.length ? (
          <div className="kasa-grid">
            {pastMonths.map((row) => (
              <button
                key={row.month}
                type="button"
                className={"kasa-card glass" + (row.month === month ? " is-active" : "") + (row.balance < 0 ? " is-negative" : "")}
                onClick={() => pickMonth(row.month)}
                aria-pressed={row.month === month}
                aria-label={MONTHS[row.month - 1] + " " + year + ": gelir " + formatCurrency(row.income) + ", gider " + formatCurrency(row.expense) + ", kalan " + signed(row.balance)}
              >
                <span className="kasa-card-head">
                  <strong>{MONTHS[row.month - 1]}</strong>
                  {row.month === today.getMonth() + 1 && year === today.getFullYear() ? <small>Bu ay</small> : null}
                </span>
                <span className="kasa-card-line"><span>Gelir</span><b className="num tone-ok">{formatCurrency(row.income)}</b></span>
                <span className="kasa-card-line"><span>Gider</span><b className="num tone-bad">{formatCurrency(row.expense)}</b></span>
                {!hidden ? (
                  <span className="kasa-bars" aria-hidden="true">
                    <i className="is-in" style={{ transform: "scaleX(" + row.income / maxIncome + ")" }} />
                    <i className="is-out" style={{ transform: "scaleX(" + row.expense / maxIncome + ")" }} />
                  </span>
                ) : null}
                <span className="kasa-card-left">
                  <span>{row.balance < 0 ? "Eksi" : "Kalan"}</span>
                  <b className={"num " + balanceTone(row.balance)}>{signed(row.balance)}</b>
                </span>
              </button>
            ))}
          </div>
        ) : (
          <div className="empty glass">
            <Vault weight="duotone" />
            <strong>{year} henüz başlamadı</strong>
            <span>Geçmiş yıllar için oklarla geri git.</span>
          </div>
        )}
      </section>
    </div>
  );
}
