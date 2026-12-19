"use client";

import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import type { PegawaiKepegawaian } from "@/lib/validations/hris";
import {
  type DefinisiDomain,
  type DefinisiTab,
  type hitungBadgePengingat,
  kodeTerbaca,
  type TabKepegawaian,
} from "./navigasiKepegawaian";

interface NavigasiKepegawaianProps {
  domains: readonly DefinisiDomain[];
  tabAktif: TabKepegawaian;
  onPilihTab: (tab: TabKepegawaian) => void;
  badge: ReturnType<typeof hitungBadgePengingat>;
  pegawai: readonly PegawaiKepegawaian[];
  onBukaRincian: (pegawai: PegawaiKepegawaian) => void;
}

export function NavigasiKepegawaian({
  domains,
  tabAktif,
  onPilihTab,
  badge,
  pegawai,
  onBukaRincian,
}: NavigasiKepegawaianProps) {
  const [bukaSwitcher, setBukaSwitcher] = useState(false);
  const [bukaCariCepat, setBukaCariCepat] = useState(false);
  const [kataCepat, setKataCepat] = useState("");
  const subTabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const inputCepatRef = useRef<HTMLInputElement | null>(null);

  const domainAktif =
    domains.find((d) => d.tabs.some((t) => t.kunci === tabAktif)) ?? domains[0];
  const tabObjAktif =
    domainAktif?.tabs.find((t) => t.kunci === tabAktif) ?? domainAktif?.tabs[0];

  const totalBadge = useMemo(
    () =>
      Object.values(badge.perDomain).reduce(
        (acc, nilai) => acc + (nilai ?? 0),
        0,
      ),
    [badge.perDomain],
  );

  // Shortcut Ctrl+K / Cmd+K untuk lompat cepat sub-menu atau pegawai.
  useEffect(() => {
    const tanganiKeydown = (event: globalThis.KeyboardEvent) => {
      if (
        !(event.ctrlKey || event.metaKey) ||
        event.key.toLowerCase() !== "k"
      ) {
        return;
      }
      if (bukaCariCepat) {
        event.preventDefault();
        setBukaCariCepat(false);
        return;
      }
      if (document.querySelector('[role="dialog"]')) return;
      const aktif = document.activeElement;
      if (
        aktif instanceof HTMLInputElement ||
        aktif instanceof HTMLTextAreaElement ||
        aktif instanceof HTMLSelectElement ||
        (aktif instanceof HTMLElement && aktif.isContentEditable)
      ) {
        return;
      }
      event.preventDefault();
      setKataCepat("");
      setBukaCariCepat(true);
    };
    window.addEventListener("keydown", tanganiKeydown);
    return () => window.removeEventListener("keydown", tanganiKeydown);
  }, [bukaCariCepat]);

  useEffect(() => {
    if (bukaCariCepat) {
      requestAnimationFrame(() => inputCepatRef.current?.focus());
    }
  }, [bukaCariCepat]);

  const hasilMenu = useMemo(() => {
    const q = kataCepat.trim().toLowerCase();
    const daftar: { domain: DefinisiDomain; tab: DefinisiTab }[] = [];
    for (const domain of domains) {
      for (const tab of domain.tabs) {
        if (
          !q ||
          tab.label.toLowerCase().includes(q) ||
          tab.ringkas.toLowerCase().includes(q) ||
          domain.label.toLowerCase().includes(q)
        ) {
          daftar.push({ domain, tab });
        }
      }
    }
    return daftar;
  }, [domains, kataCepat]);

  const hasilPegawai = useMemo(() => {
    const q = kataCepat.trim().toLowerCase();
    if (!q) return pegawai.slice(0, 6);
    return pegawai
      .filter((p) => {
        const kode = kodeTerbaca(p).toLowerCase();
        return (
          p.nama.toLowerCase().includes(q) ||
          kode.includes(q) ||
          p.unit.toLowerCase().includes(q) ||
          p.jabatan_status.toLowerCase().includes(q)
        );
      })
      .slice(0, 8);
  }, [pegawai, kataCepat]);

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

  const jalankanHasilPertama = () => {
    if (hasilMenu.length > 0) {
      onPilihTab(hasilMenu[0].tab.kunci);
      setBukaCariCepat(false);
      return;
    }
    if (hasilPegawai.length > 0) {
      setBukaCariCepat(false);
      onBukaRincian(hasilPegawai[0]);
    }
  };

  return (
    <div className="space-y-2.5">
      {/* Desktop: 2-Tier Navigation */}
      <div className="hidden space-y-2.5 lg:block">
        <div className="hris-domain-bar flex items-center justify-between gap-2 rounded-2xl p-1.5">
          <div className="flex flex-wrap items-center gap-1.5">
            {domains.map((domain) => {
              const aktif = domain.kunci === domainAktif.kunci;
              const jmlBadge = badge.perDomain[domain.kunci] ?? 0;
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
                  {jmlBadge > 0 ? (
                    <span
                      className={`inline-grid min-w-5 place-items-center rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                        aktif
                          ? "bg-amber-400 text-slate-950"
                          : "bg-rose-500/20 text-rose-300"
                      }`}
                    >
                      {jmlBadge}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            aria-label="Buka lompat cepat kepegawaian"
            onClick={() => {
              setKataCepat("");
              setBukaCariCepat(true);
            }}
            className="inline-flex min-h-9 shrink-0 items-center gap-2 rounded-xl border border-white/10 bg-slate-950/50 px-3 text-xs font-medium text-slate-300 transition hover:bg-slate-800 hover:text-white"
          >
            <Icon name="search" className="size-3.5 shrink-0" />
            <span>Cari cepat</span>
            <kbd className="rounded border border-white/15 bg-white/5 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              Ctrl+K
            </kbd>
          </button>
        </div>

        <div
          role="tablist"
          aria-label={`Sub-menu ${domainAktif.label}`}
          className="hris-sub-nav flex flex-wrap items-center gap-1 border-b border-white/10 pb-0"
        >
          {domainAktif.tabs.map((tab, index) => {
            const aktif = tab.kunci === tabAktif;
            const jmlBadge = badge.perTab[tab.kunci] ?? 0;
            return (
              <button
                key={tab.kunci}
                ref={(el) => {
                  subTabRefs.current[tab.kunci] = el;
                }}
                id={`tab-kepegawaian-${tab.kunci}`}
                type="button"
                role="tab"
                aria-selected={aktif}
                aria-controls="panel-kepegawaian"
                tabIndex={aktif ? 0 : -1}
                onClick={() => onPilihTab(tab.kunci)}
                onKeyDown={(e) => tanganiKeySubTab(e, index)}
                className="hris-sub-tab inline-flex min-h-10 items-center gap-2 px-4 py-2 text-sm font-semibold whitespace-nowrap transition"
              >
                <span>{tab.label}</span>
                {jmlBadge > 0 ? (
                  <span className="inline-grid min-w-5 place-items-center rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300 tabular-nums">
                    {jmlBadge}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      </div>

      {/* Tablet & Mobile: Compact Section Switcher */}
      <div className="flex items-center gap-2 lg:hidden">
        <button
          type="button"
          aria-label="Pilih bagian kepegawaian"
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
          <span className="flex shrink-0 items-center gap-2">
            {totalBadge > 0 ? (
              <span className="inline-grid min-w-5 place-items-center rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300 tabular-nums">
                {totalBadge}
              </span>
            ) : null}
            <Icon name="chevron-down" className="size-4 text-slate-400" />
          </span>
        </button>
        <button
          type="button"
          aria-label="Buka lompat cepat kepegawaian"
          onClick={() => {
            setKataCepat("");
            setBukaCariCepat(true);
          }}
          className="grid size-11 shrink-0 place-items-center rounded-2xl border border-white/10 bg-slate-900 text-slate-300 transition hover:bg-slate-800 hover:text-white"
        >
          <Icon name="search" className="size-4" />
        </button>
      </div>

      {/* Modal Switcher Mobile */}
      {bukaSwitcher ? (
        <Modal
          title="Pilih Bagian Kepegawaian"
          subtitle="Berpindah antar domain dan sub-menu kepegawaian"
          onClose={() => setBukaSwitcher(false)}
          hideFooter
          maxWidth="max-w-md"
        >
          <div className="space-y-4">
            {domains.map((domain) => (
              <section key={domain.kunci} className="space-y-1.5">
                <h4 className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-slate-400">
                  <Icon name={domain.ikon} className="size-3.5 shrink-0" />
                  <span>{domain.label}</span>
                </h4>
                <div className="space-y-1">
                  {domain.tabs.map((tab) => {
                    const aktif = tab.kunci === tabAktif;
                    const jmlBadge = badge.perTab[tab.kunci] ?? 0;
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
                        {jmlBadge > 0 ? (
                          <span className="inline-grid min-w-5 shrink-0 place-items-center rounded-full bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-bold text-rose-300 tabular-nums">
                            {jmlBadge}
                          </span>
                        ) : null}
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </Modal>
      ) : null}

      {/* Modal Quick Jump Ctrl+K / Cmd+K */}
      {bukaCariCepat ? (
        <Modal
          title="Lompat Cepat Kepegawaian"
          subtitle="Cari sub-menu atau nama pegawai (Tekan Enter untuk membuka hasil teratas)"
          onClose={() => setBukaCariCepat(false)}
          hideFooter
          maxWidth="max-w-lg"
        >
          <div className="space-y-4">
            <div className="relative">
              <Icon
                name="search"
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-slate-400"
              />
              <input
                ref={inputCepatRef}
                type="text"
                aria-label="Cari sub-menu atau pegawai"
                placeholder="Ketik nama menu atau pegawai..."
                value={kataCepat}
                onChange={(e) => setKataCepat(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    jalankanHasilPertama();
                  }
                }}
                className="min-h-11 w-full rounded-xl border border-white/10 bg-slate-950 pr-9 pl-10 text-sm text-white outline-none focus:border-sky-500"
              />
              {kataCepat ? (
                <button
                  type="button"
                  aria-label="Hapus kata pencarian cepat"
                  onClick={() => setKataCepat("")}
                  className="absolute top-1/2 right-2.5 grid size-6 -translate-y-1/2 place-items-center rounded-lg text-slate-400 hover:bg-white/10 hover:text-white"
                >
                  <Icon name="x" className="size-3.5" />
                </button>
              ) : null}
            </div>

            {hasilMenu.length > 0 ? (
              <section className="space-y-1.5">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Sub-menu
                </h4>
                <ul className="space-y-1">
                  {hasilMenu.map(({ domain, tab }) => (
                    <li key={tab.kunci}>
                      <button
                        type="button"
                        onClick={() => {
                          onPilihTab(tab.kunci);
                          setBukaCariCepat(false);
                        }}
                        className="flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border border-white/5 bg-slate-950/60 px-3 py-2 text-left text-sm text-slate-200 transition hover:bg-slate-800"
                      >
                        <span className="flex min-w-0 items-center gap-2">
                          <Icon
                            name={domain.ikon}
                            className="size-4 shrink-0 text-sky-400"
                          />
                          <span className="min-w-0">
                            <span className="font-semibold text-white">
                              {tab.label}
                            </span>
                            <span className="ml-2 text-xs text-slate-400">
                              {domain.label}
                            </span>
                          </span>
                        </span>
                        <Icon
                          name="chevron-right"
                          className="size-3.5 shrink-0 text-slate-500"
                        />
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            ) : null}

            {hasilPegawai.length > 0 ? (
              <section className="space-y-1.5">
                <h4 className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
                  Pegawai
                </h4>
                <ul className="space-y-1">
                  {hasilPegawai.map((p) => {
                    const kode = kodeTerbaca(p);
                    return (
                      <li key={p.id_unik}>
                        <button
                          type="button"
                          onClick={() => {
                            setBukaCariCepat(false);
                            onBukaRincian(p);
                          }}
                          className="flex min-h-10 w-full items-center justify-between gap-2 rounded-xl border border-white/5 bg-slate-950/60 px-3 py-2 text-left text-sm text-slate-200 transition hover:bg-slate-800"
                        >
                          <span className="min-w-0">
                            <span className="block truncate font-semibold text-white">
                              {p.nama}
                            </span>
                            <span className="block truncate text-xs text-slate-400">
                              {[
                                p.kelompok,
                                p.unit,
                                p.jabatan_status,
                                kode || "Belum ada NIP/kode",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                            </span>
                          </span>
                          <Icon
                            name="chevron-right"
                            className="size-3.5 shrink-0 text-slate-500"
                          />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </section>
            ) : null}

            {hasilMenu.length === 0 && hasilPegawai.length === 0 ? (
              <p className="py-4 text-center text-sm text-slate-400">
                Tidak ada menu atau pegawai yang cocok dengan "{kataCepat}".
              </p>
            ) : null}
          </div>
        </Modal>
      ) : null}
    </div>
  );
}
