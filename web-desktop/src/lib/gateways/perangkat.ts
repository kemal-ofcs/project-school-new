"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type {
  PairingDurationMinutes,
  PerangkatTerdaftar,
} from "@/lib/validations/perangkat";

export type KodeKoneksiPerangkat = {
  kodeTerenkripsi: string;
  pin: string;
  berlakuSampaiEpoch: number;
  berlakuSampaiWib: string;
  durasiMenit: PairingDurationMinutes;
};

export type HasilPairingPerangkat = {
  status: "menunggu" | "disetujui";
  kodePerangkat: string;
  namaPerangkat: string;
  namaSekolah: string | null;
};

export type StatusPersetujuanPerangkat = {
  status:
    | "menunggu"
    | "disetujui"
    | "ditolak"
    | "dicabut"
    | "belum_terkonfigurasi";
  kodePerangkat: string;
  namaPerangkat: string;
  pesan: string;
};

/** Daftar perangkat yang pernah memakai database ini (T-18). Superadmin. */
export async function daftarPerangkat(): Promise<PerangkatTerdaftar[]> {
  if (isDesktopRuntime()) {
    return invokeDesktop<PerangkatTerdaftar[]>("desktop_list_devices");
  }
  const response = await requestWebApi<{ data: PerangkatTerdaftar[] }>(
    "/api/settings/devices/query",
    "POST",
    {},
  );
  return response.data;
}

/** Cabut perangkat: pada sync berikutnya ia membuang sesi dan token database. */
export async function cabutPerangkat(
  kodePerangkat: string,
  alasan: string,
): Promise<void> {
  if (isDesktopRuntime()) {
    await invokeDesktop("desktop_revoke_device", { kodePerangkat, alasan });
    return;
  }
  await requestWebApi("/api/settings/devices", "POST", {
    aksi: "cabut",
    kodePerangkat,
    alasan,
  });
}

export async function pulihkanPerangkat(kodePerangkat: string): Promise<void> {
  if (isDesktopRuntime()) {
    await invokeDesktop("desktop_restore_device", { kodePerangkat });
    return;
  }
  await requestWebApi("/api/settings/devices", "POST", {
    aksi: "pulihkan",
    kodePerangkat,
  });
}

export async function setujuiPerangkat(kodePerangkat: string): Promise<void> {
  if (isDesktopRuntime()) {
    await invokeDesktop("desktop_approve_device", { kodePerangkat });
    return;
  }
  await requestWebApi("/api/settings/devices", "POST", {
    aksi: "setujui",
    kodePerangkat,
  });
}

export async function tolakPerangkat(
  kodePerangkat: string,
  alasan?: string,
): Promise<void> {
  if (isDesktopRuntime()) {
    await invokeDesktop("desktop_reject_device", {
      kodePerangkat,
      alasan: alasan?.trim() || null,
    });
    return;
  }
  await requestWebApi("/api/settings/devices", "POST", {
    aksi: "tolak",
    kodePerangkat,
    alasan,
  });
}

export async function buatKodeKoneksiPerangkat(
  password: string,
  durasiMenit: PairingDurationMinutes,
): Promise<KodeKoneksiPerangkat> {
  if (isDesktopRuntime()) {
    return invokeDesktop<KodeKoneksiPerangkat>(
      "desktop_generate_device_pairing",
      { password, durasiMenit },
    );
  }
  const res = await requestWebApi<{ pairing: KodeKoneksiPerangkat }>(
    "/api/settings/devices/pairing",
    "POST",
    { password, durasiMenit },
  );
  return res.pairing;
}

export async function hubungkanPerangkatDenganKode(
  kodeTerenkripsi: string,
  pin: string,
): Promise<HasilPairingPerangkat> {
  if (!isDesktopRuntime()) {
    throw new Error(
      "Pairing perangkat hanya tersedia di aplikasi Desktop atau Mobile.",
    );
  }
  return invokeDesktop<HasilPairingPerangkat>("desktop_pair_device", {
    kodeTerenkripsi,
    pin,
  });
}

export async function cekStatusPersetujuanPerangkat(): Promise<StatusPersetujuanPerangkat> {
  if (!isDesktopRuntime()) {
    throw new Error(
      "Pemeriksaan status perangkat hanya tersedia di aplikasi Desktop atau Mobile.",
    );
  }
  return invokeDesktop<StatusPersetujuanPerangkat>(
    "desktop_get_device_approval_status",
  );
}

export async function batalkanPengajuanPerangkat(): Promise<void> {
  if (!isDesktopRuntime()) {
    throw new Error(
      "Pembatalan pengajuan hanya tersedia di aplikasi Desktop atau Mobile.",
    );
  }
  await invokeDesktop("desktop_cancel_device_pairing");
}
