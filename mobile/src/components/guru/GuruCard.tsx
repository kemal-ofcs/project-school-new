import { PersonnelAvatar } from "@/components/personnel/PersonnelAvatar";
import { Icon } from "@/components/ui/Icon";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { triggerHaptic } from "@/lib/client/haptics";
import { formatDisplayDate } from "@/lib/utils/date-display";
import { shiftLabel } from "@/lib/validations/personnel";

interface GuruCardProps {
  guru: Record<string, unknown>;
  shifts: Record<string, unknown>[];
  onOpenDetail: (item: Record<string, unknown>) => void;
  punyaFoto?: boolean;
}

/**
 * Kartu ringkas guru untuk daftar halaman Master Guru Mobile.
 * Ketuk kartu membuka detail; avatar ber-kamera membuka pratinjau foto tanpa
 * ikut memicu detail.
 */
export function GuruCard({
  guru,
  shifts,
  onOpenDetail,
  punyaFoto = false,
}: GuruCardProps) {
  const id = String(guru.id_guru ?? "");
  const nama = String(guru.nama ?? "");
  const gelar = guru.gelar ? `, ${String(guru.gelar)}` : "";
  const nip = String(guru.nip ?? "").trim();
  const mapel = String(guru.spesialisasi_mapel || "Umum");
  const kepegawaian = String(guru.status_kepegawaian || "Honorer");
  const unit = String(guru.unit ?? "").trim();
  const statusAktif = String(guru.status_aktif ?? "Aktif");
  const sudahKeluar = Boolean(guru.id_keluar);

  const shiftObj = shifts.find(
    (s) => Number(s.id_shift) === Number(guru.id_shift),
  );
  const shiftText = shiftObj
    ? shiftLabel(shiftObj)
    : `Shift #${String(guru.id_shift || 1)}`;

  const handleCardClick = () => {
    triggerHaptic("light");
    onOpenDetail(guru);
  };

  return (
    <div className="relative rounded-2xl border border-white/10 bg-slate-900/80 p-3.5 shadow-sm backdrop-blur-md transition-all active:scale-[0.99]">
      <button
        type="button"
        onClick={handleCardClick}
        aria-label={`Lihat detail ${nama || "guru"}`}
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
              {gelar}
            </span>
            <p className="mt-0.5 truncate font-mono text-[11px] text-sky-400">
              {nip
                ? `NIP ${nip}`
                : `ID ${id.slice(0, 16)}${id.length > 16 ? "…" : ""}`}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-slate-300">
              {mapel} · {kepegawaian}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1 truncate">
                <Icon name="clock" className="size-3 shrink-0 text-slate-400" />
                <span className="truncate">{shiftText}</span>
              </span>
              {unit ? <span className="truncate">Unit: {unit}</span> : null}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              {sudahKeluar ? (
                <span className="inline-flex items-center rounded-full border border-rose-500/30 bg-rose-500/10 px-2.5 py-0.5 text-[10px] font-bold text-rose-300">
                  Keluar {formatDisplayDate(guru.tanggal_selesai_aktif)}
                </span>
              ) : (
                <StatusBadge status={statusAktif} />
              )}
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
