"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { GantiPasswordForm } from "@/components/GantiPasswordForm";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { getOwnProfile, type ProfilSaya } from "@/lib/gateways/profil-saya";
import { SYNC_COMPLETED_EVENT } from "@/lib/gateways/sync-status";
import { parseHariKerja, ringkasHariKerja } from "@/lib/validations/hari-kerja";

interface ProfilSayaWorkspaceProps {
  keamananHref?: string;
}

function formatJenisKelamin(kode: string | null): string {
  if (kode === "L") return "Laki-laki";
  if (kode === "P") return "Perempuan";
  return kode || "-";
}

function BarisInfo({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string | null | undefined;
  mono?: boolean;
}) {
  const tampil = value?.trim() || "-";
  return (
    <div className="flex flex-col gap-0.5 rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between sm:gap-3">
      <span className="text-xs font-medium text-slate-400">{label}</span>
      <span
        className={`text-sm font-semibold text-white sm:text-right ${
          mono ? "font-mono text-xs sm:text-sm" : ""
        }`}
      >
        {tampil}
      </span>
    </div>
  );
}

export function ProfilSayaWorkspace({
  keamananHref = "/settings",
}: ProfilSayaWorkspaceProps) {
  const [profil, setProfil] = useState<ProfilSaya | null>(null);
  const [memuat, setMemuat] = useState(true);
  const [galat, setGalat] = useState<string | null>(null);
  const [gantiPasswordOpen, setGantiPasswordOpen] = useState(false);

  const muatProfil = useCallback(async (senyap = false) => {
    if (!senyap) setMemuat(true);
    setGalat(null);
    try {
      const data = await getOwnProfile();
      setProfil(data);
    } catch (error) {
      setGalat(
        error instanceof Error
          ? error.message
          : "Gagal memuat profil akun saat ini.",
      );
    } finally {
      setMemuat(false);
    }
  }, []);

  useEffect(() => {
    void muatProfil(false);
  }, [muatProfil]);

  useEffect(() => {
    const onSync = () => {
      void muatProfil(true);
    };
    window.addEventListener(SYNC_COMPLETED_EVENT, onSync);
    return () => window.removeEventListener(SYNC_COMPLETED_EVENT, onSync);
  }, [muatProfil]);

  if (memuat && !profil) {
    return (
      <div className="space-y-4">
        <div className="h-36 animate-pulse rounded-3xl border border-white/10 bg-slate-900/70" />
        <div className="grid gap-4 lg:grid-cols-2">
          <div className="h-56 animate-pulse rounded-3xl border border-white/10 bg-slate-900/70" />
          <div className="h-56 animate-pulse rounded-3xl border border-white/10 bg-slate-900/70" />
        </div>
      </div>
    );
  }

  if (galat && !profil) {
    return (
      <div className="rounded-3xl border border-rose-400/30 bg-rose-500/10 p-5 text-sm text-rose-200">
        <div className="flex items-start gap-3">
          <Icon name="alert" className="mt-0.5 size-5 shrink-0 text-rose-300" />
          <div className="space-y-3">
            <p className="font-semibold text-white">{galat}</p>
            <button
              type="button"
              onClick={() => void muatProfil(false)}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-sky-600 px-4 py-2 text-xs font-bold text-on-accent transition hover:bg-sky-500"
            >
              <Icon name="refresh" className="size-4" />
              <span>Coba Lagi</span>
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!profil) return null;

  const {
    akun,
    statusTautan,
    idKaryawanTertaut,
    personil,
    shift,
    guru,
    tugasTambahan,
    wajah,
    foto,
    absensiHariIni,
  } = profil;

  const namaUtama = personil?.namaTampil || akun.namaOperator;
  const inisial = namaUtama.trim().charAt(0).toUpperCase() || "U";
  const ringkasHari = shift
    ? ringkasHariKerja(parseHariKerja(shift.hariKerja))
    : null;

  return (
    <div className="space-y-5">
      {galat ? (
        <div
          role="alert"
          className="flex items-center justify-between gap-3 rounded-2xl border border-rose-400/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-200"
        >
          <span>{galat}</span>
          <button
            type="button"
            onClick={() => void muatProfil(false)}
            className="shrink-0 font-bold text-sky-300 underline"
          >
            Muat ulang
          </button>
        </div>
      ) : null}

      {/* Kartu Hero Profil */}
      <section className="rounded-3xl border border-white/15 bg-slate-900/90 p-5 shadow-xl">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-4">
            <div className="relative size-16 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-slate-950 sm:size-20">
              {foto ? (
                /* biome-ignore lint/performance/noImgElement: foto profil berupa data URI dari database */
                <img
                  src={`data:${foto.fotoMime};base64,${foto.fotoBase64}`}
                  alt={`Foto ${namaUtama}`}
                  className="size-full object-cover"
                />
              ) : (
                <div className="grid size-full place-items-center bg-sky-500/15 text-2xl font-black text-sky-300">
                  {inisial}
                </div>
              )}
            </div>

            <div className="min-w-0 space-y-1.5">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-black text-white sm:text-xl">
                  {namaUtama}
                </h2>
                {statusTautan === "tertaut" ? (
                  <span className="inline-flex items-center gap-1 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-bold text-emerald-300">
                    <Icon name="lock" className="size-3" />
                    <span>Terkunci ke Akun</span>
                  </span>
                ) : null}
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="rounded-lg border border-sky-400/30 bg-sky-500/15 px-2 py-0.5 font-bold text-sky-300">
                  {personil ? personil.jenisPersonil : akun.role}
                </span>
                {personil ? (
                  <span
                    className={`rounded-lg border px-2 py-0.5 font-bold ${
                      personil.sudahKeluar
                        ? "border-rose-400/30 bg-rose-500/15 text-rose-300"
                        : personil.statusAktif === "Aktif"
                          ? "border-emerald-400/30 bg-emerald-500/15 text-emerald-300"
                          : "border-amber-400/30 bg-amber-500/15 text-amber-300"
                    }`}
                  >
                    {personil.sudahKeluar ? "Keluar" : personil.statusAktif}
                  </span>
                ) : null}
                <span className="font-mono text-slate-400">
                  @{akun.username}
                </span>
                {personil?.kodeKaryawan ? (
                  <span className="font-mono text-slate-400">
                    • Kode {personil.kodeKaryawan}
                  </span>
                ) : null}
              </div>

              {personil ? (
                <p className="text-xs text-slate-400">
                  {[personil.jabatan, personil.bagian, personil.unit]
                    .filter(Boolean)
                    .join(" • ") || "Data personil tertaut"}
                </p>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 self-start sm:self-center">
            <button
              type="button"
              onClick={() => void muatProfil(false)}
              disabled={memuat}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/[0.04] px-3.5 py-2 text-xs font-bold text-slate-200 transition hover:bg-white/[0.08] disabled:opacity-60"
            >
              <Icon name="refresh" className="size-4" />
              <span>{memuat ? "Memuat..." : "Segarkan"}</span>
            </button>
            <button
              type="button"
              onClick={() => setGantiPasswordOpen(true)}
              className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-sky-600 px-3.5 py-2 text-xs font-bold text-on-accent transition hover:bg-sky-500"
            >
              <Icon name="lock" className="size-4" />
              <span>Ganti Password</span>
            </button>
          </div>
        </div>
      </section>

      {/* Banner status belum tertaut / belum tersinkron */}
      {statusTautan === "belum_tertaut" ? (
        <section className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <div className="flex items-start gap-3">
            <Icon
              name="alert"
              className="mt-0.5 size-5 shrink-0 text-amber-300"
            />
            <div className="space-y-1">
              <p className="font-bold text-white">
                Akun belum ditautkan ke data staff atau guru
              </p>
              <p className="text-xs leading-relaxed text-amber-100/90">
                Akun ini baru memuat identitas login operator. Hubungi
                Superadmin melalui menu Operator untuk menautkan akun ini ke
                baris staff/guru yang sesuai.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {statusTautan === "belum_tersinkron" ? (
        <section className="rounded-2xl border border-amber-400/30 bg-amber-500/10 p-4 text-sm text-amber-200">
          <div className="flex items-start gap-3">
            <Icon
              name="alert"
              className="mt-0.5 size-5 shrink-0 text-amber-300"
            />
            <div className="space-y-1">
              <p className="font-bold text-white">
                Data staff/guru ({idKaryawanTertaut}) belum tersedia di
                perangkat ini
              </p>
              <p className="text-xs leading-relaxed text-amber-100/90">
                Akun sudah terkunci ke ID{" "}
                <span className="font-mono font-bold">{idKaryawanTertaut}</span>
                , namun data personilnya belum ada di database lokal. Lakukan
                sinkronisasi untuk memuat profil lengkap.
              </p>
            </div>
          </div>
        </section>
      ) : null}

      {/* Ringkasan Kehadiran Hari Ini */}
      {statusTautan === "tertaut" ? (
        <section className="rounded-3xl border border-white/10 bg-slate-900/80 p-5">
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Icon name="clock" className="size-4 text-sky-400" />
              <h3 className="text-sm font-black text-white">
                Kehadiran Hari Ini
              </h3>
            </div>
            {absensiHariIni?.tanggal ? (
              <span className="font-mono text-xs text-slate-400">
                {absensiHariIni.tanggal}
              </span>
            ) : null}
          </div>

          {absensiHariIni ? (
            <div className="grid gap-2.5 sm:grid-cols-4">
              <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-3">
                <p className="text-[11px] text-slate-400">Status</p>
                <p className="mt-0.5 text-sm font-bold text-white">
                  {absensiHariIni.statusKehadiran}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-3">
                <p className="text-[11px] text-slate-400">Jam Masuk</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-emerald-300">
                  {absensiHariIni.jamMasuk || "-"}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-3">
                <p className="text-[11px] text-slate-400">Jam Pulang</p>
                <p className="mt-0.5 font-mono text-sm font-bold text-sky-300">
                  {absensiHariIni.jamPulang || "-"}
                </p>
              </div>
              <div className="rounded-2xl border border-white/10 bg-slate-950/60 p-3">
                <p className="text-[11px] text-slate-400">Keterlambatan</p>
                <p className="mt-0.5 text-sm font-bold text-white">
                  {absensiHariIni.menitTerlambat > 0
                    ? `${absensiHariIni.menitTerlambat} menit`
                    : "Tepat waktu"}
                </p>
              </div>
            </div>
          ) : (
            <p className="rounded-2xl border border-white/10 bg-slate-950/60 px-4 py-3 text-xs text-slate-400">
              Belum ada catatan scan kehadiran hari ini.
            </p>
          )}
        </section>
      ) : null}

      <div className="grid gap-5 lg:grid-cols-2">
        {/* Data Kepegawaian & Shift */}
        {personil ? (
          <section className="rounded-3xl border border-white/10 bg-slate-900/80 p-5">
            <div className="mb-3 flex items-center gap-2">
              <Icon name="user" className="size-4 text-sky-400" />
              <h3 className="text-sm font-black text-white">
                Identitas Kepegawaian
              </h3>
            </div>
            <div className="space-y-2">
              <BarisInfo label="ID Personil" value={personil.idUnik} mono />
              <BarisInfo
                label="Kode Karyawan"
                value={personil.kodeKaryawan}
                mono
              />
              {personil.unit ? (
                <BarisInfo label="Unit Satuan" value={personil.unit} />
              ) : null}
              <BarisInfo label="Bagian / Divisi" value={personil.bagian} />
              <BarisInfo label="Jabatan" value={personil.jabatan} />
              <BarisInfo
                label="Status Kepegawaian"
                value={personil.statusKepegawaian}
              />
              {personil.atasanNama ? (
                <BarisInfo
                  label="Atasan Langsung"
                  value={personil.atasanNama}
                />
              ) : null}
              <BarisInfo
                label="Jenis Kelamin"
                value={formatJenisKelamin(personil.jenisKelamin)}
              />
              <BarisInfo
                label="Tanggal Bergabung"
                value={personil.tanggalDaftar}
                mono
              />
              <BarisInfo
                label="Shift Kerja"
                value={
                  shift
                    ? `${shift.namaShift} (${shift.jamMasuk} - ${shift.jamPulang})`
                    : null
                }
              />
              {ringkasHari ? (
                <BarisInfo label="Hari Kerja" value={ringkasHari} />
              ) : null}
              <BarisInfo
                label="Pendaftaran Wajah"
                value={
                  wajah.terdaftar
                    ? `Terdaftar (${wajah.jumlahSampel} sampel)`
                    : "Belum terdaftar"
                }
              />
            </div>
          </section>
        ) : null}

        {/* Blok Kontak & Keamanan Akun */}
        <section className="rounded-3xl border border-white/10 bg-slate-900/80 p-5">
          <div className="mb-3 flex items-center gap-2">
            <Icon name="settings" className="size-4 text-sky-400" />
            <h3 className="text-sm font-black text-white">
              Kontak & Keamanan Akun
            </h3>
          </div>
          <div className="space-y-2">
            {personil ? (
              <>
                <BarisInfo label="No. HP / WhatsApp" value={personil.noHp} />
                <BarisInfo label="Email" value={personil.email} />
              </>
            ) : null}
            <BarisInfo label="Kode Operator" value={akun.kodeOperator} mono />
            <BarisInfo label="Username" value={`@${akun.username}`} mono />
            <BarisInfo label="Peran Akun" value={akun.role} />
            <BarisInfo
              label="Verifikasi 2 Langkah (2FA)"
              value={akun.totpEnabled ? "Aktif" : "Belum aktif"}
            />
          </div>

          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-950/60 px-3.5 py-3">
            <div className="min-w-0">
              <p className="text-xs font-bold text-white">
                Pengaturan Keamanan Lanjutan
              </p>
              <p className="text-[11px] text-slate-400">
                Kelola 2FA, kode pemulihan password, dan tema tampilan.
              </p>
            </div>
            <Link
              href={keamananHref}
              className="inline-flex min-h-9 items-center gap-1 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-1.5 text-xs font-bold text-sky-300 transition hover:bg-white/[0.1]"
            >
              <span>Buka</span>
              <Icon name="chevron-right" className="size-3.5" />
            </Link>
          </div>

          <p className="mt-3 text-[11px] leading-relaxed text-slate-400">
            Data kepegawaian dikunci ke akun ini dan bersifat baca-saja. Bila
            ada perubahan data diri atau jabatan, hubungi Admin atau bagian
            Kepegawaian.
          </p>
        </section>
      </div>

      {/* Blok Khusus Guru & Tugas Tambahan (disembunyikan otomatis untuk staff non-guru) */}
      {guru ||
      tugasTambahan.length > 0 ||
      (profil.mengajar?.length ?? 0) > 0 ? (
        <section className="rounded-3xl border border-white/10 bg-slate-900/80 p-5">
          <div className="mb-3 flex items-center gap-2">
            <Icon name="document" className="size-4 text-sky-400" />
            <h3 className="text-sm font-black text-white">
              Data Pendidik & Tugas Tambahan
            </h3>
          </div>
          <div className="grid gap-4 lg:grid-cols-2">
            {guru ? (
              <div className="space-y-2">
                <BarisInfo label="NIP" value={guru.nip} mono />
                <BarisInfo label="NUPTK" value={guru.nuptk} mono />
                <BarisInfo label="Gelar" value={guru.gelar} />
                <BarisInfo
                  label="Spesialisasi Mapel"
                  value={guru.spesialisasiMapel}
                />
              </div>
            ) : null}

            <div className="space-y-2">
              <p className="text-xs font-bold text-slate-300">
                Tugas Tambahan & Wali Kelas Aktif
              </p>
              {tugasTambahan.length === 0 ? (
                <p className="rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-2.5 text-xs text-slate-400">
                  Tidak ada tugas tambahan aktif saat ini.
                </p>
              ) : (
                tugasTambahan.map((tugas, index) => (
                  <div
                    key={`${tugas.namaTugas}-${tugas.keterangan ?? index}`}
                    className="flex items-center justify-between gap-3 rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-2.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-white">
                        {tugas.namaTugas}
                      </p>
                      {tugas.unit || tugas.keterangan ? (
                        <p className="truncate text-xs text-slate-400">
                          {[tugas.unit, tugas.keterangan]
                            .filter(Boolean)
                            .join(" • ")}
                        </p>
                      ) : null}
                    </div>
                    <Icon
                      name="check"
                      className="size-4 shrink-0 text-emerald-400"
                    />
                  </div>
                ))
              )}
            </div>
          </div>

          {(profil.mengajar?.length ?? 0) > 0 ? (
            <div className="mt-4 border-t border-white/10 pt-4">
              <p className="mb-2 text-xs font-bold text-slate-300">
                Mata Pelajaran & Kelas yang Diampu (Tahun Ajaran Aktif)
              </p>
              <div className="grid gap-2 sm:grid-cols-2">
                {Object.values(
                  profil.mengajar.reduce<
                    Record<
                      string,
                      {
                        idMapel: string;
                        namaMapel: string;
                        bebanJam: number;
                        rombel: string[];
                      }
                    >
                  >((acc, item) => {
                    const key = item.idMapel || item.namaMapel;
                    if (!acc[key]) {
                      acc[key] = {
                        idMapel: key,
                        namaMapel: item.namaMapel,
                        bebanJam: item.bebanJam,
                        rombel: [],
                      };
                    }
                    if (
                      item.namaRombel &&
                      !acc[key].rombel.includes(item.namaRombel)
                    ) {
                      acc[key].rombel.push(item.namaRombel);
                    }
                    return acc;
                  }, {}),
                ).map((grup) => (
                  <div
                    key={grup.idMapel}
                    className="rounded-xl border border-white/10 bg-slate-950/60 px-3.5 py-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-bold text-white">
                        {grup.namaMapel}
                      </p>
                      <span className="shrink-0 rounded-md bg-sky-500/20 px-2 py-0.5 text-[11px] font-semibold text-sky-300">
                        {grup.bebanJam} JP
                      </span>
                    </div>
                    <p className="mt-1 text-xs text-slate-400">
                      Kelas: {grup.rombel.join(", ")}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </section>
      ) : null}

      <Modal
        isOpen={gantiPasswordOpen}
        title="Ganti Password"
        titleId="modal-profil-ganti-password"
        hideFooter
        onClose={() => setGantiPasswordOpen(false)}
      >
        <GantiPasswordForm />
      </Modal>
    </div>
  );
}
