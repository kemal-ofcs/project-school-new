import type { NextRequest } from "next/server";
import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import { computePayrollRecap } from "@/lib/services/payroll-recap";
import {
  PESAN_PERIODE_PAYROLL_TIDAK_SAH,
  periodePayrollSah,
} from "@/lib/validations/payroll-policy";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await requireWebPermission(request, "payroll.view");
    await ensureServerDatabaseInitialized();
    const client = getServerDatabase();

    const body = await readJsonBody<{
      periodStart?: string;
      periodEnd?: string;
    }>(request);
    const periodStart =
      body.periodStart || formatTanggalOperasional(Date.now());
    const periodEnd = body.periodEnd || formatTanggalOperasional(Date.now());
    if (!periodePayrollSah(periodStart, periodEnd)) {
      throw new ApiRequestError(PESAN_PERIODE_PAYROLL_TIDAK_SAH, 400);
    }

    const recap = await computePayrollRecap(client, periodStart, periodEnd);

    const data = recap.map((row) => ({
      id_karyawan: row.id_karyawan,
      nama_karyawan: row.nama_karyawan,
      divisi: row.divisi,
      rate_per_hour: row.rate_per_hour,
      ptkp_status: row.ptkp_status,
      total_hadir: row.total_hadir,
      total_terlambat_menit: row.total_terlambat_menit,
      total_regular_hours: row.total_regular_hours,
      total_overtime_hours: row.total_overtime_hours,
      total_overtime_index: row.total_overtime_index,
      total_holiday_hours: row.total_holiday_hours,
      total_holiday_overtime_index: row.total_holiday_overtime_index,
      total_teaching_jp: row.total_teaching_jp,
      teaching_salary: row.teaching_salary,
      unrated_teaching_jp: row.unrated_teaching_jp,
      est_basic_salary: row.est_basic_salary,
      est_overtime_salary: row.est_overtime_salary,
      est_workday_overtime_salary: row.est_workday_overtime_salary,
      est_holiday_salary: row.est_holiday_salary,
      total_hari_kerja: row.total_hari_kerja,
      total_hari_libur: row.total_hari_libur,
      holiday_dates: row.holiday_dates,
      est_gross_salary: row.est_gross_salary,
      est_total_allowance: row.est_total_allowance,
      est_total_deduction: row.est_total_deduction,
      components_breakdown: row.components_breakdown,
      est_bpjs_employee: row.est_bpjs_employee,
      est_pph21: row.est_pph21,
      est_net_salary: row.est_net_salary,
      est_kasbon: row.est_kasbon,
      est_rapel: row.est_rapel,
      pajak: row.pajak,
      cuti_dibayar_hari: row.cuti_dibayar_hari,
      cuti_dibayar_menit: row.cuti_dibayar_menit,
      jam_normal_nol: row.jam_normal_nol,
    }));

    return noStoreJson({ data });
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
