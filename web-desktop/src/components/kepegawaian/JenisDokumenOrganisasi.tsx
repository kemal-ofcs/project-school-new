"use client";

import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import {
  type JenisDokumen,
  muatDokumen,
  simpanJenisDokumen,
} from "@/lib/gateways/hris";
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

/**
 * Jenis dokumen kepegawaian di tab Organisasi (`hr.org.manage`). Tabelnya
 * cloud-only, jadi bagian ini dimuat sendiri dan menampilkan pesan saat
 * luring tanpa menahan bagian Organisasi lain yang tersinkron.
 */
export function JenisDokumenOrganisasi({
  bolehUbah,
  onPesan,
  onJumlahBerubah,
}: {
  bolehUbah: boolean;
  onPesan: (pesan: string) => void;
  onJumlahBerubah?: (jumlah: number) => void;
}) {
  const [jenis, setJenis] = useState<JenisDokumen[] | null>(null);
  const [galat, setGalat] = useState<string | null>(null);
  const [sunting, setSunting] = useState<JenisDokumen | "baru" | null>(null);
  const isSubmittingRef = useRef(false);
  const [menyimpan, setMenyimpan] = useState(false);

  const muat = useCallback(async () => {
    try {
      const hasil = (await muatDokumen()).jenis;
      setJenis(hasil);
      onJumlahBerubah?.(hasil.length);
      setGalat(null);
    } catch (error) {
      setGalat(pesanGalat(error));
    }
  }, [onJumlahBerubah]);

  useEffect(() => {
    void muat();
  }, [muat]);

  const simpan = async (
    draft: { id?: string; nama: string; is_aktif: 0 | 1 },
    berhasil: string,
  ) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    try {
      await simpanJenisDokumen(draft);
      setSunting(null);
      await muat();
      onPesan(berhasil);
    } catch (error) {
      setGalat(pesanGalat(error));
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  };

  return (
    <KartuSeksiOrganisasi
      idSeksi="seksi-jenis-dokumen"
      idJudul="judul-jenis-dokumen"
      judul="Jenis dokumen pegawai"
      jumlah={jenis?.length ?? null}
      aksiHeader={
        bolehUbah && jenis ? (
          <button
            type="button"
            className={TOMBOL_SEKUNDER_BIRU}
            onClick={() => setSunting("baru")}
          >
            <Icon name="plus" className="size-4" />
            <span>Tambah jenis dokumen</span>
          </button>
        ) : null
      }
    >
      {galat ? (
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <p className="text-sm text-rose-300" role="alert">
            {galat}
          </p>
          <button type="button" className={TOMBOL} onClick={() => void muat()}>
            Coba lagi
          </button>
        </div>
      ) : null}
      {!jenis && !galat ? (
        <p className="text-sm text-slate-400">Memuat jenis dokumen…</p>
      ) : null}
      {jenis ? (
        jenis.length === 0 ? (
          <p className="text-sm text-slate-400">Belum ada jenis dokumen.</p>
        ) : (
          <ul className="-my-2 divide-y divide-white/5">
            {jenis.map((j) => (
              <li
                key={j.id_jenis}
                className="flex items-center justify-between gap-3 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <span className="font-semibold text-white">{j.nama}</span>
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
                        id: "rename",
                        label: "Ganti nama",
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
                          void simpan(
                            {
                              id: j.id_jenis,
                              nama: j.nama,
                              is_aktif: j.is_aktif === 1 ? 0 : 1,
                            },
                            j.is_aktif === 1
                              ? `"${j.nama}" dinonaktifkan.`
                              : `"${j.nama}" diaktifkan.`,
                          ),
                      },
                    ]}
                  />
                ) : null}
              </li>
            ))}
          </ul>
        )
      ) : null}
      {sunting ? (
        <ModalJenisDokumen
          awal={sunting === "baru" ? null : sunting}
          menyimpan={menyimpan}
          onClose={() => setSunting(null)}
          onSimpan={(nama) =>
            void simpan(
              {
                id: sunting === "baru" ? undefined : sunting.id_jenis,
                nama,
                is_aktif: sunting === "baru" || sunting.is_aktif === 1 ? 1 : 0,
              },
              `Jenis dokumen "${nama}" disimpan.`,
            )
          }
        />
      ) : null}
    </KartuSeksiOrganisasi>
  );
}

function ModalJenisDokumen({
  awal,
  menyimpan,
  onClose,
  onSimpan,
}: {
  awal: JenisDokumen | null;
  menyimpan: boolean;
  onClose: () => void;
  onSimpan: (nama: string) => void;
}) {
  const [nama, setNama] = useState(awal?.nama ?? "");
  const kirim = (event: FormEvent) => {
    event.preventDefault();
    onSimpan(nama);
  };
  return (
    <Modal
      title={awal ? "Ganti nama jenis dokumen" : "Tambah jenis dokumen"}
      onClose={onClose}
      hideFooter
    >
      <form className="space-y-4" onSubmit={kirim}>
        <div>
          <label htmlFor="jenis-dokumen-nama" className={LABEL}>
            Nama jenis dokumen
          </label>
          <input
            id="jenis-dokumen-nama"
            required
            minLength={2}
            maxLength={60}
            value={nama}
            onChange={(e) => setNama(e.target.value)}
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
