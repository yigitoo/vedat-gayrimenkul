"use client";

import { useEffect, useRef, useState } from "react";
import { CaretDown, DotsThree } from "@phosphor-icons/react";

/* Satır menüsü (⋯): ikincil işlemler burada durur, satırda yalnız ana işlem
   görünür. Dışarı tıklayınca ya da Esc ile kapanır; klavyeyle gezilebilir. */
export default function RowMenu({ label, items, buttonLabel, buttonIcon: ButtonIcon, buttonClass = "btn btn-primary btn-wide", align = "right" }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);

  useEffect(() => {
    if (!open) return undefined;
    function onDown(event) {
      if (ref.current && !ref.current.contains(event.target)) setOpen(false);
    }
    function onKey(event) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const visible = items.filter(Boolean);
  return (
    <div className={"row-menu" + (open ? " is-open" : "")} ref={ref}>
      {buttonLabel ? (
        <button
          type="button"
          className={buttonClass}
          aria-haspopup="menu"
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}
        >
          {ButtonIcon ? <ButtonIcon weight="bold" /> : null}
          {buttonLabel}
          <CaretDown weight="bold" className="row-menu-caret" />
        </button>
      ) : (
        <button
          type="button"
          className="icon-btn row-menu-btn"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={label}
          onClick={() => setOpen((value) => !value)}
        >
          <DotsThree weight="bold" />
        </button>
      )}
      {open ? (
        <div className={"row-menu-list glass" + (align === "left" ? " is-left" : "")} role="menu">
          {visible.map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.label}
                type="button"
                role="menuitem"
                className={"row-menu-item" + (item.tone ? " tone-" + item.tone : "")}
                onClick={() => {
                  setOpen(false);
                  item.onClick();
                }}
              >
                {Icon ? <Icon weight="bold" /> : null}
                {item.label}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
