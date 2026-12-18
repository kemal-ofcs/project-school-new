"use client";

import { useState } from "react";
import { PersonnelPhotoDialog } from "@/components/personnel/PersonnelPhotoDialog";
import { Icon } from "@/components/ui/Icon";
import { inisialNama, ronaAvatar } from "@/lib/utils/personnel-initials";

/**
 * Isi kolom Foto di daftar personil: avatar inisial 36px seragam, dengan lencana
 * kamera kecil di sudut kanan bawah bila personil punya foto (klik tetap
 * memuat foto secara malas di PersonnelPhotoDialog).
 *
 * Daftar personil tidak berhalaman, jadi fotonya sengaja TIDAK dimuat di sini:
 * ratusan foto penuh untuk satu tabel akan berukuran puluhan MB. Status "punya
 * foto" datang dari `useStatusFotoPersonil`, dan foto baru dimuat saat tombol
 * ditekan. Disalin apa adanya ke Mobile (`filesToCopy`).
 */
export function PersonnelAvatar({
  idUnik,
  nama,
  punyaFoto,
}: {
  idUnik: string;
  nama: string;
  punyaFoto: boolean;
}) {
  const [buka, setBuka] = useState(false);
  const rona = ronaAvatar(nama);
  const gayaLatar = {
    background: `linear-gradient(135deg, hsl(${rona},70%,35%) 0%, hsl(${rona},50%,22%) 100%)`,
  };
  const inisial = inisialNama(nama);

  if (!punyaFoto) {
    return (
      <span
        role="img"
        aria-label={`Belum ada foto ${nama}`}
        className="inline-grid size-9 shrink-0 place-items-center rounded-xl border border-white/15 text-xs font-black text-on-accent"
        style={gayaLatar}
      >
        {inisial}
      </span>
    );
  }

  return (
    <>
      <button
        type="button"
        onClick={(event) => {
          // Kartu Mobile membuka detail saat diketuk; tombol ini tidak boleh
          // ikut memicunya.
          event.stopPropagation();
          setBuka(true);
        }}
        aria-label={`Lihat foto ${nama}`}
        title="Lihat foto"
        className="relative inline-grid size-9 shrink-0 place-items-center rounded-xl border border-sky-400/50 text-xs font-black text-on-accent transition hover:brightness-110 active:scale-95"
        style={gayaLatar}
      >
        <span>{inisial}</span>
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -right-1 grid size-4 place-items-center rounded-full border border-slate-900 bg-sky-600 text-on-accent shadow-sm"
        >
          <Icon name="camera" className="size-2.5" />
        </span>
      </button>
      {buka ? (
        <PersonnelPhotoDialog
          idUnik={idUnik}
          nama={nama}
          onClose={() => setBuka(false)}
        />
      ) : null}
    </>
  );
}
