"use client";

import dynamic from "next/dynamic";
import { redirect } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { AppShell } from "@/components/AppShell";
import {
  DialogCetakSurat,
  mapelSemesterAktif,
  type PermintaanSurat,
  permintaanKeteranganAktif,
} from "@/components/kepegawaian/DialogCetakSurat";
import { pesanGalat, TOMBOL } from "@/components/kepegawaian/gaya";
import { ImporDataDiri } from "@/components/kepegawaian/ImporDataDiri";
import { NavigasiKepegawaian } from "@/components/kepegawaian/KepegawaianNavigasi";
import {
  type FilterStatusKpi,
  hitungBadgePengingat,
  resolusiTab,
  saringDomain,
  semuaTabSah,
  type TabKepegawaian,
} from "@/components/kepegawaian/navigasiKepegawaian";
import { cetakBanyakPenilaian } from "@/components/kepegawaian/PenilaianKinerja";
import { RincianPegawai } from "@/components/kepegawaian/RincianPegawai";
import { RingkasanKepegawaian } from "@/components/kepegawaian/RingkasanKepegawaian";
import { TabDaftar } from "@/components/kepegawaian/TabDaftar";
import type { AwalKeluar } from "@/components/kepegawaian/TabKeluar";
import { TabOrganisasi } from "@/components/kepegawaian/TabOrganisasi";
import { TabStruktur } from "@/components/kepegawaian/TabStruktur";
import {
  MenuDropdown,
  type MenuDropdownItem,
} from "@/components/personnel/MenuDropdown";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { MemuatHalaman } from "@/components/ui/MemuatHalaman";
import { PageHeader } from "@/components/ui/PageHeader";
import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getPerluPerhatian,
  muatOrgKepegawaian,
  type OrgKepegawaian,
  type PegawaiKepegawaian,
} from "@/lib/gateways/hris";
import {
  type ItemPengingat,
  IZIN_PENGINGAT,
} from "@/lib/validations/hr-pengingat";
import { PESAN_LURING } from "@/lib/validations/hris";

function MemuatPanel() {
  return (
    <div className="rounded-2xl border border-white/10 bg-slate-900/50 px-4 py-8 text-center text-sm text-slate-400">
      Memuat panel…
    </div>
  );
}

const TabKontrak = dynamic(
  () => import("@/components/kepegawaian/TabKontrak").then((m) => m.TabKontrak),
  { ssr: false, loading: MemuatPanel },
);
const TabTugas = dynamic(
  () => import("@/components/kepegawaian/TabTugas").then((m) => m.TabTugas),
  { ssr: false, loading: MemuatPanel },
);
const TabLaporanPtk = dynamic(
  () =>
    import("@/components/kepegawaian/TabLaporanPtk").then(
      (m) => m.TabLaporanPtk,
    ),
  { ssr: false, loading: MemuatPanel },
);
const TabBebanMengajar = dynamic(
  () =>
    import("@/components/kepegawaian/TabBebanMengajar").then(
      (m) => m.TabBebanMengajar,
    ),
  { ssr: false, loading: MemuatPanel },
);
const TabSurat = dynamic(
  () => import("@/components/kepegawaian/TabSurat").then((m) => m.TabSurat),
  { ssr: false, loading: MemuatPanel },
);
const TabKeluar = dynamic(
  () => import("@/components/kepegawaian/TabKeluar").then((m) => m.TabKeluar),
  { ssr: false, loading: MemuatPanel },
);
const TabKinerja = dynamic(
  () => import("@/components/kepegawaian/TabKinerja").then((m) => m.TabKinerja),
  { ssr: false, loading: MemuatPanel },
);
const TabRekrutmen = dynamic(
  () =>
    import("@/components/kepegawaian/TabRekrutmen").then((m) => m.TabRekrutmen),
  { ssr: false, loading: MemuatPanel },
);
const TabPelatihan = dynamic(
  () =>
    import("@/components/kepegawaian/TabPelatihan").then((m) => m.TabPelatihan),
  { ssr: false, loading: MemuatPanel },
);
const TabReimburse = dynamic(
  () =>
    import("@/components/kepegawaian/TabReimburse").then((m) => m.TabReimburse),
  { ssr: false, loading: MemuatPanel },
);

export default function KepegawaianPage() {
  const { user, isAuthenticated, isLoading } = useAuth();
  const [tab, setTab] = useState<TabKepegawaian>("daftar");
  const [org, setOrg] = useState<OrgKepegawaian | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [pesan, setPesan] = useState<string | null>(null);
  const [awalKeluar, setAwalKeluar] = useState<AwalKeluar | null>(null);
  const [memuatUlang, setMemuatUlang] = useState(false);

  const [pengingatItems, setPengingatItems] = useState<ItemPengingat[]>([]);
  const [pengingatLuring, setPengingatLuring] = useState(false);
  const [pengingatMemuat, setPengingatMemuat] = useState(false);

  const [filterStatusKpi, setFilterStatusKpi] = useState<FilterStatusKpi>("");
  const [cariDaftarAwal, setCariDaftarAwal] = useState<string | undefined>(
    undefined,
  );
  const [cariKontrakAwal, setCariKontrakAwal] = useState<string | undefined>(
    undefined,
  );

  const [impor, setImpor] = useState(false);
  const [rincian, setRincian] = useState<PegawaiKepegawaian | null>(null);
  const [cetak, setCetak] = useState<PermintaanSurat | null>(null);

  const awalTerpakai = useCallback(() => setAwalKeluar(null), []);
  const bersihGalat = useCallback(() => setGalat(null), []);
  const bersihCariDaftarAwal = useCallback(
    () => setCariDaftarAwal(undefined),
    [],
  );
  const bersihCariKontrakAwal = useCallback(
    () => setCariKontrakAwal(undefined),
    [],
  );

  const bolehAkses = canAccessArea(user, "kepegawaian");
  const bolehPengingat =
    isAuthenticated && IZIN_PENGINGAT.some((izin) => hasPermission(user, izin));

  const domains = useMemo(
    () => saringDomain((izin) => hasPermission(user, izin)),
    [user],
  );
  const tabSah = useMemo(() => semuaTabSah(domains), [domains]);
  const tabAktif = resolusiTab(tab, tabSah);

  const badge = useMemo(
    () => hitungBadgePengingat(pengingatItems),
    [pengingatItems],
  );
  const hariIni = formatTanggalOperasional(Date.now());

  const pilihTab = useCallback(
    (tujuan: TabKepegawaian, dorongRiwayat = true) => {
      const sah = resolusiTab(tujuan, tabSah);
      setTab(sah);
      if (!dorongRiwayat || typeof window === "undefined") return;
      const url = new URL(window.location.href);
      if (url.searchParams.get("section") !== sah) {
        url.searchParams.set("section", sah);
        window.history.pushState(
          { section: sah },
          "",
          `${url.pathname}${url.search}${url.hash}`,
        );
      }
    },
    [tabSah],
  );

  // Sinkronkan ?section= pada pemuatan awal & tombol Back/Forward browser.
  useEffect(() => {
    if (isLoading || !isAuthenticated || !bolehAkses) return;
    const bacaUrl = () => {
      const param = new URLSearchParams(window.location.search).get("section");
      if (param) {
        setTab(resolusiTab(param, tabSah));
      }
    };
    bacaUrl();
    window.addEventListener("popstate", bacaUrl);
    return () => window.removeEventListener("popstate", bacaUrl);
  }, [isLoading, isAuthenticated, bolehAkses, tabSah]);

  const muatOrg = useCallback(async () => {
    try {
      setOrg(await muatOrgKepegawaian());
      setGalat(null);
    } catch (error) {
      setGalat(pesanGalat(error));
    }
  }, []);

  const muatPengingat = useCallback(async () => {
    if (!bolehPengingat) return;
    setPengingatMemuat(true);
    try {
      const hasil = await getPerluPerhatian();
      setPengingatItems(hasil.items);
      setPengingatLuring(false);
    } catch (error: unknown) {
      setPengingatItems([]);
      setPengingatLuring(
        error instanceof Error && error.message === PESAN_LURING,
      );
    } finally {
      setPengingatMemuat(false);
    }
  }, [bolehPengingat]);

  const muatSemua = useCallback(async () => {
    setMemuatUlang(true);
    try {
      await Promise.all([muatOrg(), muatPengingat()]);
    } finally {
      setMemuatUlang(false);
    }
  }, [muatOrg, muatPengingat]);

  useEffect(() => {
    if (!isLoading && isAuthenticated && bolehAkses) void muatSemua();
  }, [isLoading, isAuthenticated, bolehAkses, muatSemua]);

  const cetakKeteranganUntuk = useCallback(
    async (p: PegawaiKepegawaian) => {
      setRincian(null);
      try {
        const mapel =
          p.kelompok === "Guru" && hasPermission(user, "teachers.view")
            ? await mapelSemesterAktif(p.id_unik)
            : [];
        setCetak(permintaanKeteranganAktif(p.id_unik, p.nama, mapel));
      } catch (error) {
        setGalat(pesanGalat(error));
      }
    },
    [user],
  );

  if (isLoading) {
    return <MemuatHalaman />;
  }
  if (!isAuthenticated) {
    redirect("/login");
  }
  if (!bolehAkses) {
    redirect("/forbidden");
  }

  const bolehUbah = hasPermission(user, "hr.org.manage");
  const bolehImpor =
    hasPermission(user, "hr.personal.manage") ||
    hasPermission(user, "hr.finance.manage");
  const bolehCetakKeterangan = hasPermission(user, "hr.duty.manage");
  const jumlahUnit = org
    ? new Set(org.pegawai.map((p) => p.unit).filter(Boolean)).size
    : 0;
  const jumlahBagianAktif = org
    ? org.bagian.filter((b) => b.is_aktif === 1).length
    : 0;

  const tambahItems: MenuDropdownItem[] = [
    ...(hasPermission(user, "teachers.manage")
      ? [
          {
            id: "tambah-guru",
            label: "Tambah Guru",
            subtitle: "Buka halaman Data Guru",
            icon: "users" as const,
            href: "/guru",
          },
        ]
      : []),
    ...(hasPermission(user, "employees.manage")
      ? [
          {
            id: "tambah-karyawan",
            label: "Tambah Tenaga Kependidikan",
            subtitle: "Buka halaman Data Karyawan",
            icon: "user" as const,
            href: "/karyawan",
          },
        ]
      : []),
  ];

  const handleTindakLanjut = (tujuanTab: TabKepegawaian, cariAwal?: string) => {
    if (tujuanTab === "kontrak" && cariAwal) {
      setCariKontrakAwal(cariAwal);
    } else if (tujuanTab === "daftar") {
      setFilterStatusKpi("");
      if (cariAwal) setCariDaftarAwal(cariAwal);
    }
    pilihTab(tujuanTab);
  };

  return (
    <AppShell>
      <PageHeader
        eyebrow="Personil"
        title="Kepegawaian"
        description="Guru dan tenaga kependidikan menurut unit, bagian, jabatan, dan atasan langsung."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-label="Muat ulang data kepegawaian"
              title="Muat ulang data kepegawaian"
              disabled={memuatUlang}
              onClick={() => void muatSemua()}
              className="grid size-10 shrink-0 place-items-center rounded-xl border border-white/10 bg-slate-900 text-slate-200 transition hover:bg-slate-800 disabled:opacity-50"
            >
              <Icon
                name="refresh"
                className={`size-4 ${memuatUlang ? "animate-spin" : ""}`}
              />
            </button>
            {bolehImpor ? (
              <button
                type="button"
                className={TOMBOL}
                onClick={() => setImpor(true)}
              >
                Impor Data Diri
              </button>
            ) : null}
            {tambahItems.length > 0 ? (
              <MenuDropdown
                triggerLabel="Tambah Pegawai"
                triggerIcon="plus"
                triggerAriaLabel="Tambah pegawai baru"
                triggerClassName="inline-flex min-h-10 items-center gap-2 rounded-xl bg-sky-700 px-4 text-sm font-semibold text-on-accent transition hover:bg-sky-600 disabled:opacity-50"
                items={tambahItems}
              />
            ) : null}
          </div>
        }
      />

      {galat ? (
        <FeedbackBanner tone="error" onDismiss={() => setGalat(null)}>
          {galat}
        </FeedbackBanner>
      ) : null}
      {pesan ? (
        <FeedbackBanner tone="success" onDismiss={() => setPesan(null)}>
          {pesan}
        </FeedbackBanner>
      ) : null}

      <div className="space-y-4">
        {org ? (
          <RingkasanKepegawaian
            pegawai={org.pegawai}
            jumlahUnit={jumlahUnit}
            jumlahBagianAktif={jumlahBagianAktif}
            filterStatusAktif={filterStatusKpi}
            tabAktif={tabAktif}
            onPilihFilterKpi={(status) => {
              setFilterStatusKpi(status);
              pilihTab("daftar");
            }}
            bolehPengingat={bolehPengingat}
            pengingatItems={pengingatItems}
            pengingatLuring={pengingatLuring}
            pengingatMemuat={pengingatMemuat}
            onTindakLanjut={handleTindakLanjut}
          />
        ) : null}

        <NavigasiKepegawaian
          domains={domains}
          tabAktif={tabAktif}
          onPilihTab={pilihTab}
          badge={badge}
          pegawai={org?.pegawai ?? []}
          onBukaRincian={setRincian}
        />

        <div
          id="panel-kepegawaian"
          role="tabpanel"
          aria-labelledby={`tab-kepegawaian-${tabAktif}`}
        >
          {!org ? (
            <p className="text-sm text-slate-400">Memuat data kepegawaian…</p>
          ) : tabAktif === "daftar" ? (
            <TabDaftar
              org={org}
              hariIni={hariIni}
              pengingatItems={pengingatItems}
              filterStatusKpi={filterStatusKpi}
              onUbahFilterStatusKpi={setFilterStatusKpi}
              cariAwal={cariDaftarAwal}
              onCariAwalTerpakai={bersihCariDaftarAwal}
              onBukaRincian={setRincian}
              onCetakKeterangan={
                bolehCetakKeterangan
                  ? (p) => void cetakKeteranganUntuk(p)
                  : undefined
              }
              onBukaKontrak={(nama) => {
                setCariKontrakAwal(nama);
                pilihTab("kontrak");
              }}
            />
          ) : tabAktif === "keluar" ? (
            <TabKeluar
              org={org}
              awal={awalKeluar}
              boleh={(izin) => hasPermission(user, izin)}
              onAwalTerpakai={awalTerpakai}
              onPesan={setPesan}
            />
          ) : tabAktif === "struktur" ? (
            <TabStruktur org={org} onBukaRincian={setRincian} />
          ) : tabAktif === "kontrak" ? (
            <TabKontrak
              org={org}
              bolehUbah={hasPermission(user, "hr.contract.manage")}
              bolehCetak={hasPermission(user, "hr.duty.manage")}
              cariAwal={cariKontrakAwal}
              onCariAwalTerpakai={bersihCariKontrakAwal}
              onPesan={setPesan}
              onGalat={setGalat}
            />
          ) : tabAktif === "tugas" ? (
            <TabTugas
              org={org}
              bolehUbah={hasPermission(user, "hr.duty.manage")}
              onPesan={setPesan}
              onGalat={setGalat}
            />
          ) : tabAktif === "ptk" ? (
            <TabLaporanPtk onPesan={setPesan} onGalat={setGalat} />
          ) : tabAktif === "beban" ? (
            <TabBebanMengajar onPesan={setPesan} onGalat={setGalat} />
          ) : tabAktif === "surat" ? (
            <TabSurat org={org} onGalat={setGalat} />
          ) : tabAktif === "rekrutmen" ? (
            <TabRekrutmen
              org={org}
              boleh={(izin) => hasPermission(user, izin)}
              onPesan={setPesan}
              onGalat={setGalat}
              onOrgBerubah={muatOrg}
            />
          ) : tabAktif === "pelatihan" ? (
            <TabPelatihan
              org={org}
              bolehKelola={hasPermission(user, "hr.training.manage")}
              bolehJenisDokumen={
                hasPermission(user, "hr.document.view") ||
                hasPermission(user, "hr.org.manage")
              }
              onPesan={setPesan}
              onGalat={setGalat}
            />
          ) : tabAktif === "reimburse" ? (
            <TabReimburse org={org} onPesan={setPesan} />
          ) : tabAktif === "kinerja" ? (
            <TabKinerja
              bolehAtur={hasPermission(user, "hr.performance.config")}
              bolehNilai={hasPermission(user, "hr.performance.assess")}
              bolehPutus={hasPermission(user, "hr.performance.finalize")}
              bolehLihat={hasPermission(user, "hr.performance.view")}
              onPesan={setPesan}
              onGalat={setGalat}
              onBersihGalat={bersihGalat}
            />
          ) : (
            <TabOrganisasi
              org={org}
              bolehUbah={bolehUbah}
              jenisDokumen={
                bolehUbah || hasPermission(user, "hr.document.view")
              }
              aturanCuti={bolehUbah || hasPermission(user, "hr.request.view")}
              pengaturanSurat={hasPermission(user, "hr.duty.manage")}
              jenisReimburse={hasPermission(user, "hr.reimburse.config")}
              onPesan={setPesan}
              onBerhasil={async (teks) => {
                setPesan(teks);
                await muatOrg();
              }}
              onGalat={setGalat}
            />
          )}
        </div>
      </div>

      {impor && org ? (
        <ImporDataDiri
          pegawai={org.pegawai}
          onClose={() => setImpor(false)}
          onSelesai={(teks) => {
            setImpor(false);
            setPesan(teks);
          }}
        />
      ) : null}

      {rincian && org ? (
        <RincianPegawai
          pegawai={rincian}
          org={org}
          hariIni={hariIni}
          onClose={() => setRincian(null)}
          onCetak={(permintaan) => {
            setRincian(null);
            setCetak(permintaan);
          }}
          onCetakKinerja={(ids) => {
            setRincian(null);
            void cetakBanyakPenilaian(ids).catch((error) =>
              setGalat(pesanGalat(error)),
            );
          }}
          onPesan={setPesan}
          onMulaiKeluar={
            hasPermission(user, "hr.offboard.manage")
              ? (idSp) => {
                  const p = rincian;
                  setRincian(null);
                  setAwalKeluar({ id_karyawan: p.id_unik, id_sp: idSp });
                  pilihTab("keluar");
                }
              : undefined
          }
          onCetakKeterangan={
            bolehCetakKeterangan
              ? () => void cetakKeteranganUntuk(rincian)
              : undefined
          }
        />
      ) : null}

      {cetak ? (
        <DialogCetakSurat permintaan={cetak} onClose={() => setCetak(null)} />
      ) : null}
    </AppShell>
  );
}
