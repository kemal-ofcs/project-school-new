"use client";

import { redirect } from "next/navigation";
import {
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { AppShell } from "@/components/AppShell";
import { AksiBarisPenilaian } from "@/components/nilai/AksiBarisPenilaian";
import {
  filterKontekstualUntukTab,
  jumlahFilterAktif,
  type ModeSumatif,
  type SubTabPenilaian,
  type TabNilai,
} from "@/components/nilai/aturanNavigasiNilai";
import { DeskripsiCapaianPanel } from "@/components/nilai/DeskripsiCapaianPanel";
import { FormatifTpPanel } from "@/components/nilai/FormatifTpPanel";
import { GridSumatifSpreadsheet } from "@/components/nilai/GridSumatifSpreadsheet";
import { JembatanEraporWorkspace } from "@/components/nilai/JembatanEraporWorkspace";
import { KokurikulerWorkspace } from "@/components/nilai/KokurikulerWorkspace";
import { MasterTpWorkspace } from "@/components/nilai/MasterTpWorkspace";
import { NavigasiNilai } from "@/components/nilai/NavigasiNilai";
import { NonIntrakurikulerWorkspace } from "@/components/nilai/NonIntrakurikulerWorkspace";
import { PengaturanNilai } from "@/components/nilai/PengaturanNilai";
import { PilihKelasRombelDropdown } from "@/components/nilai/PilihKelasRombelDropdown";
import { RekapNilai } from "@/components/nilai/RekapNilai";
import { RekapWaliWorkspace } from "@/components/nilai/RekapWaliWorkspace";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { PilihCari } from "@/components/ui/PilihCari";
import { formatTanggalOperasional } from "@/lib/attendance/time-policy";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import {
  getDaftarMapel,
  getDaftarPenugasanGuru,
  getDaftarRombel,
  getDaftarTahunAjaran,
} from "@/lib/gateways/academic";
import {
  daftarMasterTp,
  daftarPenilaian,
  getKonfigurasiNilai,
  getPenilaian,
  hapusPenilaian,
  type JenisNilaiItem,
  type MasterTpItem,
  type PenilaianDetail,
  type PenilaianItem,
  type PeranKurikulum,
  simpanNilai,
  simpanPenilaian,
} from "@/lib/gateways/grades";
import { getDaftarSiswa } from "@/lib/gateways/student";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import { turunkanPeranKurikulum } from "@/lib/validations/intrakurikuler";
import { idJenisEfektif } from "@/lib/validations/nilai-akhir";
import {
  apakahPenilaianDalamCakupan,
  diagnostikKosongPenilaian,
  filterMapelUntukPenilaian,
  filterRombelFilterPenilaian,
  filterRombelSasaranPenilaian,
  filterRombelUntukTahunAjaran,
  type GagalRombelPenilaian,
  hitungKuotaBobotJenis,
  pilihTahunAjaranAwal,
  ringkasHasilPenilaianBanyak,
  saranBobotAwal,
  susunSasaranRombelPenilaian,
} from "@/lib/validations/penilaian-rombel";
import {
  BATAS_DAFTAR_PENILAIAN,
  SEMESTER_LIST,
  type Semester,
} from "@/types/grades";

interface Opsi {
  id: string;
  nama: string;
}

const DRAFT_KOSONG = {
  id_jenis: "",
  peran_kurikulum: "sumatif_lm" as PeranKurikulum,
  nama_penilaian: "",
  tanggal: formatTanggalOperasional(Date.now()),
  bobot: 100,
  nilai_maks: 100,
};

export default function NilaiPage() {
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();
  const id = useId();

  const [galat, setGalat] = useState<string | null>(null);
  const [kabar, setKabar] = useState<string | null>(null);
  const [memuat, setMemuat] = useState(false);

  const [tahunAjaran, setTahunAjaran] = useState<Opsi[]>([]);
  const [rombelRows, setRombelRows] = useState<Record<string, unknown>[]>([]);
  const [penugasanRows, setPenugasanRows] = useState<Record<string, unknown>[]>(
    [],
  );
  const [mapel, setMapel] = useState<Opsi[]>([]);

  const [idTahunAjaran, setIdTahunAjaran] = useState("");
  const [semester, setSemester] = useState<Semester>("Ganjil");
  const [idRombel, setIdRombel] = useState("");
  const [idMapel, setIdMapel] = useState("");
  const [jenis, setJenis] = useState("");
  const [daftarJenis, setDaftarJenis] = useState<JenisNilaiItem[]>([]);
  const [unitList, setUnitList] = useState<
    Array<{ id_unit: string; nama_unit: string; jenjang: string | null }>
  >([]);
  const [unitConfigs, setUnitConfigs] = useState<
    Array<{ id_unit: string; tampil_fisik_sd: number }>
  >([]);
  const [siswaRombel, setSiswaRombel] = useState<
    Array<{ id_siswa: string; nama_lengkap: string; nis?: string | null }>
  >([]);
  const [tab, setTab] = useState<TabNilai>("penilaian");
  const [subTabPenilaian, setSubTabPenilaian] =
    useState<SubTabPenilaian>("sumatif");
  const [modeSumatif, setModeSumatif] = useState<ModeSumatif>("daftar");
  const [draftTpIds, setDraftTpIds] = useState<string[]>([]);
  const [opsiTpModal, setOpsiTpModal] = useState<MasterTpItem[]>([]);

  const [penilaian, setPenilaian] = useState<PenilaianItem[]>([]);
  const [penilaianKuota, setPenilaianKuota] = useState<PenilaianItem[]>([]);
  const [penilaianSemuaRombel, setPenilaianSemuaRombel] = useState<
    PenilaianItem[]
  >([]);
  const [detail, setDetail] = useState<PenilaianDetail | null>(null);
  const [skor, setSkor] = useState<Record<string, string>>({});
  const [cari, setCari] = useState("");
  const [modalBaru, setModalBaru] = useState(false);
  const [editPenilaian, setEditPenilaian] = useState<PenilaianItem | null>(
    null,
  );
  const [draft, setDraft] = useState(DRAFT_KOSONG);
  const [rombelSasaran, setRombelSasaran] = useState<Set<string>>(new Set());
  const [sudahMuatAwal, setSudahMuatAwal] = useState(false);

  const bisaSemuaGuru = hasPermission(user, "grades.manage_all");
  const bolehKelola = hasPermission(user, "grades.manage");
  const bolehHapus = hasPermission(user, "grades.delete");
  const cakupanSemua = bisaSemuaGuru || !bolehKelola;
  const idGuruAkun = (user?.idKaryawan ?? "").trim();

  const rombelAktifRows = useMemo(
    () => filterRombelUntukTahunAjaran(rombelRows, idTahunAjaran),
    [rombelRows, idTahunAjaran],
  );

  const mapelTersaring = useMemo(
    () =>
      filterMapelUntukPenilaian({
        mapelList: mapel.map((m) => ({ id_mapel: m.id, nama: m.nama })),
        assignments: penugasanRows,
        idTahunAjaran,
        idRombel: "",
        idGuruAkun,
        semuaGuru: cakupanSemua,
      }).map((m) => ({ id: m.id_mapel, nama: m.nama })),
    [mapel, penugasanRows, idTahunAjaran, idGuruAkun, cakupanSemua],
  );

  const rombelTersaringRows = useMemo(
    () =>
      filterRombelFilterPenilaian({
        rombelAktifRows,
        assignments: penugasanRows,
        idTahunAjaran,
        idMapel,
        idGuruAkun,
        semuaGuru: cakupanSemua,
      }),
    [
      rombelAktifRows,
      penugasanRows,
      idTahunAjaran,
      idMapel,
      idGuruAkun,
      cakupanSemua,
    ],
  );

  const rombel = useMemo<Opsi[]>(
    () =>
      rombelTersaringRows.map((row) => ({
        id: String(row.id_rombel ?? ""),
        nama: String(row.nama_rombel ?? ""),
      })),
    [rombelTersaringRows],
  );

  useEffect(() => {
    if (!sudahMuatAwal) return;
    if (idMapel && !mapelTersaring.some((m) => m.id === idMapel)) {
      setIdMapel("");
      return;
    }
    if (!cakupanSemua && !idMapel && mapelTersaring.length === 1) {
      setIdMapel(mapelTersaring[0].id);
    }
  }, [sudahMuatAwal, idMapel, mapelTersaring, cakupanSemua]);

  useEffect(() => {
    if (!idRombel || !sudahMuatAwal) return;
    const ada = rombelTersaringRows.some(
      (r) => String(r.id_rombel ?? "") === idRombel,
    );
    if (!ada) setIdRombel("");
  }, [idRombel, rombelTersaringRows, sudahMuatAwal]);

  const jumlahPenugasanTahunIni = useMemo(() => {
    if (!idGuruAkun) return 0;
    const ta = idTahunAjaran.trim();
    return penugasanRows.filter((row) => {
      if (String(row.id_guru ?? "").trim() !== idGuruAkun) return false;
      const tugasTa = String(row.id_tahun_ajaran ?? "").trim();
      return !ta || !tugasTa || tugasTa === ta;
    }).length;
  }, [penugasanRows, idGuruAkun, idTahunAjaran]);

  const pesanDiagnostikKosong = useMemo(
    () =>
      diagnostikKosongPenilaian({
        semuaGuru: cakupanSemua,
        idGuruAkun,
        jumlahPenugasanTahunIni,
        jumlahRombelTahunIni: rombelAktifRows.length,
        namaMapelTerpilih: mapel.find((m) => m.id === idMapel)?.nama,
      }),
    [
      cakupanSemua,
      idGuruAkun,
      jumlahPenugasanTahunIni,
      rombelAktifRows.length,
      mapel,
      idMapel,
    ],
  );

  const kandidatRombelModal = useMemo(
    () =>
      filterRombelSasaranPenilaian({
        rombelList: rombelRows,
        assignments: penugasanRows,
        idTahunAjaran,
        idMapel,
        idGuruAkun,
        semuaGuru: bisaSemuaGuru,
      }),
    [
      rombelRows,
      penugasanRows,
      idTahunAjaran,
      idMapel,
      idGuruAkun,
      bisaSemuaGuru,
    ],
  );

  const rombelSasaranAktif = useMemo(() => {
    const sah = new Set(
      kandidatRombelModal.map((r) => String(r.id_rombel ?? "")),
    );
    const terpilih = [...rombelSasaran].filter((idRom) => sah.has(idRom));
    return susunSasaranRombelPenilaian(
      idRombel && terpilih.includes(idRombel) ? idRombel : "",
      terpilih,
    );
  }, [kandidatRombelModal, rombelSasaran, idRombel]);

  /**
   * Penjaga klik ganda (aturan 5, ditegakkan `audit:ui-guard`).
   * Pakai `useRef` agar dua klik cepat tidak mengirim batch outbox duplikat.
   */
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    if (authLoading || !isAuthenticated) return;
    Promise.all([
      getDaftarTahunAjaran(),
      getDaftarRombel(),
      getDaftarMapel(),
      getDaftarPenugasanGuru().catch(() => [] as Record<string, unknown>[]),
    ])
      .then(([ta, rb, mp, penugasan]) => {
        const petakan = (rows: unknown[], idKey: string, namaKey: string) =>
          (rows as Record<string, unknown>[]).map((row) => ({
            id: String(row[idKey] ?? ""),
            nama: String(row[namaKey] ?? ""),
          }));
        const daftarTa = petakan(
          ta as unknown[],
          "id_tahun_ajaran",
          "nama_tahun",
        );
        setTahunAjaran(daftarTa);
        setRombelRows((rb as Record<string, unknown>[]) ?? []);
        setPenugasanRows((penugasan as Record<string, unknown>[]) ?? []);
        setMapel(petakan(mp as unknown[], "id_mapel", "nama_mapel"));
        const taAwal = pilihTahunAjaranAwal(ta as Record<string, unknown>[]);
        if (taAwal) setIdTahunAjaran(taAwal);
        setSudahMuatAwal(true);
      })
      .catch((error) => {
        setSudahMuatAwal(true);
        // Kegagalan muat daftar akademik ditampilkan karena halaman tidak bisa dipakai tanpanya.
        setGalat(
          error instanceof Error
            ? error.message
            : "Gagal memuat daftar akademik.",
        );
      });
  }, [authLoading, isAuthenticated]);

  const muatJenis = useCallback(async () => {
    try {
      const hasil = await getKonfigurasiNilai();
      setDaftarJenis(hasil.jenis);
      setUnitList(hasil.unit ?? []);
      setUnitConfigs(hasil.unit_configs ?? []);
      const aktif = hasil.jenis.filter((j) => j.is_aktif === 1);
      setDraft((d) =>
        aktif.some((j) => j.id_jenis === d.id_jenis)
          ? d
          : {
              ...d,
              id_jenis:
                (aktif.find((j) => j.id_jenis === "jns-uh") ?? aktif[0])
                  ?.id_jenis ?? "",
            },
      );
    } catch (error) {
      setGalat(
        error instanceof Error
          ? error.message
          : "Gagal memuat jenis penilaian.",
      );
    }
  }, []);

  useEffect(() => {
    if (!authLoading && isAuthenticated) void muatJenis();
  }, [authLoading, isAuthenticated, muatJenis]);

  useEffect(() => {
    if (authLoading || !isAuthenticated || !idRombel) {
      setSiswaRombel([]);
      return;
    }
    getDaftarSiswa(idRombel)
      .then((rows) => {
        setSiswaRombel(
          (rows as Record<string, unknown>[])
            .filter((s) => String(s.status ?? "Aktif") === "Aktif")
            .map((s) => ({
              id_siswa: String(s.id_siswa ?? ""),
              nama_lengkap: String(s.nama_lengkap ?? ""),
              nis: s.nis == null ? null : String(s.nis),
            })),
        );
      })
      .catch((err) => {
        setGalat(
          err instanceof Error
            ? err.message
            : "Gagal memuat daftar siswa rombel.",
        );
      });
  }, [authLoading, isAuthenticated, idRombel]);

  const rombelDipilihMeta = useMemo(() => {
    const row = rombelRows.find((r) => String(r.id_rombel ?? "") === idRombel);
    const idUnit = row?.id_unit ? String(row.id_unit) : null;
    const fase = row?.fase ? String(row.fase) : null;
    const unitMeta = idUnit
      ? unitList.find((u) => u.id_unit === idUnit)
      : undefined;
    const cfgMeta = idUnit
      ? unitConfigs.find((c) => c.id_unit === idUnit)
      : undefined;
    return {
      idUnit,
      fase,
      jenjang: unitMeta?.jenjang ?? null,
      tampilFisikSd: cfgMeta?.tampil_fisik_sd === 1,
    };
  }, [rombelRows, idRombel, unitList, unitConfigs]);

  const muatPenilaian = useCallback(async () => {
    if (!idTahunAjaran) {
      setPenilaian([]);
      setPenilaianKuota([]);
      return;
    }
    setMemuat(true);
    setGalat(null);
    try {
      const [hasil, hasilKuota] = await Promise.all([
        daftarPenilaian({
          id_tahun_ajaran: idTahunAjaran,
          semester,
          id_rombel: idRombel || null,
          id_mapel: idMapel || null,
          jenis: jenis || null,
        }),
        idRombel && idMapel
          ? jenis
            ? daftarPenilaian({
                id_tahun_ajaran: idTahunAjaran,
                semester,
                id_rombel: idRombel,
                id_mapel: idMapel,
                jenis: null,
              })
            : Promise.resolve(null)
          : Promise.resolve({ items: [] as PenilaianItem[] }),
      ]);
      setPenilaian(hasil.items);
      if (idRombel && idMapel) {
        setPenilaianKuota(hasilKuota ? hasilKuota.items : hasil.items);
      } else {
        setPenilaianKuota([]);
      }
    } catch (error) {
      setGalat(
        error instanceof Error
          ? error.message
          : "Gagal memuat daftar penilaian.",
      );
      setPenilaian([]);
      setPenilaianKuota([]);
    } finally {
      setMemuat(false);
    }
  }, [idTahunAjaran, semester, idRombel, idMapel, jenis]);

  useEffect(() => {
    void muatPenilaian();
  }, [muatPenilaian]);

  const rombelAcuanKuota =
    idRombel && rombelSasaranAktif.includes(idRombel)
      ? idRombel
      : (rombelSasaranAktif[0] ?? "");
  const modalRombelId = editPenilaian
    ? editPenilaian.id_rombel
    : rombelAcuanKuota;
  const modalMapelId = editPenilaian ? editPenilaian.id_mapel : idMapel;

  useEffect(() => {
    if (!modalBaru || !idTahunAjaran || !modalMapelId) {
      setPenilaianSemuaRombel([]);
      return;
    }
    const perluMuatUlang =
      Boolean(editPenilaian && editPenilaian.id_mapel !== idMapel) ||
      !editPenilaian;
    if (!perluMuatUlang) {
      setPenilaianSemuaRombel([]);
      return;
    }
    let batal = false;
    daftarPenilaian({
      id_tahun_ajaran: idTahunAjaran,
      semester,
      id_rombel: editPenilaian ? editPenilaian.id_rombel : null,
      id_mapel: modalMapelId,
      jenis: null,
    })
      .then((res) => {
        if (!batal) setPenilaianSemuaRombel(res.items);
      })
      .catch(() => {
        if (!batal) setPenilaianSemuaRombel([]);
      });
    return () => {
      batal = true;
    };
  }, [
    modalBaru,
    idTahunAjaran,
    semester,
    modalMapelId,
    idMapel,
    editPenilaian,
  ]);

  async function bukaDetail(idPenilaian: string) {
    setGalat(null);
    try {
      const hasil = await getPenilaian(idPenilaian);
      setDetail(hasil);
      // String, bukan number: kolom kosong harus bisa dibedakan dari nol.
      setSkor(
        Object.fromEntries(
          hasil.items.map((item) => [
            item.id_siswa,
            item.skor === null ? "" : String(item.skor),
          ]),
        ),
      );
    } catch (error) {
      setGalat(error instanceof Error ? error.message : "Detail gagal dimuat.");
    }
  }

  async function simpanSemuaNilai() {
    if (!detail) return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);

    try {
      await simpanNilai({
        id_penilaian: detail.penilaian.id_penilaian,
        items: detail.items.map((item) => {
          const mentah = (skor[item.id_siswa] ?? "").trim();
          return {
            id_siswa: item.id_siswa,
            // Kolom kosong dikirim sebagai null (belum dinilai), bukan nol.
            skor: mentah === "" ? null : Number(mentah),
          };
        }),
      });
      setKabar("Nilai tersimpan.");
      await muatPenilaian();
      await bukaDetail(detail.penilaian.id_penilaian);
    } catch (error) {
      setGalat(
        error instanceof Error ? error.message : "Nilai gagal disimpan.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  }

  const sumberKuotaModal =
    penilaianSemuaRombel.length > 0 ? penilaianSemuaRombel : penilaianKuota;

  const kuotaModalUtama = useMemo(
    () =>
      hitungKuotaBobotJenis(sumberKuotaModal, {
        idRombel: modalRombelId,
        idJenis: draft.id_jenis,
        kecualiIdPenilaian: editPenilaian?.id_penilaian,
      }),
    [sumberKuotaModal, modalRombelId, draft.id_jenis, editPenilaian],
  );

  const jenisLamaEdit = editPenilaian
    ? (editPenilaian.id_jenis ??
      idJenisEfektif(null, editPenilaian.jenis) ??
      "")
    : "";

  const modeSatuRombelBaru = !editPenilaian && rombelSasaranAktif.length === 1;

  const maksBobotModal =
    editPenilaian &&
    draft.id_jenis === jenisLamaEdit &&
    kuotaModalUtama.terpakaiLain + editPenilaian.bobot > 100
      ? Math.max(kuotaModalUtama.sisa, editPenilaian.bobot)
      : editPenilaian || modeSatuRombelBaru
        ? kuotaModalUtama.sisa
        : 100;

  const sisaKuotaPerRombel = useMemo(() => {
    const map = new Map<string, number>();
    if (editPenilaian || !draft.id_jenis) return map;
    for (const rom of kandidatRombelModal) {
      const targetId = String(rom.id_rombel ?? "").trim();
      if (!targetId) continue;
      const k = hitungKuotaBobotJenis(sumberKuotaModal, {
        idRombel: targetId,
        idJenis: draft.id_jenis,
      });
      map.set(targetId, k.sisa);
    }
    return map;
  }, [editPenilaian, kandidatRombelModal, sumberKuotaModal, draft.id_jenis]);

  const rombelTambahanKurangKuota = useMemo(() => {
    if (editPenilaian || rombelSasaranAktif.length === 0) return [];
    return rombelSasaranAktif
      .map((targetId) => {
        const sisa = sisaKuotaPerRombel.get(targetId) ?? 100;
        const nama = rombel.find((r) => r.id === targetId)?.nama ?? targetId;
        return { id: targetId, nama, sisa };
      })
      .filter((item) => item.sisa < draft.bobot);
  }, [
    editPenilaian,
    rombelSasaranAktif,
    sisaKuotaPerRombel,
    draft.bobot,
    rombel,
  ]);

  const ringkasanKuotaStrip = useMemo(() => {
    if (!idRombel || !idMapel) return [];
    const adaPenilaian = new Set(
      penilaianKuota.map(
        (p) => p.id_jenis ?? idJenisEfektif(null, p.jenis) ?? "",
      ),
    );
    return daftarJenis
      .filter(
        (j) =>
          (j.is_aktif === 1 && j.bobot > 0) || adaPenilaian.has(j.id_jenis),
      )
      .map((j) => {
        const k = hitungKuotaBobotJenis(penilaianKuota, {
          idRombel,
          idJenis: j.id_jenis,
        });
        return {
          id_jenis: j.id_jenis,
          nama: j.nama,
          terpakai: k.terpakaiLain,
          sisa: k.sisa,
        };
      });
  }, [idRombel, idMapel, daftarJenis, penilaianKuota]);

  function bukaModalBaru() {
    const aktif = daftarJenis.filter((j) => j.is_aktif === 1);
    const idJenisAwal =
      (aktif.some((j) => j.id_jenis === draft.id_jenis)
        ? draft.id_jenis
        : (aktif.find((j) => j.id_jenis === "jns-uh") ?? aktif[0])?.id_jenis) ??
      "";
    const kuotaAwal = idRombel
      ? hitungKuotaBobotJenis(penilaianKuota, {
          idRombel,
          idJenis: idJenisAwal,
        })
      : null;
    setEditPenilaian(null);
    setRombelSasaran(idRombel ? new Set([idRombel]) : new Set());
    setDraft({
      ...DRAFT_KOSONG,
      tanggal: formatTanggalOperasional(Date.now()),
      id_jenis: idJenisAwal,
      peran_kurikulum: turunkanPeranKurikulum(null, idJenisAwal),
      bobot: kuotaAwal ? saranBobotAwal(kuotaAwal.sisa) : 100,
    });
    setDraftTpIds([]);
    if (idTahunAjaran && idMapel) {
      void daftarMasterTp({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_mapel: idMapel,
        hanya_aktif: true,
      })
        .then((res) => setOpsiTpModal(res.items))
        .catch(() => setOpsiTpModal([]));
    } else {
      setOpsiTpModal([]);
    }
    setModalBaru(true);
  }

  function bukaModalUbah(item: PenilaianItem) {
    const idJenisItem =
      item.id_jenis ?? idJenisEfektif(null, item.jenis) ?? draft.id_jenis;
    setEditPenilaian(item);
    setRombelSasaran(new Set());
    setDraft({
      id_jenis: idJenisItem,
      peran_kurikulum:
        item.peran_kurikulum ?? turunkanPeranKurikulum(null, idJenisItem),
      nama_penilaian: item.nama_penilaian,
      tanggal: item.tanggal,
      bobot: item.bobot,
      nilai_maks: item.nilai_maks,
    });
    setDraftTpIds(item.tp_ids ?? []);
    void daftarMasterTp({
      id_tahun_ajaran: item.id_tahun_ajaran,
      semester: item.semester,
      id_mapel: item.id_mapel,
      hanya_aktif: true,
    })
      .then((res) => setOpsiTpModal(res.items))
      .catch(() => setOpsiTpModal([]));
    setModalBaru(true);
  }

  async function buatPenilaian(peristiwa: React.FormEvent<HTMLFormElement>) {
    peristiwa.preventDefault();
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);

    try {
      const idGuruSimpan =
        idGuruAkun ||
        (bisaSemuaGuru ? String(user?.username ?? "").trim() : "");

      if (editPenilaian) {
        await simpanPenilaian({
          id_penilaian: editPenilaian.id_penilaian,
          id_tahun_ajaran: editPenilaian.id_tahun_ajaran,
          semester: editPenilaian.semester,
          id_rombel: editPenilaian.id_rombel,
          id_mapel: editPenilaian.id_mapel,
          id_guru: bisaSemuaGuru ? editPenilaian.id_guru : idGuruSimpan,
          id_jenis: draft.id_jenis,
          peran_kurikulum: draft.peran_kurikulum,
          tp_ids: draftTpIds,
          nama_penilaian: draft.nama_penilaian,
          tanggal: draft.tanggal,
          bobot: draft.bobot,
          nilai_maks: draft.nilai_maks,
        });
        setKabar("Penilaian diperbarui.");
        setModalBaru(false);
        setEditPenilaian(null);
        await muatPenilaian();
        if (detail?.penilaian.id_penilaian === editPenilaian.id_penilaian) {
          await bukaDetail(editPenilaian.id_penilaian);
        }
        return;
      }

      const sasaran = susunSasaranRombelPenilaian(
        idRombel && rombelSasaranAktif.includes(idRombel) ? idRombel : "",
        rombelSasaranAktif,
      );
      if (sasaran.length === 0) {
        setGalat("Pilih minimal satu rombel sasaran.");
        return;
      }
      const gagal: GagalRombelPenilaian[] = [];
      for (const targetRombel of sasaran) {
        try {
          await simpanPenilaian({
            id_tahun_ajaran: idTahunAjaran,
            semester,
            id_rombel: targetRombel,
            id_mapel: idMapel,
            id_guru: idGuruSimpan,
            id_jenis: draft.id_jenis,
            peran_kurikulum: draft.peran_kurikulum,
            tp_ids: draftTpIds,
            nama_penilaian: draft.nama_penilaian,
            tanggal: draft.tanggal,
            bobot: draft.bobot,
            nilai_maks: draft.nilai_maks,
          });
        } catch (error) {
          const namaRombel =
            rombel.find((r) => r.id === targetRombel)?.nama ?? targetRombel;
          gagal.push({
            namaRombel,
            alasan:
              error instanceof Error
                ? error.message
                : "Penilaian gagal dibuat.",
          });
        }
      }

      const ringkas = ringkasHasilPenilaianBanyak({
        total: sasaran.length,
        gagal,
      });
      if (ringkas.status === "semua_gagal") {
        setGalat(ringkas.pesan);
        return;
      }
      if (ringkas.status === "sebagian_berhasil") {
        setGalat(ringkas.pesan);
      } else {
        setKabar(ringkas.pesan);
      }
      setModalBaru(false);
      setRombelSasaran(new Set());
      setDraft((d) => ({ ...DRAFT_KOSONG, id_jenis: d.id_jenis }));
      await muatPenilaian();
    } catch (error) {
      setGalat(
        error instanceof Error ? error.message : "Penilaian gagal disimpan.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function hapus(item: PenilaianItem) {
    const setuju = await konfirmasi({
      title: "Hapus penilaian ini?",
      description: (
        <>
          Skor <strong>seluruh kelas</strong> untuk penilaian{" "}
          <strong>{item.nama_penilaian}</strong> ikut terhapus permanen. Tidak
          ada jalan memulihkannya selain menilai ulang satu per satu.
        </>
      ),
      preserved: "Penilaian lain pada mata pelajaran ini tidak terpengaruh.",
      confirmLabel: "Hapus permanen",
      tone: "danger",
    });
    if (!setuju) return;

    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);
    try {
      await hapusPenilaian(item.id_penilaian);
      setKabar("Penilaian dihapus.");
      setDetail(null);
      await muatPenilaian();
    } catch (error) {
      setGalat(
        error instanceof Error ? error.message : "Penilaian gagal dihapus.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  }

  if (authLoading) {
    return (
      <AppShell>
        <p className="text-slate-400 text-sm">Memuat…</p>
      </AppShell>
    );
  }

  if (!isAuthenticated) {
    redirect("/login");
  }

  if (!canAccessArea(user, "nilai")) {
    redirect("/forbidden");
  }

  const semuaRombel = !idRombel;
  const tampilBannerCakupan =
    !cakupanSemua &&
    sudahMuatAwal &&
    (!idGuruAkun || (Boolean(idTahunAjaran) && jumlahPenugasanTahunIni === 0));

  // Pencarian hanya menyaring TAMPILAN. "Simpan nilai" tetap mengirim seluruh
  // roster dari `detail.items`; mengirim baris yang tampil saja akan
  // mengosongkan skor anak yang sedang tersaring keluar.
  const kataCari = cari.trim().toLowerCase();
  const barisSkor = (detail?.items ?? []).filter(
    (item) =>
      !kataCari ||
      item.nama_lengkap.toLowerCase().includes(kataCari) ||
      item.nis.toLowerCase().includes(kataCari),
  );

  return (
    <AppShell>
      <div className="space-y-6">
        <PageHeader
          actions={
            tab === "penilaian" && bolehKelola && idTahunAjaran && idMapel ? (
              <button
                className="rounded-xl bg-sky-700 px-4 py-2 font-semibold text-on-accent text-sm shadow-sm transition hover:bg-sky-600"
                onClick={bukaModalBaru}
                type="button"
              >
                Penilaian Baru
              </button>
            ) : null
          }
          description="Mencatat penilaian dan menginput nilai siswa per mata pelajaran. Data nilai ikut sinkronisasi, sehingga halaman ini bekerja penuh tanpa jaringan."
          eyebrow="Akademik"
          title="Nilai Akademik"
        />

        {galat ? (
          <FeedbackBanner onDismiss={() => setGalat(null)} tone="error">
            {galat}
          </FeedbackBanner>
        ) : null}
        {kabar ? (
          <FeedbackBanner onDismiss={() => setKabar(null)} tone="success">
            {kabar}
          </FeedbackBanner>
        ) : null}
        {tampilBannerCakupan ? (
          <output className="block rounded-xl border border-amber-500/40 bg-amber-950/40 px-4 py-3 text-amber-200 text-sm">
            {pesanDiagnostikKosong}
          </output>
        ) : null}

        <NavigasiNilai onPilihTab={setTab} tabAktif={tab} />

        {(() => {
          const filterAktif = filterKontekstualUntukTab(
            tab,
            subTabPenilaian,
            modeSumatif,
          );
          const jumlahFilter = jumlahFilterAktif(filterAktif);
          if (jumlahFilter === 0) return null;
          const gridClass =
            jumlahFilter === 5
              ? "sm:grid-cols-3 lg:grid-cols-5"
              : jumlahFilter === 4
                ? "sm:grid-cols-2 lg:grid-cols-4"
                : "sm:grid-cols-3";
          return (
            <section
              aria-label="Filter nilai kontekstual"
              className={`grid gap-3 rounded-xl border border-white/10 bg-slate-900/95 p-4 ${gridClass}`}
            >
              {filterAktif.tahunAjaran ? (
                <div>
                  <label
                    className="block text-slate-400 text-xs"
                    htmlFor={`${id}-ta`}
                  >
                    Tahun ajaran
                  </label>
                  <PilihCari
                    className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
                    id={`${id}-ta`}
                    onChange={(e) => setIdTahunAjaran(e.target.value)}
                    value={idTahunAjaran}
                  >
                    <option value="">Pilih tahun ajaran</option>
                    {tahunAjaran.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nama}
                      </option>
                    ))}
                  </PilihCari>
                </div>
              ) : null}
              {filterAktif.semester ? (
                <div>
                  <label
                    className="block text-slate-400 text-xs"
                    htmlFor={`${id}-semester`}
                  >
                    Semester
                  </label>
                  <select
                    className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
                    id={`${id}-semester`}
                    onChange={(e) => setSemester(e.target.value as Semester)}
                    value={semester}
                  >
                    {SEMESTER_LIST.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              {filterAktif.rombel ? (
                <div>
                  <label
                    className="block text-slate-400 text-xs"
                    htmlFor={`${id}-rombel`}
                  >
                    Rombel
                  </label>
                  <PilihCari
                    className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
                    id={`${id}-rombel`}
                    onChange={(e) => setIdRombel(e.target.value)}
                    value={idRombel}
                  >
                    <option value="">Semua rombel</option>
                    {rombel.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nama}
                      </option>
                    ))}
                  </PilihCari>
                </div>
              ) : null}
              {filterAktif.mapel ? (
                <div>
                  <label
                    className="block text-slate-400 text-xs"
                    htmlFor={`${id}-mapel`}
                  >
                    Mata pelajaran
                  </label>
                  <PilihCari
                    className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
                    id={`${id}-mapel`}
                    onChange={(e) => setIdMapel(e.target.value)}
                    value={idMapel}
                  >
                    <option value="">Semua mata pelajaran</option>
                    {mapelTersaring.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.nama}
                      </option>
                    ))}
                  </PilihCari>
                </div>
              ) : null}
              {filterAktif.jenisPenilaian ? (
                <div>
                  <label
                    className="block text-slate-400 text-xs"
                    htmlFor={`${id}-filter-jenis`}
                  >
                    Jenis penilaian
                  </label>
                  <PilihCari
                    className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
                    id={`${id}-filter-jenis`}
                    onChange={(e) => setJenis(e.target.value)}
                    value={jenis}
                  >
                    <option value="">Semua jenis</option>
                    {daftarJenis.map((item) => (
                      <option key={item.id_jenis} value={item.id_jenis}>
                        {item.nama}
                        {item.is_aktif === 1 ? "" : " (nonaktif)"}
                      </option>
                    ))}
                  </PilihCari>
                </div>
              ) : null}
            </section>
          );
        })()}

        <div
          aria-labelledby={`tab-nilai-${tab}`}
          id="panel-nilai"
          role="tabpanel"
        >
          {tab === "kokurikuler" ? (
            <KokurikulerWorkspace
              bolehKelola={
                hasPermission(user, "grades.cocurricular") ||
                hasPermission(user, "grades.manage_all")
              }
              fase={rombelDipilihMeta.fase}
              idRombel={idRombel}
              idTahunAjaran={idTahunAjaran}
              idUnit={rombelDipilihMeta.idUnit}
              onBerubah={(pesan) => setKabar(pesan)}
              semester={semester}
            />
          ) : tab === "non-intra" ? (
            <NonIntrakurikulerWorkspace
              bolehEkskul={
                hasPermission(user, "grades.extracurricular") ||
                hasPermission(user, "grades.manage_all")
              }
              bolehFisik={
                hasPermission(user, "grades.homeroom") ||
                hasPermission(user, "grades.manage_all")
              }
              bolehPkl={
                hasPermission(user, "grades.pkl") ||
                hasPermission(user, "grades.manage_all")
              }
              bolehPrestasi={
                hasPermission(user, "grades.extracurricular") ||
                hasPermission(user, "grades.homeroom") ||
                hasPermission(user, "grades.manage_all")
              }
              bolehTarikUks={hasPermission(user, "uks.view")}
              idRombel={idRombel}
              idTahunAjaran={idTahunAjaran}
              idUnit={rombelDipilihMeta.idUnit}
              jenjang={rombelDipilihMeta.jenjang}
              semester={semester}
              siswaList={siswaRombel}
              tampilFisikSd={rombelDipilihMeta.tampilFisikSd}
            />
          ) : tab === "rekap-wali" ? (
            <RekapWaliWorkspace
              bolehBacaBk={hasPermission(user, "counseling.view")}
              bolehFreeze={hasPermission(user, "grades.freeze")}
              bolehPublish={hasPermission(user, "grades.publish")}
              bolehUnfreeze={
                Boolean(user?.isSuperadmin) &&
                hasPermission(user, "grades.unfreeze")
              }
              bolehWali={
                hasPermission(user, "grades.homeroom") ||
                hasPermission(user, "grades.manage_all")
              }
              idRombel={idRombel}
              idTahunAjaran={idTahunAjaran}
              semester={semester}
            />
          ) : tab === "jembatan-erapor" ? (
            <JembatanEraporWorkspace
              bolehAturMapper={
                Boolean(user?.isSuperadmin) &&
                hasPermission(user, "grades.erapor_mapper")
              }
              bolehPublish={hasPermission(user, "grades.publish")}
              idRombel={idRombel}
              idTahunAjaran={idTahunAjaran}
              semester={semester}
            />
          ) : tab === "master-tp" ? (
            <MasterTpWorkspace
              bolehKelola={
                hasPermission(user, "grades.manage") ||
                hasPermission(user, "grades.configure")
              }
              idMapel={idMapel}
              idTahunAjaran={idTahunAjaran}
              mapelList={mapel}
              onBerubah={(pesan) => setKabar(pesan)}
              semester={semester}
              tahunAjaranList={tahunAjaran}
            />
          ) : tab === "rekap" ? (
            <RekapNilai
              idMapel={idMapel}
              idRombel={idRombel}
              namaRombel={rombel.find((r) => r.id === idRombel)?.nama ?? ""}
              namaTahun={
                tahunAjaran.find((t) => t.id === idTahunAjaran)?.nama ?? ""
              }
              idTahunAjaran={idTahunAjaran}
              semester={semester}
            />
          ) : tab === "pengaturan" ? (
            <PengaturanNilai
              bolehAtur={hasPermission(user, "grades.configure")}
              onBerubah={(pesan) => {
                setKabar(pesan);
                void muatJenis();
              }}
            />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-0">
                <div
                  aria-label="Sub-bagian penilaian"
                  className="no-scrollbar flex max-w-full items-center gap-1 overflow-x-auto"
                  role="tablist"
                >
                  {(
                    [
                      ["sumatif", "Sumatif"],
                      ["formatif", "Formatif (TP)"],
                      ["deskripsi", "Nilai Akhir & Deskripsi"],
                    ] as const
                  ).map(([kode, label]) => (
                    <button
                      aria-selected={subTabPenilaian === kode}
                      className="nilai-sub-tab min-h-10 shrink-0 px-3.5 py-2 text-sm font-semibold whitespace-nowrap transition"
                      key={kode}
                      onClick={() => setSubTabPenilaian(kode)}
                      role="tab"
                      type="button"
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {subTabPenilaian === "sumatif" ? (
                  <div className="app-segment-track mb-1.5 flex items-center gap-1 rounded-xl p-1">
                    <button
                      aria-pressed={modeSumatif === "daftar"}
                      className="nilai-mode-toggle inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition"
                      onClick={() => setModeSumatif("daftar")}
                      type="button"
                    >
                      <Icon name="document" className="size-3.5 shrink-0" />
                      <span>Mode Daftar</span>
                    </button>
                    <button
                      aria-pressed={modeSumatif === "grid"}
                      className="nilai-mode-toggle inline-flex min-h-8 items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-semibold whitespace-nowrap transition"
                      onClick={() => setModeSumatif("grid")}
                      type="button"
                    >
                      <Icon name="dashboard" className="size-3.5 shrink-0" />
                      <span>Mode Grid Spreadsheet</span>
                    </button>
                  </div>
                ) : null}
              </div>

              {subTabPenilaian === "formatif" ? (
                <FormatifTpPanel
                  bolehKelola={bolehKelola}
                  idMapel={idMapel}
                  idRombel={idRombel}
                  idTahunAjaran={idTahunAjaran}
                  onBerubah={(pesan) => setKabar(pesan)}
                  semester={semester}
                />
              ) : subTabPenilaian === "deskripsi" ? (
                <DeskripsiCapaianPanel
                  bolehKelola={bolehKelola}
                  idMapel={idMapel}
                  idRombel={idRombel}
                  idTahunAjaran={idTahunAjaran}
                  onBerubah={(pesan) => setKabar(pesan)}
                  semester={semester}
                />
              ) : modeSumatif === "grid" ? (
                <GridSumatifSpreadsheet
                  bolehKelola={bolehKelola}
                  idMapel={idMapel}
                  idRombel={idRombel}
                  idTahunAjaran={idTahunAjaran}
                  onBerubah={(pesan) => {
                    setKabar(pesan);
                    void muatPenilaian();
                  }}
                  semester={semester}
                  terkunci={false}
                />
              ) : (
                <section className="space-y-3 rounded-xl border border-white/10 bg-slate-900/95 p-4">
                  {ringkasanKuotaStrip.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-2 rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-xs">
                      <span className="font-semibold text-slate-300">
                        Kuota bobot per jenis:
                      </span>
                      {ringkasanKuotaStrip.map((item) => (
                        <span
                          className={`rounded-md border px-2 py-0.5 ${
                            item.terpakai === 100
                              ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300"
                              : item.terpakai > 100
                                ? "border-rose-500/40 bg-rose-500/10 text-rose-300"
                                : "border-white/10 bg-slate-900 text-slate-300"
                          }`}
                          key={item.id_jenis}
                        >
                          {item.nama}: <strong>{item.terpakai}%</strong>/100%
                          {item.terpakai < 100 ? ` (sisa ${item.sisa}%)` : ""}
                        </span>
                      ))}
                    </div>
                  ) : null}
                  {memuat ? (
                    <p className="text-slate-400 text-sm">Memuat penilaian…</p>
                  ) : penilaian.length === 0 ? (
                    <p className="text-slate-400 text-sm">
                      Belum ada penilaian yang cocok dengan filter ini.
                    </p>
                  ) : (
                    <>
                      {/* Mobile Card List */}
                      <div className="space-y-2.5 md:hidden">
                        {penilaian.map((item) => {
                          const dalamCakupan = apakahPenilaianDalamCakupan({
                            idMapel: item.id_mapel,
                            idRombel: item.id_rombel,
                            idTahunAjaran: item.id_tahun_ajaran,
                            assignments: penugasanRows,
                            idGuruAkun,
                            semuaGuru: cakupanSemua,
                          });
                          return (
                            <div
                              className="space-y-2 rounded-xl border border-white/10 bg-slate-950/60 p-3.5"
                              key={item.id_penilaian}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="min-w-0">
                                  <div className="flex flex-wrap items-center gap-1.5">
                                    <span className="text-sm font-semibold text-white">
                                      {item.nama_penilaian}
                                    </span>
                                    {item.id_penilaian.startsWith("pnl-ujn-") ||
                                    (item.catatan ?? "")
                                      .trim()
                                      .startsWith("[Ujian Online]") ? (
                                      <span className="rounded-md border border-sky-500/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                        Ujian Online
                                      </span>
                                    ) : null}
                                  </div>
                                  <p className="mt-0.5 text-xs text-slate-400">
                                    {semuaRombel
                                      ? `${item.nama_rombel} · `
                                      : ""}
                                    {item.nama_jenis} · Bobot {item.bobot}% ·{" "}
                                    {item.nama_mapel} · {item.tanggal}
                                  </p>
                                </div>
                              </div>
                              <div className="flex items-center justify-between gap-2 border-t border-white/5 pt-2">
                                <span className="text-xs text-slate-300">
                                  {item.jumlah_dinilai}/{item.jumlah_siswa} ·
                                  Rata{" "}
                                  {item.rata_rata === null
                                    ? "—"
                                    : item.rata_rata.toFixed(1)}
                                </span>
                                <AksiBarisPenilaian
                                  namaItem={item.nama_penilaian}
                                  onHapus={
                                    bolehHapus && dalamCakupan
                                      ? () => void hapus(item)
                                      : undefined
                                  }
                                  onInputNilai={() =>
                                    void bukaDetail(item.id_penilaian)
                                  }
                                  onUbah={
                                    bolehKelola && dalamCakupan
                                      ? () => bukaModalUbah(item)
                                      : undefined
                                  }
                                />
                              </div>
                            </div>
                          );
                        })}
                      </div>

                      {/* Desktop Table */}
                      <div className="hidden overflow-x-auto md:block">
                        <table className="w-full text-left text-sm">
                          <thead className="text-slate-400 text-xs uppercase">
                            <tr>
                              <th className="py-2">Tanggal</th>
                              {semuaRombel ? (
                                <th className="py-2">Kelas</th>
                              ) : null}
                              <th className="py-2">Penilaian</th>
                              <th className="py-2">Jenis</th>
                              <th className="py-2">Bobot</th>
                              <th className="py-2">Mapel</th>
                              <th className="py-2">Dinilai</th>
                              <th className="py-2">Rata-rata</th>
                              <th className="py-2">Aksi</th>
                            </tr>
                          </thead>
                          <tbody>
                            {penilaian.map((item) => {
                              const dalamCakupan = apakahPenilaianDalamCakupan({
                                idMapel: item.id_mapel,
                                idRombel: item.id_rombel,
                                idTahunAjaran: item.id_tahun_ajaran,
                                assignments: penugasanRows,
                                idGuruAkun,
                                semuaGuru: cakupanSemua,
                              });
                              return (
                                <tr
                                  className="border-white/5 border-t"
                                  key={item.id_penilaian}
                                >
                                  <td className="py-2 text-slate-400">
                                    {item.tanggal}
                                  </td>
                                  {semuaRombel ? (
                                    <td className="py-2 text-slate-300">
                                      {item.nama_rombel}
                                    </td>
                                  ) : null}
                                  <td className="py-2 text-white">
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span>{item.nama_penilaian}</span>
                                      {item.id_penilaian.startsWith(
                                        "pnl-ujn-",
                                      ) ||
                                      (item.catatan ?? "")
                                        .trim()
                                        .startsWith("[Ujian Online]") ? (
                                        <span className="rounded-md border border-sky-500/30 bg-sky-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-sky-300">
                                          Ujian Online
                                        </span>
                                      ) : null}
                                    </div>
                                  </td>
                                  <td className="py-2 text-slate-400">
                                    {item.nama_jenis}
                                  </td>
                                  <td className="py-2 font-mono text-slate-200">
                                    {item.bobot}%
                                  </td>
                                  <td className="py-2 text-slate-400">
                                    {item.nama_mapel}
                                  </td>
                                  <td className="py-2 text-slate-300">
                                    {item.jumlah_dinilai} / {item.jumlah_siswa}
                                  </td>
                                  <td className="py-2 text-slate-300">
                                    {/* `null` = belum ada satu pun skor. Menampilkan "0"
                              di sini akan membuat kelas yang belum dinilai
                              tampak gagal total. */}
                                    {item.rata_rata === null
                                      ? "—"
                                      : item.rata_rata.toFixed(1)}
                                  </td>
                                  <td className="py-2">
                                    <AksiBarisPenilaian
                                      namaItem={item.nama_penilaian}
                                      onHapus={
                                        bolehHapus && dalamCakupan
                                          ? () => void hapus(item)
                                          : undefined
                                      }
                                      onInputNilai={() =>
                                        void bukaDetail(item.id_penilaian)
                                      }
                                      onUbah={
                                        bolehKelola && dalamCakupan
                                          ? () => bukaModalUbah(item)
                                          : undefined
                                      }
                                    />
                                  </td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                      {penilaian.length >= BATAS_DAFTAR_PENILAIAN ? (
                        <p className="mt-3 text-slate-400 text-xs">
                          Hanya {BATAS_DAFTAR_PENILAIAN} penilaian terbaru yang
                          ditampilkan. Pilih rombel, mata pelajaran, atau jenis
                          untuk mempersempit daftar.
                        </p>
                      ) : null}
                    </>
                  )}
                </section>
              )}
            </div>
          )}
        </div>
      </div>

      <Modal
        isOpen={detail !== null}
        onClose={() => {
          setDetail(null);
          setCari("");
        }}
        title={detail?.penilaian.nama_penilaian ?? "Input Nilai"}
      >
        {detail ? (
          <div className="space-y-4 text-sm">
            <p className="text-slate-400">
              {detail.penilaian.nama_rombel} · {detail.penilaian.nama_mapel} ·
              KKTP {detail.penilaian.kkm} · nilai maksimum{" "}
              {detail.penilaian.nilai_maks}
            </p>
            <p className="text-slate-400 text-xs leading-relaxed">
              Kolom yang dikosongkan berarti belum dinilai, bukan nol. Nilai
              yang sudah diisi dapat dikosongkan kembali bila keliru.
            </p>

            <div>
              <label
                className="block text-slate-400 text-xs"
                htmlFor={`${id}-cari-siswa`}
              >
                Cari peserta didik
              </label>
              <input
                className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-white"
                id={`${id}-cari-siswa`}
                onChange={(e) => setCari(e.target.value)}
                placeholder="Nama atau NIS"
                type="search"
                value={cari}
              />
              <p aria-live="polite" className="mt-1 text-slate-400 text-xs">
                {!kataCari
                  ? null
                  : barisSkor.length === 0
                    ? `Tidak ada peserta didik yang cocok dengan "${cari.trim()}".`
                    : `${barisSkor.length} dari ${detail.items.length} peserta didik`}
              </p>
            </div>

            <div className="max-h-80 overflow-y-auto">
              <table className="w-full text-left">
                <thead className="text-slate-400 text-xs uppercase">
                  <tr>
                    <th className="py-1">Nama</th>
                    <th className="py-1">Nilai</th>
                  </tr>
                </thead>
                <tbody>
                  {barisSkor.map((item) => (
                    <tr className="border-white/5 border-t" key={item.id_siswa}>
                      <td className="py-1 text-white">
                        {item.nama_lengkap}
                        {item.nis ? (
                          <span className="ml-2 text-slate-400 text-xs">
                            {item.nis}
                          </span>
                        ) : null}
                      </td>
                      <td className="py-1">
                        <label
                          className="sr-only"
                          htmlFor={`${id}-skor-${item.id_siswa}`}
                        >
                          Nilai {item.nama_lengkap}
                        </label>
                        <input
                          className="w-24 rounded-md border border-white/10 bg-slate-950 px-2 py-1 text-right text-white disabled:opacity-50"
                          disabled={
                            !bolehKelola ||
                            !apakahPenilaianDalamCakupan({
                              idMapel: detail.penilaian.id_mapel,
                              idRombel: detail.penilaian.id_rombel,
                              idTahunAjaran: detail.penilaian.id_tahun_ajaran,
                              assignments: penugasanRows,
                              idGuruAkun,
                              semuaGuru: cakupanSemua,
                            })
                          }
                          id={`${id}-skor-${item.id_siswa}`}
                          inputMode="decimal"
                          max={detail.penilaian.nilai_maks}
                          min={0}
                          onChange={(e) =>
                            setSkor((sebelumnya) => ({
                              ...sebelumnya,
                              [item.id_siswa]: e.target.value,
                            }))
                          }
                          placeholder="—"
                          type="number"
                          value={skor[item.id_siswa] ?? ""}
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {bolehKelola &&
            apakahPenilaianDalamCakupan({
              idMapel: detail.penilaian.id_mapel,
              idRombel: detail.penilaian.id_rombel,
              idTahunAjaran: detail.penilaian.id_tahun_ajaran,
              assignments: penugasanRows,
              idGuruAkun,
              semuaGuru: cakupanSemua,
            }) ? (
              <button
                className="w-full rounded-lg bg-emerald-500 px-4 py-2 font-semibold text-slate-950"
                data-konfirmasi
                onClick={() => void simpanSemuaNilai()}
                type="button"
              >
                Simpan nilai
              </button>
            ) : null}
          </div>
        ) : null}
      </Modal>

      <Modal
        isOpen={modalBaru}
        onClose={() => {
          setModalBaru(false);
          setEditPenilaian(null);
          setRombelSasaran(new Set());
        }}
        title={editPenilaian ? "Ubah Penilaian" : "Penilaian Baru"}
      >
        <form className="space-y-3 text-sm" onSubmit={buatPenilaian}>
          <div className="rounded-lg border border-white/10 bg-slate-950/60 px-3 py-2 text-xs text-slate-300">
            {editPenilaian ? (
              <>
                Rombel:{" "}
                <strong className="text-white">
                  {editPenilaian.nama_rombel}
                </strong>{" "}
                ·{" "}
              </>
            ) : null}
            Mapel:{" "}
            <strong className="text-white">
              {editPenilaian
                ? editPenilaian.nama_mapel
                : (mapel.find((m) => m.id === idMapel)?.nama ?? "-")}
            </strong>
            {!editPenilaian ? (
              <>
                {" "}
                · Sasaran:{" "}
                <strong className="text-white">
                  {rombelSasaranAktif.length} rombel
                </strong>
              </>
            ) : null}
          </div>
          {!editPenilaian ? (
            <PilihKelasRombelDropdown
              bobotDiminta={draft.bobot}
              id={`${id}-sasaran-rombel`}
              onChange={setRombelSasaran}
              pesanKosong={pesanDiagnostikKosong}
              rombelList={kandidatRombelModal}
              sisaKuotaPerRombel={sisaKuotaPerRombel}
              terpilih={rombelSasaran}
            />
          ) : null}
          <div>
            <label
              className="block text-slate-400 text-xs"
              htmlFor={`${id}-nama-penilaian`}
            >
              Nama penilaian
            </label>
            <input
              className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-white"
              id={`${id}-nama-penilaian`}
              onChange={(e) =>
                setDraft((d) => ({ ...d, nama_penilaian: e.target.value }))
              }
              placeholder="Tugas 1"
              required
              type="text"
              value={draft.nama_penilaian}
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label
                className="block text-slate-400 text-xs"
                htmlFor={`${id}-jenis`}
              >
                Jenis
              </label>
              <PilihCari
                className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-white"
                id={`${id}-jenis`}
                onChange={(e) => {
                  const nextJenis = e.target.value;
                  if (editPenilaian || !modeSatuRombelBaru) {
                    setDraft((d) => ({ ...d, id_jenis: nextJenis }));
                  } else {
                    const kuotaBaru = hitungKuotaBobotJenis(sumberKuotaModal, {
                      idRombel: modalRombelId,
                      idJenis: nextJenis,
                    });
                    setDraft((d) => ({
                      ...d,
                      id_jenis: nextJenis,
                      bobot: saranBobotAwal(kuotaBaru.sisa),
                    }));
                  }
                }}
                required
                value={draft.id_jenis}
              >
                {daftarJenis
                  .filter(
                    (item) =>
                      item.is_aktif === 1 ||
                      (editPenilaian !== null &&
                        item.id_jenis === jenisLamaEdit),
                  )
                  .map((item) => (
                    <option key={item.id_jenis} value={item.id_jenis}>
                      {item.nama}
                      {item.is_aktif === 1 ? "" : " (nonaktif)"}
                    </option>
                  ))}
              </PilihCari>
            </div>
            <div>
              <label
                className="block text-slate-400 text-xs"
                htmlFor={`${id}-tanggal`}
              >
                Tanggal
              </label>
              <input
                className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-white"
                id={`${id}-tanggal`}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, tanggal: e.target.value }))
                }
                required
                type="date"
                value={draft.tanggal}
              />
            </div>
          </div>
          {(() => {
            const namaJenisAktif =
              daftarJenis.find((j) => j.id_jenis === draft.id_jenis)?.nama ??
              "jenis ini";
            const bobotValid =
              Number.isInteger(draft.bobot) &&
              draft.bobot >= 1 &&
              draft.bobot <= maksBobotModal;
            const tampilKuotaTunggal =
              Boolean(editPenilaian) || modeSatuRombelBaru;
            const penuhDanBaru =
              modeSatuRombelBaru && kuotaModalUtama.sisa === 0;
            const semuaKurangKuota =
              !editPenilaian &&
              rombelSasaranAktif.length > 0 &&
              rombelTambahanKurangKuota.length >= rombelSasaranAktif.length;
            return (
              <>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <label
                        className="block text-slate-400 text-xs"
                        htmlFor={`${id}-bobot`}
                      >
                        Bobot (%)
                      </label>
                      {tampilKuotaTunggal ? (
                        <span
                          className={`text-[11px] font-medium ${
                            kuotaModalUtama.sisa === 0
                              ? "text-amber-300"
                              : "text-emerald-300"
                          }`}
                        >
                          Sisa {kuotaModalUtama.sisa}%
                        </span>
                      ) : null}
                    </div>
                    <div className="mt-1 flex items-center gap-1.5">
                      <input
                        className="w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-white"
                        id={`${id}-bobot`}
                        max={Math.max(1, maksBobotModal)}
                        min={1}
                        onChange={(e) =>
                          setDraft((d) => ({
                            ...d,
                            bobot: Number(e.target.value),
                          }))
                        }
                        required
                        type="number"
                        value={draft.bobot || ""}
                      />
                      {tampilKuotaTunggal &&
                      kuotaModalUtama.sisa > 0 &&
                      draft.bobot !== kuotaModalUtama.sisa ? (
                        <button
                          className="shrink-0 rounded-lg border border-sky-500/40 bg-sky-500/15 px-2.5 py-2 text-xs font-medium text-sky-200 hover:bg-sky-500/25"
                          onClick={() =>
                            setDraft((d) => ({
                              ...d,
                              bobot: kuotaModalUtama.sisa,
                            }))
                          }
                          type="button"
                        >
                          Sisa ({kuotaModalUtama.sisa}%)
                        </button>
                      ) : null}
                    </div>
                  </div>
                  <div>
                    <label
                      className="block text-slate-400 text-xs"
                      htmlFor={`${id}-nilai-maks`}
                    >
                      Nilai maksimum
                    </label>
                    <input
                      className="mt-1 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-white"
                      id={`${id}-nilai-maks`}
                      max={1000}
                      min={1}
                      onChange={(e) =>
                        setDraft((d) => ({
                          ...d,
                          nilai_maks: Number(e.target.value),
                        }))
                      }
                      type="number"
                      value={draft.nilai_maks}
                    />
                  </div>
                </div>
                {penuhDanBaru ? (
                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    Kuota bobot <strong>{namaJenisAktif}</strong> sudah penuh{" "}
                    <strong>100%</strong>. Ubah bobot penilaian lain terlebih
                    dahulu atau pilih jenis penilaian lain.
                  </p>
                ) : semuaKurangKuota ? (
                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    Semua rombel terpilih tidak memiliki sisa kuota{" "}
                    <strong>{namaJenisAktif}</strong> yang cukup ({draft.bobot}
                    %). Kecilkan bobot atau pilih jenis lain.
                  </p>
                ) : tampilKuotaTunggal && draft.bobot > maksBobotModal ? (
                  <p className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                    Bobot {draft.bobot}% melebihi sisa kuota (
                    {kuotaModalUtama.sisa}%). Terpakai penilaian lain:{" "}
                    {kuotaModalUtama.terpakaiLain}%.
                  </p>
                ) : bobotValid ? (
                  tampilKuotaTunggal ? (
                    <p className="text-xs text-slate-400">
                      Nilai maksimal ({draft.nilai_maks}) menyumbang maks{" "}
                      <strong className="text-slate-200">{draft.bobot}</strong>{" "}
                      poin ke kolom {namaJenisAktif} (terpakai:{" "}
                      {kuotaModalUtama.terpakaiLain + draft.bobot}% dari 100%,
                      sisa{" "}
                      {Math.max(
                        0,
                        100 - kuotaModalUtama.terpakaiLain - draft.bobot,
                      )}
                      %).
                    </p>
                  ) : (
                    <p className="text-xs text-slate-400">
                      Bobot {draft.bobot}% untuk {namaJenisAktif} akan
                      diterapkan ke setiap rombel terpilih yang sisa kuotanya
                      mencukupi.
                    </p>
                  )
                ) : (
                  <p className="text-xs text-amber-300">
                    Masukkan bobot bulat 1% sampai {maksBobotModal}%.
                  </p>
                )}
                {!editPenilaian &&
                !semuaKurangKuota &&
                rombelTambahanKurangKuota.length > 0 ? (
                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs text-amber-200">
                    Kuota tidak cukup (akan dilewati):{" "}
                    {rombelTambahanKurangKuota
                      .map((item) => `${item.nama} (sisa ${item.sisa}%)`)
                      .join(", ")}
                    .
                  </p>
                ) : null}
              </>
            );
          })()}
          <div className="space-y-2 rounded-lg border border-white/10 bg-slate-950/60 p-3">
            <div>
              <label
                className="block text-slate-300 text-xs"
                htmlFor={`${id}-peran-kurikulum`}
              >
                Peran Kurikulum
              </label>
              <select
                className="mt-1 min-h-11 w-full rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white"
                id={`${id}-peran-kurikulum`}
                onChange={(e) =>
                  setDraft((d) => ({
                    ...d,
                    peran_kurikulum: e.target.value as PeranKurikulum,
                  }))
                }
                value={draft.peran_kurikulum}
              >
                <option value="sumatif_lm">Sumatif Lingkup Materi (LM)</option>
                <option value="sts">Sumatif Tengah Semester (STS)</option>
                <option value="sas">Sumatif Akhir Semester (SAS)</option>
                <option value="lainnya">Lainnya / Non-Kurikulum</option>
              </select>
            </div>
            {opsiTpModal.length > 0 ? (
              <div className="space-y-1">
                <span className="block text-slate-300 text-xs">
                  Tautkan Tujuan Pembelajaran (TP)
                </span>
                <div className="max-h-28 space-y-1 overflow-y-auto rounded border border-white/10 bg-slate-900/70 p-2">
                  {opsiTpModal.map((tp) => {
                    const checked = draftTpIds.includes(tp.id_tp);
                    return (
                      <label
                        className="flex min-h-9 items-start gap-2 text-slate-200 text-xs"
                        htmlFor={`${id}-modal-tp-${tp.id_tp}`}
                        key={tp.id_tp}
                      >
                        <input
                          checked={checked}
                          className="mt-0.5 h-4 w-4 rounded border-white/20 bg-slate-950 text-amber-500"
                          id={`${id}-modal-tp-${tp.id_tp}`}
                          onChange={(e) =>
                            setDraftTpIds((lama) =>
                              e.target.checked
                                ? [...lama, tp.id_tp]
                                : lama.filter((x) => x !== tp.id_tp),
                            )
                          }
                          type="checkbox"
                        />
                        <span>
                          <strong>{tp.kode_tp}</strong> — {tp.rumusan}
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>
          <p className="text-slate-400 text-xs leading-relaxed">
            KKTP diambil dari mata pelajaran dan dibekukan saat penilaian
            dibuat, sehingga perubahan KKTP di kemudian hari tidak mengubah
            penilaian ini.
          </p>
          <button
            className="w-full rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 disabled:opacity-50"
            disabled={
              (!editPenilaian && rombelSasaranAktif.length === 0) ||
              !Number.isInteger(draft.bobot) ||
              draft.bobot < 1 ||
              draft.bobot > maksBobotModal ||
              (modeSatuRombelBaru && kuotaModalUtama.sisa === 0) ||
              (!editPenilaian &&
                rombelSasaranAktif.length > 0 &&
                rombelTambahanKurangKuota.length >= rombelSasaranAktif.length)
            }
            type="submit"
          >
            {editPenilaian
              ? "Simpan perubahan"
              : rombelSasaranAktif.length > 1
                ? `Buat penilaian (${rombelSasaranAktif.length} rombel)`
                : "Buat penilaian"}
          </button>
        </form>
      </Modal>

      {dialogKonfirmasi}
    </AppShell>
  );
}
