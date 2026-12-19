"use client";

import Link from "next/link";
import {
  type FormEvent,
  type HTMLAttributes,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PilihCari } from "@/components/ui/PilihCari";
import { TabBar } from "@/components/ui/TabBar";
import { hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import {
  type DaftarKontrak,
  muatKontrak,
  muatProfilPegawai,
  type OrgKepegawaian,
  type PegawaiKepegawaian,
  type ProfilPegawai,
  simpanDataKeuangan,
  simpanDataPribadi,
} from "@/lib/gateways/hris";
import { muatBankAktif } from "@/lib/gateways/payroll";
import { dalamCakupan } from "@/lib/validations/hr-pengajuan";
import { AGAMA, STATUS_NIKAH } from "@/lib/validations/hris";
import type { BankTampil } from "@/lib/validations/transfer";
import { CutiPegawai } from "./CutiPegawai";
import type { PermintaanSurat } from "./DialogCetakSurat";
import { DokumenPegawai } from "./DokumenPegawai";
import {
  INPUT,
  LABEL,
  masaKerja,
  pesanGalat,
  TOMBOL,
  TOMBOL_UTAMA,
} from "./gaya";
import { kodeTerbaca } from "./navigasiKepegawaian";
import { PendidikPegawai } from "./PendidikPegawai";
import { KinerjaPegawai } from "./PenilaianKinerja";
import { SuratPeringatanPegawai } from "./SuratPeringatanPegawai";
import { RiwayatPelatihanPegawai } from "./TabPelatihan";

type TabRincian =
  | "kinerja"
  | "kerja"
  | "pribadi"
  | "keuangan"
  | "pendidik"
  | "kontrak"
  | "cuti"
  | "sp"
  | "dokumen"
  | "pelatihan";

interface Isian {
  kunci: string;
  label: string;
  /** `bank` = `PilihCari` dari `app_bank` aktif; yang disimpan tetap nama bank. */
  jenis?: "date" | "area" | "pilih" | "bank";
  pilihan?: readonly string[];
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
}

const ISIAN_PRIBADI: Isian[] = [
  { kunci: "nik", label: "NIK", inputMode: "numeric" },
  { kunci: "no_kk", label: "Nomor KK", inputMode: "numeric" },
  { kunci: "tempat_lahir", label: "Tempat lahir" },
  { kunci: "tanggal_lahir", label: "Tanggal lahir", jenis: "date" },
  { kunci: "agama", label: "Agama", jenis: "pilih", pilihan: AGAMA },
  {
    kunci: "status_nikah",
    label: "Status pernikahan",
    jenis: "pilih",
    pilihan: STATUS_NIKAH,
  },
  { kunci: "nama_ibu_kandung", label: "Nama ibu kandung" },
  { kunci: "alamat_ktp", label: "Alamat sesuai KTP", jenis: "area" },
  { kunci: "alamat_domisili", label: "Alamat domisili", jenis: "area" },
  { kunci: "darurat_nama", label: "Nama kontak darurat" },
  { kunci: "darurat_hubungan", label: "Hubungan kontak darurat" },
  { kunci: "darurat_hp", label: "HP kontak darurat", inputMode: "tel" },
];

const ISIAN_KEUANGAN: Isian[] = [
  { kunci: "bank", label: "Nama bank", jenis: "bank" },
  { kunci: "no_rekening", label: "Nomor rekening", inputMode: "numeric" },
  { kunci: "nama_rekening", label: "Nama pemilik rekening" },
  { kunci: "npwp", label: "NPWP", inputMode: "numeric" },
  {
    kunci: "bpjs_kesehatan",
    label: "Nomor BPJS Kesehatan",
    inputMode: "numeric",
  },
  {
    kunci: "bpjs_ketenagakerjaan",
    label: "Nomor BPJS Ketenagakerjaan",
    inputMode: "numeric",
  },
];

/**
 * Rincian satu pegawai (HRIS 1c). Kerja dan Kontrak dibaca dari data yang
 * tersinkron; Pribadi, Keuangan, Pendidik, dan Dokumen cloud-only, jadi
 * tab-tab itu menampilkan pesan bila koneksi ke database tidak ada. Tab tanpa
 * izin tidak ditampilkan; backend memeriksa ulang dari sesi.
 */
export function RincianPegawai({
  pegawai,
  org,
  hariIni,
  onClose,
  onCetakKeterangan,
  onCetak,
  onCetakKinerja,
  onPesan,
  onMulaiKeluar,
}: {
  pegawai: PegawaiKepegawaian;
  org: OrgKepegawaian;
  hariIni: string;
  onClose: () => void;
  /** Surat Keterangan Aktif; hanya bila sesi memegang `hr.duty.manage` (§21.5). */
  onCetakKeterangan?: () => void;
  /** Cetak SP: pemanggil menutup rincian lalu membuka dialog cetak. */
  onCetak: (permintaan: PermintaanSurat) => void;
  /** Cetak lembar kinerja Final: pemanggil menutup rincian lalu mencetak. */
  onCetakKinerja?: (ids: string[]) => void;
  onPesan?: (pesan: string) => void;
  /** SP3 berlaku: pemanggil menutup rincian lalu membuka tab Keluar (4b). */
  onMulaiKeluar?: (idSp: string) => void;
}) {
  const { user } = useAuth();
  const boleh = (izin: Parameters<typeof hasPermission>[1]) =>
    hasPermission(user, izin);
  const sesiId = (user?.idKaryawan ?? "").trim();
  const unitAkun = sesiId
    ? (org.pegawai.find((p) => p.id_unik === sesiId)?.unit ?? "")
    : "";
  const bolehWewenang =
    (sesiId === "" || sesiId !== pegawai.id_unik) &&
    dalamCakupan(boleh("hr.scope.all"), unitAkun, pegawai.unit ?? "");
  const daftarTab: { kunci: TabRincian; label: string }[] = [
    { kunci: "kerja", label: "Kerja" },
    ...(boleh("hr.personal.view")
      ? [{ kunci: "pribadi" as const, label: "Pribadi" }]
      : []),
    ...(boleh("hr.finance.view")
      ? [{ kunci: "keuangan" as const, label: "Keuangan" }]
      : []),
    ...(boleh("teachers.view")
      ? [{ kunci: "pendidik" as const, label: "Pendidik" }]
      : []),
    { kunci: "kontrak", label: "Kontrak" },
    ...(boleh("hr.request.view")
      ? [{ kunci: "cuti" as const, label: "Cuti" }]
      : []),
    ...(boleh("hr.warning.view")
      ? [{ kunci: "sp" as const, label: "SP" }]
      : []),
    ...(boleh("hr.document.view")
      ? [{ kunci: "dokumen" as const, label: "Dokumen" }]
      : []),
    ...(boleh("hr.training.view") || boleh("hr.training.manage")
      ? [{ kunci: "pelatihan" as const, label: "Pelatihan" }]
      : []),
    ...(boleh("hr.performance.view")
      ? [{ kunci: "kinerja" as const, label: "Kinerja" }]
      : []),
  ];
  const [tab, setTab] = useState<TabRincian>("kerja");
  const [profil, setProfil] = useState<ProfilPegawai | null>(null);
  const [galatProfil, setGalatProfil] = useState<string | null>(null);
  const id = pegawai.id_unik;

  const muatProfil = useCallback(async () => {
    try {
      setProfil(await muatProfilPegawai(id));
      setGalatProfil(null);
    } catch (error) {
      setGalatProfil(pesanGalat(error));
    }
  }, [id]);

  const butuhProfil =
    tab === "pribadi" || tab === "keuangan" || tab === "pendidik";
  useEffect(() => {
    if (butuhProfil && !profil && !galatProfil) void muatProfil();
  }, [butuhProfil, profil, galatProfil, muatProfil]);

  const panelProfil = () => {
    if (galatProfil) {
      return (
        <div className="space-y-3">
          <p className="text-sm text-rose-300" role="alert">
            {galatProfil}
          </p>
          <button
            type="button"
            className={TOMBOL}
            onClick={() => setGalatProfil(null)}
          >
            Coba lagi
          </button>
        </div>
      );
    }
    if (!profil) return <p className="text-sm text-slate-400">Memuat…</p>;
    if (tab === "pribadi") {
      return (
        <FormProfil
          awalan="pribadi"
          isian={ISIAN_PRIBADI}
          awal={profil.pribadi ?? null}
          bolehUbah={boleh("hr.personal.manage")}
          onSimpan={async (nilai) => {
            await simpanDataPribadi({ id_karyawan: id, ...nilai });
            await muatProfil();
          }}
        />
      );
    }
    if (tab === "keuangan") {
      return (
        <FormProfil
          awalan="keuangan"
          isian={ISIAN_KEUANGAN}
          awal={profil.keuangan ?? null}
          bolehUbah={boleh("hr.finance.manage")}
          onSimpan={async (nilai) => {
            await simpanDataKeuangan({ id_karyawan: id, ...nilai });
            await muatProfil();
          }}
        />
      );
    }
    return (
      <PendidikPegawai
        idKaryawan={id}
        pendidik={profil.pendidik ?? { pendidikan: [], sertifikasi: [] }}
        bolehUbah={boleh("teachers.manage")}
        onBerubah={muatProfil}
      />
    );
  };

  const subJudul = [
    pegawai.kelompok,
    pegawai.unit,
    pegawai.jabatan_status,
    pegawai.status_kepegawaian,
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Modal
      variant="drawer"
      title={pegawai.nama}
      subtitle={subJudul || undefined}
      onClose={onClose}
      hideFooter
      maxWidth="max-w-3xl"
    >
      <div className="space-y-4">
        <TabBar
          ariaLabel="Bagian rincian pegawai"
          idPrefix="rincian"
          panelId="panel-rincian"
          value={tab}
          onChange={setTab}
          tabs={daftarTab.map(({ kunci, label }) => ({ id: kunci, label }))}
        />
        <div
          id="panel-rincian"
          role="tabpanel"
          aria-labelledby={`tab-rincian-${tab}`}
        >
          {tab === "kerja" ? (
            <Kerja
              pegawai={pegawai}
              org={org}
              hariIni={hariIni}
              bolehAturAtasan={
                pegawai.kelompok === "Guru"
                  ? boleh("teachers.manage")
                  : boleh("employees.manage")
              }
            />
          ) : tab === "kontrak" ? (
            <Kontrak idKaryawan={id} />
          ) : tab === "cuti" ? (
            <CutiPegawai
              idKaryawan={id}
              bolehSesuaikan={boleh("hr.leave.adjust") && bolehWewenang}
            />
          ) : tab === "sp" ? (
            <SuratPeringatanPegawai
              pegawai={pegawai}
              boleh={boleh}
              dalamWewenang={bolehWewenang}
              onCetak={onCetak}
              onMulaiKeluar={bolehWewenang ? onMulaiKeluar : undefined}
            />
          ) : tab === "dokumen" ? (
            <DokumenPegawai
              idKaryawan={id}
              bolehUbah={boleh("hr.document.manage")}
            />
          ) : tab === "pelatihan" ? (
            <RiwayatPelatihanPegawai idKaryawan={id} />
          ) : tab === "kinerja" ? (
            <KinerjaPegawai
              idKaryawan={id}
              namaPegawai={pegawai.nama}
              onCetakKinerja={onCetakKinerja}
              onPesan={onPesan}
            />
          ) : (
            panelProfil()
          )}
        </div>
        {onCetakKeterangan ? (
          <div className="flex justify-end border-t border-white/10 pt-3">
            <button
              type="button"
              className={TOMBOL}
              onClick={onCetakKeterangan}
            >
              Cetak Surat Keterangan Aktif
            </button>
          </div>
        ) : null}
      </div>
    </Modal>
  );
}

function Kerja({
  pegawai: p,
  org,
  hariIni,
  bolehAturAtasan,
}: {
  pegawai: PegawaiKepegawaian;
  org: OrgKepegawaian;
  hariIni: string;
  bolehAturAtasan: boolean;
}) {
  const atasan = org.pegawai.find((x) => x.id_unik === p.id_atasan)?.nama;
  const baris: [string, string][] = [
    ["Kelompok", p.kelompok],
    ["NIP / Kode", kodeTerbaca(p) || "Belum ada NIP/kode"],
    ["Unit", p.unit || "-"],
    ["Bagian", p.divisi || "-"],
    ["Jabatan", p.jabatan_status || "-"],
    ["Atasan langsung", atasan ?? "-"],
    ["Status kepegawaian", p.status_kepegawaian || "-"],
    ["TMT", p.tmt || "-"],
    ["Masa kerja", masaKerja(p.tmt, hariIni)],
    ["Status aktif", p.status_aktif],
  ];
  const tautanAtasan = p.kelompok === "Guru" ? "/guru" : "/karyawan";
  const labelTautanAtasan =
    p.kelompok === "Guru" ? "Atur di Data Guru" : "Atur di Data Karyawan";
  return (
    <dl className="grid grid-cols-1 gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
      {baris.map(([label, nilai]) => (
        <div key={label}>
          <dt className="text-xs text-slate-400">{label}</dt>
          <dd className="flex flex-wrap items-center gap-2 text-white">
            <span>{nilai}</span>
            {label === "Atasan langsung" && bolehAturAtasan ? (
              <Link
                href={tautanAtasan}
                className="inline-flex items-center gap-1 rounded-lg border border-sky-500/30 bg-sky-500/10 px-2 py-0.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20"
              >
                <span>{labelTautanAtasan}</span>
                <Icon name="arrow-right" className="size-3" />
              </Link>
            ) : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Kontrak({ idKaryawan }: { idKaryawan: string }) {
  const [data, setData] = useState<DaftarKontrak | null>(null);
  const [galat, setGalat] = useState<string | null>(null);

  useEffect(() => {
    muatKontrak()
      .then(setData)
      .catch((error: unknown) => setGalat(pesanGalat(error)));
  }, []);

  if (galat) {
    return (
      <p className="text-sm text-rose-300" role="alert">
        {galat}
      </p>
    );
  }
  if (!data) return <p className="text-sm text-slate-400">Memuat…</p>;
  const ringkas = data.ringkas.find((r) => r.id_karyawan === idKaryawan);
  const milik = data.kontrak.filter(
    (k) => k.id_karyawan === idKaryawan && k.status !== "Pembatalan",
  );
  const batal = new Set(data.dibatalkan);
  return (
    <div className="space-y-3 text-sm">
      <p className="text-slate-300">
        {ringkas && ringkas.keadaan !== "Tanpa kontrak"
          ? `${ringkas.status} · ${ringkas.keadaan}${ringkas.sampai ? ` sampai ${ringkas.sampai}` : ""}`
          : "Belum ada kontrak."}
      </p>
      <ul className="space-y-2">
        {milik.map((k) => (
          <li
            key={k.id_kontrak}
            className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2"
          >
            <span className="font-semibold text-white">{k.status}</span>
            <span className="text-slate-400">
              {" "}
              · {k.tanggal_mulai}
              {k.tanggal_selesai ? ` s.d. ${k.tanggal_selesai}` : ""}
              {k.nomor ? ` · ${k.nomor}` : ""}
              {batal.has(k.id_kontrak) ? " · dibatalkan" : ""}
            </span>
          </li>
        ))}
      </ul>
      <p className="text-xs text-slate-400">
        Kontrak baru dan pembatalan dicatat di tab Kontrak.
      </p>
    </div>
  );
}

function FormProfil({
  awalan,
  isian,
  awal,
  bolehUbah,
  onSimpan,
}: {
  awalan: string;
  isian: Isian[];
  awal: object | null;
  bolehUbah: boolean;
  onSimpan: (nilai: Record<string, string>) => Promise<void>;
}) {
  const lama = awal as Record<string, unknown> | null;
  const [nilai, setNilai] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      isian.map((i) => [i.kunci, String(lama?.[i.kunci] ?? "")]),
    ),
  );
  const [kabar, setKabar] = useState<string | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const isSubmittingRef = useRef(false);
  const [menyimpan, setMenyimpan] = useState(false);
  // Gagal dimuat = isian teks biasa, supaya profil tetap bisa disimpan.
  const [bank, setBank] = useState<BankTampil[] | null>(null);
  const pakaiBank = isian.some((i) => i.jenis === "bank");

  useEffect(() => {
    if (!pakaiBank) return;
    let batal = false;
    void muatBankAktif()
      .then((hasil) => {
        if (!batal) setBank(hasil.bank);
      })
      .catch(() => undefined);
    return () => {
      batal = true;
    };
  }, [pakaiBank]);

  const kirim = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setKabar(null);
    setGalat(null);
    try {
      await onSimpan(nilai);
      setKabar("Tersimpan.");
    } catch (error) {
      setGalat(pesanGalat(error));
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  };

  const jejak = lama?.diubah_pada
    ? `Terakhir diubah ${String(lama.diubah_pada)} oleh ${String(lama.diubah_oleh || "-")}.`
    : "Belum pernah diisi.";

  return (
    <form className="space-y-4" onSubmit={kirim}>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {isian.map((i) => {
          const idKontrol = `${awalan}-${i.kunci}`;
          const umum = {
            disabled: !bolehUbah,
            value: nilai[i.kunci] ?? "",
            className: INPUT,
          };
          const ubah = (v: string) => setNilai((n) => ({ ...n, [i.kunci]: v }));
          return (
            <div
              key={i.kunci}
              className={i.jenis === "area" ? "sm:col-span-2" : ""}
            >
              <label htmlFor={idKontrol} className={LABEL}>
                {i.label}
              </label>
              {i.jenis === "bank" && bank ? (
                <PilihCari
                  id={idKontrol}
                  {...umum}
                  onChange={(e) => ubah(e.target.value)}
                >
                  <option value="">Pilih bank</option>
                  {umum.value && !bank.some((b) => b.nama === umum.value) ? (
                    <option value={umum.value}>
                      {`${umum.value} (tidak ada di daftar bank)`}
                    </option>
                  ) : null}
                  {bank.map((b) => (
                    <option key={b.id_bank} value={b.nama}>
                      {b.kode ? `${b.nama} (${b.kode})` : b.nama}
                    </option>
                  ))}
                </PilihCari>
              ) : i.jenis === "pilih" ? (
                <select
                  id={idKontrol}
                  {...umum}
                  onChange={(e) => ubah(e.target.value)}
                >
                  <option value="">-</option>
                  {i.pilihan?.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
              ) : i.jenis === "area" ? (
                <textarea
                  id={idKontrol}
                  {...umum}
                  rows={2}
                  maxLength={500}
                  className={`${INPUT} py-2`}
                  onChange={(e) => ubah(e.target.value)}
                />
              ) : (
                <input
                  id={idKontrol}
                  {...umum}
                  type={i.jenis === "date" ? "date" : "text"}
                  inputMode={i.inputMode}
                  maxLength={100}
                  onChange={(e) => ubah(e.target.value)}
                />
              )}
            </div>
          );
        })}
      </div>
      <p className="text-xs text-slate-400">
        {jejak} Tanda baca dan spasi pada nomor dibuang saat disimpan.
      </p>
      {kabar ? (
        <output className="block text-sm text-emerald-300">{kabar}</output>
      ) : null}
      {galat ? (
        <p className="text-sm text-rose-300" role="alert">
          {galat}
        </p>
      ) : null}
      {bolehUbah ? (
        <div className="flex justify-end">
          <button type="submit" className={TOMBOL_UTAMA} disabled={menyimpan}>
            Simpan
          </button>
        </div>
      ) : null}
    </form>
  );
}
