"use client";

import { redirect } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { WaTemplateDialog } from "@/components/notifikasi-wa/WaTemplateDialog";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { PilihCari } from "@/components/ui/PilihCari";
import {
  formatJamOperasional,
  formatTanggalOperasional,
} from "@/lib/attendance/time-policy";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { openWhatsAppChat } from "@/lib/client/open-url";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getDaftarMapel,
  getDaftarRombel,
  getDaftarTahunAjaran,
  getJadwalMengajar,
  type TeachingScheduleRow,
} from "@/lib/gateways/academic";
import {
  type AttendanceAnomalyItem,
  type ClassAttendanceSession,
  deleteClassAttendance,
  getDaftarSesiPresensi,
  getDetailSesiPresensi,
  getJpSettings,
  getLessonPeriods,
  getRekonsiliasiPresensi,
  getRosterUntukPresensi,
  type JpSettings,
  type LessonPeriodRow,
  type StudentAttendanceDetailItem,
  saveClassAttendance,
  simpanPresensiGabungan,
} from "@/lib/gateways/class-attendance";
import { type JpTersusun, muatGantiSaya } from "@/lib/gateways/hr-pengajuan";
import { getDaftarHariKhusus } from "@/lib/gateways/special-days";
import { subscribeSyncCompleted, syncNow } from "@/lib/gateways/sync-status";
import { getDaftarGuru } from "@/lib/gateways/teacher";
import {
  PERTANYAAN_SIMPAN,
  useConfirmDialog,
} from "@/lib/hooks/useConfirmDialog";
import {
  buildPresentWithoutGateScanWarning,
  DEFAULT_JP_DURATION_MINUTES,
  DEFAULT_JP_MAX_PER_DAY,
  hariDariTanggal,
  hasUnsavedAttendanceMarks,
  hitungJp,
  jadwalBelBerlaku,
  kelompokkanSesiMengajar,
  MAKS_ROMBEL_GABUNGAN,
  MAX_JAM_KE,
  pukulJamKe,
  REKONSILIASI_TEMPLATE_KINDS,
  rentangJamKe,
  susunJamKe,
  usulkanSesiSekarang,
} from "@/lib/validations/class-attendance";
import {
  cariModeUjianTanggal,
  type HariKhususItem,
} from "@/lib/validations/hari-khusus";

type TabKey = "input" | "reconciliation" | "history";

/** Usulan sesi: jadwal sendiri, atau JP yang digantikan (nama guru asli). */
type UsulanSesi = TeachingScheduleRow & { menggantikan?: string };

export default function PresensiKelasPage() {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const canManage = hasPermission(user, "class_attendance.manage");
  const canManageAll = hasPermission(user, "class_attendance.manage_all");
  const canDelete = hasPermission(user, "class_attendance.delete");
  const canEditTemplate = hasPermission(user, "notification.template");
  const idGuruAkun = (user?.idKaryawan ?? "").trim();

  const bisaKelolaSesi = useCallback(
    (session: ClassAttendanceSession) =>
      canManage &&
      (canManageAll || (Boolean(idGuruAkun) && session.id_guru === idGuruAkun)),
    [canManage, canManageAll, idGuruAkun],
  );
  const bisaHapusSesi = useCallback(
    (session: ClassAttendanceSession) =>
      canDelete &&
      (canManageAll || (Boolean(idGuruAkun) && session.id_guru === idGuruAkun)),
    [canDelete, canManageAll, idGuruAkun],
  );

  const [activeTab, setActiveTab] = useState<TabKey>("input");
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "warning";
    message: string;
  } | null>(null);

  // Master options
  const [tahunAjaranList, setTahunAjaranList] = useState<
    Record<string, unknown>[]
  >([]);
  const [rombelList, setRombelList] = useState<Record<string, unknown>[]>([]);
  const [mapelList, setMapelList] = useState<Record<string, unknown>[]>([]);
  const [guruList, setGuruList] = useState<Record<string, unknown>[]>([]);

  // Input Form States
  const [selectedTa, setSelectedTa] = useState<string>("");
  const [selectedRombel, setSelectedRombel] = useState<string>("");
  const [selectedMapel, setSelectedMapel] = useState<string>("");
  const [selectedGuru, setSelectedGuru] = useState<string>("");
  const [selectedDate, setSelectedDate] = useState<string>(
    formatTanggalOperasional(new Date()),
  );
  // Jam pelajaran diketik sebagai dua angka, bukan dipilih dari daftar tetap.
  // Daftar lama berhenti di jam ke-8 sementara validatornya menerima sampai
  // jam ke-12, jadi sekolah dengan jam pelajaran lebih panjang terkunci hanya
  // oleh isi dropdown. Bentuk kanonik yang tersimpan tetap dihasilkan
  // `susunJamKe`, sehingga tidak ada ejaan kedua yang bisa lolos ke database.
  const [jamKeDari, setJamKeDari] = useState<number>(1);
  const [jamKeSampai, setJamKeSampai] = useState<number>(2);
  const selectedJamKe = susunJamKe(jamKeDari, jamKeSampai);
  const jumlahJp = selectedJamKe === null ? null : hitungJp(selectedJamKe);

  // Jumlah jam pelajaran sekolah ini. Dibaca dari backend, bukan dari tetapan
  // di layar: batas strukturalnya jauh lebih longgar daripada yang benar-benar
  // dipakai sekolah, dan gurunya berhak tahu angka miliknya sendiri.
  const [jpSettings, setJpSettings] = useState<JpSettings>({
    maxPerHari: DEFAULT_JP_MAX_PER_DAY,
    durasiMenit: DEFAULT_JP_DURATION_MINUTES,
    batasStruktural: MAX_JAM_KE,
    khususUnit: false,
  });

  // Jadwal mengajar hari ini untuk rombel terpilih. Sama seperti jadwal bel,
  // ini KETERANGAN: sekolah yang belum menyusunnya tetap bisa mencatat
  // presensi, hanya tanpa tombol isi-cepat.
  const [jadwalHariIni, setJadwalHariIni] = useState<TeachingScheduleRow[]>([]);

  // Jadwal bel hanya KETERANGAN: kalau sekolah belum mengisinya, layar ini
  // tetap berjalan dan pukulnya saja yang tidak muncul.
  const [lessonPeriods, setLessonPeriods] = useState<LessonPeriodRow[]>([]);
  // Sejak v60 jadwal bel dan batas JP milik unit rombel, dan bel bisa berbeda
  // per hari, jadi pukulnya dibaca untuk rombel dan tanggal yang dipilih.
  const unitDariRombel = (idRombel: string) =>
    String(
      rombelList.find((rom) => String(rom.id_rombel) === idRombel)?.id_unit ??
        "",
    ).trim() || null;
  const belUntuk = (idRombel: string, tanggal: string) =>
    jadwalBelBerlaku(
      lessonPeriods,
      unitDariRombel(idRombel),
      hariDariTanggal(tanggal),
    );
  const pukulBel =
    selectedJamKe === null
      ? null
      : pukulJamKe(belUntuk(selectedRombel, selectedDate), selectedJamKe);

  // Sesi yang sedang berjalan menurut jadwal guru yang login, hanya sebagai
  // USULAN: guru tetap menekan "Pakai sesi ini" lalu menyimpan sendiri. Jam
  // sekarang dibaca dari perangkat dalam zona WIB, sama seperti tanggal bawaan
  // layar ini; tidak ada yang disimpan dari nilai itu.
  const [guruSaya, setGuruSaya] = useState("");
  const [usulan, setUsulan] = useState<UsulanSesi | null>(null);
  const [materiPokok, setMateriPokok] = useState<string>("");
  const [catatanSesi, setCatatanSesi] = useState<string>("");
  const [editingSessionId, setEditingSessionId] = useState<string | null>(null);
  const [editingReadOnly, setEditingReadOnly] = useState<boolean>(false);

  // Roster items for active input session
  const [rosterItems, setRosterItems] = useState<StudentAttendanceDetailItem[]>(
    [],
  );
  const [savingAttendance, setSavingAttendance] = useState(false);
  // Kelas gabungan: rombel TAMBAHAN di luar `selectedRombel`, dan rombel asal
  // setiap siswa di roster yang dimuat. Simpan dipecah per rombel lewat peta
  // itu, jadi roster yang dimuat untuk pilihan rombel lain tidak pernah
  // tersimpan ke rombel yang salah.
  const [rombelGabungan, setRombelGabungan] = useState<string[]>([]);
  const [rombelSiswa, setRombelSiswa] = useState<Map<string, string>>(
    new Map(),
  );
  // Penjaga balapan wajib (AGENTS.md aturan 5). `savingAttendance` adalah
  // state React yang baru berlaku setelah render berikutnya, sehingga ketukan
  // ganda — sangat mudah terjadi di layar sentuh — bisa memicu dua penyimpanan
  // sebelum tombolnya sempat nonaktif. Pada jalur Web kedua permintaan itu bisa
  // sama-sama lolos pemeriksaan duplikat dan membuat DUA sesi.
  const isSubmittingRef = useRef(false);
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();

  // Pilihan filter dibaca `loadMasterData` lewat REF, bukan lewat dependency.
  // Menjadikannya dependency membuat callback-nya lahir ulang setiap kali
  // dropdown diubah, dan efek pemuatan di bawah ikut menarik ULANG keempat
  // daftar master hanya untuk mengganti satu filter — empat perjalanan bolak-
  // balik yang datanya tidak berubah sama sekali. Pada pemuatan pertama pun
  // callback ini menulis ketiga state itu, sehingga efeknya berjalan berkali-
  // kali sebelum akhirnya tenang.
  const selectedRombelRef = useRef(selectedRombel);
  const selectedMapelRef = useRef(selectedMapel);
  const selectedGuruRef = useRef(selectedGuru);
  useEffect(() => {
    selectedRombelRef.current = selectedRombel;
    selectedMapelRef.current = selectedMapel;
    selectedGuruRef.current = selectedGuru;
  });

  // Rombel milik satu tahun ajaran, jadi pilihannya mengikuti tahun ajaran
  // terpilih. Sesi yang sedang disunting tidak disentuh agar rombelnya tidak
  // berpindah diam-diam.
  const rombelTa = useMemo(
    () => rombelList.filter((r) => String(r.id_tahun_ajaran) === selectedTa),
    [rombelList, selectedTa],
  );
  useEffect(() => {
    if (editingSessionId) return;
    if (!rombelTa.some((r) => String(r.id_rombel) === selectedRombel))
      setSelectedRombel(String(rombelTa[0]?.id_rombel ?? ""));
  }, [rombelTa, selectedRombel, editingSessionId]);

  const rombelDipilih = [
    selectedRombel,
    // Rombel tahun ajaran lain yang tertinggal di pilihan tidak ikut.
    ...rombelGabungan.filter(
      (id) =>
        id !== selectedRombel &&
        rombelTa.some((r) => String(r.id_rombel) === id),
    ),
  ].filter(Boolean);
  const modeGabungan = !editingSessionId && rombelDipilih.length > 1;
  const namaRombel = (id: string) =>
    String(
      rombelList.find((r) => String(r.id_rombel) === id)?.nama_rombel ?? id,
    );
  const rombelTerpilihRow = rombelTa.find(
    (r) => String(r.id_rombel) === selectedRombel,
  );
  const unitRow = (r: Record<string, unknown> | undefined) =>
    String(r?.id_unit ?? "").trim();
  const rombelSejenis = (sama: (r: Record<string, unknown>) => boolean) =>
    rombelTa
      .filter((r) => String(r.id_rombel) !== selectedRombel && sama(r))
      .map((r) => String(r.id_rombel));

  // Reconciliation states
  const [reconDate, setReconDate] = useState<string>(
    formatTanggalOperasional(new Date()),
  );
  const [reconRombel, setReconRombel] = useState<string>("");
  const [anomalies, setAnomalies] = useState<AttendanceAnomalyItem[]>([]);
  const [loadingRecon, setLoadingRecon] = useState(false);

  // History states
  const [historyList, setHistoryList] = useState<ClassAttendanceSession[]>([]);
  const [historyFilterDate, setHistoryFilterDate] = useState<string>("");
  const [historyFilterRombel, setHistoryFilterRombel] = useState<string>("");
  const [historyFilterGuru, setHistoryFilterGuru] = useState<string>("");
  const historyGuruDefaultRef = useRef(false);
  const masterSeqRef = useRef(0);
  const rosterSeqRef = useRef(0);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (historyGuruDefaultRef.current || !user) return;
    historyGuruDefaultRef.current = true;
    if (!canManageAll && idGuruAkun) {
      setHistoryFilterGuru(idGuruAkun);
    }
  }, [user, canManageAll, idGuruAkun]);

  // Modal delete state
  const [deleteTargetId, setDeleteTargetId] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Hari khusus (mode ujian) & panduan jadwal saat kunci jadwal aktif
  const [daftarHariKhusus, setDaftarHariKhusus] = useState<HariKhususItem[]>(
    [],
  );
  const [jadwalGuruTanggal, setJadwalGuruTanggal] = useState<
    TeachingScheduleRow[]
  >([]);
  const [gantiSayaTanggal, setGantiSayaTanggal] = useState<JpTersusun[]>([]);
  const [expandedGroups, setExpandedGroups] = useState<Record<string, boolean>>(
    {},
  );

  // Load master dropdown options
  const loadMasterData = useCallback(async () => {
    const seq = ++masterSeqRef.current;
    try {
      const [taData, rombelData, mapelData, guruData, jp, belData, hkData] =
        await Promise.all([
          getDaftarTahunAjaran(),
          getDaftarRombel(),
          getDaftarMapel(),
          getDaftarGuru({ ringkas: true }),
          getJpSettings(),
          getLessonPeriods(),
          getDaftarHariKhusus().catch(() => [] as HariKhususItem[]),
        ]);
      if (seq !== masterSeqRef.current) return;
      setJpSettings(jp);
      setLessonPeriods(belData);
      setDaftarHariKhusus(hkData);

      setTahunAjaranList(taData);
      setRombelList(rombelData);
      setMapelList(mapelData);
      setGuruList(guruData);

      // Default active tahun ajaran
      const activeTa = taData.find(
        (ta) => ta.is_aktif === 1 || ta.is_aktif === "1",
      );
      if (activeTa) {
        setSelectedTa(String(activeTa.id_tahun_ajaran));
      } else if (taData.length > 0) {
        setSelectedTa(String(taData[0]?.id_tahun_ajaran));
      }

      if (rombelData.length > 0 && !selectedRombelRef.current) {
        setSelectedRombel(String(rombelData[0]?.id_rombel));
      }
      if (mapelData.length > 0 && !selectedMapelRef.current) {
        setSelectedMapel(String(mapelData[0]?.id_mapel));
      }

      // Guru yang login: hanya pakai tautan resmi `user.idKaryawan` agar
      // selaras dengan penjaga backend (`idGuruEfektif`). Tanpa izin semua
      // guru, pilihan guru dikunci ke akun sendiri (tidak jatuh ke guru lain).
      const tautan = (user?.idKaryawan ?? "").trim();
      const matchingGuru = tautan
        ? guruData.find((g) => String(g.id_guru) === tautan)
        : undefined;
      if (tautan) {
        setGuruSaya(tautan);
      }
      if (!canManageAll) {
        setSelectedGuru(tautan);
      } else if (matchingGuru) {
        if (!selectedGuruRef.current) {
          setSelectedGuru(String(matchingGuru.id_guru));
        }
      } else if (guruData.length > 0 && !selectedGuruRef.current) {
        setSelectedGuru(String(guruData[0]?.id_guru));
      }
    } catch {
      setFeedback({
        tone: "error",
        message: "Gagal memuat data master akademik.",
      });
    }
  }, [user, canManageAll]);

  useEffect(() => {
    if (!guruSaya || lessonPeriods.length === 0) return;
    let batal = false;
    const sekarang = new Date();
    const hariIniOperasional = formatTanggalOperasional(sekarang);
    Promise.all([
      getJadwalMengajar({ id_guru: guruSaya, tanggal: hariIniOperasional }),
      // JP yang ia gantikan hari ini (§20.2.5); gagal dimuat = tanpa usulan
      // pengganti, jadwal sendiri tetap diusulkan.
      muatGantiSaya().catch(() => ({ jp: [] as JpTersusun[] })),
    ])
      .then(([rows, ganti]) => {
        if (batal) return;
        const hari = hariDariTanggal(hariIniOperasional);
        const pukul = formatJamOperasional(sekarang).slice(0, 5);
        const gantiRows: UsulanSesi[] = ganti.jp.map((j) => ({
          id_jadwal: j.id_jadwal,
          id_tahun_ajaran: "",
          id_rombel: j.id_rombel,
          id_mapel: j.id_mapel,
          id_guru: guruSaya,
          hari: hari ?? 0,
          jam_ke: j.jam_ke,
          is_aktif: 1,
          created_at: "",
          updated_at: "",
          nama_rombel: j.nama_rombel,
          nama_mapel: j.nama_mapel,
          menggantikan: j.nama_guru || j.id_karyawan,
        }));
        // Guru bisa mengajar di dua unit, jadi setiap baris dinilai dengan
        // jadwal bel unit rombelnya sendiri.
        setUsulan(
          [...gantiRows, ...rows]
            .filter((row) => row.is_aktif === 1)
            .find((row) => {
              const unit =
                String(
                  rombelList.find(
                    (rom) => String(rom.id_rombel) === row.id_rombel,
                  )?.id_unit ?? "",
                ).trim() || null;
              return (
                usulkanSesiSekarang(
                  [row],
                  jadwalBelBerlaku(lessonPeriods, unit, hari),
                  pukul,
                ) !== null
              );
            }) ?? null,
        );
      })
      .catch(() => undefined);
    return () => {
      batal = true;
    };
  }, [guruSaya, lessonPeriods, rombelList]);

  // Batas JP mengikuti unit rombel terpilih; unit tanpa nilai sendiri
  // memakai nilai sekolah.
  const unitTerpilih = unitDariRombel(selectedRombel);
  useEffect(() => {
    let batal = false;
    getJpSettings(unitTerpilih)
      .then((jp) => {
        if (!batal) setJpSettings(jp);
      })
      .catch(() => undefined);
    return () => {
      batal = true;
    };
  }, [unitTerpilih]);

  useEffect(() => {
    if (!isAuthenticated || !canAccessArea(user, "presensi_kelas")) return;
    void loadMasterData();
  }, [isAuthenticated, user, loadMasterData]);

  const modeUjianAktif = useMemo(
    () => cariModeUjianTanggal(selectedDate, daftarHariKhusus, []),
    [selectedDate, daftarHariKhusus],
  );

  const kunciJadwalBerlaku =
    Boolean(jpSettings.kunciJadwalAktif) &&
    !canManageAll &&
    !modeUjianAktif.aktif &&
    !editingSessionId;

  useEffect(() => {
    if (
      !selectedGuru ||
      !selectedDate ||
      !jpSettings.kunciJadwalAktif ||
      canManageAll
    ) {
      return;
    }
    let batal = false;
    Promise.all([
      getJadwalMengajar({ id_guru: selectedGuru, tanggal: selectedDate }),
      muatGantiSaya().catch(() => ({ jp: [] as JpTersusun[] })),
    ])
      .then(([jd, gt]) => {
        if (batal) return;
        setJadwalGuruTanggal(jd);
        setGantiSayaTanggal(gt.jp.filter((g) => g.tanggal === selectedDate));
      })
      .catch(() => {
        if (!batal) {
          setJadwalGuruTanggal([]);
          setGantiSayaTanggal([]);
        }
      });
    return () => {
      batal = true;
    };
  }, [selectedGuru, selectedDate, jpSettings.kunciJadwalAktif, canManageAll]);

  const pasanganJadwalAktif = useMemo(() => {
    const daftar: Array<{ idRombel: string | null; idMapel: string | null }> =
      [];
    for (const j of jadwalGuruTanggal) {
      daftar.push({ idRombel: j.id_rombel, idMapel: j.id_mapel });
    }
    for (const g of gantiSayaTanggal) {
      if (
        g.penanganan?.status === "Diganti" ||
        g.penanganan?.status === "Digabung"
      ) {
        daftar.push({
          idRombel: g.id_rombel ?? null,
          idMapel: g.id_mapel ?? null,
        });
      }
    }
    return daftar;
  }, [jadwalGuruTanggal, gantiSayaTanggal]);

  const rombelOpsi = useMemo(() => {
    if (!kunciJadwalBerlaku) return rombelTa;
    if (pasanganJadwalAktif.some((p) => p.idRombel === null)) return rombelTa;
    const allowed = new Set(
      pasanganJadwalAktif.map((p) => p.idRombel).filter(Boolean),
    );
    return rombelTa.filter((r) => allowed.has(String(r.id_rombel)));
  }, [kunciJadwalBerlaku, rombelTa, pasanganJadwalAktif]);

  const mapelOpsi = useMemo(() => {
    if (!kunciJadwalBerlaku) return mapelList;
    const untukRombel = pasanganJadwalAktif.filter(
      (p) => p.idRombel === null || p.idRombel === selectedRombel,
    );
    if (untukRombel.some((p) => p.idMapel === null)) return mapelList;
    const allowed = new Set(untukRombel.map((p) => p.idMapel).filter(Boolean));
    return mapelList.filter((m) => allowed.has(String(m.id_mapel)));
  }, [kunciJadwalBerlaku, mapelList, pasanganJadwalAktif, selectedRombel]);

  useEffect(() => {
    if (!kunciJadwalBerlaku) return;
    if (
      rombelOpsi.length > 0 &&
      !rombelOpsi.some((r) => String(r.id_rombel) === selectedRombel)
    ) {
      setSelectedRombel(String(rombelOpsi[0].id_rombel));
    }
  }, [kunciJadwalBerlaku, rombelOpsi, selectedRombel]);

  useEffect(() => {
    if (!kunciJadwalBerlaku) return;
    if (
      mapelOpsi.length > 0 &&
      !mapelOpsi.some((m) => String(m.id_mapel) === selectedMapel)
    ) {
      setSelectedMapel(String(mapelOpsi[0].id_mapel));
    }
  }, [kunciJadwalBerlaku, mapelOpsi, selectedMapel]);

  const groupedHistory = useMemo(
    () => kelompokkanSesiMengajar(historyList),
    [historyList],
  );

  // Load roster students for input session
  const handleLoadRoster = useCallback(async () => {
    if (!selectedRombel || !selectedDate) {
      setFeedback({
        tone: "warning",
        message: "Pilih rombel dan tanggal terlebih dahulu.",
      });
      return;
    }

    // Memuat ulang mengembalikan SELURUH siswa ke status bawaan dan menghapus
    // sesi yang sedang disunting. Hanya ditanyakan bila memang ada yang hilang.
    if (
      hasUnsavedAttendanceMarks(rosterItems) &&
      !(await konfirmasi({
        title: "Muat ulang roster?",
        description:
          "Tanda kehadiran yang belum disimpan akan hilang dan seluruh siswa kembali ke status bawaan.",
        preserved: "Presensi yang sudah tersimpan sebelumnya tidak berubah.",
        confirmLabel: "Ya, muat ulang",
        tone: "warning",
      }))
    ) {
      return;
    }

    setLoading(true);
    setFeedback(null);
    const seq = ++rosterSeqRef.current;
    try {
      const daftarRombel = editingSessionId ? [selectedRombel] : rombelDipilih;
      const [rosterPerRombel, jadwal] = await Promise.all([
        Promise.all(
          daftarRombel.map((idRombel) =>
            getRosterUntukPresensi(idRombel, selectedDate),
          ),
        ),
        // Jadwal hari itu ikut dimuat bersama roster: keduanya berangkat dari
        // rombel dan tanggal yang sama, dan memuatnya terpisah berarti dua
        // perjalanan untuk satu tindakan pengguna.
        getJadwalMengajar({
          id_rombel: selectedRombel,
          tanggal: selectedDate,
        }).catch(() => [] as TeachingScheduleRow[]),
      ]);
      if (seq !== rosterSeqRef.current) return;
      const roster = rosterPerRombel.flat();
      const peta = new Map<string, string>();
      rosterPerRombel.forEach((daftar, i) => {
        for (const item of daftar) peta.set(item.id_siswa, daftarRombel[i]);
      });
      setRombelSiswa(peta);
      setRosterItems(roster);
      setJadwalHariIni(jadwal.filter((row) => row.is_aktif === 1));
      setEditingSessionId(null);
      setEditingReadOnly(false);
      if (!canManageAll) {
        setSelectedGuru(idGuruAkun);
      }
      if (roster.length === 0) {
        setFeedback({
          tone: "warning",
          message:
            daftarRombel.length > 1
              ? "Belum ada siswa aktif terdaftar di rombel-rombel ini."
              : "Belum ada siswa aktif terdaftar di rombel ini.",
        });
      }
    } catch (err: unknown) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal memuat roster siswa.",
      });
    } finally {
      setLoading(false);
    }
  }, [
    selectedRombel,
    selectedDate,
    rosterItems,
    konfirmasi,
    editingSessionId,
    rombelDipilih,
    canManageAll,
    idGuruAkun,
  ]);

  // Load reconciliation anomalies
  const handleLoadReconciliation = useCallback(async () => {
    setLoadingRecon(true);
    setFeedback(null);
    try {
      const res = await getRekonsiliasiPresensi({
        tanggal: reconDate || undefined,
        id_rombel: reconRombel || undefined,
      });
      setAnomalies(res.anomalies);
      return true;
    } catch (err: unknown) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal memuat rekonsiliasi presensi.",
      });
      return false;
    } finally {
      setLoadingRecon(false);
    }
  }, [reconDate, reconRombel]);

  // Load session history
  const handleLoadHistory = useCallback(async () => {
    setLoadingHistory(true);
    setFeedback(null);
    try {
      const sessions = await getDaftarSesiPresensi({
        tanggal: historyFilterDate || undefined,
        id_rombel: historyFilterRombel || undefined,
        id_guru: historyFilterGuru || undefined,
        limit: 100,
      });
      setHistoryList(sessions);
    } catch (err: unknown) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal memuat riwayat presensi.",
      });
    } finally {
      setLoadingHistory(false);
    }
  }, [historyFilterDate, historyFilterRombel, historyFilterGuru]);

  // Trigger loads on tab switch
  useEffect(() => {
    if (activeTab === "reconciliation") {
      void handleLoadReconciliation();
    } else if (activeTab === "history") {
      void handleLoadHistory();
    }
  }, [activeTab, handleLoadReconciliation, handleLoadHistory]);

  // Sync listener to refresh data in background
  useEffect(() => {
    return subscribeSyncCompleted(() => {
      if (activeTab === "reconciliation") void handleLoadReconciliation();
      else if (activeTab === "history") void handleLoadHistory();
    });
  }, [activeTab, handleLoadReconciliation, handleLoadHistory]);

  // Summary counts for current roster
  const metrics = useMemo(() => {
    let hadir = 0;
    let izin = 0;
    let sakit = 0;
    let alfa = 0;
    let dispensasi = 0;

    for (const item of rosterItems) {
      if (item.status === "Hadir") hadir++;
      else if (item.status === "Izin") izin++;
      else if (item.status === "Sakit") sakit++;
      else if (item.status === "Alfa") alfa++;
      else if (item.status === "Dispensasi") dispensasi++;
    }

    return {
      total: rosterItems.length,
      hadir,
      izin,
      sakit,
      alfa,
      dispensasi,
    };
  }, [rosterItems]);

  // Update single student status in roster
  const updateStudentStatus = (
    idSiswa: string,
    status: "Hadir" | "Izin" | "Sakit" | "Alfa" | "Dispensasi",
  ) => {
    setRosterItems((prev) =>
      prev.map((item) =>
        item.id_siswa === idSiswa ? { ...item, status } : item,
      ),
    );
  };

  // Update single student notes in roster
  const updateStudentCatatan = (idSiswa: string, catatan: string) => {
    setRosterItems((prev) =>
      prev.map((item) =>
        item.id_siswa === idSiswa ? { ...item, catatan } : item,
      ),
    );
  };

  // Mark all students present
  const handleMarkAllHadir = () => {
    setRosterItems((prev) =>
      prev.map((item) => ({ ...item, status: "Hadir" })),
    );
  };

  // Save class attendance session
  const handleSaveAttendance = async () => {
    if (
      !selectedTa ||
      !selectedRombel ||
      !selectedMapel ||
      !selectedGuru ||
      !selectedDate
    ) {
      setFeedback({
        tone: "warning",
        message: "Lengkapi seluruh informasi header sesi KBM.",
      });
      return;
    }

    if (selectedJamKe === null) {
      setFeedback({
        tone: "warning",
        message: `Jam pelajaran tidak valid. Isi angka 1-${jpSettings.maxPerHari}, dan jam "sampai" tidak boleh lebih kecil daripada jam "dari".`,
      });
      return;
    }

    if (rosterItems.length === 0) {
      setFeedback({
        tone: "warning",
        message:
          "Roster siswa belum dimuat. Tekan 'Muat Roster' terlebih dahulu.",
      });
      return;
    }

    // Roster dimuat untuk pilihan rombel lain: minta muat ulang daripada
    // menyimpan siswa ke rombel yang tidak dipilih atau melewatkan rombel baru.
    const rombelRoster = new Set(rombelSiswa.values());
    if (
      !editingSessionId &&
      (rombelRoster.size !== rombelDipilih.length ||
        rombelDipilih.some((id) => !rombelRoster.has(id)))
    ) {
      setFeedback({
        tone: "warning",
        message:
          "Pilihan rombel berubah sejak roster dimuat. Tekan 'Muat Roster Siswa' lagi.",
      });
      return;
    }

    // Seluruh roster berstatus Hadir secara bawaan, jadi menyimpan tanpa
    // memeriksa akan menandai hadir siswa yang benar-benar tidak masuk.
    // Peringatan ini tidak pernah mengubah status siapa pun, gurunya yang
    // memutuskan.
    const peringatan = buildPresentWithoutGateScanWarning(rosterItems);
    const setuju = await konfirmasi(
      peringatan
        ? {
            title: "Simpan presensi ini?",
            description: peringatan,
            preserved:
              "Peringatan ini tidak mengubah status siapa pun, keputusannya tetap di tangan guru.",
            confirmLabel: "Ya, simpan",
            tone: "warning",
          }
        : {
            ...PERTANYAAN_SIMPAN,
            description: "Apakah data yang dicatat sudah benar?",
          },
    );
    if (!setuju) return;

    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSavingAttendance(true);
    setFeedback(null);

    try {
      if (modeGabungan) {
        const drafts = rombelDipilih.map((idRombel) => ({
          id_tahun_ajaran: selectedTa,
          id_rombel: idRombel,
          id_mapel: selectedMapel,
          id_guru: selectedGuru,
          tanggal: selectedDate,
          jam_ke: selectedJamKe,
          materi_pokok: materiPokok || null,
          catatan: catatanSesi || null,
          items: rosterItems
            .filter((item) => rombelSiswa.get(item.id_siswa) === idRombel)
            .map((item) => ({
              id_siswa: item.id_siswa,
              status: item.status,
              catatan: item.catatan || null,
            })),
        }));
        await simpanPresensiGabungan(drafts);
        setFeedback({
          tone: "success",
          message: `Presensi kelas gabungan ${drafts.length} rombel tersimpan. Isi jurnalnya sekali di menu Jurnal Mengajar, lalu terapkan ke semua rombel.`,
        });
        return;
      }
      const draft = {
        id_presensi_mapel: editingSessionId || undefined,
        id_tahun_ajaran: selectedTa,
        id_rombel: selectedRombel,
        id_mapel: selectedMapel,
        id_guru: selectedGuru,
        tanggal: selectedDate,
        jam_ke: selectedJamKe,
        materi_pokok: materiPokok || null,
        catatan: catatanSesi || null,
        items: rosterItems.map((item) => ({
          id_siswa: item.id_siswa,
          status: item.status,
          catatan: item.catatan || null,
        })),
      };

      await saveClassAttendance(draft);
      setFeedback({
        tone: "success",
        message: "Presensi kelas KBM berhasil disimpan dan disinkronkan.",
      });
      setEditingSessionId(null);
      setEditingReadOnly(false);
    } catch (err: unknown) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal menyimpan presensi kelas.",
      });
    } finally {
      isSubmittingRef.current = false;
      setSavingAttendance(false);
    }
  };

  // Edit existing session from history
  const handleEditSession = async (session: ClassAttendanceSession) => {
    setLoading(true);
    setFeedback(null);
    try {
      const data = await getDetailSesiPresensi(session.id_presensi_mapel);
      setSelectedTa(data.session.id_tahun_ajaran);
      setSelectedRombel(data.session.id_rombel);
      setSelectedMapel(data.session.id_mapel);
      setSelectedGuru(data.session.id_guru);
      setSelectedDate(data.session.tanggal);
      // Sesi lama bisa menyimpan `jam_ke` yang tidak lolos validator sekarang.
      // Bila begitu, kolomnya dibiarkan pada nilai terakhir alih-alih dipaksa
      // menjadi NaN, dan gurunya mengetik ulang jam yang benar.
      const rentang = rentangJamKe(data.session.jam_ke);
      if (rentang) {
        setJamKeDari(rentang.awal);
        setJamKeSampai(rentang.akhir);
      }
      setMateriPokok(data.session.materi_pokok || "");
      setCatatanSesi(data.session.catatan || "");
      const bolehSunting = bisaKelolaSesi(data.session);
      setEditingSessionId(data.session.id_presensi_mapel);
      setEditingReadOnly(!bolehSunting);
      setRombelGabungan([]);
      setRombelSiswa(
        new Map(
          data.details.map((item) => [item.id_siswa, data.session.id_rombel]),
        ),
      );
      setRosterItems(data.details);
      setActiveTab("input");
      setFeedback({
        tone: "success",
        message: bolehSunting
          ? `Memuat sesi presensi ${data.session.nama_rombel} - ${data.session.nama_mapel} untuk disunting.`
          : `Menampilkan rincian sesi presensi ${data.session.nama_rombel} - ${data.session.nama_mapel} (hanya baca).`,
      });
    } catch (err: unknown) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal memuat detail sesi presensi.",
      });
    } finally {
      setLoading(false);
    }
  };

  // Confirm delete session
  const handleDeleteSession = async () => {
    if (!canDelete || !deleteTargetId || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setDeleting(true);
    try {
      await deleteClassAttendance(deleteTargetId);
      setDeleteTargetId(null);
      setFeedback({
        tone: "success",
        message: "Sesi presensi berhasil dihapus.",
      });
      void handleLoadHistory();
    } catch (err: unknown) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal menghapus sesi presensi.",
      });
    } finally {
      isSubmittingRef.current = false;
      setDeleting(false);
    }
  };

  if (!isAuthenticated && !authLoading) redirect("/login");
  if (user && !canAccessArea(user, "presensi_kelas")) redirect("/forbidden");
  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-xs text-slate-400">
        Memeriksa sesi...
      </div>
    );
  }

  return (
    <AppShell>
      <div className="space-y-6 pb-12">
        <PageHeader
          eyebrow="Akademik & Presensi"
          title="Presensi Mapel & Deteksi Anomali"
          description="Presensi KBM di kelas per jam pelajaran dan pantau siswa yang meninggalkan sesi."
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={async () => {
                  setFeedback(null);
                  await syncNow().catch(() => undefined);
                  if (activeTab === "reconciliation")
                    void handleLoadReconciliation();
                  else if (activeTab === "history") void handleLoadHistory();
                  else void handleLoadRoster();
                }}
                className="inline-flex items-center gap-2 rounded-xl border border-white/10 bg-slate-800/80 px-3.5 py-2 text-xs font-semibold text-slate-200 transition hover:bg-slate-700"
              >
                <Icon name="refresh" className="size-3.5" />
                <span>Muat Ulang</span>
              </button>
            </div>
          }
        />

        {feedback ? (
          <FeedbackBanner
            tone={feedback.tone}
            onDismiss={() => setFeedback(null)}
          >
            {feedback.message}
          </FeedbackBanner>
        ) : null}

        {/* Tab Navigation */}
        <div className="flex border-b border-white/10 gap-2">
          <button
            type="button"
            onClick={() => setActiveTab("input")}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-bold transition ${
              activeTab === "input"
                ? "border-sky-500 text-sky-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Icon name="document" className="size-4" />
            <span>Input Presensi KBM</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("reconciliation")}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-bold transition ${
              activeTab === "reconciliation"
                ? "border-rose-500 text-rose-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Icon name="alert" className="size-4" />
            <span>Rekonsiliasi &amp; Deteksi Bolos</span>
            {anomalies.length > 0 ? (
              <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[10px] font-black text-rose-300">
                {anomalies.length}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("history")}
            className={`flex items-center gap-2 border-b-2 px-4 py-3 text-xs font-bold transition ${
              activeTab === "history"
                ? "border-emerald-500 text-emerald-400"
                : "border-transparent text-slate-400 hover:text-slate-200"
            }`}
          >
            <Icon name="history" className="size-4" />
            <span>Riwayat Sesi</span>
          </button>
        </div>

        {/* TAB 1: INPUT PRESENSI KBM */}
        {activeTab === "input" ? (
          <div className="space-y-6">
            {canManage && !canManageAll && !idGuruAkun ? (
              <FeedbackBanner tone="warning">
                Akun ini belum tertaut ke data guru. Mintalah admin menautkannya
                di halaman Operator, atau memberi izin Catat Presensi Mapel
                untuk Semua Guru agar Anda dapat menyimpan presensi.
              </FeedbackBanner>
            ) : null}
            {usulan &&
            !editingSessionId &&
            selectedDate === formatTanggalOperasional(new Date()) ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-sky-500/30 bg-sky-500/10 p-4">
                {/* `text-sky-200` dibalik tema terang di globals.css; sky-100 tidak. */}
                <p className="text-xs leading-5 text-sky-200">
                  <span className="font-bold">
                    Sesi sekarang menurut jadwal:
                  </span>{" "}
                  Jam {usulan.jam_ke}
                  {pukulJamKe(
                    belUntuk(usulan.id_rombel, selectedDate),
                    usulan.jam_ke,
                  )
                    ? ` (${pukulJamKe(belUntuk(usulan.id_rombel, selectedDate), usulan.jam_ke)})`
                    : ""}{" "}
                  · {usulan.nama_mapel || usulan.id_mapel} ·{" "}
                  {usulan.nama_rombel || usulan.id_rombel}
                  {usulan.menggantikan
                    ? ` · menggantikan ${usulan.menggantikan}`
                    : ""}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    const rentang = rentangJamKe(usulan.jam_ke);
                    const taRombel = rombelList.find(
                      (r) => String(r.id_rombel) === usulan.id_rombel,
                    )?.id_tahun_ajaran;
                    if (taRombel) setSelectedTa(String(taRombel));
                    setSelectedRombel(usulan.id_rombel);
                    setSelectedMapel(usulan.id_mapel);
                    setSelectedGuru(usulan.id_guru);
                    setSelectedDate(formatTanggalOperasional(new Date()));
                    if (rentang) {
                      setJamKeDari(rentang.awal);
                      setJamKeSampai(rentang.akhir);
                    }
                  }}
                  className="min-h-11 rounded-xl bg-sky-700 px-4 text-xs font-bold text-on-accent transition hover:bg-sky-600"
                >
                  Pakai sesi ini
                </button>
              </div>
            ) : null}
            {/* Header Configuration Panel */}
            <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-5 backdrop-blur-xl space-y-4">
              {modeUjianAktif.aktif ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
                  <strong>Masa Ujian Aktif ({modeUjianAktif.nama}):</strong>{" "}
                  Kunci jadwal reguler dilonggarkan untuk pengawas lintas mapel
                  {modeUjianAktif.maksJamKe
                    ? ` (dibatasi maksimal sampai jam ke-${modeUjianAktif.maksJamKe}).`
                    : "."}
                </div>
              ) : jpSettings.kunciJadwalAktif && !canManageAll ? (
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-4 py-2.5 text-xs text-sky-200">
                  <strong>Kunci Jadwal KBM Aktif:</strong> Pilihan rombel dan
                  mata pelajaran dipandu sesuai jadwal mengajar atau penugasan
                  pengganti Anda pada {selectedDate}.
                  {rombelOpsi.length === 0
                    ? " Anda tidak memiliki jadwal pada tanggal ini."
                    : ""}
                </div>
              ) : null}
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <span className="size-2 rounded-full bg-sky-400"></span>
                  <span>Header Sesi Pembelajaran</span>
                  {editingSessionId ? (
                    <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[10px] font-bold text-amber-300">
                      {editingReadOnly
                        ? `Rincian Sesi (${editingSessionId})`
                        : `Mode Sunting (${editingSessionId})`}
                    </span>
                  ) : null}
                </h3>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {/* Tahun Ajaran */}
                <div>
                  <label
                    htmlFor="input-ta"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5"
                  >
                    Tahun Ajaran
                  </label>
                  <PilihCari
                    id="input-ta"
                    value={selectedTa}
                    disabled={Boolean(editingSessionId)}
                    onChange={(e) => setSelectedTa(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500 disabled:opacity-60"
                  >
                    {tahunAjaranList.map((ta) => (
                      <option
                        key={String(ta.id_tahun_ajaran)}
                        value={String(ta.id_tahun_ajaran)}
                        className="bg-slate-900 text-white"
                      >
                        {String(ta.nama_tahun)} - {String(ta.semester)}
                      </option>
                    ))}
                  </PilihCari>
                </div>

                {/* Rombel */}
                <div>
                  <label
                    htmlFor="input-rombel"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5"
                  >
                    Rombel / Kelas
                  </label>
                  <PilihCari
                    id="input-rombel"
                    value={selectedRombel}
                    disabled={Boolean(editingSessionId)}
                    onChange={(e) => setSelectedRombel(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500 disabled:opacity-60"
                  >
                    {rombelOpsi.map((r) => (
                      <option
                        key={String(r.id_rombel)}
                        value={String(r.id_rombel)}
                        className="bg-slate-900 text-white"
                      >
                        {String(r.nama_rombel)} (Tingkat {String(r.tingkat)})
                      </option>
                    ))}
                  </PilihCari>
                  {!editingSessionId && rombelTa.length > 1 ? (
                    <details className="mt-2 rounded-xl border border-white/10 bg-slate-950/60 p-2">
                      <summary className="cursor-pointer text-[11px] font-semibold text-slate-300">
                        Gabung dengan rombel lain
                        {rombelGabungan.length > 0
                          ? ` (${rombelDipilih.length} rombel)`
                          : ""}
                      </summary>
                      <p className="mt-2 text-[11px] leading-4 text-slate-400">
                        Untuk satu jam mengajar di beberapa kelas sekaligus.
                        Tersimpan satu presensi per rombel; honor JP guru tetap
                        dihitung sekali.
                      </p>
                      <div className="mt-2 flex flex-wrap gap-1.5">
                        {rombelTerpilihRow ? (
                          <button
                            type="button"
                            onClick={() =>
                              setRombelGabungan(
                                rombelSejenis(
                                  (r) =>
                                    String(r.tingkat) ===
                                      String(rombelTerpilihRow.tingkat) &&
                                    unitRow(r) === unitRow(rombelTerpilihRow),
                                ),
                              )
                            }
                            className="rounded-lg border border-white/10 bg-slate-800 px-2 py-1 text-[11px] text-sky-400"
                          >
                            Semua tingkat {String(rombelTerpilihRow.tingkat)}
                          </button>
                        ) : null}
                        <button
                          type="button"
                          onClick={() =>
                            setRombelGabungan(
                              rombelSejenis(
                                (r) =>
                                  unitRow(r) === unitRow(rombelTerpilihRow),
                              ),
                            )
                          }
                          className="rounded-lg border border-white/10 bg-slate-800 px-2 py-1 text-[11px] text-sky-400"
                        >
                          Semua rombel unit ini
                        </button>
                        {rombelGabungan.length > 0 ? (
                          <button
                            type="button"
                            onClick={() => setRombelGabungan([])}
                            className="rounded-lg border border-white/10 bg-slate-800 px-2 py-1 text-[11px] text-slate-400"
                          >
                            Kosongkan
                          </button>
                        ) : null}
                      </div>
                      <fieldset className="mt-2 grid max-h-40 grid-cols-2 gap-1 overflow-y-auto">
                        <legend className="sr-only">
                          Rombel yang digabung
                        </legend>
                        {rombelTa
                          .filter((r) => String(r.id_rombel) !== selectedRombel)
                          .map((r) => {
                            const id = String(r.id_rombel);
                            return (
                              <label
                                key={id}
                                className="flex items-center gap-1.5 text-[11px] text-slate-300"
                              >
                                <input
                                  type="checkbox"
                                  checked={rombelGabungan.includes(id)}
                                  onChange={(e) => {
                                    const centang = e.target.checked;
                                    setRombelGabungan((lama) =>
                                      centang
                                        ? [...lama, id]
                                        : lama.filter((x) => x !== id),
                                    );
                                  }}
                                  className="size-3.5 accent-sky-500"
                                />
                                {String(r.nama_rombel)}
                              </label>
                            );
                          })}
                      </fieldset>
                      {rombelDipilih.length > MAKS_ROMBEL_GABUNGAN ? (
                        <p className="mt-2 text-[11px] text-rose-400">
                          Paling banyak {MAKS_ROMBEL_GABUNGAN} rombel sekaligus.
                        </p>
                      ) : null}
                    </details>
                  ) : null}
                </div>

                {/* Mata Pelajaran */}
                <div>
                  <label
                    htmlFor="input-mapel"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5"
                  >
                    Mata Pelajaran
                  </label>
                  <PilihCari
                    id="input-mapel"
                    value={selectedMapel}
                    onChange={(e) => setSelectedMapel(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500"
                  >
                    {mapelOpsi.map((m) => (
                      <option
                        key={String(m.id_mapel)}
                        value={String(m.id_mapel)}
                        className="bg-slate-900 text-white"
                      >
                        {String(m.kode_mapel)} - {String(m.nama_mapel)}
                      </option>
                    ))}
                  </PilihCari>
                </div>

                {/* Guru Pengajar */}
                <div>
                  <label
                    htmlFor="input-guru"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5"
                  >
                    Guru Pengajar
                  </label>
                  <PilihCari
                    id="input-guru"
                    value={selectedGuru}
                    disabled={!canManageAll || editingReadOnly}
                    onChange={(e) => {
                      if (canManageAll && !editingReadOnly) {
                        setSelectedGuru(e.target.value);
                      }
                    }}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500 disabled:cursor-not-allowed disabled:opacity-70"
                  >
                    {!selectedGuru ? (
                      <option value="" className="bg-slate-900 text-slate-400">
                        Belum tertaut ke data guru
                      </option>
                    ) : !guruList.some(
                        (g) => String(g.id_guru) === selectedGuru,
                      ) ? (
                      <option
                        value={selectedGuru}
                        className="bg-slate-900 text-white"
                      >
                        {user?.nama_operator || selectedGuru}
                      </option>
                    ) : null}
                    {guruList.map((g) => (
                      <option
                        key={String(g.id_guru)}
                        value={String(g.id_guru)}
                        className="bg-slate-900 text-white"
                      >
                        {String(g.nama || g.nama_lengkap || g.id_guru)}
                      </option>
                    ))}
                  </PilihCari>
                  {!canManageAll ? (
                    <p className="mt-1 text-[11px] text-slate-500">
                      Terkunci ke guru yang tertaut pada akun Anda.
                    </p>
                  ) : null}
                </div>

                {/* Tanggal */}
                <div>
                  <label
                    htmlFor="input-kbm-date"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5"
                  >
                    Tanggal KBM
                  </label>
                  <input
                    id="input-kbm-date"
                    type="date"
                    value={selectedDate}
                    disabled={Boolean(editingSessionId)}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500 disabled:opacity-60"
                  />
                </div>

                {/* Jam Ke */}
                <div>
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    Jam Pelajaran Ke
                  </span>
                  <div className="flex items-center gap-2">
                    <input
                      id="input-jam-ke-dari"
                      aria-label="Jam pelajaran dari"
                      type="number"
                      min={1}
                      max={jpSettings.maxPerHari}
                      value={jamKeDari}
                      onChange={(e) => setJamKeDari(Number(e.target.value))}
                      className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500"
                    />
                    <span className="text-xs text-slate-500">s.d.</span>
                    <input
                      id="input-jam-ke-sampai"
                      aria-label="Jam pelajaran sampai"
                      type="number"
                      min={1}
                      max={jpSettings.maxPerHari}
                      value={jamKeSampai}
                      onChange={(e) => setJamKeSampai(Number(e.target.value))}
                      className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500"
                    />
                  </div>
                  <p
                    className={`mt-1 text-[11px] ${
                      jumlahJp === null ? "text-amber-300" : "text-slate-500"
                    }`}
                  >
                    {jumlahJp === null
                      ? `Isi angka 1-${jpSettings.maxPerHari}, jam "sampai" tidak boleh lebih kecil.`
                      : `Jam ke-${selectedJamKe} · ${jumlahJp} JP · ${
                          jumlahJp * jpSettings.durasiMenit
                        } menit${pukulBel ? ` · ${pukulBel}` : ""}`}
                  </p>
                </div>

                {/* Materi Pokok */}
                <div className="lg:col-span-2">
                  <label
                    htmlFor="input-materi-pokok"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1.5"
                  >
                    Materi Pokok / Bahasan
                  </label>
                  <input
                    id="input-materi-pokok"
                    type="text"
                    value={materiPokok}
                    onChange={(e) => setMateriPokok(e.target.value)}
                    placeholder="Contoh: Bab 2 - Reaksi Redoks dan Elektrokimia"
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-500"
                  />
                </div>
              </div>

              {/* Isi cepat dari jadwal mengajar hari itu. Hanya muncul bila
                  sekolah memang menyusun jadwalnya; tanpa itu form di atas
                  tetap diisi manual seperti sebelumnya. */}
              {jadwalHariIni.length > 0 ? (
                <div className="pt-2 border-t border-white/5">
                  <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Jadwal hari ini — ketuk untuk mengisi
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {jadwalHariIni.map((row) => {
                      const rentang = rentangJamKe(row.jam_ke);
                      return (
                        <button
                          key={row.id_jadwal}
                          type="button"
                          onClick={() => {
                            setSelectedMapel(row.id_mapel);
                            if (canManageAll) {
                              setSelectedGuru(row.id_guru);
                            }
                            if (rentang) {
                              setJamKeDari(rentang.awal);
                              setJamKeSampai(rentang.akhir);
                            }
                          }}
                          className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-1.5 text-xs font-semibold text-sky-200 transition hover:bg-sky-500/20"
                        >
                          Jam {row.jam_ke} · {row.nama_mapel || row.id_mapel}
                          <span className="ml-1 font-normal text-sky-300/70">
                            {row.nama_guru || ""}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              <div className="flex items-center justify-between pt-2 border-t border-white/5">
                <div className="flex-1 max-w-lg">
                  <input
                    aria-label="Catatan umum sesi KBM"
                    type="text"
                    value={catatanSesi}
                    onChange={(e) => setCatatanSesi(e.target.value)}
                    placeholder="Catatan umum sesi KBM (opsional)..."
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-1.5 text-xs text-white placeholder-slate-500 outline-none focus:border-sky-500"
                  />
                </div>

                <div className="flex items-center gap-2">
                  {editingSessionId ? (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingSessionId(null);
                        setEditingReadOnly(false);
                        setRosterItems([]);
                        if (!canManageAll) {
                          setSelectedGuru(idGuruAkun);
                        }
                      }}
                      className="rounded-xl border border-white/10 bg-slate-800 px-3 py-2 text-xs font-bold text-slate-300 hover:bg-slate-700"
                    >
                      {editingReadOnly ? "Tutup Rincian" : "Batal Sunting"}
                    </button>
                  ) : null}

                  <button
                    type="button"
                    onClick={handleLoadRoster}
                    disabled={loading}
                    className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2 text-xs font-bold text-on-accent transition hover:bg-sky-600 disabled:opacity-50"
                  >
                    <Icon name="users" className="size-3.5" />
                    <span>{loading ? "Memuat..." : "Muat Roster Siswa"}</span>
                  </button>
                </div>
              </div>
            </div>

            {/* Roster & Quick Presensi Panel */}
            {rosterItems.length > 0 ? (
              <div className="space-y-4">
                {/* Metric Summary Bar */}
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/10 bg-slate-900/80 p-4 backdrop-blur-xl">
                  <div className="flex flex-wrap items-center gap-4 text-xs font-semibold">
                    <span className="text-slate-400 font-mono">
                      Total:{" "}
                      <strong className="text-white">{metrics.total}</strong>
                    </span>
                    <span className="flex items-center gap-1.5 text-emerald-400 font-mono">
                      <span className="size-2 rounded-full bg-emerald-400"></span>
                      Hadir: <strong>{metrics.hadir}</strong>
                    </span>
                    <span className="flex items-center gap-1.5 text-cyan-400 font-mono">
                      <span className="size-2 rounded-full bg-cyan-400"></span>
                      Izin: <strong>{metrics.izin}</strong>
                    </span>
                    <span className="flex items-center gap-1.5 text-amber-400 font-mono">
                      <span className="size-2 rounded-full bg-amber-400"></span>
                      Sakit: <strong>{metrics.sakit}</strong>
                    </span>
                    <span className="flex items-center gap-1.5 text-rose-400 font-mono">
                      <span className="size-2 rounded-full bg-rose-400"></span>
                      Alfa: <strong>{metrics.alfa}</strong>
                    </span>
                    <span className="flex items-center gap-1.5 text-purple-400 font-mono">
                      <span className="size-2 rounded-full bg-purple-400"></span>
                      Dispensasi: <strong>{metrics.dispensasi}</strong>
                    </span>
                  </div>

                  {canManage && !editingReadOnly ? (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleMarkAllHadir}
                        className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-bold text-emerald-300 transition hover:bg-emerald-500/20"
                      >
                        Tandai Semua Hadir
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Students Table */}
                <div className="overflow-x-auto rounded-2xl border border-white/10 bg-slate-900/60 shadow-xl">
                  <table className="w-full text-left text-xs text-slate-300">
                    <thead className="border-b border-white/10 bg-slate-950/80 font-mono text-[11px] uppercase tracking-wider text-slate-400">
                      <tr>
                        <th className="px-4 py-3">No</th>
                        <th className="px-4 py-3">NIPD</th>
                        <th className="px-4 py-3">Nama Siswa</th>
                        <th className="px-4 py-3">L/P</th>
                        <th className="px-4 py-3">Scan Gerbang</th>
                        <th className="px-4 py-3 text-center">
                          Status Kehadiran
                        </th>
                        <th className="px-4 py-3">Catatan Siswa</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-white/5 font-sans">
                      {rosterItems.map((item, idx) => (
                        <tr
                          key={item.id_siswa}
                          className="transition hover:bg-white/[0.02]"
                        >
                          <td className="px-4 py-2.5 font-mono text-slate-500">
                            {idx + 1}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-400">
                            {item.nis || "-"}
                          </td>
                          <td className="px-4 py-2.5">
                            <span className="font-bold text-white block">
                              {item.nama_lengkap}
                            </span>
                            {modeGabungan ? (
                              <span className="block text-[10px] font-semibold text-sky-400">
                                {namaRombel(
                                  rombelSiswa.get(item.id_siswa) ?? "",
                                )}
                              </span>
                            ) : null}
                            {item.nama_wali ? (
                              <span className="text-[10px] text-slate-500 font-mono">
                                Wali: {item.nama_wali}
                              </span>
                            ) : null}
                          </td>
                          <td className="px-4 py-2.5 font-mono text-slate-400">
                            {item.jenis_kelamin || "-"}
                          </td>
                          <td className="px-4 py-2.5 font-mono">
                            {item.jam_masuk ? (
                              <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300">
                                <span>{item.jam_masuk}</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 rounded-full border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[10px] font-medium text-slate-400">
                                Belum Scan
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-center">
                            {/* Aturan tab di globals.css menganggap tombol di
                                dalam `div.bg-slate-950` sebagai tab nonaktif dan
                                membuang latarnya di tema terang; tombol status
                                dikecualikan lewat `status-kehadiran-pilihan`. */}
                            <fieldset
                              aria-label={`Status kehadiran ${item.nama_lengkap}`}
                              className="inline-flex rounded-xl border border-white/10 bg-slate-950 p-0.5"
                            >
                              {(
                                [
                                  { key: "Hadir", label: "H", tone: "emerald" },
                                  { key: "Izin", label: "I", tone: "cyan" },
                                  { key: "Sakit", label: "S", tone: "amber" },
                                  { key: "Alfa", label: "A", tone: "rose" },
                                  {
                                    key: "Dispensasi",
                                    label: "D",
                                    tone: "purple",
                                  },
                                ] as const
                              ).map((opt) => {
                                const isActive = item.status === opt.key;
                                return (
                                  <button
                                    key={opt.key}
                                    type="button"
                                    onClick={() =>
                                      updateStudentStatus(
                                        item.id_siswa,
                                        opt.key,
                                      )
                                    }
                                    disabled={editingReadOnly || !canManage}
                                    aria-pressed={isActive}
                                    aria-label={opt.key}
                                    title={opt.key}
                                    // Teks gelap di kelima warna: putih di atas
                                    // rose/purple-500 hanya 3.7-4.0:1.
                                    className={`status-kehadiran-pilihan size-7 rounded-lg text-xs font-black transition ${
                                      isActive
                                        ? opt.tone === "emerald"
                                          ? "bg-emerald-500 text-slate-950 shadow"
                                          : opt.tone === "cyan"
                                            ? "bg-cyan-500 text-slate-950 shadow"
                                            : opt.tone === "amber"
                                              ? "bg-amber-500 text-slate-950 shadow"
                                              : opt.tone === "rose"
                                                ? "bg-rose-500 text-slate-950 shadow"
                                                : "bg-purple-500 text-slate-950 shadow"
                                        : "text-slate-400 hover:text-white"
                                    }`}
                                  >
                                    {opt.label}
                                  </button>
                                );
                              })}
                            </fieldset>
                          </td>
                          <td className="px-4 py-2.5">
                            <input
                              aria-label="Keterangan kehadiran siswa"
                              type="text"
                              value={item.catatan || ""}
                              disabled={editingReadOnly || !canManage}
                              onChange={(e) =>
                                updateStudentCatatan(
                                  item.id_siswa,
                                  e.target.value,
                                )
                              }
                              placeholder="Keterangan..."
                              className="w-full rounded-lg border border-white/5 bg-slate-950 px-2.5 py-1 text-[11px] text-white placeholder-slate-600 outline-none focus:border-sky-500 disabled:opacity-60"
                            />
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Satu-satunya tombol simpan, menempel di bawah layar supaya
                    tetap terjangkau pada roster panjang (kelas gabungan). */}
                {canManage && !editingReadOnly ? (
                  <div className="sticky bottom-0 z-10 flex items-center justify-between rounded-2xl border border-white/10 bg-slate-900/95 p-4 backdrop-blur">
                    <p className="text-xs text-slate-400">
                      Pastikan seluruh kehadiran siswa terisi dengan akurat
                      sebelum menyimpan.
                    </p>
                    <button
                      type="button"
                      onClick={handleSaveAttendance}
                      disabled={
                        savingAttendance || (!canManageAll && !idGuruAkun)
                      }
                      className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-500 to-teal-500 px-6 py-2.5 text-xs font-black text-slate-950 shadow-lg shadow-emerald-950 transition hover:from-emerald-400 hover:to-teal-400 disabled:opacity-50"
                    >
                      <Icon name="check" className="size-4" />
                      <span>
                        {savingAttendance
                          ? "Menyimpan..."
                          : "Simpan Sesi Presensi"}
                      </span>
                    </button>
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* TAB 2: REKONSILIASI & DETEKSI BOLOS */}
        {activeTab === "reconciliation" ? (
          <div className="space-y-6">
            {/* Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-slate-900/60 p-5 backdrop-blur-xl">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <label
                    htmlFor="recon-date"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
                  >
                    Tanggal Pengecekan
                  </label>
                  <input
                    id="recon-date"
                    type="date"
                    value={reconDate}
                    onChange={(e) => setReconDate(e.target.value)}
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="recon-rombel"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
                  >
                    Filter Rombel (Opsional)
                  </label>
                  <PilihCari
                    id="recon-rombel"
                    value={reconRombel}
                    onChange={(e) => setReconRombel(e.target.value)}
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500"
                  >
                    <option value="">Semua Rombel</option>
                    {rombelList.map((r) => (
                      <option
                        key={String(r.id_rombel)}
                        value={String(r.id_rombel)}
                        className="bg-slate-900 text-white"
                      >
                        {String(r.nama_rombel)}
                      </option>
                    ))}
                  </PilihCari>
                </div>

                <div className="pt-4">
                  <button
                    type="button"
                    onClick={handleLoadReconciliation}
                    disabled={loadingRecon}
                    className="inline-flex items-center gap-2 rounded-xl bg-rose-500 px-4 py-2 text-xs font-bold text-white transition hover:bg-rose-400 disabled:opacity-50"
                  >
                    <Icon name="alert" className="size-3.5" />
                    <span>
                      {loadingRecon
                        ? "Menganalisis..."
                        : "Periksa Rekonsiliasi"}
                    </span>
                  </button>
                  {canEditTemplate ? (
                    <button
                      type="button"
                      onClick={() => setTemplateDialogOpen(true)}
                      className="ml-2 inline-flex items-center gap-2 rounded-xl border border-white/10 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
                    >
                      <Icon name="whatsapp" className="size-3.5" />
                      <span>Ubah Teks Pesan</span>
                    </button>
                  ) : null}
                </div>
              </div>

              {/* Anomaly Counter Badges */}
              <div className="flex items-center gap-3">
                <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-3.5 py-2 text-center">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-rose-300 block">
                    Siswa Bolos di Sekolah
                  </span>
                  <span className="text-lg font-black text-rose-200">
                    {
                      anomalies.filter(
                        (a) => a.anomaly_type === "BOLOS_DI_SEKOLAH",
                      ).length
                    }
                  </span>
                </div>
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3.5 py-2 text-center">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300 block">
                    Tanpa Scan Gerbang
                  </span>
                  <span className="text-lg font-black text-amber-200">
                    {
                      anomalies.filter(
                        (a) => a.anomaly_type === "HADIR_TANPA_SCAN_GERBANG",
                      ).length
                    }
                  </span>
                </div>
              </div>
            </div>

            {/* Anomaly Table */}
            {anomalies.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-12 text-center text-slate-400">
                <Icon
                  name="check"
                  className="size-10 mx-auto text-emerald-400 mb-2"
                />
                <h4 className="text-sm font-bold text-white">
                  Tidak Ditemukan Anomali Presensi
                </h4>
                <p className="text-xs text-slate-500 mt-1">
                  Seluruh data presensi gerbang dan jam mapel pada tanggal ini
                  sinkron dan tertib.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-white/10 bg-slate-900/60 shadow-xl">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="border-b border-white/10 bg-slate-950/80 font-mono text-[11px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Tipe Anomali</th>
                      <th className="px-4 py-3">Siswa</th>
                      <th className="px-4 py-3">Rombel</th>
                      <th className="px-4 py-3">Gerbang Masuk</th>
                      <th className="px-4 py-3">Sesi Mapel</th>
                      <th className="px-4 py-3">Kontak Wali</th>
                      <th className="px-4 py-3 text-right">Tindakan Cepat</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-sans">
                    {anomalies.map((item, idx) => {
                      return (
                        <tr
                          key={`${item.id_presensi_mapel}-${item.id_siswa}-${idx}`}
                          className="transition hover:bg-white/[0.02]"
                        >
                          <td className="px-4 py-3">
                            {item.anomaly_type === "BOLOS_DI_SEKOLAH" ? (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-rose-500/40 bg-rose-500/10 px-2.5 py-1 text-[10px] font-black uppercase text-rose-300">
                                <span className="size-1.5 rounded-full bg-rose-400"></span>
                                Siswa Bolos
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[10px] font-black uppercase text-amber-300">
                                <span className="size-1.5 rounded-full bg-amber-400"></span>
                                Tanpa Scan Gerbang
                              </span>
                            )}
                            <p className="mt-1 text-[10px] text-slate-500 leading-tight">
                              {item.anomaly_label}
                            </p>
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-bold text-white block">
                              {item.nama_siswa}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              NIPD: {item.nis}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-semibold text-slate-300">
                            {item.nama_rombel}
                          </td>
                          <td className="px-4 py-3 font-mono">
                            {item.jam_masuk_gerbang ? (
                              <span className="text-emerald-400 font-bold">
                                {item.jam_masuk_gerbang} WIB
                              </span>
                            ) : (
                              <span className="text-slate-500 italic">
                                Tidak scan
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-bold text-white block">
                              {item.nama_mapel} (Jam {item.jam_ke})
                            </span>
                            <span className="text-[11px] text-slate-400">
                              Guru: {item.nama_guru} · Status:{" "}
                              <strong
                                className={
                                  item.status_mapel === "Alfa"
                                    ? "text-rose-400"
                                    : "text-emerald-400"
                                }
                              >
                                {item.status_mapel}
                              </strong>
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            <span className="text-slate-300 block font-medium">
                              {item.nama_wali || "Orang Tua / Wali"}
                            </span>
                            <span className="font-mono text-[11px] text-sky-400">
                              {item.no_whatsapp_wali || "-"}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {item.no_whatsapp_wali ? (
                              <button
                                type="button"
                                onClick={() => {
                                  void openWhatsAppChat(
                                    item.no_whatsapp_wali || "",
                                    item.pesan_wali,
                                  );
                                }}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/20 px-3 py-1.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-500/30 shadow cursor-pointer"
                              >
                                <Icon name="whatsapp" className="size-3.5" />
                                <span>Hubungi Wali</span>
                              </button>
                            ) : (
                              <span className="text-[11px] text-slate-500 italic">
                                No WA belum diisi
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {/* TAB 3: RIWAYAT SESI */}
        {activeTab === "history" ? (
          <div className="space-y-6">
            {/* History Filter Bar */}
            <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/10 bg-slate-900/60 p-5 backdrop-blur-xl">
              <div className="flex flex-wrap items-center gap-4">
                <div>
                  <label
                    htmlFor="history-date"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
                  >
                    Tanggal Sesi
                  </label>
                  <input
                    id="history-date"
                    type="date"
                    value={historyFilterDate}
                    onChange={(e) => setHistoryFilterDate(e.target.value)}
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500"
                  />
                </div>

                <div>
                  <label
                    htmlFor="history-rombel"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
                  >
                    Rombel
                  </label>
                  <PilihCari
                    id="history-rombel"
                    value={historyFilterRombel}
                    onChange={(e) => setHistoryFilterRombel(e.target.value)}
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500"
                  >
                    <option value="">Semua Rombel</option>
                    {rombelList.map((r) => (
                      <option
                        key={String(r.id_rombel)}
                        value={String(r.id_rombel)}
                        className="bg-slate-900 text-white"
                      >
                        {String(r.nama_rombel)}
                      </option>
                    ))}
                  </PilihCari>
                </div>

                <div>
                  <label
                    htmlFor="history-guru"
                    className="block text-[11px] font-semibold uppercase tracking-wider text-slate-400 mb-1"
                  >
                    Guru Pengajar
                  </label>
                  <PilihCari
                    id="history-guru"
                    value={historyFilterGuru}
                    onChange={(e) => setHistoryFilterGuru(e.target.value)}
                    className="rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs font-semibold text-white outline-none focus:border-sky-500"
                  >
                    <option value="">Semua Guru</option>
                    {guruList.map((g) => (
                      <option
                        key={String(g.id_guru)}
                        value={String(g.id_guru)}
                        className="bg-slate-900 text-white"
                      >
                        {String(g.nama || g.nama_lengkap || g.id_guru)}
                      </option>
                    ))}
                  </PilihCari>
                </div>

                <div className="pt-4">
                  <button
                    type="button"
                    onClick={handleLoadHistory}
                    disabled={loadingHistory}
                    className="inline-flex items-center gap-2 rounded-xl bg-sky-700 px-4 py-2 text-xs font-bold text-on-accent transition hover:bg-sky-600 disabled:opacity-50"
                  >
                    <Icon name="history" className="size-3.5" />
                    <span>
                      {loadingHistory ? "Memuat..." : "Terapkan Filter"}
                    </span>
                  </button>
                </div>
              </div>

              <span className="font-mono text-xs text-slate-400">
                Total: <strong>{historyList.length}</strong> sesi tersimpan
              </span>
            </div>

            {/* History Table */}
            {historyList.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-12 text-center text-slate-400">
                <Icon
                  name="history"
                  className="size-10 mx-auto text-slate-600 mb-2"
                />
                <h4 className="text-sm font-bold text-white">
                  Belum Ada Sesi Presensi KBM
                </h4>
                <p className="text-xs text-slate-500 mt-1">
                  Sesi presensi yang Anda rekam akan tampil di tabel riwayat
                  ini.
                </p>
              </div>
            ) : (
              <div className="overflow-x-auto rounded-2xl border border-white/10 bg-slate-900/60 shadow-xl">
                <table className="w-full text-left text-xs text-slate-300">
                  <thead className="border-b border-white/10 bg-slate-950/80 font-mono text-[11px] uppercase tracking-wider text-slate-400">
                    <tr>
                      <th className="px-4 py-3">Tanggal / Jam</th>
                      <th className="px-4 py-3">Rombel</th>
                      <th className="px-4 py-3">Mata Pelajaran</th>
                      <th className="px-4 py-3">Guru Pengajar</th>
                      <th className="px-4 py-3">Materi Pokok</th>
                      <th className="px-4 py-3 text-center">Rekap Kehadiran</th>
                      <th className="px-4 py-3 text-right">Aksi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/5 font-sans">
                    {groupedHistory.map((grup) => {
                      const session = grup.utama;
                      const isGabungan = grup.sesi.length > 1;
                      const isExpanded = Boolean(expandedGroups[grup.kunci]);
                      return [
                        <tr
                          key={grup.kunci}
                          className="transition hover:bg-white/[0.02]"
                        >
                          <td className="px-4 py-3 font-mono">
                            <span className="text-white font-bold block">
                              {session.tanggal}
                            </span>
                            <span className="text-[10px] text-slate-500">
                              Jam ke-{session.jam_ke}
                            </span>
                          </td>
                          <td className="px-4 py-3">
                            {isGabungan ? (
                              <div className="flex flex-wrap gap-1">
                                {grup.daftarRombel.map((nama) => (
                                  <span
                                    key={nama}
                                    className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300 border border-sky-500/30"
                                  >
                                    {nama}
                                  </span>
                                ))}
                              </div>
                            ) : (
                              <>
                                <span className="font-bold text-white block">
                                  {session.nama_rombel}
                                </span>
                                <span className="text-[10px] text-slate-500 font-mono">
                                  Tingkat {session.tingkat}
                                </span>
                              </>
                            )}
                          </td>
                          <td className="px-4 py-3">
                            <span className="font-bold text-white block">
                              {session.nama_mapel}
                            </span>
                            <span className="text-[10px] text-slate-500 font-mono">
                              {session.kode_mapel}
                            </span>
                          </td>
                          <td className="px-4 py-3 font-medium text-slate-300">
                            {session.nama_guru}
                          </td>
                          <td className="px-4 py-3 text-slate-300 max-w-xs truncate">
                            {session.materi_pokok || "-"}
                          </td>
                          <td className="px-4 py-3 text-center">
                            <div className="inline-flex items-center gap-1.5 font-mono text-[11px]">
                              <span className="rounded bg-emerald-500/20 px-1.5 py-0.5 font-bold text-emerald-300">
                                H:{grup.totalHadir}
                              </span>
                              <span className="rounded bg-sky-500/20 px-1.5 py-0.5 font-bold text-sky-300">
                                I:{grup.totalIzin}
                              </span>
                              <span className="rounded bg-amber-500/20 px-1.5 py-0.5 font-bold text-amber-300">
                                S:{grup.totalSakit}
                              </span>
                              <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-300">
                                A:{grup.totalAlpa}
                              </span>
                              {grup.totalDispen > 0 ? (
                                <span className="rounded bg-purple-500/20 px-1.5 py-0.5 font-bold text-purple-300">
                                  D:{grup.totalDispen}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right">
                            {isGabungan ? (
                              <button
                                type="button"
                                onClick={() =>
                                  setExpandedGroups((prev) => ({
                                    ...prev,
                                    [grup.kunci]: !prev[grup.kunci],
                                  }))
                                }
                                className="rounded-lg border border-sky-500/30 bg-sky-500/10 px-2.5 py-1 text-xs font-bold text-sky-300 transition hover:bg-sky-500/20"
                              >
                                {isExpanded
                                  ? "Tutup Rincian"
                                  : `Rincian (${grup.sesi.length} rombel)`}
                              </button>
                            ) : (
                              <div className="inline-flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() =>
                                    void handleEditSession(session)
                                  }
                                  className="rounded-lg border border-white/10 bg-slate-800 px-2.5 py-1 text-xs font-bold text-slate-200 transition hover:bg-slate-700"
                                >
                                  {bisaKelolaSesi(session)
                                    ? "Sunting"
                                    : "Lihat Rincian"}
                                </button>
                                {bisaHapusSesi(session) ? (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setDeleteTargetId(
                                        session.id_presensi_mapel,
                                      )
                                    }
                                    className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2.5 py-1 text-xs font-bold text-rose-300 transition hover:bg-rose-500/20"
                                  >
                                    Hapus
                                  </button>
                                ) : null}
                              </div>
                            )}
                          </td>
                        </tr>,
                        ...(isGabungan && isExpanded
                          ? grup.sesi.map((sub) => (
                              <tr
                                key={sub.id_presensi_mapel}
                                className="bg-slate-950/50 text-xs"
                              >
                                <td className="px-4 py-2 pl-8 text-slate-500 font-mono">
                                  ↳ Rincian
                                </td>
                                <td className="px-4 py-2 font-semibold text-slate-200">
                                  {sub.nama_rombel}
                                </td>
                                <td className="px-4 py-2 text-slate-400">
                                  {sub.nama_mapel}
                                </td>
                                <td className="px-4 py-2 text-slate-400">
                                  {sub.nama_guru}
                                </td>
                                <td className="px-4 py-2 text-slate-500 truncate max-w-xs">
                                  {sub.materi_pokok || "-"}
                                </td>
                                <td className="px-4 py-2 text-center font-mono text-[10px]">
                                  <span className="text-emerald-300 mr-1.5">
                                    H:{sub.total_hadir}
                                  </span>
                                  <span className="text-sky-300 mr-1.5">
                                    I:{sub.total_izin}
                                  </span>
                                  <span className="text-amber-300 mr-1.5">
                                    S:{sub.total_sakit}
                                  </span>
                                  <span className="text-rose-300 mr-1.5">
                                    A:{sub.total_alfa}
                                  </span>
                                  {sub.total_dispensasi > 0 ? (
                                    <span className="text-purple-300">
                                      D:{sub.total_dispensasi}
                                    </span>
                                  ) : null}
                                </td>
                                <td className="px-4 py-2 text-right">
                                  <div className="inline-flex items-center gap-1.5">
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleEditSession(sub)
                                      }
                                      className="rounded-lg border border-white/10 bg-slate-800 px-2 py-0.5 text-[11px] font-bold text-slate-200 hover:bg-slate-700"
                                    >
                                      {bisaKelolaSesi(sub)
                                        ? "Sunting"
                                        : "Lihat Rincian"}
                                    </button>
                                    {bisaHapusSesi(sub) ? (
                                      <button
                                        type="button"
                                        onClick={() =>
                                          setDeleteTargetId(
                                            sub.id_presensi_mapel,
                                          )
                                        }
                                        className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-2 py-0.5 text-[11px] font-bold text-rose-300 hover:bg-rose-500/20"
                                      >
                                        Hapus
                                      </button>
                                    ) : null}
                                  </div>
                                </td>
                              </tr>
                            ))
                          : []),
                      ];
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : null}

        {/* Modal Konfirmasi Hapus */}
        {deleteTargetId ? (
          <Modal
            isOpen={true}
            onClose={() => setDeleteTargetId(null)}
            title="Konfirmasi Hapus Sesi Presensi"
          >
            <div className="space-y-4">
              <p className="text-xs text-slate-300 leading-relaxed">
                Apakah Anda yakin ingin menghapus sesi presensi kelas ini
                beserta seluruh catatan kehadiran siswa di dalamnya? Data yang
                dihapus akan disinkronkan ke seluruh perangkat.
              </p>
              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setDeleteTargetId(null)}
                  className="rounded-xl border border-white/10 bg-slate-800 px-4 py-2 text-xs font-bold text-slate-300 hover:bg-slate-700"
                >
                  Batal
                </button>
                <button
                  type="button"
                  onClick={handleDeleteSession}
                  disabled={deleting}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-bold text-white hover:bg-rose-500 disabled:opacity-50"
                >
                  {deleting ? "Menghapus..." : "Hapus Permanen"}
                </button>
              </div>
            </div>
          </Modal>
        ) : null}
      </div>
      <WaTemplateDialog
        isOpen={templateDialogOpen}
        onClose={() => setTemplateDialogOpen(false)}
        kinds={REKONSILIASI_TEMPLATE_KINDS}
        onSaved={async (message) => {
          // Pesan disusun backend; muat ulang supaya tombol memakai teks baru.
          // Pemuatan ulang mengosongkan banner, jadi pesan sukses menyusul.
          if (anomalies.length === 0 || (await handleLoadReconciliation())) {
            setFeedback({ tone: "success", message });
          }
        }}
      />
      {dialogKonfirmasi}
    </AppShell>
  );
}
