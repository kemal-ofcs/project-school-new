"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { MobileAppShell } from "@/components/MobileAppShell";
import { WaTemplateDialog } from "@/components/notifikasi-wa/WaTemplateDialog";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { PilihCari } from "@/components/ui/PilihCari";
import {
  formatJamOperasional,
  formatTanggalOperasional,
} from "@/lib/attendance/time-policy";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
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
import { useHydrated } from "@/lib/hooks/useHydrated";
import { normalizeOperatorPhone } from "@/lib/operators/contact";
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

export default function MobilePresensiKelasPage() {
  const isHydrated = useHydrated();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const router = useRouter();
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
  // Catatan umum sesi WAJIB ikut dimuat dan dikirim ulang saat menyunting:
  // penyimpanan menulis `catatan` apa adanya, jadi form tanpa kolom ini akan
  // menghapus catatan yang ditulis dari Web/Desktop tanpa sepengetahuan guru.
  const [catatanSesi, setCatatanSesi] = useState<string>("");
  // Sesi riwayat yang sedang disunting (padanan "Sunting" di Web). Selama
  // terisi, penyimpanan MENIMPA sesi itu alih-alih membuat sesi baru.
  const [editingSession, setEditingSession] =
    useState<ClassAttendanceSession | null>(null);
  const [openingSessionId, setOpeningSessionId] = useState<string | null>(null);
  const [deletingSessionId, setDeletingSessionId] = useState<string | null>(
    null,
  );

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
    if (editingSession) return;
    if (!rombelTa.some((r) => String(r.id_rombel) === selectedRombel))
      setSelectedRombel(String(rombelTa[0]?.id_rombel ?? ""));
  }, [rombelTa, selectedRombel, editingSession]);

  const rombelDipilih = [
    selectedRombel,
    ...rombelGabungan.filter((id) => id !== selectedRombel),
  ].filter(Boolean);
  const modeGabungan = !editingSession && rombelDipilih.length > 1;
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
  const [historyOnlyMine, setHistoryOnlyMine] = useState(false);
  const historyDefaultRef = useRef(false);
  const masterSeqRef = useRef(0);
  const reconSeqRef = useRef(0);
  const historySeqRef = useRef(0);
  const [loadingHistory, setLoadingHistory] = useState(false);

  useEffect(() => {
    if (historyDefaultRef.current || !user) return;
    historyDefaultRef.current = true;
    if (!canManageAll && idGuruAkun) {
      setHistoryOnlyMine(true);
    }
  }, [user, canManageAll, idGuruAkun]);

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

      setRombelList(rombelData);
      setMapelList(mapelData);
      setGuruList(guruData);

      const activeTa = taData.find(
        (ta) => ta.is_aktif === 1 || ta.is_aktif === "1",
      );
      if (activeTa) setSelectedTa(String(activeTa.id_tahun_ajaran));
      else if (taData.length > 0)
        setSelectedTa(String(taData[0]?.id_tahun_ajaran));

      if (rombelData.length > 0 && !selectedRombelRef.current)
        setSelectedRombel(String(rombelData[0]?.id_rombel));
      if (mapelData.length > 0 && !selectedMapelRef.current)
        setSelectedMapel(String(mapelData[0]?.id_mapel));
      // Selaras dengan penjaga backend (`idGuruEfektif`): hanya pakai tautan
      // resmi `user.idKaryawan`, dan kunci pilihan guru bila tanpa izin semua.
      const tautan = (user?.idKaryawan ?? "").trim();
      const guruLogin = tautan
        ? guruData.find((g) => String(g.id_guru) === tautan)
        : undefined;
      if (tautan) {
        setGuruSaya(tautan);
      }
      if (!canManageAll) {
        setSelectedGuru(tautan);
      } else if (guruLogin) {
        if (!selectedGuruRef.current)
          setSelectedGuru(String(guruLogin.id_guru));
      } else if (guruData.length > 0 && !selectedGuruRef.current)
        setSelectedGuru(String(guruData[0]?.id_guru));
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
    !editingSession;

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

    // Roster baru berarti sesi baru. Tetap dalam mode sunting di sini akan
    // menimpa sesi lama dengan roster yang seluruhnya kembali ke status bawaan.
    setEditingSession(null);
    setCatatanSesi("");
    if (!canManageAll) {
      setSelectedGuru(idGuruAkun);
    }
    setLoading(true);
    setFeedback(null);
    triggerHaptic("light");
    try {
      // Memuat roster selalu mengakhiri penyuntingan, jadi semua rombel terpilih ikut.
      const daftarRombel = rombelDipilih;
      const [rosterPerRombel, jadwal] = await Promise.all([
        Promise.all(
          daftarRombel.map((idRombel) =>
            getRosterUntukPresensi(idRombel, selectedDate),
          ),
        ),
        // Jadwal hari itu ikut dimuat bersama roster: keduanya berangkat dari
        // rombel dan tanggal yang sama.
        getJadwalMengajar({
          id_rombel: selectedRombel,
          tanggal: selectedDate,
        }).catch(() => [] as TeachingScheduleRow[]),
      ]);
      const roster = rosterPerRombel.flat();
      const peta = new Map<string, string>();
      rosterPerRombel.forEach((daftar, i) => {
        for (const item of daftar) peta.set(item.id_siswa, daftarRombel[i]);
      });
      setRombelSiswa(peta);
      setRosterItems(roster);
      setJadwalHariIni(jadwal.filter((row) => row.is_aktif === 1));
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
    rombelDipilih,
    canManageAll,
    idGuruAkun,
  ]);

  // Load reconciliation anomalies
  const handleLoadReconciliation = useCallback(async () => {
    const seq = ++reconSeqRef.current;
    setLoadingRecon(true);
    setFeedback(null);
    try {
      const res = await getRekonsiliasiPresensi({
        tanggal: reconDate || undefined,
        id_rombel: reconRombel || undefined,
      });
      if (seq !== reconSeqRef.current) return false;
      setAnomalies(res.anomalies);
      return true;
    } catch (err: unknown) {
      if (seq !== reconSeqRef.current) return false;
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal memuat rekonsiliasi.",
      });
      return false;
    } finally {
      if (seq === reconSeqRef.current) setLoadingRecon(false);
    }
  }, [reconDate, reconRombel]);

  // Load session history
  const handleLoadHistory = useCallback(async () => {
    const seq = ++historySeqRef.current;
    setLoadingHistory(true);
    setFeedback(null);
    try {
      const sessions = await getDaftarSesiPresensi({
        id_guru: historyOnlyMine && idGuruAkun ? idGuruAkun : undefined,
        limit: 50,
      });
      if (seq !== historySeqRef.current) return;
      setHistoryList(sessions);
    } catch (err: unknown) {
      if (seq !== historySeqRef.current) return;
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal memuat riwayat presensi.",
      });
    } finally {
      if (seq === historySeqRef.current) setLoadingHistory(false);
    }
  }, [historyOnlyMine, idGuruAkun]);

  useEffect(() => {
    if (!isAuthenticated || !canAccessArea(user, "presensi_kelas")) return;
    if (activeTab === "reconciliation") void handleLoadReconciliation();
    else if (activeTab === "history") void handleLoadHistory();
  }, [
    isAuthenticated,
    user,
    activeTab,
    handleLoadReconciliation,
    handleLoadHistory,
  ]);

  useEffect(() => {
    if (!isAuthenticated || !canAccessArea(user, "presensi_kelas")) return;
    return subscribeSyncCompleted(() => {
      void loadMasterData();
      if (activeTab === "reconciliation") void handleLoadReconciliation();
      else if (activeTab === "history") void handleLoadHistory();
    });
  }, [
    isAuthenticated,
    user,
    activeTab,
    loadMasterData,
    handleLoadReconciliation,
    handleLoadHistory,
  ]);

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

    return { total: rosterItems.length, hadir, izin, sakit, alfa, dispensasi };
  }, [rosterItems]);

  const updateStudentStatus = (
    idSiswa: string,
    status: "Hadir" | "Izin" | "Sakit" | "Alfa" | "Dispensasi",
  ) => {
    triggerHaptic("light");
    setRosterItems((prev) =>
      prev.map((item) =>
        item.id_siswa === idSiswa ? { ...item, status } : item,
      ),
    );
  };

  const handleMarkAllHadir = () => {
    triggerHaptic("success");
    setRosterItems((prev) =>
      prev.map((item) => ({ ...item, status: "Hadir" })),
    );
  };

  const updateStudentCatatan = (idSiswa: string, catatan: string) => {
    setRosterItems((prev) =>
      prev.map((item) =>
        item.id_siswa === idSiswa ? { ...item, catatan } : item,
      ),
    );
  };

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
        message: "Lengkapi informasi rombel, mapel, dan tanggal.",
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
        message: "Roster siswa belum dimuat.",
      });
      return;
    }

    // Roster dimuat untuk pilihan rombel lain: minta muat ulang daripada
    // menyimpan siswa ke rombel yang tidak dipilih atau melewatkan rombel baru.
    const rombelRoster = new Set(rombelSiswa.values());
    if (
      !editingSession &&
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
    triggerHaptic("light");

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
        id_presensi_mapel: editingSession?.id_presensi_mapel,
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
      triggerHaptic("success");
      setFeedback({
        tone: "success",
        message: editingSession
          ? "Perubahan sesi presensi berhasil disimpan."
          : "Presensi kelas KBM berhasil disimpan.",
      });
      setEditingSession(null);
    } catch (err: unknown) {
      triggerHaptic("error");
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

  // Membuka sesi riwayat ke tab Input dengan status per siswa yang TERSIMPAN
  // (padanan "Sunting" di Web). Tanpa izin kelola, layar yang sama berfungsi
  // sebagai tampilan rincian — tombol simpannya memang tidak dirender.
  const handleOpenSession = async (session: ClassAttendanceSession) => {
    if (openingSessionId) return;
    if (
      hasUnsavedAttendanceMarks(rosterItems) &&
      !(await konfirmasi({
        title: "Buka sesi ini?",
        description:
          "Roster yang sedang Anda isi akan diganti isi sesi ini. Tanda kehadiran yang belum disimpan akan hilang.",
        preserved: "Presensi yang sudah tersimpan sebelumnya tidak berubah.",
        confirmLabel: "Ya, buka",
        tone: "warning",
      }))
    ) {
      return;
    }
    setOpeningSessionId(session.id_presensi_mapel);
    setFeedback(null);
    triggerHaptic("light");
    try {
      const data = await getDetailSesiPresensi(session.id_presensi_mapel);
      setSelectedTa(String(data.session.id_tahun_ajaran));
      setSelectedRombel(String(data.session.id_rombel));
      setSelectedMapel(String(data.session.id_mapel));
      setSelectedGuru(String(data.session.id_guru));
      setSelectedDate(data.session.tanggal);
      // Sesi lama bisa menyimpan `jam_ke` yang tidak lolos validator sekarang.
      // Bila begitu, kolomnya dibiarkan pada nilai terakhir alih-alih dipaksa
      // menjadi NaN, dan gurunya mengetik ulang jam yang benar.
      const rentang = rentangJamKe(String(data.session.jam_ke));
      if (rentang) {
        setJamKeDari(rentang.awal);
        setJamKeSampai(rentang.akhir);
      }
      setMateriPokok(data.session.materi_pokok || "");
      setCatatanSesi(data.session.catatan || "");
      setRombelGabungan([]);
      setRombelSiswa(
        new Map(
          data.details.map((item) => [item.id_siswa, data.session.id_rombel]),
        ),
      );
      setRosterItems(data.details);
      setEditingSession(data.session);
      setActiveTab("input");
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (err: unknown) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal memuat rincian sesi presensi.",
      });
    } finally {
      setOpeningSessionId(null);
    }
  };

  const handleCancelEdit = () => {
    triggerHaptic("light");
    setEditingSession(null);
    setRosterItems([]);
    setMateriPokok("");
    setCatatanSesi("");
    if (!canManageAll) {
      setSelectedGuru(idGuruAkun);
    }
  };

  const editingCanManage = editingSession
    ? bisaKelolaSesi(editingSession)
    : canManage && (canManageAll || Boolean(idGuruAkun));

  const handleDeleteSession = async (session: ClassAttendanceSession) => {
    if (!canDelete || isSubmittingRef.current) return;
    const confirmed = await konfirmasi({
      title: "Hapus sesi presensi?",
      description: (
        <>
          Sesi{" "}
          <strong>
            {session.nama_rombel} – {session.nama_mapel}
          </strong>{" "}
          ({session.tanggal}, jam ke-{session.jam_ke}) beserta seluruh status
          kehadiran siswanya akan dihapus dari semua perangkat. Sesi yang sudah
          punya jurnal mengajar ditolak — hapus jurnalnya lebih dulu.
        </>
      ),
      preserved:
        "Scan gerbang siswa (absensi harian) tidak tersentuh — yang hilang hanya presensi mapel sesi ini.",
      confirmLabel: "Hapus permanen",
      tone: "danger",
    });
    if (!confirmed || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setDeletingSessionId(session.id_presensi_mapel);
    try {
      await deleteClassAttendance(session.id_presensi_mapel);
      triggerHaptic("success");
      if (editingSession?.id_presensi_mapel === session.id_presensi_mapel) {
        setEditingSession(null);
        setRosterItems([]);
      }
      setFeedback({
        tone: "success",
        message: "Sesi presensi berhasil dihapus.",
      });
      void handleLoadHistory();
    } catch (err: unknown) {
      triggerHaptic("error");
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal menghapus sesi presensi.",
      });
    } finally {
      isSubmittingRef.current = false;
      setDeletingSessionId(null);
    }
  };

  // Mengembalikan bahan pesannya, bukan URL: penyerahan ke aplikasi WhatsApp
  // ditangani `openWhatsAppChat`, karena anchor `wa.me` di WebView Android
  // hanya membuka WhatsApp Web di dalam aplikasi lalu gagal.
  const getWhatsAppTarget = (item: AttendanceAnomalyItem) => {
    if (!item.no_whatsapp_wali) return null;
    const normalized = normalizeOperatorPhone(item.no_whatsapp_wali);
    if (!normalized) return null;

    // Teks disusun backend dari template per jenis anomali; dua anomali
    // rekonsiliasi artinya berlawanan dan tidak boleh memakai kalimat sama.
    return { nomor: normalized, teks: item.pesan_wali };
  };

  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
    }
    if (
      isHydrated &&
      isAuthenticated &&
      !canAccessArea(user, "presensi_kelas")
    ) {
      router.replace("/dashboard");
    }
  }, [authLoading, isAuthenticated, isHydrated, user, router]);

  if (authLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-950 text-xs text-slate-400">
        Memeriksa sesi...
      </div>
    );
  }
  if (!isAuthenticated || !canAccessArea(user, "presensi_kelas")) {
    return null;
  }

  return (
    <MobileAppShell>
      <div className="space-y-4 pb-16">
        {feedback ? (
          <FeedbackBanner
            type={feedback.tone}
            message={feedback.message}
            onClose={() => setFeedback(null)}
          />
        ) : null}

        {/* Header Actions */}
        <div className="flex items-center justify-between">
          <p className="text-xs font-semibold text-slate-400">
            Presensi Mapel & Deteksi Anomali
          </p>
          <button
            type="button"
            onClick={async () => {
              triggerHaptic("light");
              setFeedback(null);
              await syncNow().catch(() => undefined);
              if (activeTab === "reconciliation")
                void handleLoadReconciliation();
              else if (activeTab === "history") void handleLoadHistory();
              else void loadMasterData();
            }}
            className="inline-flex items-center gap-1.5 rounded-xl border border-white/10 bg-slate-900/80 px-2.5 py-1.5 text-xs font-semibold text-slate-300 active:scale-95"
          >
            <Icon name="refresh" className="size-3.5" />
            <span>Muat Ulang</span>
          </button>
        </div>

        {/* Tab Switcher */}
        <div className="grid grid-cols-3 gap-1 rounded-2xl border border-white/10 bg-slate-900/80 p-1">
          <button
            type="button"
            onClick={() => {
              triggerHaptic("light");
              setActiveTab("input");
            }}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              activeTab === "input"
                ? "bg-sky-700 text-on-accent shadow"
                : "text-slate-400"
            }`}
          >
            Input KBM
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic("light");
              setActiveTab("reconciliation");
            }}
            className={`rounded-xl py-2 text-xs font-bold transition relative ${
              activeTab === "reconciliation"
                ? "bg-rose-500 text-on-accent shadow"
                : "text-slate-400"
            }`}
          >
            Deteksi Bolos
            {anomalies.length > 0 ? (
              <span className="ml-1 rounded-full bg-rose-950 px-1.5 py-0.2 text-[9px] font-black text-rose-300">
                {anomalies.length}
              </span>
            ) : null}
          </button>
          <button
            type="button"
            onClick={() => {
              triggerHaptic("light");
              setActiveTab("history");
            }}
            className={`rounded-xl py-2 text-xs font-bold transition ${
              activeTab === "history"
                ? "bg-emerald-500 text-slate-950 shadow"
                : "text-slate-400"
            }`}
          >
            Riwayat
          </button>
        </div>

        {/* TAB 1: INPUT PRESENSI KBM */}
        {activeTab === "input" ? (
          <div className="space-y-4">
            {canManage && !canManageAll && !idGuruAkun ? (
              <FeedbackBanner
                type="warning"
                message="Akun ini belum tertaut ke data guru. Mintalah admin menautkannya di halaman Operator, atau memberi izin Catat Presensi Mapel untuk Semua Guru."
              />
            ) : null}
            {usulan &&
            !editingSession &&
            selectedDate === formatTanggalOperasional(new Date()) ? (
              <div className="rounded-2xl border border-sky-500/30 bg-sky-500/10 p-3.5">
                <p className="text-xs leading-5 text-sky-100">
                  <span className="font-bold">Sesi sekarang:</span> Jam{" "}
                  {usulan.jam_ke}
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
                  className="mt-2 min-h-11 w-full rounded-xl bg-sky-700 px-4 text-xs font-bold text-on-accent"
                >
                  Pakai sesi ini
                </button>
              </div>
            ) : null}
            {editingSession ? (
              <div className="flex items-start justify-between gap-3 rounded-2xl border border-amber-500/30 bg-amber-500/10 p-3.5">
                <div className="min-w-0">
                  <p className="text-[10px] font-black uppercase tracking-wider text-amber-300">
                    {editingCanManage ? "Mode sunting" : "Rincian sesi"}
                  </p>
                  <p className="truncate text-sm font-bold text-white">
                    {editingSession.nama_rombel} – {editingSession.nama_mapel}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {editingSession.tanggal} · Jam ke-{editingSession.jam_ke} ·{" "}
                    {editingSession.nama_guru}
                  </p>
                  {editingCanManage ? (
                    <p className="mt-1 text-[10px] leading-4 text-slate-400">
                      Rombel dan tanggal dikunci karena roster milik sesi ini.
                      Simpan akan menimpa sesi ini, bukan membuat sesi baru.
                    </p>
                  ) : null}
                </div>
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  className="shrink-0 rounded-xl border border-white/10 bg-slate-900/80 px-3 py-1.5 text-xs font-bold text-slate-200 active:scale-95"
                >
                  {editingCanManage ? "Batal Sunting" : "Tutup"}
                </button>
              </div>
            ) : null}

            {/* Header Form Card */}
            <div className="rounded-2xl border border-white/10 bg-slate-900/60 p-4 space-y-3">
              {modeUjianAktif.aktif ? (
                <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-[11px] text-amber-200">
                  <strong>Masa Ujian Aktif ({modeUjianAktif.nama}):</strong>{" "}
                  Kunci jadwal dilonggarkan untuk pengawas lintas mapel
                  {modeUjianAktif.maksJamKe
                    ? ` (maks jam ke-${modeUjianAktif.maksJamKe}).`
                    : "."}
                </div>
              ) : jpSettings.kunciJadwalAktif && !canManageAll ? (
                <div className="rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-[11px] text-sky-200">
                  <strong>Kunci Jadwal KBM Aktif:</strong> Pilihan rombel &amp;
                  mapel dipandu sesuai jadwal Anda pada {selectedDate}.
                  {rombelOpsi.length === 0
                    ? " Tidak ada jadwal pada tanggal ini."
                    : ""}
                </div>
              ) : null}
              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="mobile-input-rombel"
                    className="block text-[10px] font-semibold text-slate-400 uppercase mb-1"
                  >
                    Rombel
                  </label>
                  <PilihCari
                    id="mobile-input-rombel"
                    value={selectedRombel}
                    onChange={(e) => setSelectedRombel(e.target.value)}
                    disabled={Boolean(editingSession)}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-2.5 py-2 text-xs font-semibold text-white outline-none disabled:opacity-60"
                  >
                    {rombelOpsi.map((r) => (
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
                    htmlFor="mobile-input-mapel"
                    className="block text-[10px] font-semibold text-slate-400 uppercase mb-1"
                  >
                    Mata Pelajaran
                  </label>
                  <PilihCari
                    id="mobile-input-mapel"
                    value={selectedMapel}
                    onChange={(e) => setSelectedMapel(e.target.value)}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-2.5 py-2 text-xs font-semibold text-white outline-none"
                  >
                    {mapelOpsi.map((m) => (
                      <option
                        key={String(m.id_mapel)}
                        value={String(m.id_mapel)}
                        className="bg-slate-900 text-white"
                      >
                        {String(m.nama_mapel)}
                      </option>
                    ))}
                  </PilihCari>
                </div>

                <div>
                  <label
                    htmlFor="mobile-input-date"
                    className="block text-[10px] font-semibold text-slate-400 uppercase mb-1"
                  >
                    Tanggal
                  </label>
                  <input
                    id="mobile-input-date"
                    type="date"
                    value={selectedDate}
                    onChange={(e) => setSelectedDate(e.target.value)}
                    disabled={Boolean(editingSession)}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-2.5 py-2 text-xs font-semibold text-white outline-none disabled:opacity-60"
                  />
                </div>

                <div>
                  <span className="block text-[10px] font-semibold text-slate-400 uppercase mb-1">
                    Jam Pelajaran
                  </span>
                  <div className="flex items-center gap-1.5">
                    <input
                      id="mobile-input-jam-dari"
                      aria-label="Jam pelajaran dari"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={jpSettings.maxPerHari}
                      value={jamKeDari}
                      onChange={(e) => setJamKeDari(Number(e.target.value))}
                      className="w-full rounded-xl border border-white/10 bg-slate-950 px-2.5 py-2 text-xs font-semibold text-white outline-none"
                    />
                    <span className="text-[10px] text-slate-500">s.d.</span>
                    <input
                      id="mobile-input-jam-sampai"
                      aria-label="Jam pelajaran sampai"
                      type="number"
                      inputMode="numeric"
                      min={1}
                      max={jpSettings.maxPerHari}
                      value={jamKeSampai}
                      onChange={(e) => setJamKeSampai(Number(e.target.value))}
                      className="w-full rounded-xl border border-white/10 bg-slate-950 px-2.5 py-2 text-xs font-semibold text-white outline-none"
                    />
                  </div>
                  <p
                    className={`mt-1 text-[10px] ${
                      jumlahJp === null ? "text-amber-300" : "text-slate-500"
                    }`}
                  >
                    {jumlahJp === null
                      ? `Isi angka 1-${jpSettings.maxPerHari}.`
                      : `Jam ke-${selectedJamKe} · ${jumlahJp} JP · ${jumlahJp * jpSettings.durasiMenit} menit${pukulBel ? ` · ${pukulBel}` : ""}`}
                  </p>
                </div>

                {/* Isi cepat dari jadwal mengajar hari itu. Hanya muncul bila
                    sekolah memang menyusun jadwalnya. */}
                {jadwalHariIni.length > 0 ? (
                  <div className="col-span-2">
                    <span className="mb-1 block text-[10px] font-semibold uppercase text-slate-400">
                      Jadwal hari ini — ketuk untuk mengisi
                    </span>
                    <div className="flex flex-wrap gap-1.5">
                      {jadwalHariIni.map((row) => {
                        const rentang = rentangJamKe(row.jam_ke);
                        return (
                          <button
                            key={row.id_jadwal}
                            type="button"
                            onClick={() => {
                              triggerHaptic("light");
                              setSelectedMapel(row.id_mapel);
                              if (canManageAll) {
                                setSelectedGuru(row.id_guru);
                              }
                              if (rentang) {
                                setJamKeDari(rentang.awal);
                                setJamKeSampai(rentang.akhir);
                              }
                            }}
                            className="min-h-9 rounded-xl border border-sky-500/30 bg-sky-500/10 px-2.5 text-[11px] font-semibold text-sky-200 transition active:scale-95"
                          >
                            Jam {row.jam_ke} · {row.nama_mapel || row.id_mapel}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ) : null}

                <div className="col-span-2">
                  <label
                    htmlFor="mobile-input-guru"
                    className="block text-[10px] font-semibold text-slate-400 uppercase mb-1"
                  >
                    Guru Pengampu
                  </label>
                  <PilihCari
                    id="mobile-input-guru"
                    value={selectedGuru}
                    disabled={!canManageAll || Boolean(editingSession)}
                    onChange={(e) => {
                      if (canManageAll && !editingSession) {
                        setSelectedGuru(e.target.value);
                      }
                    }}
                    className="w-full rounded-xl border border-white/10 bg-slate-950 px-2.5 py-2 text-xs font-semibold text-white outline-none disabled:opacity-60"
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
                        {String(g.nama_guru || g.nama || "Guru")}
                      </option>
                    ))}
                  </PilihCari>
                  {!canManageAll ? (
                    <p className="mt-1 text-[10px] text-slate-500">
                      Terkunci ke guru yang tertaut pada akun Anda.
                    </p>
                  ) : null}
                </div>
              </div>
              {!editingSession && rombelTa.length > 1 ? (
                <details className="rounded-xl border border-white/10 bg-slate-950/60 p-2.5">
                  <summary className="flex min-h-11 cursor-pointer items-center text-xs font-semibold text-slate-300">
                    Gabung dengan rombel lain
                    {rombelGabungan.length > 0
                      ? ` (${rombelDipilih.length} rombel)`
                      : ""}
                  </summary>
                  <p className="text-[11px] leading-4 text-slate-400">
                    Untuk satu jam mengajar di beberapa kelas sekaligus.
                    Tersimpan satu presensi per rombel; honor JP guru tetap
                    dihitung sekali.
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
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
                        className="min-h-11 rounded-xl border border-white/10 bg-slate-800 px-3 text-xs text-sky-400 active:scale-95"
                      >
                        Semua tingkat {String(rombelTerpilihRow.tingkat)}
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() =>
                        setRombelGabungan(
                          rombelSejenis(
                            (r) => unitRow(r) === unitRow(rombelTerpilihRow),
                          ),
                        )
                      }
                      className="min-h-11 rounded-xl border border-white/10 bg-slate-800 px-3 text-xs text-sky-400 active:scale-95"
                    >
                      Semua rombel unit ini
                    </button>
                    {rombelGabungan.length > 0 ? (
                      <button
                        type="button"
                        onClick={() => setRombelGabungan([])}
                        className="min-h-11 rounded-xl border border-white/10 bg-slate-800 px-3 text-xs text-slate-400 active:scale-95"
                      >
                        Kosongkan
                      </button>
                    ) : null}
                  </div>
                  <fieldset className="mt-2 grid max-h-56 grid-cols-2 gap-1 overflow-y-auto">
                    <legend className="sr-only">Rombel yang digabung</legend>
                    {rombelTa
                      .filter((r) => String(r.id_rombel) !== selectedRombel)
                      .map((r) => {
                        const id = String(r.id_rombel);
                        return (
                          <label
                            key={id}
                            className="flex min-h-11 items-center gap-2 text-xs text-slate-300"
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
                              className="size-5 accent-sky-500"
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

              <div>
                <input
                  aria-label="Materi pokok pembelajaran"
                  type="text"
                  value={materiPokok}
                  onChange={(e) => setMateriPokok(e.target.value)}
                  placeholder="Materi pokok pembelajaran (opsional)..."
                  className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none"
                />
              </div>

              <div>
                <input
                  aria-label="Catatan umum sesi KBM"
                  type="text"
                  value={catatanSesi}
                  onChange={(e) => setCatatanSesi(e.target.value)}
                  placeholder="Catatan umum sesi KBM (opsional)..."
                  className="w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-xs text-white placeholder-slate-500 outline-none"
                />
              </div>

              {editingSession ? null : (
                <button
                  type="button"
                  onClick={handleLoadRoster}
                  disabled={loading}
                  className="w-full rounded-xl bg-sky-700 py-2.5 text-xs font-black text-on-accent shadow transition active:scale-[0.98] disabled:opacity-50"
                >
                  {loading ? "Memuat..." : "Tampilkan Roster Siswa"}
                </button>
              )}
            </div>

            {/* Roster List Card */}
            {rosterItems.length > 0 ? (
              <div className="space-y-3">
                <div className="flex items-center justify-between rounded-xl border border-white/10 bg-slate-900/80 p-3">
                  <div className="flex items-center gap-2 font-mono text-[11px]">
                    <span className="text-emerald-400 font-bold">
                      H:{metrics.hadir}
                    </span>
                    <span className="text-sky-400 font-bold">
                      I:{metrics.izin}
                    </span>
                    <span className="text-amber-400 font-bold">
                      S:{metrics.sakit}
                    </span>
                    <span className="text-rose-400 font-bold">
                      A:{metrics.alfa}
                    </span>
                    <span className="text-purple-400 font-bold">
                      D:{metrics.dispensasi}
                    </span>
                  </div>
                  {editingCanManage ? (
                    <button
                      type="button"
                      onClick={handleMarkAllHadir}
                      className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1 text-[11px] font-bold text-emerald-300"
                    >
                      Semua Hadir
                    </button>
                  ) : null}
                </div>

                <div className="space-y-2">
                  {rosterItems.map((item) => (
                    <div
                      key={item.id_siswa}
                      className="rounded-2xl border border-white/10 bg-slate-900/60 p-3.5 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <p className="font-bold text-sm text-white leading-tight">
                            {item.nama_lengkap}
                          </p>
                          {modeGabungan ? (
                            <p className="text-[10px] font-semibold text-sky-400">
                              {namaRombel(rombelSiswa.get(item.id_siswa) ?? "")}
                            </p>
                          ) : null}
                          <p className="text-[10px] font-mono text-slate-400 mt-0.5">
                            NIS: {item.nis || "-"} · L/P:{" "}
                            {item.jenis_kelamin || "-"}
                          </p>
                        </div>
                        {item.jam_masuk ? (
                          <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 text-[10px] font-bold text-emerald-300 font-mono">
                            {item.jam_masuk}
                          </span>
                        ) : (
                          <span className="rounded-full border border-slate-700 bg-slate-800 px-2 py-0.5 text-[10px] text-slate-400">
                            Belum Scan
                          </span>
                        )}
                      </div>

                      {/* Quick Status Buttons */}
                      <div className="grid grid-cols-5 gap-1 pt-1">
                        {(
                          [
                            { key: "Hadir", label: "Hadir", tone: "emerald" },
                            { key: "Izin", label: "Izin", tone: "cyan" },
                            { key: "Sakit", label: "Sakit", tone: "amber" },
                            { key: "Alfa", label: "Alfa", tone: "rose" },
                            {
                              key: "Dispensasi",
                              label: "Disp",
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
                                updateStudentStatus(item.id_siswa, opt.key)
                              }
                              disabled={!editingCanManage}
                              aria-pressed={isActive}
                              // Warna tetap: `slate-950` dan `black` ikut dibalik
                              // tema terang sehingga teksnya pudar di atas -500.
                              className={`py-1.5 rounded-lg text-xs font-black transition ${
                                isActive
                                  ? opt.tone === "emerald"
                                    ? "bg-emerald-500 text-[#020617]"
                                    : opt.tone === "cyan"
                                      ? "bg-cyan-500 text-[#020617]"
                                      : opt.tone === "amber"
                                        ? "bg-amber-500 text-[#020617]"
                                        : opt.tone === "rose"
                                          ? "bg-rose-500 text-[#020617]"
                                          : "bg-purple-500 text-[#020617]"
                                  : "bg-slate-950 text-slate-400 border border-white/5"
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                      <input
                        type="text"
                        aria-label={`Catatan untuk ${item.nama_lengkap}`}
                        value={item.catatan ?? ""}
                        disabled={!editingCanManage}
                        onChange={(e) =>
                          updateStudentCatatan(item.id_siswa, e.target.value)
                        }
                        placeholder="Catatan siswa (opsional)..."
                        className="w-full rounded-xl border border-white/10 bg-slate-950 px-2.5 py-1.5 text-[11px] text-white placeholder-slate-500 outline-none disabled:opacity-60"
                      />
                    </div>
                  ))}
                </div>

                {editingCanManage ? (
                  <button
                    type="button"
                    onClick={handleSaveAttendance}
                    disabled={savingAttendance}
                    className="w-full rounded-2xl bg-gradient-to-r from-emerald-500 to-teal-500 py-3.5 text-xs font-black text-slate-950 shadow-lg shadow-emerald-950 transition active:scale-[0.98] disabled:opacity-50"
                  >
                    {savingAttendance
                      ? "Menyimpan..."
                      : editingSession
                        ? "Simpan Perubahan Sesi"
                        : "Simpan Presensi Kelas"}
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>
        ) : null}

        {/* TAB 2: DETEKSI BOLOS */}
        {activeTab === "reconciliation" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-white/10 bg-slate-900/60 p-3.5">
              <input
                aria-label="Tanggal rekonsiliasi"
                type="date"
                value={reconDate}
                onChange={(e) => setReconDate(e.target.value)}
                className="min-h-11 rounded-xl border border-white/10 bg-slate-950 px-3 text-xs font-semibold text-white outline-none"
              />
              <PilihCari
                aria-label="Rombongan belajar rekonsiliasi"
                value={reconRombel}
                onChange={(e) => setReconRombel(e.target.value)}
                className="min-h-11 rounded-xl border border-white/10 bg-slate-950 px-2.5 text-xs font-semibold text-white outline-none"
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
              <button
                type="button"
                onClick={handleLoadReconciliation}
                disabled={loadingRecon}
                className="min-h-11 rounded-xl bg-rose-500 px-4 text-xs font-bold text-on-accent shadow"
              >
                {loadingRecon ? "..." : "Analisis"}
              </button>
              {canEditTemplate ? (
                <button
                  type="button"
                  onClick={() => setTemplateDialogOpen(true)}
                  className="min-h-11 rounded-xl border border-white/10 bg-slate-800 px-4 text-xs font-bold text-slate-200"
                >
                  Ubah Teks Pesan
                </button>
              ) : null}
            </div>

            {anomalies.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-8 text-center text-xs text-slate-400">
                <Icon
                  name="check"
                  className="size-8 mx-auto text-emerald-400 mb-2"
                />
                <p className="font-bold text-white">Tidak Ada Siswa Bolos</p>
                <p className="text-[11px] text-slate-500 mt-0.5">
                  Seluruh siswa tertib masuk kelas sesuai rekaman scan gerbang.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                {anomalies.map((item, idx) => {
                  const waLink = getWhatsAppTarget(item);
                  return (
                    <div
                      key={`${item.id_presensi_mapel}-${item.id_siswa}-${idx}`}
                      className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-4 space-y-2"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="rounded-full bg-rose-500/20 px-2 py-0.5 text-[9px] font-black uppercase text-rose-300">
                            {item.anomaly_type === "BOLOS_DI_SEKOLAH"
                              ? "Siswa Bolos"
                              : "Tanpa Scan Gerbang"}
                          </span>
                          <h4 className="font-bold text-sm text-white mt-1">
                            {item.nama_siswa}
                          </h4>
                          <p className="text-[11px] text-slate-400">
                            {item.nama_rombel} · Mapel: {item.nama_mapel} (Jam{" "}
                            {item.jam_ke})
                          </p>
                        </div>
                        {waLink ? (
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic("light");
                              void openWhatsAppChat(waLink.nomor, waLink.teks);
                            }}
                            className="inline-flex items-center gap-1 rounded-xl bg-emerald-500 px-3 py-1.5 text-xs font-bold text-slate-950 shadow active:scale-95"
                          >
                            <Icon name="whatsapp" className="size-3.5" />
                            <span>WA</span>
                          </button>
                        ) : null}
                      </div>

                      <p className="text-[11px] text-rose-300 bg-rose-950/40 p-2 rounded-xl border border-rose-500/20">
                        {item.anomaly_label} (Gerbang:{" "}
                        {item.jam_masuk_gerbang || "Tidak scan"})
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        ) : null}

        {/* TAB 3: RIWAYAT */}
        {activeTab === "history" ? (
          <div className="space-y-3">
            {idGuruAkun ? (
              <div className="grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-slate-900/80 p-1">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    setHistoryOnlyMine(true);
                  }}
                  className={`min-h-9 rounded-lg text-xs font-bold transition ${
                    historyOnlyMine
                      ? "bg-sky-700 text-on-accent"
                      : "text-slate-400"
                  }`}
                >
                  Sesi Saya
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic("light");
                    setHistoryOnlyMine(false);
                  }}
                  className={`min-h-9 rounded-lg text-xs font-bold transition ${
                    !historyOnlyMine
                      ? "bg-sky-700 text-on-accent"
                      : "text-slate-400"
                  }`}
                >
                  Semua Guru
                </button>
              </div>
            ) : null}
            {loadingHistory ? (
              <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-8 text-center text-xs text-slate-400">
                Memuat riwayat presensi...
              </div>
            ) : historyList.length === 0 ? (
              <div className="rounded-2xl border border-white/10 bg-slate-900/40 p-8 text-center text-xs text-slate-500">
                Belum ada sesi presensi KBM yang tersimpan.
              </div>
            ) : (
              groupedHistory.map((grup) => {
                const session = grup.utama;
                const isGabungan = grup.sesi.length > 1;
                const isExpanded = Boolean(expandedGroups[grup.kunci]);
                return (
                  <div
                    key={grup.kunci}
                    className="rounded-2xl border border-white/10 bg-slate-900/60 p-4 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1">
                        {isGabungan ? (
                          <div className="flex flex-wrap gap-1 mb-1">
                            {grup.daftarRombel.map((nama) => (
                              <span
                                key={nama}
                                className="rounded bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300 border border-sky-500/30"
                              >
                                {nama}
                              </span>
                            ))}
                          </div>
                        ) : null}
                        <span className="font-bold text-sm text-white block">
                          {isGabungan
                            ? session.nama_mapel
                            : `${session.nama_rombel} - ${session.nama_mapel}`}
                        </span>
                        <p className="text-[11px] text-slate-400">
                          {session.tanggal} · Jam ke-{session.jam_ke} ·{" "}
                          {session.nama_guru}
                        </p>
                        {session.materi_pokok ? (
                          <p className="mt-0.5 truncate text-[11px] text-slate-500">
                            Materi: {session.materi_pokok}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 font-mono text-[10px]">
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

                    {isGabungan ? (
                      <>
                        <div className="flex items-center justify-end pt-1">
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedGroups((prev) => ({
                                ...prev,
                                [grup.kunci]: !prev[grup.kunci],
                              }))
                            }
                            className="min-h-9 rounded-lg border border-sky-500/30 bg-sky-500/10 px-3 text-[11px] font-bold text-sky-300 active:scale-95"
                          >
                            {isExpanded
                              ? "Tutup Rincian"
                              : `Rincian (${grup.sesi.length} rombel)`}
                          </button>
                        </div>
                        {isExpanded ? (
                          <div className="space-y-2 border-t border-white/10 pt-2">
                            {grup.sesi.map((sub) => (
                              <div
                                key={sub.id_presensi_mapel}
                                className="flex items-center justify-between gap-2 rounded-xl bg-slate-950/60 px-3 py-2"
                              >
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-slate-200">
                                    {sub.nama_rombel}
                                  </p>
                                  <p className="font-mono text-[10px] text-slate-400">
                                    H:{sub.total_hadir} I:{sub.total_izin} S:
                                    {sub.total_sakit} A:{sub.total_alfa}
                                    {sub.total_dispensasi > 0
                                      ? ` D:${sub.total_dispensasi}`
                                      : ""}
                                  </p>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() => void handleOpenSession(sub)}
                                    disabled={openingSessionId !== null}
                                    className="min-h-8 rounded-lg border border-white/10 bg-white/5 px-2.5 text-[11px] font-bold text-sky-300 active:scale-95 disabled:opacity-50"
                                  >
                                    {openingSessionId === sub.id_presensi_mapel
                                      ? "Memuat..."
                                      : bisaKelolaSesi(sub)
                                        ? "Sunting"
                                        : "Rincian"}
                                  </button>
                                  {bisaHapusSesi(sub) ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        void handleDeleteSession(sub)
                                      }
                                      disabled={deletingSessionId !== null}
                                      aria-label={`Hapus sesi ${sub.nama_rombel} ${sub.nama_mapel} ${sub.tanggal}`}
                                      className="grid size-8 place-items-center rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-300 active:scale-95 disabled:opacity-50"
                                    >
                                      <Icon name="trash" className="size-3.5" />
                                    </button>
                                  ) : null}
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : null}
                      </>
                    ) : (
                      <div className="flex items-center justify-end gap-1.5 pt-1">
                        <button
                          type="button"
                          onClick={() => void handleOpenSession(session)}
                          disabled={openingSessionId !== null}
                          className="min-h-9 rounded-lg border border-white/10 bg-white/5 px-3 text-[11px] font-bold text-sky-300 active:scale-95 disabled:opacity-50"
                        >
                          {openingSessionId === session.id_presensi_mapel
                            ? "Memuat..."
                            : bisaKelolaSesi(session)
                              ? "Sunting"
                              : "Lihat Rincian"}
                        </button>
                        {bisaHapusSesi(session) ? (
                          <button
                            type="button"
                            onClick={() => void handleDeleteSession(session)}
                            disabled={deletingSessionId !== null}
                            aria-label={`Hapus sesi ${session.nama_rombel} ${session.nama_mapel} ${session.tanggal}`}
                            className="grid size-9 place-items-center rounded-lg border border-rose-500/25 bg-rose-500/10 text-rose-300 active:scale-95 disabled:opacity-50"
                          >
                            <Icon name="trash" className="size-4" />
                          </button>
                        ) : null}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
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
    </MobileAppShell>
  );
}
