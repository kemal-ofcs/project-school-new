"use client";

import { type KeyboardEvent, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { DOMAIN_NILAI, type TabNilai } from "./aturanNavigasiNilai";

interface NavigasiNilaiProps {
  tabAktif: TabNilai;
  onPilihTab: (tab: TabNilai) => void;
}

export function NavigasiNilai({ tabAktif, onPilihTab }: NavigasiNilaiProps) {
  const [bukaSwitcher, setBukaSwitcher] = useState(false);
  const subTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});

  const domainAktif =
    DOMAIN_NILAI.find((d) => d.tabs.some((t) => t.kunci === tabAktif)) ??
    DOMAIN_NILAI[0];
  const tabObjAktif =
    domainAktif?.tabs.find((t) => t.kunci === tabAktif) ?? domainAktif?.tabs[0];

  if (!domainAktif || !tabObjAktif) return null;

  const tanganiKeySubTab = (
    event: KeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    const tabs = domainAktif.tabs;
    let tujuan = -1;
    if (event.key === "ArrowRight") tujuan = (index + 1) % tabs.length;
    else if (event.key === "ArrowLeft")
      tujuan = (index - 1 + tabs.length) % tabs.length;
    else if (event.key === "Home") tujuan = 0;
    else if (event.key === "End") tujuan = tabs.length - 1;
    if (tujuan < 0) return;
    event.preventDefault();
    const target = tabs[tujuan];
    if (!target) return;
    onPilihTab(target.kunci);
    subTabRefs.current[target.kunci]?.focus();
  };

  return (
    <div className="space-y-2.5">
      {/* Desktop: 2-Tier Navigation */}
      <div className="hidden space-y-2.5 lg:block">
        <div className="hris-domain-bar flex items-center justify-between gap-2 rounded-2xl p-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {DOMAIN_NILAI.map((domain) => {
              const aktif = domain.kunci === domainAktif.kunci;
              return (
                <button
                  key={domain.kunci}
                  type="button"
                  aria-pressed={aktif}
                  data-active={aktif ? "true" : undefined}
                  onClick={() => {
                    if (aktif) return;
                    const pertama = domain.tabs[0];
                    if (pertama) onPilihTab(pertama.kunci);
                  }}
                  className="hris-domain-btn inline-flex min-h-10 items-center gap-2 rounded-xl px-3.5 text-sm font-semibold whitespace-nowrap transition"
                >
                  <Icon name={domain.ikon} className="size-4 shrink-0" />
                  <span>{domain.label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div
          role="tablist"
          aria-label={`Sub-menu ${domainAktif.label}`}
          className="hris-sub-nav flex flex-wrap items-center gap-1 border-b border-white/10 pb-0"
        >
          {domainAktif.tabs.map((tab, index) => {
            const aktif = tab.kunci === tabAktif;
            return (
              <button
                key={tab.kunci}
                ref={(el) => {
                  subTabRefs.current[tab.kunci] = el;
                }}
                id={`tab-nilai-${tab.kunci}`}
                type="button"
                role="tab"
                aria-selected={aktif}
                aria-controls="panel-nilai"
                tabIndex={aktif ? 0 : -1}
                onClick={() => onPilihTab(tab.kunci)}
                onKeyDown={(e) => tanganiKeySubTab(e, index)}
                className="hris-sub-tab inline-flex min-h-10 items-center gap-2 px-4 py-2 text-sm font-semibold whitespace-nowrap transition"
              >
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Tablet & Mobile: Compact Section Switcher */}
      <div className="flex items-center gap-2 lg:hidden">
        <button
          type="button"
          aria-label="Pilih bagian nilai akademik"
          aria-haspopup="dialog"
          onClick={() => setBukaSwitcher(true)}
          className="flex min-h-11 min-w-0 flex-1 items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-900 px-3.5 text-left text-sm transition hover:bg-slate-800"
        >
          <span className="flex min-w-0 items-center gap-1.5 truncate">
            <Icon
              name={domainAktif.ikon}
              className="size-4 shrink-0 text-sky-400"
            />
            <span className="truncate text-slate-400">{domainAktif.label}</span>
            <Icon
              name="chevron-right"
              className="size-3.5 shrink-0 text-slate-500"
            />
            <span className="truncate font-semibold text-white">
              {tabObjAktif.label}
            </span>
          </span>
          <Icon
            name="chevron-down"
            className="size-4 shrink-0 text-slate-400"
          />
        </button>
      </div>

      {bukaSwitcher ? (
        <Modal
          title="Pilih Bagian Nilai Akademik"
          subtitle="Berpindah antar domain penilaian dan rapor"
          onClose={() => setBukaSwitcher(false)}
          hideFooter
          maxWidth="max-w-md"
        >
          <div className="space-y-4">
            {DOMAIN_NILAI.map((domain) => (
              <section key={domain.kunci} className="space-y-1.5">
                <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                  <Icon name={domain.ikon} className="size-3.5 shrink-0" />
                  <span>{domain.label}</span>
                </h4>
                <div className="space-y-1">
                  {domain.tabs.map((tab) => {
                    const aktif = tab.kunci === tabAktif;
                    return (
                      <button
                        key={tab.kunci}
                        type="button"
                        onClick={() => {
                          onPilihTab(tab.kunci);
                          setBukaSwitcher(false);
                        }}
                        className={`flex min-h-11 w-full items-center justify-between gap-2 rounded-xl border px-3.5 py-2 text-left transition ${
                          aktif
                            ? "border-sky-500/50 bg-sky-500/15 text-sky-200"
                            : "border-white/10 bg-slate-950/60 text-slate-200 hover:bg-slate-800"
                        }`}
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-semibold">
                            {tab.label}
                          </span>
                          <span className="block truncate text-xs text-slate-400">
                            {tab.ringkas}
                          </span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
