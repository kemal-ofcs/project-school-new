import {
  type PermissionKey,
  SUPERADMIN_ONLY_PERMISSIONS,
} from "@/lib/rbac/catalog";

export type AppArea =
  | "home"
  | "scanner"
  | "dashboard"
  | "dasbor_eksekutif"
  | "history"
  | "akademik"
  | "siswa"
  | "guru"
  | "presensi_kelas"
  | "jurnal_mengajar"
  | "leger_kehadiran"
  | "karyawan"
  | "idcards"
  | "shift"
  | "holidays"
  | "operational"
  | "payroll"
  | "audit"
  | "settings"
  | "operators"
  | "password_reset"
  | "attendance_photo"
  | "face_template"
  | "diagnostics"
  | "sync"
  | "dasbor_kehadiran"
  | "notifikasi_wa"
  | "bimbingan_konseling"
  | "pmb"
  | "nilai"
  | "konten"
  | "inventaris"
  | "uks"
  | "keuangan"
  | "kasbon"
  | "tagihan"
  | "kepegawaian"
  | "pengajuan"
  | "jam_kosong"
  | "kalender";

export interface AccessSubject {
  isSuperadmin: boolean;
  permissions: readonly PermissionKey[];
}

const AREA_PERMISSION: Record<
  Exclude<AppArea, "operational" | "kepegawaian">,
  PermissionKey
> = {
  home: "home.view",
  scanner: "scanner.use",
  dashboard: "dashboard.view",
  dasbor_eksekutif: "analytics.dashboard.view",
  history: "dashboard.view",
  akademik: "academic.view",
  siswa: "students.view",
  guru: "teachers.view",
  presensi_kelas: "class_attendance.view",
  jurnal_mengajar: "teaching_journal.view",
  leger_kehadiran: "attendance_ledger.view",
  dasbor_kehadiran: "attendance_dashboard.view",
  notifikasi_wa: "notification.view",
  bimbingan_konseling: "counseling.view",
  pmb: "pmb.view",
  nilai: "grades.view",
  konten: "content.view",
  inventaris: "inventory.view",
  uks: "uks.view",
  keuangan: "accounting.view",
  kasbon: "loan.view",
  tagihan: "billing.view",
  karyawan: "employees.view",
  idcards: "employees.manage",
  shift: "shifts.view",
  holidays: "holidays.view",
  payroll: "payroll.view",
  audit: "attendance_audit.view",
  settings: "branding.manage",
  operators: "operators.view",
  password_reset: "password_reset.view",
  attendance_photo: "attendance_photo.view",
  face_template: "face_template.view",
  diagnostics: "diagnostics.view",
  // Halaman status sinkronisasi menampilkan konflik, yang memuat payload lintas
  // domain. `sync.view` sudah ada di paket bawaan peran operator DAN scanner,
  // jadi memasang penjaganya tidak mencabut akses siapa pun.
  sync: "sync.view",
  // HRIS Fase 2 (§20.4): halaman baru, tidak ada halaman lama yang dijaga ulang.
  pengajuan: "hr.request.view",
  jam_kosong: "hr.substitute.manage",
  kalender: "calendar.view",
};

export function hasPermission(
  subject: AccessSubject | null | undefined,
  permission: PermissionKey,
) {
  if (!subject) return false;
  if (subject.isSuperadmin) return true;
  if (SUPERADMIN_ONLY_PERMISSIONS.has(permission)) return false;
  return subject.permissions.includes(permission);
}

export function canAccessArea(
  subject: AccessSubject | null | undefined,
  area: AppArea,
) {
  // Halaman Kepegawaian memuat guru DAN tendik; tiap tab memeriksa izinnya
  // sendiri, dan backend memeriksa ulang dari sesi.
  if (area === "kepegawaian") {
    return (
      hasPermission(subject, "employees.view") ||
      hasPermission(subject, "teachers.view")
    );
  }
  if (area === "operational") {
    return (
      hasPermission(subject, "corrections.view") ||
      hasPermission(subject, "backups.view")
    );
  }
  return hasPermission(subject, AREA_PERMISSION[area]);
}
