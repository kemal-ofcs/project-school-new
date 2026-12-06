"use client";

import { requestWebApi } from "@/lib/client/api-client";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";
import { invokeDesktop } from "@/lib/runtime/desktop-commands";
import type {
  SiswaCredentialStatus,
  SiswaSlipCredential,
} from "@/lib/validations/siswa-kredensial";

export type {
  SiswaCredentialStatus,
  SiswaCredentialStatusKind,
  SiswaSlipCredential,
} from "@/lib/validations/siswa-kredensial";

export async function getSiswaCredentialStatus(
  idSiswa: string,
): Promise<SiswaCredentialStatus> {
  if (isDesktopRuntime()) {
    return invokeDesktop<SiswaCredentialStatus>(
      "desktop_get_siswa_credential_status",
      { idSiswa },
    );
  }
  return requestWebApi<SiswaCredentialStatus>(
    "/api/academic/student-credentials",
    "POST",
    {
      action: "status",
      id_siswa: idSiswa,
    },
  );
}

export async function resetSiswaPassword(
  idSiswa: string,
): Promise<{ sukses: boolean; password: string }> {
  if (isDesktopRuntime()) {
    return invokeDesktop<{ sukses: boolean; password: string }>(
      "desktop_reset_siswa_password",
      { idSiswa },
    );
  }
  return requestWebApi<{ sukses: boolean; password: string }>(
    "/api/academic/student-credentials",
    "POST",
    {
      action: "reset",
      id_siswa: idSiswa,
    },
  );
}

export async function bulkIssueSiswaPasswords(
  idSiswaList?: string[],
  terbitkanUlang = false,
): Promise<{
  sukses: boolean;
  count: number;
  credentials: SiswaSlipCredential[];
}> {
  if (isDesktopRuntime()) {
    return invokeDesktop<{
      sukses: boolean;
      count: number;
      credentials: SiswaSlipCredential[];
    }>("desktop_bulk_issue_siswa_passwords", {
      idSiswaList: idSiswaList ?? null,
      terbitkanUlang,
    });
  }
  return requestWebApi<{
    sukses: boolean;
    count: number;
    credentials: SiswaSlipCredential[];
  }>("/api/academic/student-credentials", "POST", {
    action: "bulk_issue",
    id_siswa_list: idSiswaList ?? null,
    terbitkan_ulang: terbitkanUlang,
  });
}

export async function getSiswaCredentialsForPrinting(
  idSiswaList?: string[],
): Promise<SiswaSlipCredential[]> {
  if (isDesktopRuntime()) {
    return invokeDesktop<SiswaSlipCredential[]>(
      "desktop_get_siswa_credentials_for_printing",
      { idSiswaList: idSiswaList ?? null },
    );
  }
  const res = await requestWebApi<{ credentials: SiswaSlipCredential[] }>(
    "/api/academic/student-credentials",
    "POST",
    {
      action: "print_slips",
      id_siswa_list: idSiswaList ?? null,
    },
  );
  return res.credentials;
}
