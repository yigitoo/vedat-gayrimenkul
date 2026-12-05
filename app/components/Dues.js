"use client";

import {
  ArrowsClockwise,
  Buildings,
  CalendarBlank,
  CaretRight as Go,
  CaretLeft,
  CaretRight,
  CheckCircle,
  Clock,
  DownloadSimple,
  PencilSimple,
  Plus,
  Tag,
  Trash,
} from "@phosphor-icons/react";
import RowMenu from "./RowMenu";
import { duesStartLabel } from "./DuesPriceSheet";
import { cleanNote, downloadCsv, formatCurrency, formatDate, formatMoneyShort } from "../lib/client";

const MONTH_LONG = [
  "Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran",
  "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık",
];

/* Aidat kutucuğu: ödendiyse yeşil; başlangıçtan önce / bitişten sonra
   (kapsam dışı) pasif "—"; günü geçtiyse gecikti; değilse bekliyor. */
const CELL = {
  paid: { label: "Ödendi", glyph: CheckCircle },
  overdue: { label: "Gecikti", glyph: Clock },
  pending: { label: "Bekliyor", glyph: Clock },
  outside: { label: "Kapsam dışı", glyph: null },
};

function cellState(cell) {
  // Aidat toplama başlamadan önceki ay: işaretli olsa bile pasif.
  if (cell.beforeStart) return "outside";
  if (cell.paid) return "paid";
  if (!cell.covered) return "outside";
  if (cell.status === "overdue") return "overdue";
  return "pending";
}

function cellTitle(row, cell) {
  const period = MONTH_LONG[cell.month - 1] + (cell.year ? " " + cell.year : "");
  const state = CELL[cellState(cell)].label;
  const tail = cell.beforeStart
    ? "Aidat toplaması bu aydan sonra başladı."
    : cell.paid ? "Tutarı düzeltmek için dokunun." : cell.covered ? "Ödendi olarak işaretlemek için dokunun." : "Bu ay aidat dönemi dışında.";
  return `${row.label} · ${period} · ${state} · ${formatCurrency(cell.amount)}. ${tail}`;
}

export default function DuesView({
  grid,
  busy,
  pending,
  onOffset,
  onToggle,
  onCreate,
  onReprice,
  onAlign,
  onStart,
  onEdit,
  onToggleActive,
  onDelete,
}) {
  if (!grid) {
    return (
      <div className="view" aria-busy="true">
        <div className="empty">
          <Buildings weight="duotone" />
          <strong>Aidat tablosu hazırlanıyor</strong>
          <span>Her kalemin 12 ayı kendi döneminden toplanıyor.</span>
        </div>
      </div>
    );
  }

  const totals = grid.totals;
  const offset = grid.offset || 0;
  const alignCount = grid.rows.reduce((sum, row) => sum + (row.alignMoves ? row.alignMoves.length : 0), 0);
  const periodName = offset === 0 ? "Bu dönem" : offset < 0 ? Math.abs(offset) + " dönem önce" : offset + " dönem sonra";

  function exportCsv() {
    downloadCsv(
      "vedat-gayrimenkul-aidat-" + (offset === 0 ? "bu-donem" : "donem" + (offset > 0 ? "+" : "") + offset) + ".csv",
      ["Daire", "Aidat kalemi", "İlgili kiracı", "Ayın günü", "Dönem", ...Array.from({ length: 12 }, (u, i) => (i + 1) + ". ay"), "Beklenen", "Ödenen", "Açık", "Oran"],
      grid.rows.filter((row) => !row.archived).map((row) => [
        row.unit || "—",
        row.title,
        row.tenantName || "Genel",
        row.dayOfMonth,
        row.period ? row.period.label : "",
        ...row.months.map((cell) => cell.label + ": " + CELL[cellState(cell)].label),
        row.expected,
        row.settled,
        row.outstanding,
        row.rate + "%",
      ])
    );
  }

  return (
    <div className="view" data-busy={busy} aria-busy={busy}>
      <div className="view-bar">
        <p className="view-summary">
          {totals.dueCount} aidat kalemi · {totals.paidMonths} ay ödendi ·{" "}
          {formatCurrency(totals.settled)} / {formatCurrency(totals.expected)}
        </p>
        <div className="view-actions">
          <div className="period glass glass--chip">
            <button type="button" onClick={() => onOffset(offset - 1)} aria-label="Önceki dönem">
              <CaretLeft weight="bold" />
            </button>
            <strong>{periodName}</strong>
            <button type="button" onClick={() => onOffset(offset + 1)} aria-label="Sonraki dönem">
              <CaretRight weight="bold" />
            </button>
          </div>
          {grid.rows.length ? (
            <button className="btn btn-glass btn-sm" type="button" onClick={onReprice}>
              <Tag weight="bold" />
              Tutar değiştir
            </button>
          ) : null}
          <button className="btn btn-glass btn-sm" type="button" onClick={exportCsv}>
            <DownloadSimple weight="bold" />
            Dışa aktar
          </button>
          <button className="btn btn-primary btn-sm" type="button" onClick={onCreate}>
            <Plus weight="bold" />
            Aidat ekle
          </button>
        </div>
      </div>

      {offset === 0 && alignCount ? (
        <button type="button" className="ov-raise-line glass dues-align" onClick={onAlign}>
          <ArrowsClockwise weight="bold" />
          <span>
            <strong>{alignCount} işaretli ay</strong> eski takvim yılı görünümünden kaymış görünüyor; sözleşme
            başlangıcından itibaren yerleştirilebilir.
          </span>
          <span className="ov-raise-go">Hizala <Go weight="bold" /></span>
        </button>
      ) : null}

      <div className="pg-legend" role="note">
        <span className="pg-key state-paid"><CheckCircle weight="fill" />Ödendi</span>
        <span className="pg-key state-overdue"><Clock weight="fill" />Gecikti</span>
        <span className="pg-key state-pending"><Clock weight="fill" />Bekliyor</span>
        {grid.duesStart ? (
          <button type="button" className="dues-start-chip" onClick={onStart}>
            <CalendarBlank weight="bold" />
            Toplama başlangıcı: <strong>{duesStartLabel(grid.duesStart)}</strong>
          </button>
        ) : null}
        <span className="pg-hint">
          Boş kareye dokun: ödendi işaretlenir, gider kaydı oluşur. Dolu kareye dokun: tutarı düzelt. "—" dönem dışı (toplama başlamadan önceki aylar).
        </span>
      </div>

      {grid.rows.length ? (
        <div className="pg-table glass" role="table" aria-label="Aidat dönem tablosu">
          {grid.rows.map((row) => {
            const covered = row.months.filter((cell) => cell.covered).length;
            const meta = [
              row.unit ? row.title : null,
              row.tenantName || "Genel gider",
              "ayın " + row.dayOfMonth + ". günü",
              row.isActive ? null : "duraklatıldı",
            ].filter(Boolean).join(" · ");
            return (
              <div className={"pg-row" + (row.isActive ? "" : " is-muted")} role="row" key={row.dueId}>
                <div className="pg-name" role="rowheader">
                  <strong>{row.label}</strong>
                  <span>{meta}</span>
                  {row.period ? <small>{row.period.label}</small> : null}
                </div>

                <div className="pg-squares" role="group" aria-label={row.label + " · " + (row.period ? row.period.label : "") + " ayları"}>
                  {row.months.map((cell) => {
                    const state = cellState(cell);
                    const info = CELL[state];
                    const Glyph = info.glyph;
                    const key = row.dueId + ":" + cell.year + ":" + cell.month;
                    const isPending = pending === key;
                    const passive = state === "outside";
                    return (
                      <button
                        key={cell.year + "-" + cell.month}
                        type="button"
                        className={
                          "pg-sq state-" + state +
                          (isPending ? " is-pending" : "") +
                          (cell.isCurrent ? " is-now" : "")
                        }
                        onClick={() => onToggle(row, cell)}
                        disabled={isPending || passive}
                        aria-pressed={cell.paid}
                        aria-label={cellTitle(row, cell)}
                        title={cellTitle(row, cell)}
                      >
                        <span className="pg-sq-month">{(cell.label || "").split(" ")[0]}</span>
                        <span className="pg-sq-amount num">{passive ? "—" : formatMoneyShort(cell.amount)}</span>
                        {Glyph ? <Glyph weight={cell.paid ? "fill" : "bold"} className="pg-sq-glyph" /> : null}
                      </button>
                    );
                  })}
                </div>

                <div className="pg-sum">
                  <strong className="num">{formatCurrency(row.settled)}</strong>
                  <span className="num">
                    {row.paidMonths}/{covered} ay · {formatMoneyShort(row.amount)}
                    {row.outstanding ? <em className="tone-bad"> · {formatMoneyShort(row.outstanding)} açık</em> : null}
                  </span>
                </div>

                <RowMenu
                  label={row.label + " işlemleri"}
                  items={[
                    { label: "Düzenle", icon: PencilSimple, onClick: () => onEdit(row) },
                    { label: row.isActive ? "Duraklat" : "Sürdür", icon: Clock, onClick: () => onToggleActive(row) },
                    { label: "Sil", icon: Trash, tone: "bad", onClick: () => onDelete(row) },
                  ]}
                />

                {row.earlierPaid || row.laterPaid ? (
                  <p className="pg-note">
                    <CheckCircle weight="fill" />
                    {[
                      row.earlierPaid ? "Önceki dönemlerde " + row.earlierPaid + " ay işaretli (‹ ile gör)" : null,
                      row.laterPaid ? "Sonraki dönemlerde " + row.laterPaid + " ay önden işaretli (› ile gör)" : null,
                    ].filter(Boolean).join(" · ")}
                  </p>
                ) : null}

                {row.endDate || cleanNote(row.note) ? (
                  <p className="pg-note">
                    <Clock weight="fill" />
                    {[
                      row.endDate ? formatDate(row.startDate) + " – " + formatDate(row.endDate) + " arası geçerli" : null,
                      cleanNote(row.note) || null,
                    ].filter(Boolean).join(" · ")}
                  </p>
                ) : null}
              </div>
            );
          })}
        </div>
      ) : (
        <div className="empty">
          <Buildings weight="duotone" />
          <strong>Henüz aidat kalemi yok</strong>
          <span>
            Daire daire ekleyin: her daire için kiracının kira dönemine göre 12 kutucuk
            oluşur, işaretledikçe gider ve raporlara işlenir.
          </span>
        </div>
      )}

      <article className="glass strip-panel" aria-label="Dönem aidat toplamı">
        <p className="strip-title">{periodName} aidat toplamı</p>
        <div className="strip">
          <div className="strip-item">
            <strong className="num">{formatCurrency(totals.settled)}</strong>
            <span>Ödenen</span>
            <small>%{totals.rate} oran</small>
          </div>
          <div className="strip-item">
            <strong className="num">{formatCurrency(totals.expected)}</strong>
            <span>Beklenen</span>
            <small>{totals.dueCount} kalem</small>
          </div>
          <div className="strip-item">
            <strong className="num">{formatCurrency(totals.outstanding)}</strong>
            <span>Açık aidat</span>
            <small>{Math.max(totals.coveredMonths - totals.paidMonths, 0)} işaretlenmemiş ay</small>
          </div>
          <div className="strip-item">
            <strong className="num">{totals.paidMonths}</strong>
            <span>İşaretli ay</span>
            <small>{totals.coveredMonths} kutucuk</small>
          </div>
        </div>
      </article>
    </div>
  );
}
