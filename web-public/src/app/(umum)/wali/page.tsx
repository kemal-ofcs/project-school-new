import { redirect } from "next/navigation";
import { PortalAuthShell } from "@/components/portal/PortalAuthShell";
import { muatProfilSekolah } from "@/lib/server/school-data";
import { ambilSesiWali } from "@/lib/server/wali-session";
import { namaTampil, profilKosong } from "@/lib/services/school-profile";
import { FormMasuk } from "./FormMasuk";

export default async function HalamanMasukWali() {
  const sesi = await ambilSesiWali();
  if (sesi) {
    redirect(
      sesi.perluGantiPassword ? "/wali/ganti-password" : "/wali/kehadiran",
    );
  }

  const hasilProfil = await muatProfilSekolah();
  const profil =
    hasilProfil.status === "ok" ? hasilProfil.data : profilKosong();

  return (
    <PortalAuthShell
      peran="wali"
      judul="Portal Wali Murid"
      deskripsi="Pantau kehadiran, nilai, rapor, dan informasi anak Anda di sekolah. Masuk dengan nomor induk anak dan kata sandi, atau kode WhatsApp OTP."
      namaSekolah={namaTampil(profil)}
      logoUrl={profil.logoUrl}
    >
      <FormMasuk />
    </PortalAuthShell>
  );
}
