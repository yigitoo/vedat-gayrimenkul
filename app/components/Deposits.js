"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowCounterClockwise,
  CheckCircle,
  Clock,
  MagnifyingGlass,
  MinusCircle,
  PencilSimple,
  PiggyBank,
  WarningCircle,
  XCircle,
} from "@phosphor-icons/react";
import { SheetFrame } from "./Sheets";
import MoneyField from "./MoneyField";
import { apiRequest, cleanNote, formatCurrency, formatDate, initials, matchesSearch, normalizeSearch, parseMoney } from "../lib/client";

/* Depozito takibi. Hiç işaretlenmemiş kiracı "Depozitosuz" (gri) sayılır ve
   toplamlara girmez; depozitosuz oturanlar için hiçbir şey yapmak gerekmez.
   "Alındı" tamamını yazar (yeşil), "Alınmadı" depozitonun beklendiğini ama
   alınmadığını işaretler (kırmızı); kısmi tutar depozitoyu karşılayınca
   kendiliğinden yeşile döner. Seçili düğmeye yeniden basmak işareti kaldırır
   (Depozitosuz). Kiracı arşive giderse burada da Arşiv bölümüne geçer. */

const STATUS = {
  full: { label: "Alındı", tone: "ok", icon: CheckCircle },
  partial: { label: "Kısmi", tone: "warn", icon: Clock },
  none: { label: "Alınmadı", tone: "bad", icon: XCircle },
  free: { label: "Depozitosuz", tone: "calm", icon: MinusCircle },
};

const FILTERS = [
  ["all", "Tümü"],
  ["none", "Alınmadı"],
  ["partial", "Kısmi"],
  ["full", "Alındı"],
  ["free", "Depozitosuz"],
];

function AmountSheet({ item, token, onClose, onSaved }) {
  const [value, setValue] = useState(String(item.amount || ""));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const amount = parseMoney(value);

  async function submit(event) {
    event.preventDefault();
    if (!Number.isFinite(amount) || amount <= 0) {
      setError("Geçerli bir tutar yaz.");
      return;
    }
    setBusy(true);
    try {
      const result = await apiRequest("/api/deposits?id=" + item.id, { method: "PATCH", body: JSON.stringify({ amount }) }, token);
      onSaved(result.deposit, item.name + " · depozito " + formatCurrency(amount) + " olarak kaydedildi.");
    } catch (requestError) {
      setError(requestError.message);
      setBusy(false);
    }
  }

  return (
    <SheetFrame eyebrow="Depozito tutarı" title={item.name} size="compact" onClose={onClose}>
      <form className="sheet-form" onSubmit={submit}>
        <MoneyField
          id="deposit-amount"
          label="Depozito"
          hint={"Aylık kira " + formatCurrency(item.rentAmount)}
          value={value}
          onChange={setValue}
          kind="rent"
          autoFocus
          required
        />
        <div className="deposit-quick">
          {[1, 2, 3].map((times) => (
            <button key={times} type="button" className="btn btn-glass btn-sm" onClick={() => setValue(String(item.rentAmount * times))}>
              {times} kira
            </button>
          ))}
        </div>
        {error ? <p className="form-error" role="alert"><WarningCircle weight="fill" />{error}</p> : null}
        <div className="sheet-actions">
          <button className="btn btn-quiet" type="button" onClick={onClose} disabled={busy}>Vazgeç</button>
          <button className={"btn btn-primary" + (busy ? " is-busy" : "")} type="submit" disabled={busy}>Kaydet</button>
        </div>
      </form>
    </SheetFrame>
  );
}

// Kutuda "18.500" biçiminde görünsün; okurken parseMoney noktayı binlik sayar.
const plain = (value) => (value ? new Intl.NumberFormat("tr-TR", { maximumFractionDigits: 2 }).format(value) : "");

function PartialInput({ item, disabled, onSave }) {
  const [value, setValue] = useState(plain(item.received));
  useEffect(() => setValue(plain(item.received)), [item.received]);

  function commit() {
    const text = value.trim();
    const amount = text ? parseMoney(text) : 0;
    if (!Number.isFinite(amount) || amount < 0) {
      setValue(plain(item.received));
      return;
    }
    if (amount !== item.received) onSave(amount);
  }

  return (
    <label className="deposit-partial">
      <span>Alınan</span>
      <input
        className="num"
        inputMode="decimal"
        value={value}
        placeholder="0"
        disabled={disabled}
        onChange={(event) => setValue(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.currentTarget.blur();
          }
        }}
        aria-label={item.name + " alınan depozito tutarı"}
      />
    </label>
  );
}

export default function DepositsView({ token, onFlash }) {
  const [items, setItems] = useState(null);
  const [filter, setFilter] = useState("all");
  const [query, setQuery] = useState("");
  const [pending, setPending] = useState("");
  const [sheet, setSheet] = useState(null);

  const load = useCallback(async () => {
    try {
      const result = await apiRequest("/api/deposits", {}, token);
      setItems(result.deposits || []);
    } catch (error) {
      setItems((current) => current || []);
      onFlash("bad", error.message);
    }
  }, [token, onFlash]);

  useEffect(() => {
    load();
  }, [load]);

  function replace(next) {
    setItems((current) => (current || []).map((item) => (item.id === next.id ? next : item)));
  }

  async function patch(item, body, message, undoBody) {
    setPending(item.id);
    try {
      const result = await apiRequest("/api/deposits?id=" + item.id, { method: "PATCH", body: JSON.stringify(body) }, token);
      replace(result.deposit);
      onFlash("ok", message, undoBody
        ? {
            label: "Geri al",
            run: async () => {
              const back = await apiRequest("/api/deposits?id=" + item.id, { method: "PATCH", body: JSON.stringify(undoBody) }, token);
              replace(back.deposit);
            },
          }
        : null);
    } catch (error) {
      onFlash("bad", error.message);
    } finally {
      setPending("");
    }
  }

  if (!items) {
    return (
      <div className="view" aria-busy="true">
        <div className="empty">
          <PiggyBank weight="duotone" />
          <strong>Depozitolar hazırlanıyor</strong>
          <span>Kiracılar ve alınan tutarlar toplanıyor.</span>
        </div>
      </div>
    );
  }

  const needle = normalizeSearch(query);
  const active = items.filter((item) => item.isActive);
  const archived = items.filter((item) => !item.isActive);
  const shown = active
    .filter((item) => filter === "all" || item.status === filter)
    .filter((item) => matchesSearch(needle, item.name, item.address));
  const shownArchived = archived.filter((item) => matchesSearch(needle, item.name, item.address));
  // Depozitosuz kiracılar toplama girmez.
  const tracked = active.filter((item) => item.status !== "free");
  const total = tracked.reduce((sum, item) => sum + item.amount, 0);
  const received = tracked.reduce((sum, item) => sum + Math.min(item.received, item.amount), 0);
  const counts = active.reduce((acc, item) => ({ ...acc, [item.status]: (acc[item.status] || 0) + 1 }), {});
  const rate = total ? Math.round((received / total) * 100) : 0;

  return (
    <div className="view deposits-view">
      <section className="deposit-summary glass" aria-label="Depozito özeti">
        <div className="deposit-summary-main">
          <span className="eyebrow">Alınan depozito</span>
          <strong className="num">{formatCurrency(received)}</strong>
          <span className="num">/ {formatCurrency(total)} · %{rate}</span>
        </div>
        <div className="deposit-summary-bar" role="img" aria-label={"Depozitonun yüzde " + rate + " alındı"}>
          <i style={{ width: rate + "%" }} />
        </div>
        <ul className="deposit-summary-counts">
          <li className="tone-ok"><CheckCircle weight="fill" />{counts.full || 0} alındı</li>
          <li className="tone-warn"><Clock weight="fill" />{counts.partial || 0} kısmi</li>
          <li className="tone-bad"><XCircle weight="fill" />{counts.none || 0} alınmadı</li>
          <li className="tone-calm"><MinusCircle weight="fill" />{counts.free || 0} depozitosuz</li>
        </ul>
      </section>

      <div className="view-bar">
        <div className="filters glass glass--chip" role="group" aria-label="Depozito durumu">
          {FILTERS.map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={"filter" + (filter === key ? " is-active" : "")}
              onClick={() => setFilter(key)}
              aria-pressed={filter === key}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="search glass glass--chip">
          <MagnifyingGlass weight="bold" />
          <input
            type="search"
            value={query}
            placeholder="Kiracı ya da adres ara"
            aria-label="Depozitolarda ara"
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
      </div>

      {shown.length ? (
        <div className="deposit-list">
          {shown.map((item, index) => {
            const info = STATUS[item.status];
            const Glyph = info.icon;
            const busy = pending === item.id;
            const undo = { received: item.received, expected: item.expected };
            const isFree = item.status === "free";
            const pct = item.amount ? Math.min(100, Math.round((item.received / item.amount) * 100)) : 0;
            return (
              <article className={"deposit-row glass is-" + item.status} key={item.id} style={{ "--i": index }}>
                <div className="who">
                  <span className="avatar">{initials(item.name)}</span>
                  <div className="who-copy">
                    <strong>{item.name}</strong>
                    {cleanNote(item.address) ? <span>{cleanNote(item.address)}</span> : null}
                  </div>
                </div>

                <button type="button" className={"deposit-amount" + (isFree ? " is-muted" : "")} onClick={() => setSheet(item)} aria-label={item.name + " depozito tutarını değiştir"}>
                  <span>{item.amountIsDefault ? "1 kira bedeli" : "Depozito"}</span>
                  <strong className="num">{formatCurrency(item.amount)}</strong>
                  <PencilSimple weight="bold" aria-hidden="true" />
                </button>

                <div className="deposit-state">
                  <span className={"pill pill-" + info.tone}>
                    <Glyph weight="fill" />
                    {info.label}
                  </span>
                  {item.status === "partial" ? (
                    <small className="num">{formatCurrency(item.remaining)} kaldı</small>
                  ) : null}
                  {isFree ? null : (
                    <span className="deposit-progress" aria-hidden="true"><i className={"tone-" + info.tone} style={{ width: pct + "%" }} /></span>
                  )}
                </div>

                <div className="deposit-actions">
                  <div className="deposit-toggle" role="group" aria-label={item.name + " depozito durumu"}>
                    <button
                      type="button"
                      className={"deposit-btn is-yes" + (item.status === "full" ? " is-on" : "")}
                      aria-pressed={item.status === "full"}
                      disabled={busy}
                      onClick={() => (item.status === "full"
                        ? patch(item, { received: 0, expected: false }, item.name + " · işaret kaldırıldı (depozitosuz).", undo)
                        : patch(item, { received: item.amount, expected: true }, item.name + " · depozito alındı.", undo))}
                    >
                      <CheckCircle weight={item.status === "full" ? "fill" : "bold"} />
                      Alındı
                    </button>
                    <button
                      type="button"
                      className={"deposit-btn is-no" + (item.status === "none" ? " is-on" : "")}
                      aria-pressed={item.status === "none"}
                      disabled={busy}
                      onClick={() => (item.status === "none"
                        ? patch(item, { received: 0, expected: false }, item.name + " · işaret kaldırıldı (depozitosuz).", undo)
                        : patch(item, { received: 0, expected: true }, item.name + " · depozito alınmadı olarak işaretlendi.", undo))}
                    >
                      <XCircle weight={item.status === "none" ? "fill" : "bold"} />
                      Alınmadı
                    </button>
                  </div>
                  <PartialInput
                    item={item}
                    disabled={busy}
                    onSave={(amount) => patch(
                      item,
                      { received: amount, expected: amount > 0 ? true : item.expected },
                      item.name + " · alınan " + formatCurrency(amount) + (amount >= item.amount ? " · depozito tamamlandı." : "."),
                      undo
                    )}
                  />
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <PiggyBank weight="duotone" />
          <strong>{active.length ? "Bu filtrede kiracı yok" : "Henüz kiracı yok"}</strong>
          <span>{active.length ? "Başka bir durum seç ya da aramayı temizle." : "Kiracı eklediğinde depozitosu burada listelenir."}</span>
        </div>
      )}

      {shownArchived.length ? (
        <section className="deposit-archive" aria-labelledby="deposit-archive-title">
          <h2 id="deposit-archive-title" className="eyebrow">Arşiv · çıkan kiracılar</h2>
          <div className="deposit-list">
            {shownArchived.map((item) => {
              const held = Math.min(item.received, item.amount);
              return (
                <article className="deposit-row glass is-archived" key={item.id}>
                  <div className="who">
                    <span className="avatar">{initials(item.name)}</span>
                    <div className="who-copy">
                      <strong>{item.name}</strong>
                      {cleanNote(item.address) ? <span>{cleanNote(item.address)}</span> : null}
                    </div>
                  </div>
                  <div className="deposit-amount is-static">
                    <span>Elde tutulan</span>
                    <strong className="num">{formatCurrency(held)}</strong>
                  </div>
                  <div className="deposit-state">
                    {item.returnedAt ? (
                      <span className="pill pill-ok"><CheckCircle weight="fill" />İade edildi</span>
                    ) : held > 0 ? (
                      <span className="pill pill-warn"><Clock weight="fill" />İade bekliyor</span>
                    ) : (
                      <span className="pill pill-calm">Depozito yok</span>
                    )}
                    {item.returnedAt ? <small>{formatDate(item.returnedAt)}</small> : null}
                  </div>
                  <div className="deposit-actions">
                    {held > 0 || item.returnedAt ? (
                      <button
                        type="button"
                        className={"btn btn-sm " + (item.returnedAt ? "btn-quiet" : "btn-glass")}
                        disabled={pending === item.id}
                        onClick={() => patch(
                          item,
                          { returned: !item.returnedAt },
                          item.name + (item.returnedAt ? " · iade işareti kaldırıldı." : " · depozito iade edildi."),
                          { returned: Boolean(item.returnedAt) }
                        )}
                      >
                        {item.returnedAt ? <ArrowCounterClockwise weight="bold" /> : <CheckCircle weight="bold" />}
                        {item.returnedAt ? "Geri al" : "İade edildi"}
                      </button>
                    ) : null}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}

      {sheet ? (
        <AmountSheet
          item={sheet}
          token={token}
          onClose={() => setSheet(null)}
          onSaved={(next, message) => {
            replace(next);
            setSheet(null);
            onFlash("ok", message);
          }}
        />
      ) : null}
    </div>
  );
}
