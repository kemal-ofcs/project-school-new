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
import { muatJenisReimburse, simpanJenisReimburse } from "@/lib/gateways/hris";
import {
  type JenisReimburse,
  MAKS_NAMA_JENIS_REIMBURSE,
  MAKS_NOMINAL_REIMBURSE,
} from "@/lib/validations/hr-reimburse";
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

const IDR = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

/** Kategori reimbursement (§26.5 nomor 5), disunting `hr.reimburse.config`. */
export function JenisReimburseOrganisasi({
  bolehUbah,
  onPesan,
  onJumlahBerubah,
}: {
  bolehUbah: boolean;
  onPesan: (pesan: string) => void;
  onJumlahBerubah?: (jumlah: number) => void;
}) {
  const [jenis, setJenis] = useState<JenisReimburse[] | null>(null);
  const [sunting, setSunting] = useState<JenisReimburse | "baru" | null>(null);
  const [galat, setGalat] = useState<string | null>(null);

  const muat = useCallback(async () => {
    try {
      const hasil = (await muatJenisReimburse()).jenis;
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

  return (
    <KartuSeksiOrganisasi
      idSeksi="seksi-jenis-reimburse"
      idJudul="judul-jenis-reimburse"
      judul="Jenis reimbursement"
      jumlah={jenis?.length ?? null}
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
      {galat ? (
        <p className="mb-3 text-sm text-rose-300" role="alert">
          {galat}
        </p>
      ) : null}
      {!jenis && !galat ? (
        <p className="text-sm text-slate-400">Memuat…</p>
      ) : null}
      {jenis && jenis.length === 0 ? (
        <p className="text-sm text-slate-400">Belum ada jenis reimbursement.</p>
      ) : null}
      {jenis && jenis.length > 0 ? (
        <ul className="-my-2 divide-y divide-white/5">
          {jenis.map((j) => (
            <li
              key={j.id_jenis}
              className="flex items-center justify-between gap-3 py-3 text-sm"
            >
              <div className="min-w-0">
                <p className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                  <span className="font-semibold text-white">{j.nama}</span>
                  {j.is_aktif ? null : (
                    <span className="rounded-full border border-white/10 bg-slate-800 px-2 py-0.5 text-[11px] font-semibold text-slate-300">
                      nonaktif
                    </span>
                  )}
                </p>
                {j.wajib_nota || j.batas_bulanan !== null ? (
                  <p className="mt-0.5 text-xs text-slate-400">
                    {[
                      j.wajib_nota ? "Wajib nota" : "",
                      j.batas_bulanan !== null
                        ? `Batas ${IDR.format(j.batas_bulanan)}/bulan`
                        : "",
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                ) : null}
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
                  aksiBerisiko={[]}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      {sunting ? (
        <ModalJenis
          awal={sunting === "baru" ? null : sunting}
          onClose={() => setSunting(null)}
          onTersimpan={async (nama) => {
            setSunting(null);
            onPesan(`Jenis reimbursement "${nama}" disimpan.`);
            await muat();
          }}
        />
      ) : null}
    </KartuSeksiOrganisasi>
  );
}

function ModalJenis({
  awal,
  onClose,
  onTersimpan,
}: {
  awal: JenisReimburse | null;
  onClose: () => void;
  onTersimpan: (nama: string) => Promise<void>;
}) {
  const [nama, setNama] = useState(awal?.nama ?? "");
  const [wajibNota, setWajibNota] = useState(awal?.wajib_nota ?? false);
  const [batas, setBatas] = useState(
    awal?.batas_bulanan != null ? String(awal.batas_bulanan) : "",
  );
  const [aktif, setAktif] = useState(awal?.is_aktif ?? true);
  const [galat, setGalat] = useState<string | null>(null);
  const [menyimpan, setMenyimpan] = useState(false);
  const isSubmittingRef = useRef(false);

  const kirim = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setMenyimpan(true);
    setGalat(null);
    try {
      await simpanJenisReimburse({
        id_jenis: awal?.id_jenis ?? "",
        nama,
        wajib_nota: wajibNota,
        batas_bulanan: batas === "" ? null : Number(batas),
        is_aktif: aktif,
      });
      await onTersimpan(nama.trim());
    } catch (error) {
      setGalat(pesanGalat(error));
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
    }
  };

  return (
    <Modal
      title={awal ? "Ubah jenis reimbursement" : "Tambah jenis reimbursement"}
      onClose={onClose}
      hideFooter
    >
      <form className="space-y-4" onSubmit={kirim}>
        <div>
          <label className={LABEL} htmlFor="jenis-rmb-nama">
            Nama jenis
          </label>
          <input
            id="jenis-rmb-nama"
            required
            maxLength={MAKS_NAMA_JENIS_REIMBURSE}
            value={nama}
            onChange={(e) => setNama(e.target.value)}
            className={INPUT}
          />
        </div>
        <div>
          <label className={LABEL} htmlFor="jenis-rmb-batas">
            Batas per pegawai per bulan (Rp, opsional)
          </label>
          <input
            id="jenis-rmb-batas"
            type="number"
            min={1}
            max={MAKS_NOMINAL_REIMBURSE}
            step={1}
            aria-describedby="jenis-rmb-batas-ket"
            value={batas}
            onChange={(e) => setBatas(e.target.value)}
            className={INPUT}
          />
          <p id="jenis-rmb-batas-ket" className="mt-1 text-xs text-slate-400">
            Klaim di atas batas tetap bisa diajukan dan hanya ditandai.
          </p>
        </div>
        <label
          htmlFor="jenis-rmb-nota"
          className="flex items-center gap-2 text-sm text-slate-200"
        >
          <input
            id="jenis-rmb-nota"
            type="checkbox"
            className="size-4"
            checked={wajibNota}
            onChange={(e) => setWajibNota(e.target.checked)}
          />
          Wajib nota (tanpa nota hanya ditandai)
        </label>
        <label
          htmlFor="jenis-rmb-aktif"
          className="flex items-center gap-2 text-sm text-slate-200"
        >
          <input
            id="jenis-rmb-aktif"
            type="checkbox"
            className="size-4"
            checked={aktif}
            onChange={(e) => setAktif(e.target.checked)}
          />
          Aktif
        </label>
        {galat ? (
          <p className="text-sm text-rose-300" role="alert">
            {galat}
          </p>
        ) : null}
        <div className="flex justify-end gap-2">
          <button type="button" className={TOMBOL} onClick={onClose}>
            Batal
          </button>
          <button type="submit" className={TOMBOL_UTAMA} disabled={menyimpan}>
            {menyimpan ? "Menyimpan…" : "Simpan"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
