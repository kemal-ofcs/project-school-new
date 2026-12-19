"use client";

import dynamic from "next/dynamic";
import { redirect } from "next/navigation";
import {
  type FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppShell } from "@/components/AppShell";
import { AturanCutiOrganisasi } from "@/components/kepegawaian/AturanCutiOrganisasi";
import {
  DialogCetakSurat,
  mapelSemesterAktif,
  type PermintaanSurat,
  permintaanKeteranganAktif,
} from "@/components/kepegawaian/DialogCetakSurat";
import {
  INPUT,
  pesanGalat,
  TOMBOL,
  TOMBOL_UTAMA,
} from "@/components/kepegawaian/gaya";
import { ImporDataDiri } from "@/components/kepegawaian/ImporDataDiri";
import { JenisDokumenOrganisasi } from "@/components/kepegawaian/JenisDokumenOrganisasi";
import { JenisPengajuanOrganisasi } from "@/components/kepegawaian/JenisPengajuanOrganisasi";
import { JenisReimburseOrganisasi } from "@/components/kepegawaian/JenisReimburseOrganisasi";
import { NavigasiKepegawaian } from "@/components/kepegawaian/KepegawaianNavigasi";
import {
  type FilterStatusKpi,
  hitungBadgePengingat,
  resolusiTab,
  saringDomain,
  semuaTabSah,
  type TabKepegawaian,
} from "@/components/kepegawaian/navigasiKepegawaian";
import { OrganisasiTugasKontrak } from "@/components/kepegawaian/OrganisasiTugasKontrak";
import { PengaturanSurat } from "@/components/kepegawaian/PengaturanSurat";
import { cetakBanyakPenilaian } from "@/components/kepegawaian/PenilaianKinerja";
import { RincianPegawai } from "@/components/kepegawaian/RincianPegawai";
import { RingkasanKepegawaian } from "@/components/kepegawaian/RingkasanKepegawaian";
import { TabDaftar } from "@/components/kepegawaian/TabDaftar";
import type { AwalKeluar } from "@/components/kepegawaian/TabKeluar";
import {
  MenuDropdown,
  type MenuDropdownItem,
} from "@/components/personnel/MenuDropdown";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { MemuatHalaman } from "@/components/ui/MemuatHalaman";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { PilihCari } from "@/components/ui/PilihCari";
import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import {
  type BagianOrg,
  gabungBagian,
  getPerluPerhatian,
  hapusMasterOrganisasi,
  type JabatanOrg,
  type MasterDraft,
  muatOrgKepegawaian,
  type OrgKepegawaian,
  type PegawaiKepegawaian,
  simpanBagian,
  simpanJabatan,
} from "@/lib/gateways/hris";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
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
            <TabStruktur org={org} />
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

function TabStruktur({ org }: { org: OrgKepegawaian }) {
  const aktif = org.pegawai.filter((p) => p.status_aktif === "Aktif");
  const ada = new Set(aktif.map((p) => p.id_unik));
  const siklus = new Set(org.atasan_siklus);
  const bawahan = new Map<string, PegawaiKepegawaian[]>();
  for (const p of aktif) {
    if (!p.id_atasan || !ada.has(p.id_atasan) || siklus.has(p.id_unik))
      continue;
    bawahan.set(p.id_atasan, [...(bawahan.get(p.id_atasan) ?? []), p]);
  }
  const puncak = aktif.filter(
    (p) => !p.id_atasan || !ada.has(p.id_atasan) || siklus.has(p.id_unik),
  );

  const simpul = (p: PegawaiKepegawaian, dilalui: Set<string>) => {
    const anak = dilalui.has(p.id_unik) ? [] : (bawahan.get(p.id_unik) ?? []);
    const lanjut = new Set(dilalui).add(p.id_unik);
    return (
      <li key={p.id_unik} className="space-y-1">
        <div className="rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm">
          <span className="font-semibold text-white">{p.nama}</span>
          <span className="text-slate-400">
            {" "}
            · {p.jabatan_status || "-"} · {p.divisi || "-"}
            {p.unit ? ` · ${p.unit}` : ""}
          </span>
          {siklus.has(p.id_unik) ? (
            <span className="block text-xs text-amber-200">
              Rantai atasannya berputar; perbaiki atasan di form pegawai.
            </span>
          ) : null}
        </div>
        {anak.length > 0 ? (
          <ul className="ml-4 space-y-1 border-l border-white/10 pl-3">
            {anak.map((a) => simpul(a, lanjut))}
          </ul>
        ) : null}
      </li>
    );
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[2fr_1fr]">
      <section aria-labelledby="judul-bagan" className="space-y-3">
        <h2 id="judul-bagan" className="text-base font-semibold text-white">
          Menurut atasan langsung
        </h2>
        <ul className="space-y-2">{puncak.map((p) => simpul(p, new Set()))}</ul>
      </section>
      <section aria-labelledby="judul-per-bagian" className="space-y-3">
        <h2
          id="judul-per-bagian"
          className="text-base font-semibold text-white"
        >
          Per bagian
        </h2>
        <ul className="space-y-2 text-sm">
          {org.bagian
            .filter((b) => b.is_aktif === 1)
            .map((b) => (
              <li
                key={b.id_bagian}
                className="flex justify-between rounded-xl border border-white/10 bg-slate-900 px-3 py-2"
              >
                <span className="text-slate-200">{b.nama}</span>
                <span className="text-slate-400">{b.anggota} orang</span>
              </li>
            ))}
        </ul>
      </section>
    </div>
  );
}

type Sunting =
  | { jenis: "bagian"; data: BagianOrg | null; nama?: string }
  | { jenis: "jabatan"; data: JabatanOrg | null }
  | { jenis: "gabung"; data: BagianOrg };

function TabOrganisasi({
  org,
  bolehUbah,
  jenisDokumen,
  aturanCuti,
  pengaturanSurat,
  jenisReimburse,
  onPesan,
  onBerhasil,
  onGalat,
}: {
  org: OrgKepegawaian;
  bolehUbah: boolean;
  jenisDokumen: boolean;
  aturanCuti: boolean;
  pengaturanSurat: boolean;
  jenisReimburse: boolean;
  onPesan: (pesan: string) => void;
  onBerhasil: (pesan: string) => Promise<void>;
  onGalat: (pesan: string) => void;
}) {
  const [sunting, setSunting] = useState<Sunting | null>(null);
  const isSubmittingRef = useRef(false);
  const [menyimpan, setMenyimpan] = useState(false);
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();

  const jalankan = async (aksi: () => Promise<unknown>, berhasil: string) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    try {
      await aksi();
      setSunting(null);
      await onBerhasil(berhasil);
    } catch (error) {
      onGalat(pesanGalat(error));
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  };

  const ubahAktif = (
    b: { nama: string; is_aktif: number },
    simpan: (draft: MasterDraft) => Promise<unknown>,
    id: string,
  ) =>
    jalankan(
      () => simpan({ id, nama: b.nama, is_aktif: b.is_aktif === 1 ? 0 : 1 }),
      b.is_aktif === 1
        ? `"${b.nama}" dinonaktifkan.`
        : `"${b.nama}" diaktifkan.`,
    );

  const hapus = async (
    jenis: "bagian" | "jabatan",
    id: string,
    nama: string,
  ) => {
    const setuju = await konfirmasi({
      title: `Hapus "${nama}"?`,
      description:
        "Hanya bisa bila belum pernah dipakai pegawai mana pun, termasuk yang nonaktif. Tidak bisa dibatalkan.",
      confirmLabel: "Hapus",
      tone: "danger",
    });
    if (!setuju) return;
    await jalankan(
      () => hapusMasterOrganisasi(jenis, id),
      `"${nama}" dihapus.`,
    );
  };

  return (
    <div className="space-y-8">
      {dialogKonfirmasi}
      {!bolehUbah ? (
        <p className="text-sm text-slate-400">
          Mengubah organisasi butuh izin Kelola Organisasi Kepegawaian.
        </p>
      ) : null}

      <section aria-labelledby="judul-bagian" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="judul-bagian" className="text-base font-semibold text-white">
            Bagian
          </h2>
          {bolehUbah ? (
            <button
              type="button"
              className={TOMBOL_UTAMA}
              onClick={() => setSunting({ jenis: "bagian", data: null })}
            >
              Tambah bagian
            </button>
          ) : null}
        </div>
        <ul className="space-y-2">
          {org.bagian.map((b) => (
            <li
              key={b.id_bagian}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm"
            >
              <div>
                <span className="font-semibold text-white">{b.nama}</span>
                <span className="text-slate-400">
                  {" "}
                  · {b.anggota} orang
                  {b.is_aktif === 1 ? "" : " · nonaktif"}
                </span>
                {b.nama_lama.length > 0 ? (
                  <span className="block text-xs text-slate-400">
                    Nama lama: {b.nama_lama.join(", ")}
                  </span>
                ) : null}
                {b.nama_ganda ? (
                  <span className="block text-xs text-amber-200">
                    Ada bagian aktif lain bernama sama; gabungkan salah satunya.
                  </span>
                ) : null}
              </div>
              {bolehUbah ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={TOMBOL}
                    onClick={() => setSunting({ jenis: "bagian", data: b })}
                  >
                    Ganti nama
                  </button>
                  {b.is_aktif === 1 ? (
                    <button
                      type="button"
                      className={TOMBOL}
                      onClick={() => setSunting({ jenis: "gabung", data: b })}
                    >
                      Gabungkan
                    </button>
                  ) : null}
                  <button
                    type="button"
                    className={TOMBOL}
                    disabled={menyimpan}
                    onClick={() => ubahAktif(b, simpanBagian, b.id_bagian)}
                  >
                    {b.is_aktif === 1 ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                  <button
                    type="button"
                    className={TOMBOL}
                    disabled={menyimpan}
                    onClick={() => void hapus("bagian", b.id_bagian, b.nama)}
                  >
                    Hapus
                  </button>
                </div>
              ) : null}
            </li>
          ))}
          {org.bagian.length === 0 ? (
            <li className="text-sm text-slate-400">Belum ada bagian.</li>
          ) : null}
        </ul>
      </section>

      {org.tanpa_master.length > 0 ? (
        <section aria-labelledby="judul-tanpa-master" className="space-y-3">
          <h2
            id="judul-tanpa-master"
            className="text-base font-semibold text-white"
          >
            Teks divisi tanpa master
          </h2>
          <p className="text-sm text-slate-400">
            Pegawai ini masih memakai teks divisi yang tidak cocok dengan bagian
            mana pun.
          </p>
          <ul className="space-y-2">
            {org.tanpa_master.map((t) => (
              <li
                key={t.divisi}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-sm text-amber-100"
              >
                <span>
                  {t.divisi} · {t.jumlah} orang
                </span>
                {bolehUbah ? (
                  <button
                    type="button"
                    className={TOMBOL}
                    disabled={menyimpan}
                    onClick={() =>
                      jalankan(
                        () => simpanBagian({ nama: t.divisi }),
                        `Bagian "${t.divisi}" dibuat dan ${t.jumlah} pegawai dihubungkan.`,
                      )
                    }
                  >
                    Jadikan bagian
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="judul-jabatan" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="judul-jabatan" className="text-base font-semibold text-white">
            Jabatan
          </h2>
          {bolehUbah ? (
            <button
              type="button"
              className={TOMBOL_UTAMA}
              onClick={() => setSunting({ jenis: "jabatan", data: null })}
            >
              Tambah jabatan
            </button>
          ) : null}
        </div>
        <ul className="space-y-2">
          {org.jabatan.map((j) => (
            <li
              key={j.id_jabatan}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm"
            >
              <div>
                <span className="font-semibold text-white">{j.nama}</span>
                <span className="text-slate-400">
                  {" "}
                  · {j.anggota} orang
                  {j.is_aktif === 1 ? "" : " · nonaktif"}
                </span>
                {j.nama_ganda ? (
                  <span className="block text-xs text-amber-200">
                    Ada jabatan aktif lain bernama sama.
                  </span>
                ) : null}
              </div>
              {bolehUbah ? (
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className={TOMBOL}
                    onClick={() => setSunting({ jenis: "jabatan", data: j })}
                  >
                    Ganti nama
                  </button>
                  <button
                    type="button"
                    className={TOMBOL}
                    disabled={menyimpan}
                    onClick={() => ubahAktif(j, simpanJabatan, j.id_jabatan)}
                  >
                    {j.is_aktif === 1 ? "Nonaktifkan" : "Aktifkan"}
                  </button>
                  <button
                    type="button"
                    className={TOMBOL}
                    disabled={menyimpan}
                    onClick={() => void hapus("jabatan", j.id_jabatan, j.nama)}
                  >
                    Hapus
                  </button>
                </div>
              ) : null}
            </li>
          ))}
          {org.jabatan.length === 0 ? (
            <li className="text-sm text-slate-400">Belum ada jabatan.</li>
          ) : null}
        </ul>
      </section>

      <OrganisasiTugasKontrak
        org={org}
        bolehUbah={bolehUbah}
        onBerhasil={onBerhasil}
        onGalat={onGalat}
      />

      <JenisPengajuanOrganisasi
        org={org}
        bolehUbah={bolehUbah}
        onBerhasil={onBerhasil}
        onGalat={onGalat}
      />

      {aturanCuti ? (
        <AturanCutiOrganisasi
          bolehUbah={bolehUbah}
          jabatan={org.jabatan}
          onBerhasil={onBerhasil}
          onGalat={onGalat}
        />
      ) : null}

      {jenisDokumen ? (
        <JenisDokumenOrganisasi bolehUbah={bolehUbah} onPesan={onPesan} />
      ) : null}

      {pengaturanSurat ? (
        <PengaturanSurat
          bolehUbah={bolehUbah}
          onPesan={onPesan}
          onGalat={onGalat}
        />
      ) : null}

      {jenisReimburse ? (
        <JenisReimburseOrganisasi bolehUbah onPesan={onPesan} />
      ) : null}

      {sunting?.jenis === "bagian" || sunting?.jenis === "jabatan" ? (
        <ModalNama
          sunting={sunting}
          menyimpan={menyimpan}
          onClose={() => setSunting(null)}
          onSimpan={(nama) =>
            sunting.jenis === "bagian"
              ? jalankan(
                  () =>
                    simpanBagian({
                      id: sunting.data?.id_bagian,
                      nama,
                      is_aktif: sunting.data?.is_aktif === 0 ? 0 : 1,
                    }),
                  `Bagian "${nama}" disimpan.`,
                )
              : jalankan(
                  () =>
                    simpanJabatan({
                      id: sunting.data?.id_jabatan,
                      nama,
                      is_aktif: sunting.data?.is_aktif === 0 ? 0 : 1,
                    }),
                  `Jabatan "${nama}" disimpan.`,
                )
          }
        />
      ) : null}
      {sunting?.jenis === "gabung" ? (
        <ModalGabung
          asal={sunting.data}
          bagian={org.bagian}
          menyimpan={menyimpan}
          onClose={() => setSunting(null)}
          onGabung={(tujuan) =>
            jalankan(
              () => gabungBagian(sunting.data.id_bagian, tujuan),
              `"${sunting.data.nama}" digabungkan.`,
            )
          }
        />
      ) : null}
    </div>
  );
}

function ModalNama({
  sunting,
  menyimpan,
  onClose,
  onSimpan,
}: {
  sunting:
    | { jenis: "bagian"; data: BagianOrg | null }
    | { jenis: "jabatan"; data: JabatanOrg | null };
  menyimpan: boolean;
  onClose: () => void;
  onSimpan: (nama: string) => void;
}) {
  const [nama, setNama] = useState(sunting.data?.nama ?? "");
  const label = sunting.jenis === "bagian" ? "bagian" : "jabatan";
  const gantiNama = Boolean(sunting.data);
  const kirim = (event: FormEvent) => {
    event.preventDefault();
    onSimpan(nama);
  };
  return (
    <Modal
      title={gantiNama ? `Ganti nama ${label}` : `Tambah ${label}`}
      onClose={onClose}
      hideFooter
    >
      <form className="space-y-4" onSubmit={kirim}>
        <div>
          <label
            htmlFor="nama-master"
            className="mb-1 block text-sm font-semibold text-slate-300"
          >
            Nama {label}
          </label>
          <input
            id="nama-master"
            required
            minLength={2}
            maxLength={60}
            value={nama}
            onChange={(e) => setNama(e.target.value)}
            className={INPUT}
          />
        </div>
        {gantiNama && sunting.data && "anggota" in sunting.data ? (
          <p className="rounded-xl border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-sm text-amber-100">
            {sunting.jenis === "bagian"
              ? `Nama baru ditulis ke ${sunting.data.anggota} pegawai beserta riwayat absensi, log scan, koreksi, backup, kartu ID, tunjangan per divisi, dan whitelist libur mereka. Nama lama tetap dikenali saat impor.`
              : `Nama baru ditulis ke ${sunting.data.anggota} pegawai dan kartu ID mereka.`}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={TOMBOL} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={TOMBOL_UTAMA} disabled={menyimpan}>
            Simpan
          </button>
        </div>
      </form>
    </Modal>
  );
}

function ModalGabung({
  asal,
  bagian,
  menyimpan,
  onClose,
  onGabung,
}: {
  asal: BagianOrg;
  bagian: BagianOrg[];
  menyimpan: boolean;
  onClose: () => void;
  onGabung: (idTujuan: string) => void;
}) {
  const [tujuan, setTujuan] = useState("");
  const pilihan = bagian.filter(
    (b) => b.is_aktif === 1 && b.id_bagian !== asal.id_bagian,
  );
  const kirim = (event: FormEvent) => {
    event.preventDefault();
    if (tujuan) onGabung(tujuan);
  };
  return (
    <Modal title={`Gabungkan "${asal.nama}"`} onClose={onClose} hideFooter>
      <form className="space-y-4" onSubmit={kirim}>
        <div>
          <label
            htmlFor="bagian-tujuan"
            className="mb-1 block text-sm font-semibold text-slate-300"
          >
            Pindahkan ke bagian
          </label>
          <PilihCari
            id="bagian-tujuan"
            required
            value={tujuan}
            onChange={(e) => setTujuan(e.target.value)}
            className={INPUT}
          >
            <option value="">Pilih bagian tujuan</option>
            {pilihan.map((b) => (
              <option key={b.id_bagian} value={b.id_bagian}>
                {b.nama}
              </option>
            ))}
          </PilihCari>
        </div>
        <p className="rounded-xl border border-amber-300/25 bg-amber-300/10 px-3 py-2 text-sm text-amber-100">
          {asal.anggota} pegawai pindah ke bagian tujuan, riwayat mereka ikut
          memakai nama bagian tujuan, dan "{asal.nama}" dinonaktifkan. Namanya
          tetap dikenali sebagai nama lama bagian tujuan.
        </p>
        <div className="flex justify-end gap-2">
          <button type="button" className={TOMBOL} onClick={onClose}>
            Batal
          </button>
          <button
            type="submit"
            className={TOMBOL_UTAMA}
            disabled={menyimpan || !tujuan}
          >
            Gabungkan
          </button>
        </div>
      </form>
    </Modal>
  );
}
