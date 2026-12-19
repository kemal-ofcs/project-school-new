"use client";

import { type FormEvent, useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PilihCari } from "@/components/ui/PilihCari";
import {
  type BagianOrg,
  gabungBagian,
  hapusMasterOrganisasi,
  type JabatanOrg,
  type MasterDraft,
  type OrgKepegawaian,
  simpanBagian,
  simpanJabatan,
} from "@/lib/gateways/hris";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import { AksiBarisOrganisasi } from "./AksiBarisOrganisasi";
import { AturanCutiOrganisasi } from "./AturanCutiOrganisasi";
import {
  INPUT,
  pesanGalat,
  TOMBOL,
  TOMBOL_SEKUNDER_BIRU,
  TOMBOL_UTAMA,
} from "./gaya";
import { JenisDokumenOrganisasi } from "./JenisDokumenOrganisasi";
import { JenisPengajuanOrganisasi } from "./JenisPengajuanOrganisasi";
import { JenisReimburseOrganisasi } from "./JenisReimburseOrganisasi";
import { KartuSeksiOrganisasi } from "./KartuSeksiOrganisasi";
import { OrganisasiTugasKontrak } from "./OrganisasiTugasKontrak";
import { PengaturanSurat } from "./PengaturanSurat";

type Sunting =
  | { jenis: "bagian"; data: BagianOrg | null; nama?: string }
  | { jenis: "jabatan"; data: JabatanOrg | null }
  | { jenis: "gabung"; data: BagianOrg };

interface ItemSeksiOutline {
  id: string;
  label: string;
  jumlah?: number | null;
}

export function TabOrganisasi({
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
  const [seksiAktif, setSeksiAktif] = useState("seksi-bagian");
  const [jumlahDokumen, setJumlahDokumen] = useState<number | null>(null);
  const [jumlahReimburse, setJumlahReimburse] = useState<number | null>(null);
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();

  const daftarSeksi = useMemo<ItemSeksiOutline[]>(
    () => [
      { id: "seksi-bagian", label: "Bagian", jumlah: org.bagian.length },
      ...(org.tanpa_master.length > 0
        ? [
            {
              id: "seksi-tanpa-master",
              label: "Divisi tanpa master",
              jumlah: org.tanpa_master.length,
            },
          ]
        : []),
      { id: "seksi-jabatan", label: "Jabatan", jumlah: org.jabatan.length },
      {
        id: "seksi-jenis-tugas",
        label: "Jenis tugas tambahan",
        jumlah: org.jenis_tugas.length,
      },
      { id: "seksi-angka-kontrak", label: "Angka kontrak & beban" },
      {
        id: "seksi-jenis-pengajuan",
        label: "Jenis pengajuan",
        jumlah: org.jenis_pengajuan.length,
      },
      ...(aturanCuti
        ? [{ id: "seksi-aturan-cuti", label: "Aturan cuti" }]
        : []),
      ...(jenisDokumen
        ? [
            {
              id: "seksi-jenis-dokumen",
              label: "Jenis dokumen",
              jumlah: jumlahDokumen,
            },
          ]
        : []),
      ...(pengaturanSurat
        ? [{ id: "seksi-pengaturan-surat", label: "Pengaturan surat" }]
        : []),
      ...(jenisReimburse
        ? [
            {
              id: "seksi-jenis-reimburse",
              label: "Jenis reimbursement",
              jumlah: jumlahReimburse,
            },
          ]
        : []),
    ],
    [
      org.bagian.length,
      org.tanpa_master.length,
      org.jabatan.length,
      org.jenis_tugas.length,
      org.jenis_pengajuan.length,
      aturanCuti,
      jenisDokumen,
      pengaturanSurat,
      jenisReimburse,
      jumlahDokumen,
      jumlahReimburse,
    ],
  );

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined") return;
    const elements = daftarSeksi
      .map((item) => document.getElementById(item.id))
      .filter((el): el is HTMLElement => el !== null);
    if (elements.length === 0) return;

    const observer = new IntersectionObserver(
      (entries) => {
        const terlihat = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top);
        if (terlihat[0]?.target.id) {
          setSeksiAktif(terlihat[0].target.id);
        }
      },
      { rootMargin: "-18% 0px -65% 0px", threshold: 0 },
    );
    for (const el of elements) observer.observe(el);
    return () => observer.disconnect();
  }, [daftarSeksi]);

  const lompatKeSeksi = (id: string) => {
    setSeksiAktif(id);
    document.getElementById(id)?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
  };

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
    <div className="space-y-4">
      {dialogKonfirmasi}
      {!bolehUbah ? (
        <p className="rounded-xl border border-white/10 bg-slate-900/50 px-3.5 py-2.5 text-sm text-slate-400">
          Mengubah organisasi butuh izin Kelola Organisasi Kepegawaian.
        </p>
      ) : null}

      <nav
        aria-label="Navigasi seksi organisasi"
        className="hris-scroll sticky top-0 z-20 flex gap-1.5 overflow-x-auto rounded-xl border border-white/10 bg-slate-950/85 p-1.5 backdrop-blur lg:hidden"
      >
        {daftarSeksi.map((s) => {
          const aktif = seksiAktif === s.id;
          return (
            <button
              key={s.id}
              type="button"
              aria-current={aktif ? "true" : undefined}
              onClick={() => lompatKeSeksi(s.id)}
              className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition ${
                aktif
                  ? "bg-sky-700 text-on-accent"
                  : "text-slate-300 hover:bg-white/10 hover:text-white"
              }`}
            >
              {s.label}
              {typeof s.jumlah === "number" ? ` (${s.jumlah})` : ""}
            </button>
          );
        })}
      </nav>

      <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_208px] lg:gap-6">
        <div className="min-w-0 space-y-5">
          <KartuSeksiOrganisasi
            idSeksi="seksi-bagian"
            idJudul="judul-bagian"
            judul="Bagian"
            jumlah={org.bagian.length}
            aksiHeader={
              bolehUbah ? (
                <button
                  type="button"
                  className={TOMBOL_SEKUNDER_BIRU}
                  onClick={() => setSunting({ jenis: "bagian", data: null })}
                >
                  <Icon name="plus" className="size-4" />
                  <span>Tambah bagian</span>
                </button>
              ) : null
            }
          >
            {org.bagian.length === 0 ? (
              <p className="text-sm text-slate-400">Belum ada bagian.</p>
            ) : (
              <ul className="-my-2 divide-y divide-white/5">
                {org.bagian.map((b) => (
                  <li
                    key={b.id_bagian}
                    className="flex items-center justify-between gap-3 py-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-semibold text-white">
                          {b.nama}
                        </span>
                        <span className="text-slate-400 tabular-nums">
                          · {b.anggota} orang
                        </span>
                        {b.is_aktif === 1 ? null : (
                          <span className="rounded-full border border-white/10 bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                            nonaktif
                          </span>
                        )}
                      </p>
                      {b.nama_lama.length > 0 ? (
                        <p className="mt-0.5 text-xs text-slate-400">
                          Nama lama: {b.nama_lama.join(", ")}
                        </p>
                      ) : null}
                      {b.nama_ganda ? (
                        <p className="mt-0.5 text-xs text-amber-200">
                          Ada bagian aktif lain bernama sama; gabungkan salah
                          satunya.
                        </p>
                      ) : null}
                    </div>
                    {bolehUbah ? (
                      <AksiBarisOrganisasi
                        namaItem={b.nama}
                        aksiAman={[
                          {
                            id: "rename",
                            label: "Ganti nama",
                            icon: "edit",
                            onClick: () =>
                              setSunting({ jenis: "bagian", data: b }),
                          },
                          ...(b.is_aktif === 1
                            ? [
                                {
                                  id: "merge",
                                  label: "Gabungkan",
                                  icon: "git-merge" as const,
                                  onClick: () =>
                                    setSunting({ jenis: "gabung", data: b }),
                                },
                              ]
                            : []),
                        ]}
                        aksiBerisiko={[
                          {
                            id: "toggle",
                            label:
                              b.is_aktif === 1 ? "Nonaktifkan" : "Aktifkan",
                            icon: "power",
                            disabled: menyimpan,
                            onClick: () =>
                              void ubahAktif(b, simpanBagian, b.id_bagian),
                          },
                          {
                            id: "delete",
                            label: "Hapus",
                            icon: "trash",
                            tone: "danger",
                            pemisahSebelum: true,
                            disabled: menyimpan,
                            onClick: () =>
                              void hapus("bagian", b.id_bagian, b.nama),
                          },
                        ]}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </KartuSeksiOrganisasi>

          {org.tanpa_master.length > 0 ? (
            <KartuSeksiOrganisasi
              idSeksi="seksi-tanpa-master"
              idJudul="judul-tanpa-master"
              judul="Teks divisi tanpa master"
              jumlah={org.tanpa_master.length}
              deskripsi="Pegawai ini masih memakai teks divisi yang tidak cocok dengan bagian mana pun."
              nada="peringatan"
            >
              <ul className="-my-2 divide-y divide-amber-300/15">
                {org.tanpa_master.map((t) => (
                  <li
                    key={t.divisi}
                    className="flex flex-wrap items-center justify-between gap-2 py-3 text-sm text-amber-100"
                  >
                    <span className="tabular-nums">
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
            </KartuSeksiOrganisasi>
          ) : null}

          <KartuSeksiOrganisasi
            idSeksi="seksi-jabatan"
            idJudul="judul-jabatan"
            judul="Jabatan"
            jumlah={org.jabatan.length}
            aksiHeader={
              bolehUbah ? (
                <button
                  type="button"
                  className={TOMBOL_SEKUNDER_BIRU}
                  onClick={() => setSunting({ jenis: "jabatan", data: null })}
                >
                  <Icon name="plus" className="size-4" />
                  <span>Tambah jabatan</span>
                </button>
              ) : null
            }
          >
            {org.jabatan.length === 0 ? (
              <p className="text-sm text-slate-400">Belum ada jabatan.</p>
            ) : (
              <ul className="-my-2 divide-y divide-white/5">
                {org.jabatan.map((j) => (
                  <li
                    key={j.id_jabatan}
                    className="flex items-center justify-between gap-3 py-3 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span className="font-semibold text-white">
                          {j.nama}
                        </span>
                        <span className="text-slate-400 tabular-nums">
                          · {j.anggota} orang
                        </span>
                        {j.is_aktif === 1 ? null : (
                          <span className="rounded-full border border-white/10 bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                            nonaktif
                          </span>
                        )}
                      </p>
                      {j.nama_ganda ? (
                        <p className="mt-0.5 text-xs text-amber-200">
                          Ada jabatan aktif lain bernama sama.
                        </p>
                      ) : null}
                    </div>
                    {bolehUbah ? (
                      <AksiBarisOrganisasi
                        namaItem={j.nama}
                        aksiAman={[
                          {
                            id: "rename",
                            label: "Ganti nama",
                            icon: "edit",
                            onClick: () =>
                              setSunting({ jenis: "jabatan", data: j }),
                          },
                        ]}
                        aksiBerisiko={[
                          {
                            id: "toggle",
                            label:
                              j.is_aktif === 1 ? "Nonaktifkan" : "Aktifkan",
                            icon: "power",
                            disabled: menyimpan,
                            onClick: () =>
                              void ubahAktif(j, simpanJabatan, j.id_jabatan),
                          },
                          {
                            id: "delete",
                            label: "Hapus",
                            icon: "trash",
                            tone: "danger",
                            pemisahSebelum: true,
                            disabled: menyimpan,
                            onClick: () =>
                              void hapus("jabatan", j.id_jabatan, j.nama),
                          },
                        ]}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </KartuSeksiOrganisasi>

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
            <JenisDokumenOrganisasi
              bolehUbah={bolehUbah}
              onPesan={onPesan}
              onJumlahBerubah={setJumlahDokumen}
            />
          ) : null}

          {pengaturanSurat ? (
            <PengaturanSurat
              bolehUbah={bolehUbah}
              onPesan={onPesan}
              onGalat={onGalat}
            />
          ) : null}

          {jenisReimburse ? (
            <JenisReimburseOrganisasi
              bolehUbah
              onPesan={onPesan}
              onJumlahBerubah={setJumlahReimburse}
            />
          ) : null}
        </div>

        <aside
          aria-label="Daftar isi halaman"
          className="hidden self-start lg:sticky lg:top-6 lg:block"
        >
          <p className="mb-3 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Di Halaman Ini
          </p>
          <ul className="hris-scrollspy-track space-y-1 pl-3">
            {daftarSeksi.map((s) => {
              const aktif = seksiAktif === s.id;
              return (
                <li key={s.id}>
                  <button
                    type="button"
                    data-active={aktif ? "true" : "false"}
                    aria-current={aktif ? "true" : undefined}
                    onClick={() => lompatKeSeksi(s.id)}
                    className="hris-scrollspy-item group relative flex w-full items-center justify-between gap-2 rounded-lg py-1.5 pl-1 pr-2 text-left text-xs font-medium transition"
                  >
                    <span
                      aria-hidden="true"
                      className="hris-scrollspy-dot absolute -left-[16.5px] size-2 rounded-full transition"
                    />
                    <span className="truncate">{s.label}</span>
                    {typeof s.jumlah === "number" ? (
                      <span className="shrink-0 text-[11px] opacity-70 tabular-nums">
                        {s.jumlah}
                      </span>
                    ) : null}
                  </button>
                </li>
              );
            })}
          </ul>
        </aside>
      </div>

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
