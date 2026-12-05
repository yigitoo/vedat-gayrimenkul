"use client";

import { useState } from "react";
import { WarningCircle } from "@phosphor-icons/react";
import { SheetFrame } from "./Sheets";
import MoneyField from "./MoneyField";
import { apiRequest, formatCurrency, parseMoney } from "../lib/client";

/* Aidat fiyat değişikliği: tek tutar, seçilen bütün kalemlere yazılır.
   Ödenmemiş (kalan) kutular yeni tutara geçer; ödenmiş aylar olduğu gibi kalır. */
export default function DuesPriceSheet({ rows, token, onClose, onSaved }) {
  const kalemler = rows.filter((row) => !row.archived);
  const ortak = [...new Set(kalemler.map((row) => row.amount))];
  const [tutar, setTutar] = useState(ortak.length === 1 ? String(ortak[0]) : "");
  const [secili, setSecili] = useState(() => new Set(kalemler.map((row) => row.dueId)));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const girilen = parseMoney(tutar);
  const kalanKutu = kalemler
    .filter((row) => secili.has(row.dueId))
    .reduce((sum, row) => sum + row.months.filter((cell) => cell.covered && !cell.paid).length, 0);

  function degistir(id) {
    setSecili((onceki) => {
      const yeni = new Set(onceki);
      if (yeni.has(id)) yeni.delete(id);
      else yeni.add(id);
      return yeni;
    });
  }

  async function kaydet(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const sonuc = await apiRequest(
        "/api/dues",
        { method: "PUT", body: JSON.stringify({ dueIds: [...secili], amount: tutar }) },
        token
      );
      await onSaved(
        "Aidat " + formatCurrency(sonuc.amount) + " oldu · " + secili.size + " kalem; kalan kutular yeni tutarda."
      );
    } catch (requestError) {
      setError(requestError.message);
      setBusy(false);
    }
  }

  return (
    <SheetFrame eyebrow="Aidat" title="Aidat tutarını değiştir" onClose={onClose}>
      <form className="sheet-form" onSubmit={kaydet}>
        <MoneyField
          id="dues-price"
          label="Yeni aylık aidat"
          kind="due"
          required
          autoFocus
          value={tutar}
          onChange={setTutar}
          hint="Ödenmemiş bütün kutular bu tutara geçer. Ödenmiş aylar değişmez."
        />

        <fieldset className="dues-price-list">
          <legend>Hangi kalemlerde geçerli</legend>
          {kalemler.map((row) => (
            <label className="bulk-check" key={row.dueId}>
              <input type="checkbox" checked={secili.has(row.dueId)} onChange={() => degistir(row.dueId)} />
              <span>
                <strong>{row.label}</strong>
                {row.tenantName ? " · " + row.tenantName : ""}
              </span>
              <span className="num">{formatCurrency(row.amount)}</span>
            </label>
          ))}
        </fieldset>

        <p className="field-hint">
          {secili.size} kalem seçili · bu dönemde {kalanKutu} kalan kutu yeni tutara geçer.
        </p>

        {error ? (
          <p className="form-error" role="alert">
            <WarningCircle weight="fill" />
            {error}
          </p>
        ) : null}

        <div className="sheet-actions">
          <button className="btn btn-quiet" type="button" onClick={onClose}>Vazgeç</button>
          <button
            className={"btn btn-primary" + (busy ? " is-busy" : "")}
            type="submit"
            disabled={!Number.isFinite(girilen) || girilen <= 0 || !secili.size}
          >
            Tutarı uygula
          </button>
        </div>
      </form>
    </SheetFrame>
  );
}

const AYLAR = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

export function duesStartLabel(value) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(value || ""));
  return match ? AYLAR[Number(match[2]) - 1] + " " + match[1] : "";
}

/* Aidat toplama başlangıcı: bu aydan önceki aidat kutuları pasif ("—").
   Eski işaretler silinmez; Hizala ile aktif aylara taşınabilir. */
export function DuesStartSheet({ value, token, onClose, onSaved }) {
  const match = /^(\d{4})-(\d{2})$/.exec(String(value || ""));
  const today = new Date();
  const [ay, setAy] = useState(match ? Number(match[2]) : today.getMonth() + 1);
  const [yil, setYil] = useState(match ? Number(match[1]) : today.getFullYear());
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const yillar = Array.from({ length: 6 }, (u, i) => today.getFullYear() - 4 + i);

  async function kaydet(event) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      const deger = yil + "-" + String(ay).padStart(2, "0");
      await apiRequest("/api/dues", { method: "POST", body: JSON.stringify({ action: "start", duesStart: deger }) }, token);
      await onSaved("Aidat toplama başlangıcı " + duesStartLabel(deger) + " oldu; öncesi pasif.");
    } catch (requestError) {
      setError(requestError.message);
      setBusy(false);
    }
  }

  return (
    <SheetFrame eyebrow="Aidat" title="Aidat toplama başlangıcı" size="compact" onClose={onClose}>
      <form className="sheet-form" onSubmit={kaydet}>
        <div className="dues-start-fields">
          <label className="field">
            <span>Ay</span>
            <select value={ay} onChange={(event) => setAy(Number(event.target.value))}>
              {AYLAR.map((ad, i) => <option key={ad} value={i + 1}>{ad}</option>)}
            </select>
          </label>
          <label className="field">
            <span>Yıl</span>
            <select value={yil} onChange={(event) => setYil(Number(event.target.value))}>
              {yillar.map((y) => <option key={y} value={y}>{y}</option>)}
            </select>
          </label>
        </div>
        <p className="field-hint">
          Bu aydan önceki aidat kutuları pasif (—) olur ve toplama girmez. O aylarda eski işaret varsa kaybolmaz; üstteki Hizala şeridiyle sonraki boş aylara taşıyabilirsin.
        </p>
        {error ? (
          <p className="form-error" role="alert">
            <WarningCircle weight="fill" />
            {error}
          </p>
        ) : null}
        <div className="sheet-actions">
          <button className="btn btn-quiet" type="button" onClick={onClose}>Vazgeç</button>
          <button className={"btn btn-primary" + (busy ? " is-busy" : "")} type="submit">Kaydet</button>
        </div>
      </form>
    </SheetFrame>
  );
}
