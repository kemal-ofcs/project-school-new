"use client";

import { type FormEvent, useRef, useState } from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import {
  hapusMasterOrganisasi,
  type JenisTugas,
  type OrgKepegawaian,
  simpanJenisTugas,
  simpanPengaturanKontrak,
} from "@/lib/gateways/hris";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import {
  ATURAN_BEBAN_MAKS,
  ATURAN_BEBAN_MIN,
  ATURAN_KGB,
  ATURAN_PENSIUN,
  ATURAN_PERCOBAAN,
  ATURAN_PKWT,
  ATURAN_SP_MASA,
  JENIS_TUGAS_BAWAAN,
} from "@/lib/validations/hris";
import { AksiBarisOrganisasi } from "./AksiBarisOrganisasi";
import {
  INPUT,
  LABEL,
  pesanGalat,
  TOMBOL,
  TOMBOL_SEKUNDER_BIRU,
  TOMBOL_UTAMA,
} from "./gaya";
import { KartuSeksiOrganisasi } from "./KartuSeksiOrganisasi";

/** Jenis tugas tambahan dan angka kontrak di tab Organisasi (`hr.org.manage`). */
export function OrganisasiTugasKontrak({
  org,
  bolehUbah,
  onBerhasil,
  onGalat,
}: {
  org: OrgKepegawaian;
  bolehUbah: boolean;
  onBerhasil: (pesan: string) => Promise<void>;
  onGalat: (pesan: string) => void;
}) {
  const [sunting, setSunting] = useState<JenisTugas | "baru" | null>(null);
  const [percobaan, setPercobaan] = useState(
    org.pengaturan.percobaan_maks_bulan,
  );
  const [pkwt, setPkwt] = useState(org.pengaturan.pkwt_maks_bulan);
  const [bebanMin, setBebanMin] = useState(org.pengaturan.beban_min_jp);
  const [bebanMaks, setBebanMaks] = useState(org.pengaturan.beban_maks_jp);
  const [spMasa, setSpMasa] = useState(org.pengaturan.sp_masa_bulan);
  const [kgb, setKgb] = useState(org.pengaturan.kgb_tahun);
  const [pensiun, setPensiun] = useState(org.pengaturan.pensiun_usia);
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

  const simpanAngka = (event: FormEvent) => {
    event.preventDefault();
    void jalankan(
      () =>
        simpanPengaturanKontrak({
          percobaan_maks_bulan: percobaan,
          pkwt_maks_bulan: pkwt,
          beban_min_jp: bebanMin,
          beban_maks_jp: bebanMaks,
          sp_masa_bulan: spMasa,
          kgb_tahun: kgb,
          pensiun_usia: pensiun,
        }),
      "Angka kepegawaian disimpan.",
    );
  };

  return (
    <>
      {dialogKonfirmasi}
      <KartuSeksiOrganisasi
        idSeksi="seksi-jenis-tugas"
        idJudul="judul-jenis-tugas"
        judul="Jenis tugas tambahan"
        jumlah={org.jenis_tugas.length}
        deskripsi='Tunjangan per tugas dibuat di Konfigurasi Gaji dengan sasaran "Tugas tambahan". Ekuivalen JP mengikuti Permendikbud 15/2018; periksa ulang angkanya.'
        aksiHeader={
          bolehUbah ? (
            <button
              type="button"
              className={TOMBOL_SEKUNDER_BIRU}
              onClick={() => setSunting("baru")}
            >
              <Icon name="plus" className="size-4" />
              <span>Tambah jenis</span>
            </button>
          ) : null
        }
      >
        {org.jenis_tugas.length === 0 ? (
          <p className="text-sm text-slate-400">
            Belum ada jenis tugas. Jenis bawaan datang dari database cloud saat
            sinkron.
          </p>
        ) : (
          <ul className="-my-2 divide-y divide-white/5">
            {org.jenis_tugas.map((j) => {
              const bawaan = (JENIS_TUGAS_BAWAAN as readonly string[]).includes(
                j.id_jenis,
              );
              return (
                <li
                  key={j.id_jenis}
                  className="flex items-center justify-between gap-3 py-3 text-sm"
                >
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                      <span className="font-semibold text-white">{j.nama}</span>
                      <span className="text-slate-400 tabular-nums">
                        · {j.ekuivalen_jp} JP/minggu
                      </span>
                      {j.is_aktif === 1 ? null : (
                        <span className="rounded-full border border-white/10 bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                          nonaktif
                        </span>
                      )}
                    </p>
                  </div>
                  {bolehUbah ? (
                    <AksiBarisOrganisasi
                      namaItem={j.nama}
                      aksiAman={[
                        {
                          id: "edit",
                          label: "Ubah",
                          icon: "edit",
                          onClick: () => setSunting(j),
                        },
                      ]}
                      aksiBerisiko={[
                        {
                          id: "toggle",
                          label: j.is_aktif === 1 ? "Nonaktifkan" : "Aktifkan",
                          icon: "power",
                          disabled: menyimpan,
                          onClick: () =>
                            void jalankan(
                              () =>
                                simpanJenisTugas({
                                  id: j.id_jenis,
                                  nama: j.nama,
                                  ekuivalen_jp: j.ekuivalen_jp,
                                  is_aktif: j.is_aktif === 1 ? 0 : 1,
                                }),
                              j.is_aktif === 1
                                ? `"${j.nama}" dinonaktifkan.`
                                : `"${j.nama}" diaktifkan.`,
                            ),
                        },
                        ...(bawaan
                          ? []
                          : [
                              {
                                id: "delete",
                                label: "Hapus",
                                icon: "trash" as const,
                                tone: "danger" as const,
                                pemisahSebelum: true,
                                disabled: menyimpan,
                                onClick: async () => {
                                  const setuju = await konfirmasi({
                                    title: `Hapus "${j.nama}"?`,
                                    description:
                                      "Hanya bisa bila belum pernah dipakai tugas tambahan mana pun, termasuk riwayat. Tidak bisa dibatalkan.",
                                    confirmLabel: "Hapus",
                                    tone: "danger",
                                  });
                                  if (setuju)
                                    await jalankan(
                                      () =>
                                        hapusMasterOrganisasi(
                                          "jenis_tugas",
                                          j.id_jenis,
                                        ),
                                      `"${j.nama}" dihapus.`,
                                    );
                                },
                              },
                            ]),
                      ]}
                    />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </KartuSeksiOrganisasi>

      <KartuSeksiOrganisasi
        idSeksi="seksi-angka-kontrak"
        idJudul="judul-angka-kontrak"
        judul="Angka kontrak, beban mengajar, SP, KGB, dan pensiun"
        deskripsi="Dipakai untuk menandai kontrak di tab Kontrak dan guru di tab Beban Mengajar, tidak untuk menolak. Kosongkan untuk memakai angka bawaan. Batas JP per minggu mengikuti Permendikbud 15/2018; periksa ulang angkanya. Masa SP berlaku untuk SP yang dibuat sesudah disimpan. Siklus KGB dihitung dari TMT pegawai GTY/PTY, usia pensiun dari tanggal lahir di data pribadi; keduanya hanya untuk pengingat."
      >
        <form
          className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4 lg:items-end"
          onSubmit={simpanAngka}
        >
          <div>
            <label htmlFor="angka-percobaan" className={LABEL}>
              Masa percobaan maksimal (bulan)
            </label>
            <input
              id="angka-percobaan"
              inputMode="numeric"
              disabled={!bolehUbah}
              value={percobaan}
              placeholder={`Bawaan ${ATURAN_PERCOBAAN.bawaan}`}
              onChange={(e) => setPercobaan(e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="angka-pkwt" className={LABEL}>
              GTT/PTT berturut-turut maksimal (bulan)
            </label>
            <input
              id="angka-pkwt"
              inputMode="numeric"
              disabled={!bolehUbah}
              value={pkwt}
              placeholder={`Bawaan ${ATURAN_PKWT.bawaan}`}
              onChange={(e) => setPkwt(e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="angka-beban-min" className={LABEL}>
              Beban mengajar minimal (JP/minggu)
            </label>
            <input
              id="angka-beban-min"
              inputMode="numeric"
              disabled={!bolehUbah}
              value={bebanMin}
              placeholder={`Bawaan ${ATURAN_BEBAN_MIN.bawaan}`}
              onChange={(e) => setBebanMin(e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="angka-beban-maks" className={LABEL}>
              Beban mengajar maksimal (JP/minggu)
            </label>
            <input
              id="angka-beban-maks"
              inputMode="numeric"
              disabled={!bolehUbah}
              value={bebanMaks}
              placeholder={`Bawaan ${ATURAN_BEBAN_MAKS.bawaan}`}
              onChange={(e) => setBebanMaks(e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="angka-sp-masa" className={LABEL}>
              Masa berlaku SP (bulan)
            </label>
            <input
              id="angka-sp-masa"
              inputMode="numeric"
              disabled={!bolehUbah}
              value={spMasa}
              placeholder={`Bawaan ${ATURAN_SP_MASA.bawaan}`}
              onChange={(e) => setSpMasa(e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="angka-kgb" className={LABEL}>
              Siklus KGB (tahun)
            </label>
            <input
              id="angka-kgb"
              inputMode="numeric"
              disabled={!bolehUbah}
              value={kgb}
              placeholder={`Bawaan ${ATURAN_KGB.bawaan}`}
              onChange={(e) => setKgb(e.target.value)}
              className={INPUT}
            />
          </div>
          <div>
            <label htmlFor="angka-pensiun" className={LABEL}>
              Usia pensiun (tahun)
            </label>
            <input
              id="angka-pensiun"
              inputMode="numeric"
              disabled={!bolehUbah}
              value={pensiun}
              placeholder={`Bawaan ${ATURAN_PENSIUN.bawaan}`}
              onChange={(e) => setPensiun(e.target.value)}
              className={INPUT}
            />
          </div>
          {bolehUbah ? (
            <button type="submit" className={TOMBOL_UTAMA} disabled={menyimpan}>
              Simpan angka
            </button>
          ) : null}
        </form>
      </KartuSeksiOrganisasi>

      {sunting ? (
        <ModalJenis
          awal={sunting === "baru" ? null : sunting}
          menyimpan={menyimpan}
          onClose={() => setSunting(null)}
          onSimpan={(nama, ekuivalen) =>
            jalankan(
              () =>
                simpanJenisTugas({
                  id: sunting === "baru" ? undefined : sunting.id_jenis,
                  nama,
                  ekuivalen_jp: ekuivalen,
                  is_aktif:
                    sunting === "baru" || sunting.is_aktif === 1 ? 1 : 0,
                }),
              `Jenis tugas "${nama}" disimpan.`,
            )
          }
        />
      ) : null}
    </>
  );
}

function ModalJenis({
  awal,
  menyimpan,
  onClose,
  onSimpan,
}: {
  awal: JenisTugas | null;
  menyimpan: boolean;
  onClose: () => void;
  onSimpan: (nama: string, ekuivalen: number) => void;
}) {
  const [nama, setNama] = useState(awal?.nama ?? "");
  const [ekuivalen, setEkuivalen] = useState(String(awal?.ekuivalen_jp ?? 0));
  const kirim = (event: FormEvent) => {
    event.preventDefault();
    onSimpan(nama, Number(ekuivalen));
  };
  return (
    <Modal
      title={awal ? "Ubah jenis tugas" : "Tambah jenis tugas"}
      onClose={onClose}
      hideFooter
    >
      <form className="space-y-4" onSubmit={kirim}>
        <div>
          <label htmlFor="jenis-nama" className={LABEL}>
            Nama jenis tugas
          </label>
          <input
            id="jenis-nama"
            required
            minLength={2}
            maxLength={60}
            value={nama}
            onChange={(e) => setNama(e.target.value)}
            className={INPUT}
          />
        </div>
        <div>
          <label htmlFor="jenis-ekuivalen" className={LABEL}>
            Ekuivalen JP per minggu
          </label>
          <input
            id="jenis-ekuivalen"
            type="number"
            required
            min={0}
            max={40}
            step={1}
            value={ekuivalen}
            onChange={(e) => setEkuivalen(e.target.value)}
            className={INPUT}
          />
        </div>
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
