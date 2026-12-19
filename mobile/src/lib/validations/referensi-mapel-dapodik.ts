/**
 * Katalog referensi penamaan baku Mata Pelajaran Kemendikdasmen (Dapodik/e-Rapor).
 * Murni TypeScript tanpa dependensi Node/browser.
 */

export interface ReferensiMapelDapodik {
  kode_dapodik: string;
  nama_baku: string;
  kelompok: "Wajib" | "Peminatan" | "Muatan Lokal" | "Kejuruan";
  jenjang: readonly ("PAUD" | "SD" | "SMP" | "SMA" | "SMK")[];
  alias_singkatan: readonly string[];
}

export const KATALOG_MAPEL_DAPODIK: readonly ReferensiMapelDapodik[] = [
  {
    kode_dapodik: "1001",
    nama_baku: "Pendidikan Agama Islam dan Budi Pekerti",
    kelompok: "Wajib",
    jenjang: ["SD", "SMP", "SMA", "SMK"],
    alias_singkatan: ["pai", "agama islam", "pabp", "paibp", "agama"],
  },
  {
    kode_dapodik: "1002",
    nama_baku: "Pendidikan Agama Kristen dan Budi Pekerti",
    kelompok: "Wajib",
    jenjang: ["SD", "SMP", "SMA", "SMK"],
    alias_singkatan: ["pak", "agama kristen", "kristen"],
  },
  {
    kode_dapodik: "1003",
    nama_baku: "Pendidikan Agama Katolik dan Budi Pekerti",
    kelompok: "Wajib",
    jenjang: ["SD", "SMP", "SMA", "SMK"],
    alias_singkatan: ["katolik", "agama katolik"],
  },
  {
    kode_dapodik: "1004",
    nama_baku: "Pendidikan Pancasila",
    kelompok: "Wajib",
    jenjang: ["SD", "SMP", "SMA", "SMK"],
    alias_singkatan: ["ppkn", "pkn", "pp", "pancasila", "kewarganegaraan"],
  },
  {
    kode_dapodik: "2001",
    nama_baku: "Bahasa Indonesia",
    kelompok: "Wajib",
    jenjang: ["SD", "SMP", "SMA", "SMK"],
    alias_singkatan: ["indonesia", "b. indonesia", "bindo", "b indo", "ind"],
  },
  {
    kode_dapodik: "3001",
    nama_baku: "Matematika",
    kelompok: "Wajib",
    jenjang: ["SD", "SMP", "SMA", "SMK"],
    alias_singkatan: ["mtk", "mat", "math", "matematika wajib"],
  },
  {
    kode_dapodik: "4001",
    nama_baku: "Ilmu Pengetahuan Alam dan Sosial",
    kelompok: "Wajib",
    jenjang: ["SD"],
    alias_singkatan: ["ipas", "ipa dan ips"],
  },
  {
    kode_dapodik: "4002",
    nama_baku: "Ilmu Pengetahuan Alam",
    kelompok: "Wajib",
    jenjang: ["SMP", "SMA"],
    alias_singkatan: ["ipa", "sains", "ipa terpadu"],
  },
  {
    kode_dapodik: "4003",
    nama_baku: "Ilmu Pengetahuan Sosial",
    kelompok: "Wajib",
    jenjang: ["SMP", "SMA"],
    alias_singkatan: ["ips", "ips terpadu"],
  },
  {
    kode_dapodik: "5001",
    nama_baku: "Bahasa Inggris",
    kelompok: "Wajib",
    jenjang: ["SD", "SMP", "SMA", "SMK"],
    alias_singkatan: ["inggris", "b. inggris", "bing", "b ing", "english"],
  },
  {
    kode_dapodik: "6001",
    nama_baku: "Pendidikan Jasmani, Olahraga, dan Kesehatan",
    kelompok: "Wajib",
    jenjang: ["SD", "SMP", "SMA", "SMK"],
    alias_singkatan: ["pjok", "penjas", "penjaskes", "olahraga"],
  },
  {
    kode_dapodik: "7001",
    nama_baku: "Informatika",
    kelompok: "Wajib",
    jenjang: ["SMP", "SMA", "SMK"],
    alias_singkatan: ["tik", "komputer", "it", "info"],
  },
  {
    kode_dapodik: "8001",
    nama_baku: "Seni dan Prakarya",
    kelompok: "Wajib",
    jenjang: ["SD", "SMP", "SMA", "SMK"],
    alias_singkatan: ["sbdp", "sbk", "seni budaya", "prakarya", "seni"],
  },
  {
    kode_dapodik: "8101",
    nama_baku: "Projek Ilmu Pengetahuan Alam dan Sosial",
    kelompok: "Kejuruan",
    jenjang: ["SMK"],
    alias_singkatan: ["projek ipas", "pipas"],
  },
  {
    kode_dapodik: "8201",
    nama_baku: "Sejarah",
    kelompok: "Wajib",
    jenjang: ["SMA", "SMK"],
    alias_singkatan: ["sej", "sejarah indonesia"],
  },
  {
    kode_dapodik: "9001",
    nama_baku: "Nilai Agama dan Budi Pekerti",
    kelompok: "Wajib",
    jenjang: ["PAUD"],
    alias_singkatan: ["nabp", "agama paud"],
  },
  {
    kode_dapodik: "9002",
    nama_baku: "Jati Diri",
    kelompok: "Wajib",
    jenjang: ["PAUD"],
    alias_singkatan: ["jd"],
  },
  {
    kode_dapodik: "9003",
    nama_baku:
      "Dasar-Dasar Literasi, Matematika, Sains, Teknologi, Rekayasa, dan Seni",
    kelompok: "Wajib",
    jenjang: ["PAUD"],
    alias_singkatan: ["literasi steam", "steam", "literasi"],
  },
];

export function daftarReferensiMapelDapodik(
  jenjang?: string | null,
): readonly ReferensiMapelDapodik[] {
  const clean = (jenjang ?? "").trim().toUpperCase();
  if (!clean) return KATALOG_MAPEL_DAPODIK;
  const cocok = KATALOG_MAPEL_DAPODIK.filter((item) =>
    item.jenjang.includes(clean as "PAUD" | "SD" | "SMP" | "SMA" | "SMK"),
  );
  return cocok.length > 0 ? cocok : KATALOG_MAPEL_DAPODIK;
}

/**
 * Mencari saran nama baku Dapodik bila `namaMapel` terdeteksi sebagai singkatan
 * atau nama internal non-baku (contoh: `"PPKn"` -> `"Pendidikan Pancasila"`).
 */
export function cariSaranMapelDapodik(
  namaMapel: string,
  jenjang?: string | null,
): ReferensiMapelDapodik | null {
  const clean = namaMapel.trim().toLowerCase();
  if (!clean) return null;
  const daftar = daftarReferensiMapelDapodik(jenjang);
  const persisBaku = daftar.find(
    (item) => item.nama_baku.toLowerCase() === clean,
  );
  if (persisBaku) return null;
  return (
    daftar.find((item) =>
      item.alias_singkatan.some((alias) => alias === clean),
    ) ?? null
  );
}
