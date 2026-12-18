import { PersonnelAvatar } from "@/components/personnel/PersonnelAvatar";
import { Icon } from "@/components/ui/Icon";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { triggerHaptic } from "@/lib/client/haptics";

interface EmployeeCardProps {
  employee: Record<string, unknown>;
  canManage: boolean;
  onOpenDetail: (emp: Record<string, unknown>) => void;
  onOpenIdCard?: (emp: Record<string, unknown>) => void;
  /** Dari `useStatusFotoPersonil`: tampilkan "Lihat Foto" alih-alih inisial. */
  punyaFoto?: boolean;
}

/**
 * Kartu ringkas karyawan untuk daftar halaman Master Karyawan.
 * Ketuk kartu membuka detail; avatar ber-kamera membuka pratinjau foto tanpa
 * ikut memicu detail.
 */
export function EmployeeCard({
  employee,
  onOpenDetail,
  punyaFoto = false,
}: EmployeeCardProps) {
  const nama = String(employee.nama ?? "");
  const kodeKaryawan = String(employee.kode_karyawan ?? "-");
  const idUnik = String(employee.id_unik ?? "-");
  const divisi = String(employee.divisi ?? "-");
  const jabatan = String(employee.jabatan_status ?? "-");
  const unit = String(employee.unit ?? "").trim();
  const namaShift = String(employee.nama_shift ?? "Belum Ada Shift");
  const statusAktif = String(employee.status_aktif ?? "Aktif");
  const statusBackup = String(employee.status_backup ?? "NORMAL");

  const isBackup = statusBackup === "BACKUP";

  const handleCardClick = () => {
    triggerHaptic("light");
    onOpenDetail(employee);
  };

  return (
    <div className="relative rounded-2xl border border-white/10 bg-slate-900/80 p-3.5 backdrop-blur-md shadow-sm transition-all active:scale-[0.99]">
      <button
        type="button"
        onClick={handleCardClick}
        aria-label={`Lihat detail ${nama || "karyawan"}`}
        className="absolute inset-0 rounded-2xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      />

      <div className="flex items-start justify-between gap-2.5">
        <div className="flex min-w-0 flex-1 items-start gap-3">
          <div className="relative z-10 shrink-0">
            <PersonnelAvatar
              idUnik={idUnik}
              nama={nama}
              punyaFoto={punyaFoto}
            />
          </div>

          <div className="min-w-0 flex-1">
            <div className="flex items-center justify-between gap-2">
              <span className="truncate text-sm font-bold text-white leading-tight">
                {nama || "(Tanpa Nama)"}
              </span>
            </div>
            <p className="mt-0.5 truncate font-mono text-[11px] text-sky-400">
              {kodeKaryawan} · {idUnik.slice(0, 16)}
              {idUnik.length > 16 ? "…" : ""}
            </p>
            <p className="mt-0.5 truncate text-[11px] text-slate-300">
              {divisi} · {jabatan}
            </p>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1 truncate">
                <Icon name="clock" className="size-3 shrink-0 text-slate-400" />
                <span className="truncate">{namaShift}</span>
              </span>
              {unit ? <span className="truncate">Unit: {unit}</span> : null}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-1.5">
              <StatusBadge status={statusAktif} />
              {isBackup ? (
                <span className="inline-flex items-center rounded-full border border-amber-500/30 bg-amber-500/10 px-2.5 py-0.5 text-[10px] font-semibold text-amber-300">
                  Backup
                </span>
              ) : null}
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
