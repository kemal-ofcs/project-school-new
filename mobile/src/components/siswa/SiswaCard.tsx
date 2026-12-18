import { PersonnelAvatar } from "@/components/personnel/PersonnelAvatar";
import { Icon } from "@/components/ui/Icon";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { triggerHaptic } from "@/lib/client/haptics";
import { labelTahunAjaran } from "@/lib/validations/personnel";
import {
  type BarisDapodikSiswa,
  isianKurangDapodik,
} from "@/lib/validations/siswa-dapodik";

interface SiswaCardProps {
  siswa: Record<string, unknown>;
  tahunList: Record<string, unknown>[];
  onOpenDetail: (item: Record<string, unknown>) => void;
  punyaFoto?: boolean;
  canLihatDapodik?: boolean;
  dapodikBaris?: BarisDapodikSiswa | null;
}

/**
 * Kartu ringkas peserta didik untuk daftar halaman Master Siswa Mobile.
 * Ketuk kartu membuka detail; avatar ber-kamera membuka pratinjau foto tanpa
 * ikut memicu detail.
 */
export function SiswaCard({
  siswa,
  tahunList,
  onOpenDetail,
  punyaFoto = false,
  canLihatDapodik = false,
  dapodikBaris,
}: SiswaCardProps) {
  const id = String(siswa.id_siswa ?? "");
  const nama = String(siswa.nama_lengkap ?? "");
  const nis = String(siswa.nis ?? "").trim();
  const nisn = String(siswa.nisn ?? "").trim();
  const unit = String(siswa.unit ?? "").trim();
  const status = String(siswa.status ?? "Aktif");
  const rombelText = siswa.tingkat
    ? `Kelas ${String(siswa.tingkat)}${siswa.nama_rombel ? ` - ${String(siswa.nama_rombel)}` : ""}`
    : String(siswa.nama_rombel || "-");
  const tahunObj = tahunList.find(
    (t) => t.id_tahun_ajaran === siswa.id_tahun_ajaran,
  );
  const tahunText = labelTahunAjaran(tahunObj) || "-";
  const dapodikKurang =
    canLihatDapodik && dapodikBaris !== undefined
      ? isianKurangDapodik(dapodikBaris).length
      : null;

  const handleCardClick = () => {
    triggerHaptic("light");
    onOpenDetail(siswa);
  };

  return (
    <div className="relative rounded-2xl border border-white/10 bg-slate-900/80 p-3.5 shadow-sm backdrop-blur-md transition-all active:scale-[0.99]">
      <button
        type="button"
        onClick={handleCardClick}
        aria-label={`Lihat detail ${nama || "peserta didik"}`}
        className="absolute inset-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      />

      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="relative z-10 shrink-0">
            <PersonnelAvatar idUnik={id} nama={nama} punyaFoto={punyaFoto} />
          </div>

          <div className="min-w-0 flex-1">
            <span className="block truncate text-sm font-bold leading-tight text-white">
              {nama || "(Tanpa Nama)"}
            </span>
            <p className="mt-0.5 truncate font-mono text-[11px] text-sky-400">
              NIPD {nis || "-"}
              {nisn ? ` · NISN ${nisn}` : ""}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-slate-300">
              {rombelText}
              {unit ? ` · ${unit}` : ""}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
              <span className="truncate">TA {tahunText}</span>
              {dapodikKurang !== null ? (
                <span
                  className={`font-semibold ${
                    dapodikKurang === 0 ? "text-emerald-400" : "text-amber-400"
                  }`}
                >
                  {dapodikKurang === 0
                    ? "DAPODIK lengkap"
                    : `DAPODIK -${dapodikKurang}`}
                </span>
              ) : null}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StatusBadge status={status} />
            </div>
          </div>
        </div>

        <Icon
          name="chevron-right"
          aria-hidden="true"
          className="mt-2 size-4 shrink-0 text-slate-500"
        />
      </div>
    </div>
  );
}
