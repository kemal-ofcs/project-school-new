"use client";

import dynamic from "next/dynamic";
import { redirect } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { PilihMapelDropdown } from "@/components/akademik/PilihMapelDropdown";
import {
  createInitialRombelMassalState,
  createInitialRombelSatuanState,
  evaluateRombelMassal,
  RombelMassalFields,
  type RombelMassalState,
  RombelSatuanFields,
  resolveUniqueTingkatOptions,
} from "@/components/akademik/RombelMassalFields";
import { TransisiTahunPanel } from "@/components/akademik/TransisiTahunPanel";
import { PilihKelasRombelDropdown } from "@/components/nilai/PilihKelasRombelDropdown";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { PilihCari } from "@/components/ui/PilihCari";
import { TabBar } from "@/components/ui/TabBar";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import {
  PRESET_TINGKAT_TEMPLATES,
  parseUnitKeterangan,
  resolveTingkatOptions,
  serializeUnitKeterangan,
  type TingkatItem,
  unitDariTingkat,
} from "@/lib/constants/academic-levels";
import { useAuth } from "@/lib/context/AuthContext";
import {
  aktifkanTahunAjaran,
  type GuruMapelInput,
  getDaftarJurusan,
  getDaftarMapel,
  getDaftarPenugasanGuru,
  getDaftarRombel,
  getDaftarTahunAjaran,
  getDaftarUnit,
  hapusJurusan,
  hapusMapel,
  hapusPenugasanGuru,
  hapusRombel,
  hapusTahunAjaran,
  hapusUnit,
  type JurusanInput,
  type MapelInput,
  type RombelInput,
  simpanJurusan,
  simpanMapel,
  simpanPenugasanGuru,
  simpanRombel,
  simpanRombelMassal,
  simpanTahunAjaran,
  simpanUnit,
  type TahunAjaranInput,
  type UnitInput,
} from "@/lib/gateways/academic";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import { getDaftarGuru } from "@/lib/gateways/teacher";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import {
  FASE_ROMBEL,
  type FaseRombel,
  JENJANG_UNIT,
  type JenjangUnit,
  labelKelompokMapel,
} from "@/lib/validations/jenjang";
import { susunKombinasiPenugasan } from "@/lib/validations/penugasan-guru";
import { daftarReferensiMapelDapodik } from "@/lib/validations/referensi-mapel-dapodik";
import {
  buildRombelSatuanName,
  filterJurusanByUnit,
  MAX_ROMBEL_BATCH,
  parseRombelToSatuanState,
  type RombelSatuanState,
} from "@/lib/validations/rombel";

type TabKey =
  | "tahun_ajaran"
  | "unit"
  | "jurusan"
  | "rombel"
  | "mapel"
  | "penugasan"
  | "jadwal"
  | "jam_pelajaran"
  | "transisi";

/** Tab yang memakai modal halaman ini; Jam Pelajaran & Transisi punya modalnya sendiri. */
type ModalKey = Exclude<TabKey, "jam_pelajaran" | "transisi">;

/**
 * Kelima panel tab dimuat terpisah.
 *
 * Hanya satu yang dirender pada satu waktu, sehingga menaruh semuanya di bundel
 * halaman berarti empat panel yang tidak dilihat ikut diunduh. `ssr: false`
 * wajib: Desktop dan Mobile memakai `output: "export"`.
 */
const TahunAjaranPanel = dynamic(
  () =>
    import("@/components/akademik/TahunAjaranPanel").then((mod) => ({
      default: mod.TahunAjaranPanel,
    })),
  { ssr: false },
);

const UnitPanel = dynamic(
  () =>
    import("@/components/akademik/UnitPanel").then((mod) => ({
      default: mod.UnitPanel,
    })),
  { ssr: false },
);

const JurusanPanel = dynamic(
  () =>
    import("@/components/akademik/JurusanPanel").then((mod) => ({
      default: mod.JurusanPanel,
    })),
  { ssr: false },
);

const RombelPanel = dynamic(
  () =>
    import("@/components/akademik/RombelPanel").then((mod) => ({
      default: mod.RombelPanel,
    })),
  { ssr: false },
);

const MapelPanel = dynamic(
  () =>
    import("@/components/akademik/MapelPanel").then((mod) => ({
      default: mod.MapelPanel,
    })),
  { ssr: false },
);

const PenugasanPanel = dynamic(
  () =>
    import("@/components/akademik/PenugasanPanel").then((mod) => ({
      default: mod.PenugasanPanel,
    })),
  { ssr: false },
);

const JadwalPanel = dynamic(
  () =>
    import("@/components/akademik/JadwalPanel").then((mod) => ({
      default: mod.JadwalPanel,
    })),
  { ssr: false },
);

const JamPelajaranCard = dynamic(
  () =>
    import("@/components/JamPelajaranCard").then((mod) => ({
      default: mod.JamPelajaranCard,
    })),
  { ssr: false },
);

export default function AkademikPage() {
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const canManage = hasPermission(user, "academic.manage");
  // Jadwal bel dan jumlah jam pelajaran adalah pengaturan sekolah; izinnya
  // tetap `settings.manage` seperti saat kartunya masih di Pengaturan.
  const canManageJamPelajaran = hasPermission(user, "settings.manage");
  const canTransition = hasPermission(user, "academic.transition");

  const [activeTab, setActiveTab] = useState<TabKey>(() => {
    if (typeof window !== "undefined") {
      const param = new URLSearchParams(window.location.search).get("tab");
      if (param === "transisi") return "transisi";
    }
    return "tahun_ajaran";
  });
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error" | "warning";
    message: string;
  } | null>(null);

  // Data states
  const [tahunAjaranList, setTahunAjaranList] = useState<
    Record<string, unknown>[]
  >([]);
  const [unitList, setUnitList] = useState<Record<string, unknown>[]>([]);
  const [jurusanList, setJurusanList] = useState<Record<string, unknown>[]>([]);
  const [rombelList, setRombelList] = useState<Record<string, unknown>[]>([]);
  const [mapelList, setMapelList] = useState<Record<string, unknown>[]>([]);
  const [penugasanList, setPenugasanList] = useState<Record<string, unknown>[]>(
    [],
  );
  const [guruList, setGuruList] = useState<Record<string, unknown>[]>([]);

  // Filter states
  const [selectedTaForRombel, setSelectedTaForRombel] = useState<string>("");
  const [selectedRombelForPenugasan, setSelectedRombelForPenugasan] =
    useState<string>("");

  // Pilihan filter dibaca `loadAllData` lewat ref, bukan lewat dependency.
  // Menjadikannya dependency akan membuat `useCallback` lahir ulang setiap kali
  // filter berubah, dan efek `sppg:sync-completed` ikut terpasang ulang di
  // setiap perubahan itu.
  // Penjaga klik ganda (aturan 5). Halaman ini punya tiga handler yang menulis:
  // mengaktifkan tahun ajaran, menghapus baris akademik, dan menyimpan formulir.
  // Ketiganya sebelumnya tanpa penjaga karena nama gatewaynya berbahasa
  // Indonesia dan lolos dari daftar kata kerja audit yang saat itu hanya
  // berbahasa Inggris.
  const isSubmittingRef = useRef(false);
  const selectedTaRef = useRef(selectedTaForRombel);
  const selectedRombelRef = useRef(selectedRombelForPenugasan);
  useEffect(() => {
    selectedTaRef.current = selectedTaForRombel;
    selectedRombelRef.current = selectedRombelForPenugasan;
  });

  // Modal states
  const [modalType, setModalType] = useState<ModalKey | null>(null);
  const [saving, setSaving] = useState(false);

  // Form states
  const [formTA, setFormTA] = useState<TahunAjaranInput>({
    nama_tahun: "2026/2027",
    semester: "Ganjil",
    tanggal_mulai: new Date().toLocaleDateString("en-CA"),
    tanggal_selesai: new Date(Date.now() + 180 * 86400000).toLocaleDateString(
      "en-CA",
    ),
    is_aktif: 0,
  });

  const [formUnit, setFormUnit] = useState<UnitInput>({
    nama_unit: "",
    keterangan: "",
    urutan: 0,
    status_aktif: 1,
    jenjang: null,
  });

  const [formJurusan, setFormJurusan] = useState<JurusanInput>({
    kode_jurusan: "",
    nama_jurusan: "",
    deskripsi: "",
    is_aktif: 1,
    id_unit: null,
  });

  const [formRombel, setFormRombel] = useState<RombelInput>({
    id_tahun_ajaran: "",
    tingkat: 10,
    id_jurusan: "",
    nama_rombel: "",
    id_wali_kelas: "",
    kapasitas: 36,
    ruang_kelas: "",
    is_aktif: 1,
    id_unit: null,
    fase: null,
  });

  // State manajemen tingkat dinamis per unit
  const [unitDeskripsi, setUnitDeskripsi] = useState("");
  const [unitTingkatList, setUnitTingkatList] = useState<TingkatItem[]>([]);
  const [newTingkatNum, setNewTingkatNum] = useState("");
  const [newTingkatNama, setNewTingkatNama] = useState("");
  const [unitTingkatError, setUnitTingkatError] = useState<string | null>(null);

  // State mode dan isian massal di modal rombel
  const [rombelMode, setRombelMode] = useState<"massal" | "satuan">("massal");
  const [rombelMassal, setRombelMassal] = useState<RombelMassalState>(() =>
    createInitialRombelMassalState([], null),
  );
  const [rombelSatuan, setRombelSatuan] = useState<RombelSatuanState>(() =>
    createInitialRombelSatuanState([], null),
  );

  const existingRombelNamesForModal = useMemo(
    () =>
      rombelList
        .filter(
          (r) =>
            String(r.id_tahun_ajaran ?? "") === formRombel.id_tahun_ajaran &&
            (!formRombel.id_rombel ||
              String(r.id_rombel ?? "") !== formRombel.id_rombel),
        )
        .map((r) => String(r.nama_rombel ?? "")),
    [rombelList, formRombel.id_tahun_ajaran, formRombel.id_rombel],
  );

  const massalEval = useMemo(
    () =>
      evaluateRombelMassal(
        rombelMassal,
        unitList,
        jurusanList,
        formRombel.id_unit,
        existingRombelNamesForModal,
      ),
    [
      rombelMassal,
      unitList,
      jurusanList,
      formRombel.id_unit,
      existingRombelNamesForModal,
    ],
  );

  const isMassalRombelActive =
    modalType === "rombel" && !formRombel.id_rombel && rombelMode === "massal";

  const handleEditRombel = (item: Record<string, unknown>) => {
    const idUnit = item.id_unit ? String(item.id_unit) : null;
    const tingkatOpts = resolveUniqueTingkatOptions(unitList, idUnit);
    const parsedSatuan = parseRombelToSatuanState(
      {
        tingkat: item.tingkat,
        id_jurusan: item.id_jurusan,
        nama_rombel: item.nama_rombel,
        id_unit: idUnit,
      },
      tingkatOpts,
      jurusanList,
    );
    setRombelSatuan(parsedSatuan);
    setFormRombel({
      id_rombel: String(item.id_rombel),
      id_tahun_ajaran: String(item.id_tahun_ajaran ?? ""),
      tingkat: Number(item.tingkat),
      id_jurusan: item.id_jurusan ? String(item.id_jurusan) : "",
      nama_rombel: String(item.nama_rombel ?? ""),
      id_wali_kelas: item.id_wali_kelas ? String(item.id_wali_kelas) : "",
      kapasitas: Number(item.kapasitas ?? 36),
      ruang_kelas: item.ruang_kelas ? String(item.ruang_kelas) : "",
      is_aktif: Number(item.is_aktif ?? 1),
      id_unit: idUnit,
      fase: (item.fase ? String(item.fase) : null) as FaseRombel | null,
    });
    setModalType("rombel");
  };

  const handleRombelUnitChange = (nextUnitId: string | null) => {
    const nextTingkatOpts = resolveTingkatOptions(
      unitList,
      nextUnitId || "all",
    );
    const nextJurusan = filterJurusanByUnit(jurusanList, nextUnitId);
    const nextJurusanIds = new Set(
      nextJurusan.map((j) => String(j.id_jurusan ?? "")),
    );
    setFormRombel((prev) => {
      const tingkatCocok = nextTingkatOpts.some(
        (opt) => opt.tingkat === prev.tingkat,
      );
      const nextTingkat =
        !prev.id_rombel && !tingkatCocok && nextTingkatOpts[0]
          ? nextTingkatOpts[0].tingkat
          : prev.tingkat;
      const nextJur =
        !prev.id_rombel &&
        prev.id_jurusan &&
        !nextJurusanIds.has(prev.id_jurusan)
          ? ""
          : prev.id_jurusan;
      return {
        ...prev,
        id_unit: nextUnitId,
        tingkat: nextTingkat,
        id_jurusan: nextJur,
      };
    });
    setRombelSatuan((prev) => {
      const tingkatCocok = nextTingkatOpts.some(
        (opt) => opt.tingkat === prev.tingkat,
      );
      const nextTingkat =
        !formRombel.id_rombel && !tingkatCocok && nextTingkatOpts[0]
          ? nextTingkatOpts[0].tingkat
          : prev.tingkat;
      const nextJur =
        !formRombel.id_rombel &&
        prev.idJurusan &&
        !nextJurusanIds.has(prev.idJurusan)
          ? ""
          : prev.idJurusan;
      return {
        ...prev,
        tingkat: nextTingkat,
        tingkatManual: nextTingkatOpts.length === 0,
        idJurusan: nextJur,
      };
    });
    setRombelMassal((prev) => {
      const fresh = createInitialRombelMassalState(unitList, nextUnitId);
      return {
        ...prev,
        tingkatDipilih: fresh.tingkatDipilih,
        formatTingkat: fresh.formatTingkat,
        jurusanDipilih: prev.jurusanDipilih.filter((id) =>
          nextJurusanIds.has(id),
        ),
        dikecualikan: [],
      };
    });
  };

  // Sinkronisasi data keterangan unit saat modal unit dibuka atau data unit berubah
  useEffect(() => {
    if (modalType === "unit") {
      const parsed = parseUnitKeterangan(formUnit.keterangan);
      setUnitDeskripsi(parsed.deskripsi);
      setUnitTingkatList(parsed.daftar_tingkat);
      setNewTingkatNum("");
      setNewTingkatNama("");
      setUnitTingkatError(null);
    }
  }, [modalType, formUnit.keterangan]);

  const handleAddTingkatToUnit = () => {
    setUnitTingkatError(null);
    const num = Number(newTingkatNum);
    if (
      !newTingkatNum.trim() ||
      Number.isNaN(num) ||
      num < 0 ||
      !Number.isInteger(num)
    ) {
      setUnitTingkatError(
        "Angka tingkat wajib berupa bilangan bulat positif (cth: 0, 1, 10).",
      );
      return;
    }
    const exists = unitTingkatList.some((t) => t.tingkat === num);
    if (exists) {
      setUnitTingkatError(`Angka tingkat ${num} sudah ada di unit ini.`);
      return;
    }
    const nama = newTingkatNama.trim() || `Kelas ${num}`;
    const updated = [...unitTingkatList, { tingkat: num, nama }];
    updated.sort((a, b) => a.tingkat - b.tingkat);
    setUnitTingkatList(updated);
    setNewTingkatNum("");
    setNewTingkatNama("");
  };

  const handleRemoveTingkatFromUnit = (tingkat: number) => {
    setUnitTingkatList((prev) => prev.filter((t) => t.tingkat !== tingkat));
  };

  const handleApplyPresetToUnit = (
    key: keyof typeof PRESET_TINGKAT_TEMPLATES,
  ) => {
    const preset = PRESET_TINGKAT_TEMPLATES[key];
    if (!preset) return;
    setFormUnit((prev) => ({
      ...prev,
      jenjang: preset.jenjang,
    }));
    setUnitTingkatList((prev) => {
      const map = new Map<number, string>();
      for (const item of prev) map.set(item.tingkat, item.nama);
      for (const item of preset.tingkat) {
        if (!map.has(item.tingkat)) {
          map.set(item.tingkat, item.nama);
        }
      }
      return Array.from(map.entries())
        .map(([tingkat, nama]) => ({ tingkat, nama }))
        .sort((a, b) => a.tingkat - b.tingkat);
    });
  };

  const [formMapel, setFormMapel] = useState<MapelInput>({
    kode_mapel: "",
    nama_mapel: "",
    tingkat: 10,
    kelompok: "Wajib",
    beban_jam: 2,
    kkm: 75,
    is_aktif: 1,
    id_unit: null,
    kode_mapel_dapodik: "",
    nama_mapel_dapodik: "",
    urutan_cetak_rapor: 0,
  });

  const [formPenugasan, setFormPenugasan] = useState<GuruMapelInput>({
    id_tahun_ajaran: "",
    id_rombel: "",
    id_mapel: "",
    id_guru: "",
  });
  const [mapelPenugasanDipilih, setMapelPenugasanDipilih] = useState<
    Set<string>
  >(new Set());
  const [rombelPenugasanDipilih, setRombelPenugasanDipilih] = useState<
    Set<string>
  >(new Set());
  const [rombelModalPenugasan, setRombelModalPenugasan] = useState<
    Record<string, unknown>[]
  >([]);
  const [penugasanModalSemua, setPenugasanModalSemua] = useState<
    Record<string, unknown>[]
  >([]);

  const kombinasiPenugasan = useMemo(
    () =>
      susunKombinasiPenugasan({
        idTahunAjaran: formPenugasan.id_tahun_ajaran,
        idGuru: formPenugasan.id_guru,
        mapelIds: mapelPenugasanDipilih,
        rombelIds: rombelPenugasanDipilih,
        penugasanSaatIni: penugasanModalSemua,
      }),
    [
      formPenugasan.id_tahun_ajaran,
      formPenugasan.id_guru,
      mapelPenugasanDipilih,
      rombelPenugasanDipilih,
      penugasanModalSemua,
    ],
  );

  const bentrokEditPenugasan = useMemo(() => {
    if (!formPenugasan.id_penugasan) return null;
    const ta = formPenugasan.id_tahun_ajaran.trim();
    const rombelId = formPenugasan.id_rombel.trim();
    const mapelId = formPenugasan.id_mapel.trim();
    if (!ta || !rombelId || !mapelId) return null;
    const cocok = penugasanModalSemua.find(
      (row) =>
        String(row.id_penugasan ?? "") !== formPenugasan.id_penugasan &&
        String(row.id_tahun_ajaran ?? "").trim() === ta &&
        String(row.id_rombel ?? "").trim() === rombelId &&
        String(row.id_mapel ?? "").trim() === mapelId,
    );
    if (!cocok) return null;
    return String(cocok.nama_guru ?? cocok.id_guru ?? "guru lain");
  }, [
    formPenugasan.id_penugasan,
    formPenugasan.id_tahun_ajaran,
    formPenugasan.id_rombel,
    formPenugasan.id_mapel,
    penugasanModalSemua,
  ]);

  const handleEditPenugasan = (item: Record<string, unknown>) => {
    const taId = String(item.id_tahun_ajaran ?? selectedTaForRombel);
    setFormPenugasan({
      id_penugasan: String(item.id_penugasan ?? ""),
      id_tahun_ajaran: taId,
      id_rombel: String(item.id_rombel ?? ""),
      id_mapel: String(item.id_mapel ?? ""),
      id_guru: String(item.id_guru ?? ""),
    });
    if (taId && taId === selectedTaForRombel) {
      setRombelModalPenugasan(rombelList);
    } else if (taId) {
      void getDaftarRombel(taId)
        .then((rows) => setRombelModalPenugasan(rows))
        .catch(() => setRombelModalPenugasan([]));
    } else {
      setRombelModalPenugasan([]);
    }
    void getDaftarPenugasanGuru()
      .then((all) => setPenugasanModalSemua(all))
      .catch(() => setPenugasanModalSemua(penugasanList));
    setModalType("penugasan");
  };

  const loadAllData = useCallback(async () => {
    setLoading(true);
    try {
      const [taData, unitData, jurData, mapData, gData] = await Promise.all([
        getDaftarTahunAjaran(),
        getDaftarUnit(),
        getDaftarJurusan(),
        getDaftarMapel(),
        getDaftarGuru(),
      ]);
      setTahunAjaranList(taData);
      setUnitList(unitData);
      setJurusanList(jurData);
      setMapelList(mapData);
      setGuruList(gData);

      // Pilihan filter yang sedang dipakai operator WAJIB dipertahankan.
      // `loadAllData` juga berjalan pada setiap `sppg:sync-completed`, dan versi
      // sebelumnya selalu memuat ulang rombel untuk tahun ajaran AKTIF —
      // dropdown-nya tetap menampilkan pilihan lama sementara tabelnya sudah
      // berganti isi. Pilihan lama hanya dilepas bila barisnya memang hilang.
      const activeTa = taData.find((t) => Number(t.is_aktif) === 1);
      const fallbackTa = activeTa
        ? String(activeTa.id_tahun_ajaran)
        : taData[0]
          ? String(taData[0].id_tahun_ajaran)
          : "";
      const chosenTa = selectedTaRef.current;
      const taId =
        chosenTa && taData.some((t) => String(t.id_tahun_ajaran) === chosenTa)
          ? chosenTa
          : fallbackTa;
      setSelectedTaForRombel(taId);

      const romData = await getDaftarRombel(taId || undefined);
      setRombelList(romData);

      const chosenRombel = selectedRombelRef.current;
      const rId =
        chosenRombel &&
        romData.some((r) => String(r.id_rombel) === chosenRombel)
          ? chosenRombel
          : "";
      setSelectedRombelForPenugasan(rId);

      const penData = await getDaftarPenugasanGuru(rId || undefined);
      setPenugasanList(
        rId || !taId
          ? penData
          : penData.filter((p) => String(p.id_tahun_ajaran ?? "") === taId),
      );
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal memuat data akademik.",
      });
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAllData();
  }, [loadAllData]);

  // Handle reload on sync
  useEffect(() => {
    return subscribeSyncCompleted(() => {
      void loadAllData();
    });
  }, [loadAllData]);

  // Filter Rombel change
  const handleTaFilterChange = async (taId: string) => {
    setSelectedTaForRombel(taId);
    setSelectedRombelForPenugasan("");
    try {
      const [res, pen] = await Promise.all([
        getDaftarRombel(taId || undefined),
        getDaftarPenugasanGuru(),
      ]);
      setRombelList(res);
      setPenugasanList(
        !taId
          ? pen
          : pen.filter((p) => String(p.id_tahun_ajaran ?? "") === taId),
      );
    } catch (err) {
      // Diam di sini berarti daftar LAMA tetap tampil untuk tahun ajaran yang
      // BARU dipilih — pengguna mengira sedang melihat rombel tahun itu.
      setRombelList([]);
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Daftar rombel untuk tahun ajaran ini gagal dimuat.",
      });
    }
  };

  // Filter Penugasan change
  const handleRombelFilterChange = async (rombelId: string) => {
    setSelectedRombelForPenugasan(rombelId);
    try {
      const res = await getDaftarPenugasanGuru(rombelId || undefined);
      setPenugasanList(
        rombelId || !selectedTaForRombel
          ? res
          : res.filter(
              (p) => String(p.id_tahun_ajaran ?? "") === selectedTaForRombel,
            ),
      );
    } catch (err) {
      // Alasan yang sama dengan filter rombel di atas: daftar basi yang
      // dibiarkan tampil lebih menyesatkan daripada daftar kosong.
      setPenugasanList([]);
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Daftar penugasan guru gagal dimuat.",
      });
    }
  };

  // Actions
  const handleSetActiveTA = async (id: string) => {
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    try {
      await aktifkanTahunAjaran(id);
      setFeedback({
        tone: "success",
        message: "Tahun ajaran aktif berhasil diperbarui.",
      });
      void loadAllData();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error
            ? err.message
            : "Gagal mengaktifkan tahun ajaran.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleDeleteItem = async (type: TabKey, id: string) => {
    if (!canManage) return;
    const ok = await konfirmasi({
      title: "Hapus data akademik ini?",
      description:
        "Baris ini dihapus permanen dan penghapusannya ikut tersinkronisasi ke seluruh perangkat.",
      preserved:
        "Data absensi dan presensi yang sudah tercatat tidak ikut terhapus.",
      confirmLabel: "Ya, hapus",
    });
    if (!ok) return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;

    try {
      if (type === "tahun_ajaran") await hapusTahunAjaran(id);
      else if (type === "unit") await hapusUnit(id);
      else if (type === "jurusan") await hapusJurusan(id);
      else if (type === "rombel") await hapusRombel(id);
      else if (type === "mapel") await hapusMapel(id);
      else if (type === "penugasan") await hapusPenugasanGuru(id);

      setFeedback({ tone: "success", message: "Data berhasil dihapus." });
      void loadAllData();
    } catch (err) {
      setFeedback({
        tone: "error",
        message: err instanceof Error ? err.message : "Gagal menghapus data.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canManage || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);
    try {
      if (modalType === "tahun_ajaran") {
        await simpanTahunAjaran(formTA);
      } else if (modalType === "unit") {
        const finalKeterangan = serializeUnitKeterangan(
          unitDeskripsi,
          unitTingkatList,
        );
        await simpanUnit({
          ...formUnit,
          keterangan: finalKeterangan,
        });
      } else if (modalType === "jurusan") {
        await simpanJurusan(formJurusan);
      } else if (modalType === "rombel") {
        if (!formRombel.id_rombel && rombelMode === "massal") {
          if (!formRombel.id_tahun_ajaran) {
            throw new Error("Pilih tahun ajaran terlebih dahulu.");
          }
          if (massalEval.aktifBaru.length === 0) {
            throw new Error(
              massalEval.result.error ||
                "Tidak ada rombel baru yang siap dibuat.",
            );
          }
          if (massalEval.melebihiBatasAktif) {
            throw new Error(
              `Maksimal ${MAX_ROMBEL_BATCH} rombel dalam sekali simpan.`,
            );
          }
          const drafts: RombelInput[] = massalEval.aktifBaru.map((item) => ({
            id_tahun_ajaran: formRombel.id_tahun_ajaran,
            tingkat: item.tingkat,
            id_jurusan: item.id_jurusan,
            nama_rombel: item.nama_rombel,
            id_wali_kelas: null,
            kapasitas: formRombel.kapasitas || 36,
            ruang_kelas: null,
            is_aktif: 1,
            id_unit: formRombel.id_unit,
            fase: null,
          }));
          const hasil = await simpanRombelMassal(drafts);
          const pesan =
            hasil.dibuat > 0 && hasil.dilewati > 0
              ? `${hasil.dibuat} rombel berhasil dibuat, ${hasil.dilewati} sudah ada dan dilewati.`
              : hasil.dibuat > 0
                ? `${hasil.dibuat} rombel berhasil dibuat.`
                : `Semua rombel (${hasil.dilewati}) sudah ada pada tahun ajaran ini.`;
          setFeedback({
            tone: hasil.dibuat > 0 ? "success" : "warning",
            message: pesan,
          });
          setModalType(null);
          void loadAllData();
          return;
        }
        await simpanRombel(formRombel);
      } else if (modalType === "mapel") {
        await simpanMapel(formMapel);
      } else if (modalType === "penugasan") {
        if (formPenugasan.id_penugasan) {
          if (
            !formPenugasan.id_tahun_ajaran ||
            !formPenugasan.id_rombel ||
            !formPenugasan.id_mapel ||
            !formPenugasan.id_guru
          ) {
            throw new Error(
              "Tahun ajaran, rombel, mata pelajaran, dan guru wajib dipilih.",
            );
          }
          await simpanPenugasanGuru(formPenugasan);
          setFeedback({
            tone: "success",
            message: "Penugasan guru berhasil diperbarui.",
          });
          setModalType(null);
          void loadAllData();
          return;
        }
        if (!formPenugasan.id_tahun_ajaran) {
          throw new Error("Tahun ajaran wajib dipilih.");
        }
        if (!formPenugasan.id_guru) {
          throw new Error("Guru pengampu wajib dipilih.");
        }
        const { akanDibuat, sudahSama, bentrokGuruLain } = kombinasiPenugasan;
        if (akanDibuat.length === 0) {
          const alasan =
            bentrokGuruLain.length > 0
              ? `${bentrokGuruLain.length} pasangan sudah diampu guru lain.`
              : sudahSama > 0
                ? `${sudahSama} pasangan sudah ditugaskan ke guru ini.`
                : "Pilih minimal 1 mata pelajaran dan 1 rombel.";
          throw new Error(alasan);
        }
        const gagal: string[] = [];
        for (const item of akanDibuat) {
          try {
            await simpanPenugasanGuru(item);
          } catch (err) {
            const rom = rombelModalPenugasan.find(
              (r) => String(r.id_rombel) === item.id_rombel,
            );
            const mpl = mapelList.find(
              (m) => String(m.id_mapel) === item.id_mapel,
            );
            gagal.push(
              `${mpl ? String(mpl.nama_mapel) : item.id_mapel} · ${rom ? String(rom.nama_rombel) : item.id_rombel}: ${err instanceof Error ? err.message : "gagal disimpan"}`,
            );
          }
        }
        const tersimpan = akanDibuat.length - gagal.length;
        if (gagal.length === akanDibuat.length) {
          throw new Error(gagal.join("; "));
        }
        const catatan: string[] = [`${tersimpan} penugasan disimpan.`];
        if (sudahSama > 0) catatan.push(`${sudahSama} sudah sama.`);
        if (bentrokGuruLain.length > 0) {
          catatan.push(`${bentrokGuruLain.length} diampu guru lain.`);
        }
        if (gagal.length > 0) {
          catatan.push(`Gagal: ${gagal.join("; ")}`);
        }
        setFeedback({
          tone: gagal.length > 0 ? "error" : "success",
          message: catatan.join(" "),
        });
        setModalType(null);
        void loadAllData();
        return;
      }
      setFeedback({ tone: "success", message: "Data berhasil disimpan." });
      setModalType(null);
      void loadAllData();
    } catch (err) {
      setFeedback({
        tone: "error",
        message: err instanceof Error ? err.message : "Gagal menyimpan data.",
      });
    } finally {
      setSaving(false);
      isSubmittingRef.current = false;
    }
  };

  // Rombel lama belum punya unit (v60). Unitnya diisi dari tingkat, hanya bila
  // tingkat itu milik satu unit saja, lewat jalur simpan biasa supaya ikut
  // tersinkronisasi. Rombel yang ambigu dibiarkan untuk diatur manual.
  const handleIsiUnitOtomatis = async () => {
    if (!canManage || isSubmittingRef.current) return;
    const target = rombelList
      .filter((item) => !String(item.id_unit ?? "").trim())
      .map((item) => ({
        item,
        unit: unitDariTingkat(unitList, item.tingkat as number),
      }))
      .filter((entry) => entry.unit !== null);
    if (target.length === 0) {
      setFeedback({
        tone: "warning",
        message:
          "Tidak ada rombel yang unitnya bisa ditebak dari tingkat. Atur unitnya lewat tombol ubah.",
      });
      return;
    }
    isSubmittingRef.current = true;
    try {
      for (const { item, unit } of target) {
        await simpanRombel({
          id_rombel: String(item.id_rombel),
          id_tahun_ajaran: String(item.id_tahun_ajaran),
          tingkat: Number(item.tingkat),
          id_jurusan: item.id_jurusan ? String(item.id_jurusan) : "",
          nama_rombel: String(item.nama_rombel),
          id_wali_kelas: item.id_wali_kelas ? String(item.id_wali_kelas) : "",
          kapasitas: Number(item.kapasitas),
          ruang_kelas: item.ruang_kelas ? String(item.ruang_kelas) : "",
          is_aktif: Number(item.is_aktif),
          id_unit: unit,
          fase: (item.fase ? String(item.fase) : null) as FaseRombel | null,
        });
      }
      setFeedback({
        tone: "success",
        message: `Unit ${target.length} rombel terisi dari tingkatnya.`,
      });
      void loadAllData();
    } catch (err) {
      setFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal mengisi unit rombel.",
      });
    } finally {
      isSubmittingRef.current = false;
    }
  };

  // Gerbang area: setiap halaman lain melakukan hal yang sama. Backend sudah
  // menegakkan izinnya lewat require_permission/requireWebPermission, tetapi
  // tanpa ini halaman struktur akademik tetap terbuka lewat URL bagi role yang tidak
  // berhak dan hanya menampilkan banner error.
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 flex flex-col items-center justify-center p-6 text-slate-100 font-sans">
        <div className="flex flex-col items-center gap-3">
          <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin"></div>
          <p className="text-xs text-slate-400 font-mono animate-pulse">
            Memuat Struktur Akademik...
          </p>
        </div>
      </div>
    );
  }
  if (!isAuthenticated) redirect("/login");
  if (!canAccessArea(user, "akademik")) redirect("/forbidden");

  return (
    <AppShell>
      <div className="flex w-full flex-1 flex-col gap-6">
        <PageHeader
          eyebrow="Akademik"
          title="Struktur Akademik"
          description="Manajemen tahun ajaran, jurusan, rombel, mata pelajaran, dan penugasan pengajar."
          actions={
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => void loadAllData()}
                className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-4 py-2 text-sm font-semibold text-slate-200 transition hover:bg-white/10"
              >
                <Icon name="refresh" className="size-4" />
                <span>Muat Ulang</span>
              </button>
              {/* Tab Jam Pelajaran & Transisi punya tombolnya sendiri. */}
              {canManage &&
              activeTab !== "jam_pelajaran" &&
              activeTab !== "transisi" ? (
                <button
                  type="button"
                  onClick={() => {
                    if (activeTab === "tahun_ajaran") {
                      setFormTA({
                        nama_tahun: "2026/2027",
                        semester: "Ganjil",
                        tanggal_mulai: new Date().toLocaleDateString("en-CA"),
                        tanggal_selesai: new Date(
                          Date.now() + 180 * 86400000,
                        ).toLocaleDateString("en-CA"),
                        // Menyimpan `is_aktif = 1` menonaktifkan tahun ajaran
                        // lain di SELURUH sekolah. Dulu itu bawaan "Tambah",
                        // sehingga menyiapkan tahun depan diam-diam mengganti
                        // tahun berjalan. Kini wajib dicentang secara sadar.
                        is_aktif: 0,
                      });
                    } else if (activeTab === "unit") {
                      setFormUnit({
                        nama_unit: "",
                        keterangan: "",
                        // Diletakkan di belakang daftar yang sudah ada supaya
                        // unit baru tidak melompat ke urutan pertama dropdown.
                        urutan: unitList.length,
                        status_aktif: 1,
                        jenjang: null,
                      });
                      setUnitDeskripsi("");
                      setUnitTingkatList([]);
                      setNewTingkatNum("");
                      setNewTingkatNama("");
                      setUnitTingkatError(null);
                    } else if (activeTab === "jurusan") {
                      setFormJurusan({
                        kode_jurusan: "",
                        nama_jurusan: "",
                        deskripsi: "",
                        is_aktif: 1,
                        id_unit: null,
                      });
                    } else if (activeTab === "rombel") {
                      const allOpts = resolveTingkatOptions(unitList);
                      const defaultTingkat = allOpts[0]?.tingkat ?? 10;
                      const defaultUnit =
                        unitList.length === 1
                          ? String(unitList[0]?.id_unit ?? "") || null
                          : unitDariTingkat(unitList, defaultTingkat);
                      const initialOpts = resolveUniqueTingkatOptions(
                        unitList,
                        defaultUnit,
                      );
                      const initSatuan = createInitialRombelSatuanState(
                        unitList,
                        defaultUnit,
                      );
                      const namaSatuanAwal = buildRombelSatuanName({
                        tingkat: initSatuan.tingkat,
                        labelTingkat:
                          initialOpts.find(
                            (o) => o.tingkat === initSatuan.tingkat,
                          )?.label ?? "",
                        formatTingkat: initSatuan.formatTingkat,
                        akhiran: initSatuan.akhiran,
                        pemisah: initSatuan.pemisah,
                      });
                      setRombelMassal(
                        createInitialRombelMassalState(unitList, defaultUnit),
                      );
                      setRombelSatuan(initSatuan);
                      setRombelMode(
                        initialOpts.length > 0 ? "massal" : "satuan",
                      );
                      setFormRombel({
                        id_tahun_ajaran:
                          selectedTaForRombel ||
                          (tahunAjaranList[0]
                            ? String(tahunAjaranList[0].id_tahun_ajaran)
                            : ""),
                        tingkat: initSatuan.tingkat,
                        id_jurusan: "",
                        nama_rombel: namaSatuanAwal,
                        id_wali_kelas: "",
                        kapasitas: 36,
                        ruang_kelas: "",
                        is_aktif: 1,
                        id_unit: defaultUnit,
                        fase: null,
                      });
                    } else if (activeTab === "mapel") {
                      setFormMapel({
                        kode_mapel: "",
                        nama_mapel: "",
                        tingkat: 10,
                        kelompok: "Wajib",
                        beban_jam: 2,
                        kkm: 75,
                        is_aktif: 1,
                        id_unit: null,
                        kode_mapel_dapodik: "",
                        nama_mapel_dapodik: "",
                        urutan_cetak_rapor: 0,
                      });
                    } else if (activeTab === "penugasan") {
                      const taAwal =
                        selectedTaForRombel ||
                        (tahunAjaranList[0]
                          ? String(tahunAjaranList[0].id_tahun_ajaran)
                          : "");
                      setMapelPenugasanDipilih(new Set());
                      setRombelPenugasanDipilih(
                        selectedRombelForPenugasan
                          ? new Set([selectedRombelForPenugasan])
                          : new Set(),
                      );
                      setRombelModalPenugasan(rombelList);
                      setFormPenugasan({
                        id_penugasan: undefined,
                        id_tahun_ajaran: taAwal,
                        id_rombel: selectedRombelForPenugasan || "",
                        id_mapel: "",
                        id_guru: guruList[0] ? String(guruList[0].id_guru) : "",
                      });
                      void getDaftarPenugasanGuru()
                        .then((all) => setPenugasanModalSemua(all))
                        .catch(() => setPenugasanModalSemua(penugasanList));
                      if (taAwal && taAwal !== selectedTaForRombel) {
                        void getDaftarRombel(taAwal)
                          .then((rows) => setRombelModalPenugasan(rows))
                          .catch(() => setRombelModalPenugasan([]));
                      }
                    }
                    setModalType(activeTab);
                  }}
                  className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-sky-700 px-4 py-2 text-sm font-bold text-on-accent shadow-lg shadow-sky-500/20 transition hover:bg-sky-600"
                >
                  <Icon name="add" className="size-4" />
                  <span>Tambah Data</span>
                </button>
              ) : null}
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

        <TabBar
          ariaLabel="Bagian akademik"
          idPrefix="akademik"
          panelId="panel-akademik"
          value={activeTab}
          onChange={setActiveTab}
          tabs={(
            [
              ["tahun_ajaran", "Tahun Ajaran", "calendar"],
              ["unit", "Unit", "home"],
              ["jurusan", "Jurusan", "tools"],
              ["rombel", "Rombel / Kelas", "users"],
              ["mapel", "Mata Pelajaran", "document"],
              ["penugasan", "Penugasan Guru", "user"],
              ["jadwal", "Jadwal Mengajar", "calendar"],
              ["jam_pelajaran", "Jam Pelajaran", "tools"],
              ["transisi", "Transisi Tahun", "refresh"],
            ] as const
          )
            .filter(([id]) => {
              if (id === "jam_pelajaran") return canManageJamPelajaran;
              if (id === "transisi") {
                return canTransition || hasPermission(user, "academic.view");
              }
              return true;
            })
            .map(([id, label, ikon]) => ({
              id,
              label,
              icon: <Icon name={ikon} className="size-4" />,
            }))}
        />

        <div
          id="panel-akademik"
          role="tabpanel"
          aria-labelledby={`tab-akademik-${activeTab}`}
          className="space-y-6"
        >
          {/* Tab 1: Tahun Ajaran */}
          {activeTab === "transisi" ? (
            <TransisiTahunPanel
              tahunAjaranList={tahunAjaranList}
              canTransition={canTransition}
              onRefreshAcademic={loadAllData}
            />
          ) : null}
          {activeTab === "tahun_ajaran" ? (
            <TahunAjaranPanel
              tahunAjaranList={tahunAjaranList}
              loading={loading}
              canManage={canManage}
              setFormTA={setFormTA}
              setModalType={setModalType}
              handleSetActiveTA={handleSetActiveTA}
              handleDeleteItem={handleDeleteItem}
            />
          ) : null}

          {/* Tab 1b: Unit satuan pendidikan */}
          {activeTab === "unit" ? (
            <UnitPanel
              unitList={unitList}
              loading={loading}
              canManage={canManage}
              setFormUnit={setFormUnit}
              setModalType={setModalType}
              handleDeleteItem={handleDeleteItem}
            />
          ) : null}

          {/* Tab 2: Jurusan */}
          {activeTab === "jurusan" ? (
            <JurusanPanel
              jurusanList={jurusanList}
              loading={loading}
              canManage={canManage}
              setFormJurusan={setFormJurusan}
              setModalType={setModalType}
              handleDeleteItem={handleDeleteItem}
            />
          ) : null}

          {/* Tab 3: Rombel */}
          {activeTab === "rombel" ? (
            <RombelPanel
              rombelList={rombelList}
              tahunAjaranList={tahunAjaranList}
              selectedTaForRombel={selectedTaForRombel}
              unitList={unitList}
              loading={loading}
              canManage={canManage}
              setFormRombel={setFormRombel}
              setModalType={setModalType}
              onEditRombel={handleEditRombel}
              handleTaFilterChange={handleTaFilterChange}
              handleDeleteItem={handleDeleteItem}
              handleIsiUnitOtomatis={handleIsiUnitOtomatis}
            />
          ) : null}

          {/* Tab 4: Mapel */}
          {activeTab === "mapel" ? (
            <MapelPanel
              mapelList={mapelList}
              loading={loading}
              canManage={canManage}
              setFormMapel={setFormMapel}
              setModalType={setModalType}
              handleDeleteItem={handleDeleteItem}
            />
          ) : null}

          {/* Tab 5: Penugasan Guru */}
          {activeTab === "penugasan" ? (
            <PenugasanPanel
              penugasanList={penugasanList}
              rombelList={rombelList}
              guruList={guruList}
              tahunAjaranList={tahunAjaranList}
              selectedTaForRombel={selectedTaForRombel}
              unitList={unitList}
              selectedRombelForPenugasan={selectedRombelForPenugasan}
              loading={loading}
              canManage={canManage}
              handleTaFilterChange={handleTaFilterChange}
              handleRombelFilterChange={handleRombelFilterChange}
              handleDeleteItem={handleDeleteItem}
              onEditPenugasan={handleEditPenugasan}
            />
          ) : null}

          {activeTab === "jadwal" ? (
            <JadwalPanel
              tahunAjaranList={tahunAjaranList}
              rombelList={rombelList}
              mapelList={mapelList}
              guruList={guruList}
              unitList={unitList}
              canManage={canManage}
              onFeedback={(tone, message) => setFeedback({ tone, message })}
            />
          ) : null}

          {activeTab === "jam_pelajaran" && canManageJamPelajaran ? (
            <JamPelajaranCard />
          ) : null}
        </div>

        {/* Modal Form */}
        {modalType ? (
          <Modal
            isOpen={true}
            onClose={() => setModalType(null)}
            title={
              modalType === "tahun_ajaran"
                ? "Kelola Tahun Ajaran"
                : modalType === "unit"
                  ? "Kelola Unit Satuan Pendidikan"
                  : modalType === "jurusan"
                    ? "Kelola Program Keahlian / Jurusan"
                    : modalType === "rombel"
                      ? "Kelola Rombel / Kelas"
                      : modalType === "mapel"
                        ? "Kelola Mata Pelajaran"
                        : formPenugasan.id_penugasan
                          ? "Ubah Penugasan Guru"
                          : "Tambah Penugasan Guru"
            }
            maxWidth={modalType === "rombel" ? "max-w-3xl" : "max-w-xl"}
          >
            <form
              onSubmit={(e) => void handleSaveForm(e)}
              className="flex flex-col gap-4 py-2"
            >
              {modalType === "tahun_ajaran" ? (
                <>
                  <div>
                    <label
                      htmlFor="ta-nama"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Nama Tahun Ajaran (cth: 2026/2027)
                    </label>
                    <input
                      id="ta-nama"
                      type="text"
                      required
                      value={formTA.nama_tahun}
                      onChange={(e) =>
                        setFormTA({ ...formTA, nama_tahun: e.target.value })
                      }
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="ta-semester"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Semester
                    </label>
                    <select
                      id="ta-semester"
                      value={formTA.semester}
                      onChange={(e) =>
                        setFormTA({
                          ...formTA,
                          semester:
                            e.target.value === "Genap" ? "Genap" : "Ganjil",
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    >
                      <option
                        value="Ganjil"
                        className="bg-slate-900 text-slate-100"
                      >
                        Ganjil
                      </option>
                      <option
                        value="Genap"
                        className="bg-slate-900 text-slate-100"
                      >
                        Genap
                      </option>
                    </select>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="ta-mulai"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Tanggal Mulai
                      </label>
                      <input
                        id="ta-mulai"
                        type="date"
                        required
                        value={formTA.tanggal_mulai}
                        onChange={(e) =>
                          setFormTA({
                            ...formTA,
                            tanggal_mulai: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="ta-selesai"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Tanggal Selesai
                      </label>
                      <input
                        id="ta-selesai"
                        type="date"
                        required
                        value={formTA.tanggal_selesai}
                        onChange={(e) =>
                          setFormTA({
                            ...formTA,
                            tanggal_selesai: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  {formTA.id_tahun_ajaran ? null : (
                    <label
                      htmlFor="ta-aktif"
                      className="flex items-start gap-3 rounded-xl border border-white/10 bg-slate-900/60 p-3"
                    >
                      <input
                        id="ta-aktif"
                        type="checkbox"
                        checked={formTA.is_aktif === 1}
                        onChange={(e) =>
                          setFormTA({
                            ...formTA,
                            is_aktif: e.target.checked ? 1 : 0,
                          })
                        }
                        className="mt-0.5 size-4 accent-sky-500"
                      />
                      <span>
                        <span className="block text-xs font-semibold text-slate-200">
                          Langsung jadikan tahun ajaran aktif
                        </span>
                        <span className="block text-[11px] text-slate-400">
                          Tahun ajaran aktif yang lama otomatis dinonaktifkan di
                          semua perangkat. Biarkan mati bila Anda hanya
                          menyiapkan tahun depan.
                        </span>
                      </span>
                    </label>
                  )}
                </>
              ) : null}

              {modalType === "unit" ? (
                <>
                  <div>
                    <label
                      htmlFor="unit-nama"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Nama Unit (cth: TK, SD, SMP, SMA, SMK, Kuliah)
                    </label>
                    <input
                      id="unit-nama"
                      type="text"
                      required
                      value={formUnit.nama_unit}
                      onChange={(e) =>
                        setFormUnit({ ...formUnit, nama_unit: e.target.value })
                      }
                      placeholder="cth: TK, SMK, Perguruan Tinggi"
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      Nama inilah yang tersimpan pada data personil. Mengubahnya
                      ikut memindahkan semua personil yang memakai unit ini.
                    </p>
                  </div>

                  <div>
                    <label
                      htmlFor="unit-jenjang"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Jenjang Pendidikan (Kurikulum & e-Rapor)
                    </label>
                    <select
                      id="unit-jenjang"
                      value={formUnit.jenjang ?? ""}
                      onChange={(e) =>
                        setFormUnit({
                          ...formUnit,
                          jenjang: (e.target.value ||
                            null) as JenjangUnit | null,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    >
                      <option value="">
                        Belum diatur (mode kompatibilitas)
                      </option>
                      {JENJANG_UNIT.map((j) => (
                        <option key={j} value={j}>
                          {j}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="unit-deskripsi"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Deskripsi / Catatan Unit (Opsional)
                    </label>
                    <input
                      id="unit-deskripsi"
                      type="text"
                      value={unitDeskripsi}
                      onChange={(e) => setUnitDeskripsi(e.target.value)}
                      placeholder="cth: Satuan Pendidikan Kejuruan"
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>

                  {/* Kelola Daftar Tingkat / Jenjang Kelas */}
                  <div className="flex flex-col gap-3 rounded-xl border border-white/10 bg-white/[0.02] p-3.5">
                    <div className="flex items-center justify-between">
                      <div>
                        <h4 className="text-xs font-semibold text-sky-400">
                          Daftar Tingkat / Kelas Unit
                        </h4>
                        <p className="text-[11px] text-slate-400">
                          Kelola tingkat kelas di unit ini. Opsi ini akan
                          otomatis muncul saat mengelola Rombel/Kelas.
                        </p>
                      </div>
                      <span className="font-mono text-xs text-slate-400">
                        {unitTingkatList.length} Tingkat
                      </span>
                    </div>

                    {unitTingkatError ? (
                      <div className="rounded-lg border border-rose-500/20 bg-rose-500/10 px-3 py-1.5 text-xs text-rose-400">
                        {unitTingkatError}
                      </div>
                    ) : null}

                    {/* List Tingkat yang ada */}
                    {unitTingkatList.length === 0 ? (
                      <div className="rounded-lg border border-dashed border-white/10 p-3 text-center text-xs text-slate-400">
                        Belum ada tingkat kelas. Tambahkan manual di bawah ini
                        sesuai kebutuhan Anda.
                      </div>
                    ) : (
                      <div className="flex max-h-48 flex-col divide-y divide-white/5 overflow-y-auto pr-1">
                        {unitTingkatList.map((t) => (
                          <div
                            key={t.tingkat}
                            className="flex items-center justify-between py-1.5 text-xs"
                          >
                            <div className="flex items-center gap-2">
                              <span className="rounded border border-sky-500/20 bg-sky-500/10 px-2 py-0.5 font-mono text-[11px] font-bold text-sky-400">
                                Tingkat {t.tingkat}
                              </span>
                              <span className="font-semibold text-slate-200">
                                {t.nama}
                              </span>
                            </div>
                            <button
                              type="button"
                              onClick={() =>
                                handleRemoveTingkatFromUnit(t.tingkat)
                              }
                              aria-label={`Hapus tingkat ${t.nama}`}
                              className="rounded p-1 text-rose-400 hover:bg-rose-500/10"
                            >
                              <Icon name="trash" className="size-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}

                    {/* Inline Form Tambah Tingkat */}
                    <div className="flex flex-col gap-2 border-t border-white/5 pt-2">
                      <span className="text-[11px] font-semibold text-slate-300">
                        Tambah Tingkat Baru:
                      </span>
                      <div className="grid grid-cols-12 gap-2">
                        <div className="col-span-4">
                          <input
                            type="number"
                            min={0}
                            placeholder="Angka (cth: 0, 10)"
                            aria-label="Angka tingkat baru"
                            value={newTingkatNum}
                            onChange={(e) => setNewTingkatNum(e.target.value)}
                            className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                          />
                        </div>
                        <div className="col-span-5">
                          <input
                            type="text"
                            placeholder="Nama (cth: TK A, Kelas 10)"
                            aria-label="Nama tingkat baru"
                            value={newTingkatNama}
                            onChange={(e) => setNewTingkatNama(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                handleAddTingkatToUnit();
                              }
                            }}
                            className="w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-1.5 text-xs text-slate-100 focus:border-sky-500 focus:outline-none"
                          />
                        </div>
                        <div className="col-span-3">
                          <button
                            type="button"
                            onClick={handleAddTingkatToUnit}
                            className="w-full rounded-xl bg-sky-700 px-2 py-1.5 text-xs font-semibold text-white transition hover:bg-sky-800"
                          >
                            + Tambah
                          </button>
                        </div>
                      </div>
                    </div>

                    {/* Preset Bantuan Otomatis (Opsional) */}
                    <div className="flex flex-col gap-1.5 border-t border-white/5 pt-2">
                      <span className="text-[10px] text-slate-400">
                        Bantu isi otomatis (opsional):
                      </span>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleApplyPresetToUnit("tk")}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/10"
                        >
                          + TK (TK A, TK B)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyPresetToUnit("sd")}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/10"
                        >
                          + SD (Kelas 1-6)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyPresetToUnit("smp")}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/10"
                        >
                          + SMP (Kelas 7-9)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyPresetToUnit("sma")}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/10"
                        >
                          + SMA (Kelas 10-12)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyPresetToUnit("smk")}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/10"
                        >
                          + SMK (Kelas 10-12)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyPresetToUnit("smk_4th")}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/10"
                        >
                          + SMK 4 Th (10-13)
                        </button>
                        <button
                          type="button"
                          onClick={() => handleApplyPresetToUnit("kuliah")}
                          className="rounded-lg border border-white/10 bg-white/5 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-white/10"
                        >
                          + Kuliah (Semester 1-8)
                        </button>
                      </div>
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="unit-urutan"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Urutan tampil
                    </label>
                    <input
                      id="unit-urutan"
                      type="number"
                      min={0}
                      value={formUnit.urutan ?? 0}
                      onChange={(e) =>
                        setFormUnit({
                          ...formUnit,
                          urutan: Number(e.target.value) || 0,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-sm text-slate-300">
                    <input
                      type="checkbox"
                      checked={Number(formUnit.status_aktif) === 1}
                      onChange={(e) =>
                        setFormUnit({
                          ...formUnit,
                          status_aktif: e.target.checked ? 1 : 0,
                        })
                      }
                      className="size-4 rounded border-white/20 bg-slate-900"
                    />
                    <span>
                      Aktif
                      <span className="ml-1 text-xs text-slate-500">
                        (unit nonaktif tidak muncul di dropdown formulir
                        personil, tetapi data lama tetap utuh)
                      </span>
                    </span>
                  </label>
                </>
              ) : null}

              {modalType === "jurusan" ? (
                <>
                  <div>
                    <label
                      htmlFor="jur-kode"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Kode Jurusan (cth: RPL, TKJ, AKL)
                    </label>
                    <input
                      id="jur-kode"
                      type="text"
                      required
                      value={formJurusan.kode_jurusan}
                      onChange={(e) =>
                        setFormJurusan({
                          ...formJurusan,
                          kode_jurusan: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="jur-nama"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Nama Lengkap Jurusan
                    </label>
                    <input
                      id="jur-nama"
                      type="text"
                      required
                      value={formJurusan.nama_jurusan}
                      onChange={(e) =>
                        setFormJurusan({
                          ...formJurusan,
                          nama_jurusan: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="jur-deskripsi"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Deskripsi / Kompetensi
                    </label>
                    <textarea
                      id="jur-deskripsi"
                      rows={3}
                      value={formJurusan.deskripsi || ""}
                      onChange={(e) =>
                        setFormJurusan({
                          ...formJurusan,
                          deskripsi: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="jur-unit"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Unit
                    </label>
                    <PilihCari
                      id="jur-unit"
                      value={formJurusan.id_unit ?? ""}
                      onChange={(e) =>
                        setFormJurusan({
                          ...formJurusan,
                          id_unit: e.target.value || null,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    >
                      <option value="">Semua unit</option>
                      {unitList.map((u) => (
                        <option
                          key={String(u.id_unit)}
                          value={String(u.id_unit)}
                        >
                          {String(u.nama_unit)}
                        </option>
                      ))}
                    </PilihCari>
                    <p className="mt-1 text-xs text-slate-400">
                      Formulir PMB hanya menawarkan jurusan ini kepada pendaftar
                      unit tersebut.
                    </p>
                  </div>
                </>
              ) : null}

              {modalType === "rombel" ? (
                <>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="rom-ta"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Tahun Ajaran
                      </label>
                      <PilihCari
                        id="rom-ta"
                        value={formRombel.id_tahun_ajaran}
                        onChange={(e) =>
                          setFormRombel({
                            ...formRombel,
                            id_tahun_ajaran: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      >
                        {tahunAjaranList.map((ta) => (
                          <option
                            key={String(ta.id_tahun_ajaran)}
                            value={String(ta.id_tahun_ajaran)}
                            className="bg-slate-900 text-slate-100"
                          >
                            {String(ta.nama_tahun)} ({String(ta.semester)})
                          </option>
                        ))}
                      </PilihCari>
                    </div>
                    <div>
                      <label
                        htmlFor="rom-unit"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Unit
                      </label>
                      <PilihCari
                        id="rom-unit"
                        value={formRombel.id_unit ?? ""}
                        onChange={(e) =>
                          handleRombelUnitChange(e.target.value || null)
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      >
                        <option value="">
                          Semua / Ikut pengaturan sekolah
                        </option>
                        {unitList.map((u) => (
                          <option
                            key={String(u.id_unit)}
                            value={String(u.id_unit)}
                          >
                            {String(u.nama_unit)}
                          </option>
                        ))}
                      </PilihCari>
                      <p className="mt-1 text-[11px] text-slate-400">
                        Menyaring pilihan tingkat, jurusan, jam pelajaran, dan
                        jadwal bel.
                      </p>
                    </div>
                  </div>

                  {!formRombel.id_rombel ? (
                    <div
                      role="tablist"
                      aria-label="Mode pembuatan rombel"
                      className="grid grid-cols-2 gap-1.5 rounded-xl border border-white/10 bg-slate-950/50 p-1"
                    >
                      {(
                        [
                          ["massal", "Buat Massal (3 Kolom)"],
                          ["satuan", "Buat Satuan"],
                        ] as const
                      ).map(([mode, label]) => (
                        <button
                          key={mode}
                          type="button"
                          role="tab"
                          aria-selected={rombelMode === mode}
                          onClick={() => setRombelMode(mode)}
                          className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                            rombelMode === mode
                              ? "bg-sky-700 text-on-accent shadow"
                              : "text-slate-400 hover:text-slate-200"
                          }`}
                        >
                          {label}
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {isMassalRombelActive ? (
                    <>
                      <RombelMassalFields
                        state={rombelMassal}
                        onChange={setRombelMassal}
                        unitList={unitList}
                        jurusanList={jurusanList}
                        selectedUnitId={formRombel.id_unit}
                        existingNames={existingRombelNamesForModal}
                      />
                      <div className="max-w-xs">
                        <label
                          htmlFor="rom-kapasitas"
                          className="block text-xs font-semibold text-slate-300"
                        >
                          Kapasitas Siswa (berlaku untuk semua rombel baru)
                        </label>
                        <input
                          id="rom-kapasitas"
                          type="number"
                          min={1}
                          max={60}
                          value={formRombel.kapasitas}
                          onChange={(e) =>
                            setFormRombel({
                              ...formRombel,
                              kapasitas: Number(e.target.value),
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <RombelSatuanFields
                        state={rombelSatuan}
                        onChange={(next, namaTersusun) => {
                          setRombelSatuan(next);
                          setFormRombel((prev) => ({
                            ...prev,
                            tingkat: next.tingkat,
                            id_jurusan: next.idJurusan,
                            nama_rombel: namaTersusun,
                          }));
                        }}
                        unitList={unitList}
                        jurusanList={jurusanList}
                        selectedUnitId={formRombel.id_unit}
                        existingNames={existingRombelNamesForModal}
                      />
                      <div>
                        <label
                          htmlFor="rom-wali"
                          className="block text-xs font-semibold text-slate-300"
                        >
                          Wali Kelas
                        </label>
                        <PilihCari
                          id="rom-wali"
                          value={formRombel.id_wali_kelas || ""}
                          onChange={(e) =>
                            setFormRombel({
                              ...formRombel,
                              id_wali_kelas: e.target.value,
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                        >
                          <option
                            value=""
                            className="bg-slate-900 text-slate-100"
                          >
                            Belum Ditentukan
                          </option>
                          {guruList.map((g) => (
                            <option
                              key={String(g.id_guru)}
                              value={String(g.id_guru)}
                              className="bg-slate-900 text-slate-100"
                            >
                              {String(g.nama)}{" "}
                              {g.nip ? `(${String(g.nip)})` : ""}
                            </option>
                          ))}
                        </PilihCari>
                      </div>
                      <div className="grid grid-cols-2 gap-3">
                        <div>
                          <label
                            htmlFor="rom-ruang"
                            className="block text-xs font-semibold text-slate-300"
                          >
                            Ruang Kelas
                          </label>
                          <input
                            id="rom-ruang"
                            type="text"
                            value={formRombel.ruang_kelas || ""}
                            onChange={(e) =>
                              setFormRombel({
                                ...formRombel,
                                ruang_kelas: e.target.value,
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                          />
                        </div>
                        <div>
                          <label
                            htmlFor="rom-kapasitas"
                            className="block text-xs font-semibold text-slate-300"
                          >
                            Kapasitas Siswa
                          </label>
                          <input
                            id="rom-kapasitas"
                            type="number"
                            min={1}
                            max={60}
                            value={formRombel.kapasitas}
                            onChange={(e) =>
                              setFormRombel({
                                ...formRombel,
                                kapasitas: Number(e.target.value),
                              })
                            }
                            className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                          />
                        </div>
                      </div>
                      <div>
                        <label
                          htmlFor="rom-fase"
                          className="block text-xs font-semibold text-slate-300"
                        >
                          Fase Kurikulum
                        </label>
                        <select
                          id="rom-fase"
                          value={formRombel.fase ?? ""}
                          onChange={(e) =>
                            setFormRombel({
                              ...formRombel,
                              fase: (e.target.value ||
                                null) as FaseRombel | null,
                            })
                          }
                          className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                        >
                          <option value="">
                            Otomatis dari Jenjang Unit &amp; Tingkat
                          </option>
                          {FASE_ROMBEL.map((f) => (
                            <option key={f} value={f}>
                              Fase {f}
                            </option>
                          ))}
                        </select>
                      </div>
                    </>
                  )}
                </>
              ) : null}

              {modalType === "mapel" ? (
                <>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="map-kode"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Kode Mapel (cth: MAT, IND, PBO)
                      </label>
                      <input
                        id="map-kode"
                        type="text"
                        required
                        value={formMapel.kode_mapel}
                        onChange={(e) =>
                          setFormMapel({
                            ...formMapel,
                            kode_mapel: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="map-kelompok"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Kelompok
                      </label>
                      <select
                        id="map-kelompok"
                        value={formMapel.kelompok}
                        onChange={(e) => {
                          const val = (
                            e.target.value === "Peminatan" ||
                            e.target.value === "Muatan Lokal" ||
                            e.target.value === "Kejuruan"
                              ? e.target.value
                              : "Wajib"
                          ) as
                            | "Wajib"
                            | "Peminatan"
                            | "Muatan Lokal"
                            | "Kejuruan";
                          setFormMapel({ ...formMapel, kelompok: val });
                        }}
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      >
                        <option
                          value="Wajib"
                          className="bg-slate-900 text-slate-100"
                        >
                          {labelKelompokMapel(
                            "Wajib",
                            unitList.find(
                              (u) =>
                                String(u.id_unit) ===
                                String(formMapel.id_unit ?? ""),
                            )?.jenjang as string | undefined,
                          )}
                        </option>
                        <option
                          value="Peminatan"
                          className="bg-slate-900 text-slate-100"
                        >
                          {labelKelompokMapel(
                            "Peminatan",
                            unitList.find(
                              (u) =>
                                String(u.id_unit) ===
                                String(formMapel.id_unit ?? ""),
                            )?.jenjang as string | undefined,
                          )}
                        </option>
                        <option
                          value="Muatan Lokal"
                          className="bg-slate-900 text-slate-100"
                        >
                          {labelKelompokMapel(
                            "Muatan Lokal",
                            unitList.find(
                              (u) =>
                                String(u.id_unit) ===
                                String(formMapel.id_unit ?? ""),
                            )?.jenjang as string | undefined,
                          )}
                        </option>
                        <option
                          value="Kejuruan"
                          className="bg-slate-900 text-slate-100"
                        >
                          {labelKelompokMapel(
                            "Kejuruan",
                            unitList.find(
                              (u) =>
                                String(u.id_unit) ===
                                String(formMapel.id_unit ?? ""),
                            )?.jenjang as string | undefined,
                          )}
                        </option>
                      </select>
                    </div>
                  </div>
                  <div>
                    <label
                      htmlFor="map-nama"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Nama Mata Pelajaran
                    </label>
                    <input
                      id="map-nama"
                      type="text"
                      required
                      value={formMapel.nama_mapel}
                      onChange={(e) =>
                        setFormMapel({
                          ...formMapel,
                          nama_mapel: e.target.value,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="map-unit"
                      className="block text-xs font-semibold text-slate-300"
                    >
                      Unit
                    </label>
                    <PilihCari
                      id="map-unit"
                      value={formMapel.id_unit ?? ""}
                      onChange={(e) =>
                        setFormMapel({
                          ...formMapel,
                          id_unit: e.target.value || null,
                        })
                      }
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                    >
                      <option value="">Semua unit</option>
                      {unitList.map((u) => (
                        <option
                          key={String(u.id_unit)}
                          value={String(u.id_unit)}
                        >
                          {String(u.nama_unit)}
                        </option>
                      ))}
                    </PilihCari>
                    <p className="mt-1 text-xs text-slate-400">
                      Kode mapel boleh sama di unit berbeda, misalnya IND untuk
                      SMP dan SMK. Jadwal Mengajar hanya menawarkan mapel ini ke
                      rombel unit tersebut.
                    </p>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="map-beban"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Beban Jam (JP / Minggu)
                      </label>
                      <input
                        id="map-beban"
                        type="number"
                        min={1}
                        max={10}
                        value={formMapel.beban_jam}
                        onChange={(e) =>
                          setFormMapel({
                            ...formMapel,
                            beban_jam: Number(e.target.value),
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="map-kkm"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        KKTP / KKM Default
                      </label>
                      <input
                        id="map-kkm"
                        type="number"
                        min={50}
                        max={100}
                        value={formMapel.kkm}
                        onChange={(e) =>
                          setFormMapel({
                            ...formMapel,
                            kkm: Number(e.target.value),
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="space-y-3 rounded-xl border border-white/10 bg-slate-950/40 p-3">
                    <div>
                      <label
                        htmlFor="map-ref-dapodik"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Pilih dari Referensi Dapodik (Opsional)
                      </label>
                      <select
                        id="map-ref-dapodik"
                        value=""
                        onChange={(e) => {
                          const kode = e.target.value;
                          if (!kode) return;
                          const unitAktif = unitList.find(
                            (u) => String(u.id_unit) === formMapel.id_unit,
                          );
                          const ref = daftarReferensiMapelDapodik(
                            unitAktif?.jenjang
                              ? String(unitAktif.jenjang)
                              : null,
                          ).find((r) => r.kode_dapodik === kode);
                          if (!ref) return;
                          setFormMapel({
                            ...formMapel,
                            kode_mapel_dapodik: ref.kode_dapodik,
                            nama_mapel_dapodik: ref.nama_baku,
                            nama_mapel: formMapel.nama_mapel.trim()
                              ? formMapel.nama_mapel
                              : ref.nama_baku,
                          });
                        }}
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      >
                        <option value="">
                          — Pilih mata pelajaran baku Kemendikdasmen —
                        </option>
                        {daftarReferensiMapelDapodik(
                          unitList.find(
                            (u) => String(u.id_unit) === formMapel.id_unit,
                          )?.jenjang
                            ? String(
                                unitList.find(
                                  (u) =>
                                    String(u.id_unit) === formMapel.id_unit,
                                )?.jenjang,
                              )
                            : null,
                        ).map((ref) => (
                          <option
                            key={ref.kode_dapodik}
                            value={ref.kode_dapodik}
                          >
                            {ref.kode_dapodik} — {ref.nama_baku}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label
                        htmlFor="map-nama-dapodik"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Nama Baku Dapodik (Opsional)
                      </label>
                      <input
                        id="map-nama-dapodik"
                        type="text"
                        maxLength={120}
                        value={formMapel.nama_mapel_dapodik ?? ""}
                        onChange={(e) =>
                          setFormMapel({
                            ...formMapel,
                            nama_mapel_dapodik: e.target.value,
                          })
                        }
                        placeholder="cth: Pendidikan Pancasila"
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="map-dapodik"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Kode Mapel Dapodik (Opsional)
                      </label>
                      <input
                        id="map-dapodik"
                        type="text"
                        maxLength={40}
                        value={formMapel.kode_mapel_dapodik ?? ""}
                        onChange={(e) =>
                          setFormMapel({
                            ...formMapel,
                            kode_mapel_dapodik: e.target.value,
                          })
                        }
                        placeholder="cth: 4001"
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="map-urutan-rapor"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Urutan Cetak Rapor
                      </label>
                      <input
                        id="map-urutan-rapor"
                        type="number"
                        min={0}
                        max={999}
                        value={formMapel.urutan_cetak_rapor ?? 0}
                        onChange={(e) =>
                          setFormMapel({
                            ...formMapel,
                            urutan_cetak_rapor: Number(e.target.value) || 0,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      />
                    </div>
                  </div>
                </>
              ) : null}

              {modalType === "penugasan" ? (
                formPenugasan.id_penugasan ? (
                  <>
                    <div>
                      <label
                        htmlFor="pen-edit-ta"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Tahun Ajaran
                      </label>
                      <PilihCari
                        id="pen-edit-ta"
                        value={formPenugasan.id_tahun_ajaran}
                        onChange={(e) => {
                          const nextTa = e.target.value;
                          setFormPenugasan({
                            ...formPenugasan,
                            id_tahun_ajaran: nextTa,
                            id_rombel: "",
                          });
                          if (nextTa) {
                            void getDaftarRombel(nextTa)
                              .then((rows) => setRombelModalPenugasan(rows))
                              .catch(() => setRombelModalPenugasan([]));
                          } else {
                            setRombelModalPenugasan([]);
                          }
                        }}
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      >
                        {tahunAjaranList.map((ta) => (
                          <option
                            key={String(ta.id_tahun_ajaran)}
                            value={String(ta.id_tahun_ajaran)}
                            className="bg-slate-900 text-slate-100"
                          >
                            {String(ta.nama_tahun)} ({String(ta.semester)})
                          </option>
                        ))}
                      </PilihCari>
                    </div>
                    <div>
                      <label
                        htmlFor="pen-edit-rombel"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Rombel / Kelas
                      </label>
                      <PilihCari
                        id="pen-edit-rombel"
                        value={formPenugasan.id_rombel}
                        onChange={(e) =>
                          setFormPenugasan({
                            ...formPenugasan,
                            id_rombel: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      >
                        <option
                          value=""
                          className="bg-slate-900 text-slate-100"
                        >
                          -- Pilih Rombel --
                        </option>
                        {rombelModalPenugasan.map((rom) => (
                          <option
                            key={String(rom.id_rombel)}
                            value={String(rom.id_rombel)}
                            className="bg-slate-900 text-slate-100"
                          >
                            {String(rom.nama_rombel)}
                          </option>
                        ))}
                      </PilihCari>
                    </div>
                    <div>
                      <label
                        htmlFor="pen-edit-mapel"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Mata Pelajaran
                      </label>
                      <PilihCari
                        id="pen-edit-mapel"
                        value={formPenugasan.id_mapel}
                        onChange={(e) =>
                          setFormPenugasan({
                            ...formPenugasan,
                            id_mapel: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      >
                        <option
                          value=""
                          className="bg-slate-900 text-slate-100"
                        >
                          -- Pilih Mata Pelajaran --
                        </option>
                        {mapelList.map((m) => (
                          <option
                            key={String(m.id_mapel)}
                            value={String(m.id_mapel)}
                            className="bg-slate-900 text-slate-100"
                          >
                            {String(m.nama_mapel)} ({String(m.beban_jam)} JP)
                          </option>
                        ))}
                      </PilihCari>
                    </div>
                    <div>
                      <label
                        htmlFor="pen-edit-guru"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Guru Pengampu
                      </label>
                      <PilihCari
                        id="pen-edit-guru"
                        value={formPenugasan.id_guru}
                        onChange={(e) =>
                          setFormPenugasan({
                            ...formPenugasan,
                            id_guru: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      >
                        <option
                          value=""
                          className="bg-slate-900 text-slate-100"
                        >
                          -- Pilih Guru --
                        </option>
                        {guruList.map((g) => (
                          <option
                            key={String(g.id_guru)}
                            value={String(g.id_guru)}
                            className="bg-slate-900 text-slate-100"
                          >
                            {String(g.nama)} {g.nip ? `(${String(g.nip)})` : ""}
                          </option>
                        ))}
                      </PilihCari>
                    </div>
                    {bentrokEditPenugasan ? (
                      <div className="rounded-xl border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-xs text-amber-200">
                        Pasangan rombel &amp; mata pelajaran ini sudah diampu
                        oleh <strong>{bentrokEditPenugasan}</strong> pada tahun
                        ajaran yang sama.
                      </div>
                    ) : null}
                    <div className="rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs leading-5 text-slate-400">
                      Perubahan guru pengampu langsung memperbarui hak akses
                      nilai/TP dan spesialisasi guru, tetapi tidak otomatis
                      mengubah slot pada tab Jadwal Mengajar.
                    </div>
                  </>
                ) : (
                  <>
                    <div>
                      <label
                        htmlFor="pen-ta"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Tahun Ajaran
                      </label>
                      <PilihCari
                        id="pen-ta"
                        value={formPenugasan.id_tahun_ajaran}
                        onChange={(e) => {
                          const nextTa = e.target.value;
                          setFormPenugasan({
                            ...formPenugasan,
                            id_tahun_ajaran: nextTa,
                          });
                          setRombelPenugasanDipilih(new Set());
                          if (nextTa) {
                            void getDaftarRombel(nextTa)
                              .then((rows) => setRombelModalPenugasan(rows))
                              .catch(() => setRombelModalPenugasan([]));
                          } else {
                            setRombelModalPenugasan([]);
                          }
                        }}
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      >
                        {tahunAjaranList.map((ta) => (
                          <option
                            key={String(ta.id_tahun_ajaran)}
                            value={String(ta.id_tahun_ajaran)}
                            className="bg-slate-900 text-slate-100"
                          >
                            {String(ta.nama_tahun)} ({String(ta.semester)})
                          </option>
                        ))}
                      </PilihCari>
                    </div>
                    <div>
                      <label
                        htmlFor="pen-guru"
                        className="block text-xs font-semibold text-slate-300"
                      >
                        Guru Pengampu
                      </label>
                      <PilihCari
                        id="pen-guru"
                        value={formPenugasan.id_guru}
                        onChange={(e) =>
                          setFormPenugasan({
                            ...formPenugasan,
                            id_guru: e.target.value,
                          })
                        }
                        className="mt-1 w-full rounded-xl border border-white/10 bg-slate-900 px-3 py-2 text-sm text-slate-100 focus:border-sky-500 focus:outline-none"
                      >
                        {guruList.map((g) => (
                          <option
                            key={String(g.id_guru)}
                            value={String(g.id_guru)}
                            className="bg-slate-900 text-slate-100"
                          >
                            {String(g.nama)} {g.nip ? `(${String(g.nip)})` : ""}
                          </option>
                        ))}
                      </PilihCari>
                    </div>
                    <PilihMapelDropdown
                      id="pen-mapel-banyak"
                      label="Mata Pelajaran (boleh pilih lebih dari satu)"
                      mapelList={mapelList}
                      onChange={setMapelPenugasanDipilih}
                      terpilih={mapelPenugasanDipilih}
                    />
                    <PilihKelasRombelDropdown
                      id="pen-rombel-banyak"
                      label="Kelas & Rombel (boleh lintas jenjang)"
                      onChange={setRombelPenugasanDipilih}
                      pesanKosong="Belum ada rombel pada tahun ajaran yang dipilih."
                      rombelList={rombelModalPenugasan}
                      terpilih={rombelPenugasanDipilih}
                    />
                    {kombinasiPenugasan.totalDipilih > 0 ? (
                      <div className="space-y-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
                        <p>
                          Pratinjau kombinasi:{" "}
                          <strong className="text-sky-300">
                            {kombinasiPenugasan.akanDibuat.length} penugasan
                            baru
                          </strong>{" "}
                          dari {kombinasiPenugasan.totalDipilih} pasangan.
                        </p>
                        {kombinasiPenugasan.sudahSama > 0 ? (
                          <p className="text-slate-400">
                            {kombinasiPenugasan.sudahSama} pasangan sudah
                            ditugaskan ke guru ini (otomatis dilewati).
                          </p>
                        ) : null}
                        {kombinasiPenugasan.bentrokGuruLain.length > 0 ? (
                          <p className="text-amber-300">
                            {kombinasiPenugasan.bentrokGuruLain.length} pasangan
                            sudah diampu guru lain pada tahun ajaran ini (tidak
                            akan ditimpa).
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </>
                )
              ) : null}

              <div className="mt-4 flex items-center justify-end gap-2 border-t border-white/10 pt-4">
                <button
                  type="button"
                  onClick={() => setModalType(null)}
                  className="rounded-xl border border-white/10 px-4 py-2 text-sm font-semibold text-slate-300 hover:bg-white/5"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={
                    saving ||
                    (isMassalRombelActive &&
                      (massalEval.aktifBaru.length === 0 ||
                        massalEval.melebihiBatasAktif))
                  }
                  className="rounded-xl bg-sky-700 px-5 py-2 text-sm font-bold text-on-accent shadow-lg shadow-sky-500/20 hover:bg-sky-600 disabled:opacity-50"
                >
                  {saving
                    ? "Menyimpan..."
                    : isMassalRombelActive
                      ? `Simpan ${massalEval.aktifBaru.length} Rombel`
                      : "Simpan"}
                </button>
              </div>
            </form>
          </Modal>
        ) : null}
      </div>
      {dialogKonfirmasi}
    </AppShell>
  );
}
