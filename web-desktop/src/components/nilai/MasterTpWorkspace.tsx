"use client";

import {
  type FormEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from "react";
import { Modal } from "@/components/ui/Modal";
import { readWorkbookTable, saveWorkbook } from "@/lib/client/xlsx";
import {
  daftarMasterTp,
  getKonfigurasiNilai,
  hapusMasterTp,
  imporMasterTp,
  type MasterTpItem,
  type Semester,
  salinMasterTp,
  simpanMasterTp,
} from "@/lib/gateways/grades";
import { FASE_ROMBEL } from "@/lib/validations/jenjang";
import {
  type BarisImporTpParsed,
  evaluasiPanjangRumusanTp,
  parseBarisImporTp,
} from "@/lib/validations/master-tp";

/**
 * Tab Master Tujuan Pembelajaran (Fase 1C, FR-08..FR-10), dipakai bersama
 * oleh `/nilai` Web/Desktop dan Mobile via `filesToCopy`.
 */

const KOTAK = "rounded-xl border border-white/10 bg-slate-900/95 p-4";
const INPUT =
  "mt-1 w-full min-h-11 rounded-lg border border-white/10 bg-slate-950 px-3 py-2 text-sm text-white focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500";
const TOMBOL_UTAMA =
  "min-h-11 rounded-lg bg-amber-500 px-4 py-2 font-semibold text-slate-950 text-sm disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-300";
const TOMBOL_KEDUA =
  "min-h-11 rounded-lg border border-white/15 px-3 py-2 text-white text-sm disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-sky-500";
const TOMBOL_HAPUS =
  "min-h-11 rounded-lg border border-rose-500/30 bg-rose-500/15 px-3 py-2 text-rose-200 text-sm disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-400";
const GALAT =
  "rounded-lg border border-rose-500/30 bg-rose-500/20 p-3 text-rose-100 text-sm";

function pesanError(error: unknown, cadangan: string): string {
  return error instanceof Error && error.message ? error.message : cadangan;
}

export function MasterTpWorkspace({
  idTahunAjaran,
  semester,
  idMapel,
  tahunAjaranList,
  mapelList,
  bolehKelola,
  onBerubah,
}: {
  idTahunAjaran: string;
  semester: Semester;
  idMapel: string;
  tahunAjaranList: Array<{ id: string; nama: string }>;
  mapelList: Array<{ id: string; nama: string }>;
  bolehKelola: boolean;
  onBerubah?: (pesan: string) => void;
}) {
  const [unitList, setUnitList] = useState<
    Array<{ id_unit: string; nama_unit: string; jenjang: string | null }>
  >([]);
  const [filterUnit, setFilterUnit] = useState("");
  const [filterFase, setFilterFase] = useState("");
  const [tampilkanNonaktif, setTampilkanNonaktif] = useState(false);

  const [items, setItems] = useState<MasterTpItem[]>([]);
  const [memuat, setMemuat] = useState(false);
  const [galat, setGalat] = useState<string | null>(null);

  // Modal Tambah/Sunting TP
  const [modalForm, setModalForm] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [formKode, setFormKode] = useState("");
  const [formRumusan, setFormRumusan] = useState("");
  const [formUnit, setFormUnit] = useState("");
  const [formFase, setFormFase] = useState("");
  const [formTingkat, setFormTingkat] = useState("");
  const [formUrutan, setFormUrutan] = useState("1");
  const [formAktif, setFormAktif] = useState(true);
  const [galatForm, setGalatForm] = useState<string | null>(null);

  // Modal Salin TP
  const [modalSalin, setModalSalin] = useState(false);
  const [sumberTa, setSumberTa] = useState("");
  const [sumberSemester, setSumberSemester] = useState<Semester>("Ganjil");
  const [galatSalin, setGalatSalin] = useState<string | null>(null);

  // Modal Impor .xlsx / .csv
  const [modalImpor, setModalImpor] = useState(false);
  const [imporPreview, setImporPreview] = useState<BarisImporTpParsed[]>([]);
  const [imporGalatBaris, setImporGalatBaris] = useState<string[]>([]);
  const [galatImpor, setGalatImpor] = useState<string | null>(null);

  const [sibuk, setSibuk] = useState(false);
  const isSubmittingRef = useRef(false);

  useEffect(() => {
    void getKonfigurasiNilai()
      .then((cfg) => setUnitList(cfg.unit))
      .catch(() => undefined);
  }, []);

  const muatDaftar = useCallback(async () => {
    if (!idTahunAjaran) {
      setItems([]);
      return;
    }
    setMemuat(true);
    setGalat(null);
    try {
      const res = await daftarMasterTp({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_unit: filterUnit || null,
        fase: filterFase || null,
        id_mapel: idMapel || null,
        hanya_aktif: !tampilkanNonaktif,
      });
      setItems(res.items);
    } catch (error) {
      setGalat(pesanError(error, "Daftar Master TP gagal dimuat."));
    } finally {
      setMemuat(false);
    }
  }, [
    idTahunAjaran,
    semester,
    filterUnit,
    filterFase,
    idMapel,
    tampilkanNonaktif,
  ]);

  useEffect(() => {
    void muatDaftar();
  }, [muatDaftar]);

  const bukaFormBaru = () => {
    setEditId(null);
    setFormKode(`TP-${String(items.length + 1).padStart(2, "0")}`);
    setFormRumusan("");
    setFormUnit(filterUnit);
    setFormFase(filterFase);
    setFormTingkat("");
    setFormUrutan(String(items.length + 1));
    setFormAktif(true);
    setGalatForm(null);
    setModalForm(true);
  };

  const bukaFormSunting = (item: MasterTpItem) => {
    setEditId(item.id_tp);
    setFormKode(item.kode_tp);
    setFormRumusan(item.rumusan);
    setFormUnit(item.id_unit ?? "");
    setFormFase(item.fase ?? "");
    setFormTingkat(item.tingkat != null ? String(item.tingkat) : "");
    setFormUrutan(String(item.urutan));
    setFormAktif(item.is_aktif === 1);
    setGalatForm(null);
    setModalForm(true);
  };

  const simpanForm = async (event: FormEvent) => {
    event.preventDefault();
    if (!idTahunAjaran || !idMapel || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalatForm(null);
    setSibuk(true);
    try {
      await simpanMasterTp({
        id_tp: editId,
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_unit: formUnit || null,
        fase: formFase || null,
        tingkat: formTingkat.trim() === "" ? null : Number(formTingkat),
        id_mapel: idMapel,
        kode_tp: formKode,
        rumusan: formRumusan,
        urutan: Number(formUrutan || 0),
        is_aktif: formAktif,
      });
      setModalForm(false);
      onBerubah?.(
        editId
          ? "Tujuan pembelajaran diperbarui."
          : "Tujuan pembelajaran ditambahkan.",
      );
      await muatDaftar();
    } catch (error) {
      setGalatForm(pesanError(error, "Tujuan pembelajaran gagal disimpan."));
    } finally {
      setSibuk(false);
      isSubmittingRef.current = false;
    }
  };

  const hapusItem = async (item: MasterTpItem) => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalat(null);
    setSibuk(true);
    try {
      await hapusMasterTp(item.id_tp);
      onBerubah?.(`TP ${item.kode_tp} dihapus.`);
      await muatDaftar();
    } catch (error) {
      setGalat(pesanError(error, "TP gagal dihapus."));
    } finally {
      setSibuk(false);
      isSubmittingRef.current = false;
    }
  };

  const bukaModalSalin = () => {
    const alternatifTa =
      tahunAjaranList.find((t) => t.id !== idTahunAjaran)?.id ?? idTahunAjaran;
    setSumberTa(alternatifTa);
    setSumberSemester(semester === "Ganjil" ? "Genap" : "Ganjil");
    setGalatSalin(null);
    setModalSalin(true);
  };

  const jalankanSalin = async (event: FormEvent) => {
    event.preventDefault();
    if (!idTahunAjaran || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setGalatSalin(null);
    setSibuk(true);
    try {
      const res = await salinMasterTp({
        sumber_id_tahun_ajaran: sumberTa,
        sumber_semester: sumberSemester,
        target_id_tahun_ajaran: idTahunAjaran,
        target_semester: semester,
        id_unit: filterUnit || null,
        fase: filterFase || null,
        id_mapel: idMapel || null,
        hanya_aktif: true,
      });
      setModalSalin(false);
      onBerubah?.(
        `Berhasil menyalin ${res.disalin} TP (${res.dilewati} dilewati karena sudah ada).`,
      );
      await muatDaftar();
    } catch (error) {
      setGalatSalin(pesanError(error, "Gagal menyalin Master TP."));
    } finally {
      setSibuk(false);
      isSubmittingRef.current = false;
    }
  };

  const unduhTemplateImpor = async () => {
    await saveWorkbook({
      headers: ["kode_tp", "rumusan", "urutan", "fase", "tingkat", "is_aktif"],
      rows: [
        {
          kode_tp: "TP-01",
          rumusan:
            "Menjelaskan konsep dasar dan penerapannya dalam kehidupan sehari-hari",
          urutan: 1,
          fase: filterFase || "D",
          tingkat: 7,
          is_aktif: 1,
        },
      ],
      filename: "template-master-tp.xlsx",
      sheetName: "MasterTP",
    });
  };

  const pilihBerkasImpor = async (file: File | null) => {
    setImporPreview([]);
    setImporGalatBaris([]);
    setGalatImpor(null);
    if (!file) return;
    try {
      const table = await readWorkbookTable(file);
      const parsed = parseBarisImporTp(table.rows);
      setImporPreview(parsed.items);
      setImporGalatBaris(parsed.galatBaris);
    } catch (error) {
      setGalatImpor(pesanError(error, "Berkas tidak dapat dibaca."));
    }
  };

  const jalankanImpor = async (event: FormEvent) => {
    event.preventDefault();
    if (
      !idTahunAjaran ||
      !idMapel ||
      imporPreview.length === 0 ||
      isSubmittingRef.current
    ) {
      return;
    }
    isSubmittingRef.current = true;
    setGalatImpor(null);
    setSibuk(true);
    try {
      const res = await imporMasterTp({
        id_tahun_ajaran: idTahunAjaran,
        semester,
        id_unit: filterUnit || null,
        fase: filterFase || null,
        id_mapel: idMapel,
        items: imporPreview,
      });
      setModalImpor(false);
      setImporPreview([]);
      onBerubah?.(
        `Impor selesai: ${res.tersimpan} TP tersimpan, ${res.dilewati} dilewati.`,
      );
      await muatDaftar();
    } catch (error) {
      setGalatImpor(pesanError(error, "Impor Master TP gagal."));
    } finally {
      setSibuk(false);
      isSubmittingRef.current = false;
    }
  };

  const evalRumusan = evaluasiPanjangRumusanTp(formRumusan);
  const namaMapelAktif =
    mapelList.find((m) => m.id === idMapel)?.nama ?? "Pilih Mapel di atas";

  return (
    <div className="space-y-4">
      <section className={`${KOTAK} space-y-4`}>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="font-semibold text-base text-white">
              Master Tujuan Pembelajaran (TP)
            </h2>
            <p className="mt-1 text-slate-400 text-xs">
              Kelola bank kompetensi per tahun ajaran, semester, unit, fase, dan
              mata pelajaran ({namaMapelAktif}).
            </p>
          </div>
          {bolehKelola ? (
            <div className="flex flex-wrap gap-2">
              <button
                className={TOMBOL_KEDUA}
                disabled={!idTahunAjaran || sibuk}
                onClick={bukaModalSalin}
                type="button"
              >
                Salin Periode
              </button>
              <button
                className={TOMBOL_KEDUA}
                disabled={!idTahunAjaran || !idMapel || sibuk}
                onClick={() => {
                  setImporPreview([]);
                  setImporGalatBaris([]);
                  setGalatImpor(null);
                  setModalImpor(true);
                }}
                type="button"
              >
                Impor .xlsx/.csv
              </button>
              <button
                className={TOMBOL_UTAMA}
                disabled={!idTahunAjaran || !idMapel || sibuk}
                onClick={bukaFormBaru}
                type="button"
              >
                + Tambah TP
              </button>
            </div>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label
              className="block text-slate-400 text-xs"
              htmlFor="tp-filter-unit"
            >
              Filter Unit
            </label>
            <select
              className={INPUT}
              id="tp-filter-unit"
              onChange={(e) => setFilterUnit(e.target.value)}
              value={filterUnit}
            >
              <option value="">Semua unit</option>
              {unitList.map((u) => (
                <option key={u.id_unit} value={u.id_unit}>
                  {u.nama_unit}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              className="block text-slate-400 text-xs"
              htmlFor="tp-filter-fase"
            >
              Filter Fase
            </label>
            <select
              className={INPUT}
              id="tp-filter-fase"
              onChange={(e) => setFilterFase(e.target.value)}
              value={filterFase}
            >
              <option value="">Semua fase</option>
              {FASE_ROMBEL.map((f) => (
                <option key={f} value={f}>
                  Fase {f}
                </option>
              ))}
            </select>
          </div>

          <label
            className="flex min-h-11 items-center gap-2 pt-5 text-slate-200 text-sm"
            htmlFor="tp-tampilkan-nonaktif"
          >
            <input
              checked={tampilkanNonaktif}
              className="h-4 w-4 rounded border-white/20 bg-slate-950 text-amber-500"
              id="tp-tampilkan-nonaktif"
              onChange={(e) => setTampilkanNonaktif(e.target.checked)}
              type="checkbox"
            />
            <span>Tampilkan TP nonaktif</span>
          </label>
        </div>

        {!idMapel && bolehKelola ? (
          <p className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-amber-200 text-xs">
            Pilih mata pelajaran pada filter di atas untuk menambah atau
            mengimpor Tujuan Pembelajaran.
          </p>
        ) : null}

        {galat ? <p className={GALAT}>{galat}</p> : null}

        {memuat ? (
          <p className="text-slate-400 text-sm">Memuat daftar TP…</p>
        ) : items.length === 0 ? (
          <p className="rounded-lg border border-white/10 bg-slate-950/60 p-4 text-slate-400 text-sm">
            Belum ada Tujuan Pembelajaran untuk filter ini.
          </p>
        ) : (
          <div className="space-y-2">
            {items.map((item) => (
              <div
                className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-white/10 bg-slate-950/60 p-3"
                key={item.id_tp}
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-sky-500/20 px-2 py-0.5 font-semibold text-sky-200 text-xs">
                      {item.kode_tp}
                    </span>
                    {item.nama_mapel ? (
                      <span className="text-slate-400 text-xs">
                        {item.nama_mapel}
                      </span>
                    ) : null}
                    {item.fase ? (
                      <span className="rounded border border-white/15 px-1.5 py-0.5 text-slate-300 text-xs">
                        Fase {item.fase}
                      </span>
                    ) : null}
                    {item.tingkat != null ? (
                      <span className="text-slate-400 text-xs">
                        Kelas {item.tingkat}
                      </span>
                    ) : null}
                    {item.is_aktif === 0 ? (
                      <span className="rounded bg-slate-800 px-2 py-0.5 text-slate-400 text-xs">
                        Nonaktif
                      </span>
                    ) : null}
                  </div>
                  <p className="text-slate-100 text-sm">{item.rumusan}</p>
                </div>

                {bolehKelola ? (
                  <div className="flex gap-2">
                    <button
                      className={TOMBOL_KEDUA}
                      disabled={sibuk}
                      onClick={() => bukaFormSunting(item)}
                      type="button"
                    >
                      Sunting
                    </button>
                    <button
                      className={TOMBOL_HAPUS}
                      disabled={sibuk}
                      onClick={() => void hapusItem(item)}
                      type="button"
                    >
                      Hapus
                    </button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      <Modal
        isOpen={modalForm}
        onClose={() => setModalForm(false)}
        title={
          editId ? "Sunting Tujuan Pembelajaran" : "Tambah Tujuan Pembelajaran"
        }
      >
        <form className="space-y-3" onSubmit={(e) => void simpanForm(e)}>
          {galatForm ? <p className={GALAT}>{galatForm}</p> : null}
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                className="block text-slate-300 text-xs"
                htmlFor="tp-form-kode"
              >
                Kode TP
              </label>
              <input
                className={INPUT}
                disabled={sibuk}
                id="tp-form-kode"
                maxLength={40}
                onChange={(e) => setFormKode(e.target.value)}
                required
                type="text"
                value={formKode}
              />
            </div>
            <div>
              <label
                className="block text-slate-300 text-xs"
                htmlFor="tp-form-urutan"
              >
                Urutan Tampil
              </label>
              <input
                className={INPUT}
                disabled={sibuk}
                id="tp-form-urutan"
                max={999}
                min={0}
                onChange={(e) => setFormUrutan(e.target.value)}
                type="number"
                value={formUrutan}
              />
            </div>
          </div>

          <div>
            <label
              className="block text-slate-300 text-xs"
              htmlFor="tp-form-rumusan"
            >
              Rumusan Tujuan Pembelajaran
            </label>
            <textarea
              className={INPUT}
              disabled={sibuk}
              id="tp-form-rumusan"
              onChange={(e) => setFormRumusan(e.target.value)}
              placeholder="Awali dengan kata kerja operasional tanpa nama siswa..."
              required
              rows={3}
              value={formRumusan}
            />
            <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-400">
                Tips: awali kata kerja operasional (mis. "Menjelaskan...").
              </span>
              <span
                className={
                  evalRumusan.status === "melebihi_batas"
                    ? "text-rose-300"
                    : evalRumusan.status === "peringatan_keras"
                      ? "text-amber-300"
                      : evalRumusan.status === "peringatan_lunak"
                        ? "text-sky-300"
                        : "text-slate-400"
                }
              >
                {evalRumusan.panjang}/250 karakter
              </span>
            </div>
            {evalRumusan.pesan ? (
              <p className="mt-1 text-amber-300 text-xs">{evalRumusan.pesan}</p>
            ) : null}
          </div>

          <div className="grid gap-3 sm:grid-cols-3">
            <div>
              <label
                className="block text-slate-300 text-xs"
                htmlFor="tp-form-unit"
              >
                Unit (Opsional)
              </label>
              <select
                className={INPUT}
                disabled={sibuk}
                id="tp-form-unit"
                onChange={(e) => setFormUnit(e.target.value)}
                value={formUnit}
              >
                <option value="">Semua unit</option>
                {unitList.map((u) => (
                  <option key={u.id_unit} value={u.id_unit}>
                    {u.nama_unit}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                className="block text-slate-300 text-xs"
                htmlFor="tp-form-fase"
              >
                Fase (Opsional)
              </label>
              <select
                className={INPUT}
                disabled={sibuk}
                id="tp-form-fase"
                onChange={(e) => setFormFase(e.target.value)}
                value={formFase}
              >
                <option value="">Semua fase</option>
                {FASE_ROMBEL.map((f) => (
                  <option key={f} value={f}>
                    Fase {f}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                className="block text-slate-300 text-xs"
                htmlFor="tp-form-tingkat"
              >
                Tingkat (Opsional)
              </label>
              <input
                className={INPUT}
                disabled={sibuk}
                id="tp-form-tingkat"
                max={13}
                min={0}
                onChange={(e) => setFormTingkat(e.target.value)}
                placeholder="Misal: 7"
                type="number"
                value={formTingkat}
              />
            </div>
          </div>

          <label
            className="flex min-h-11 items-center gap-2 text-slate-200 text-sm"
            htmlFor="tp-form-aktif"
          >
            <input
              checked={formAktif}
              className="h-4 w-4 rounded border-white/20 bg-slate-950 text-amber-500"
              disabled={sibuk}
              id="tp-form-aktif"
              onChange={(e) => setFormAktif(e.target.checked)}
              type="checkbox"
            />
            <span>TP aktif dipakai untuk jurnal & penilaian</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <button
              className={TOMBOL_KEDUA}
              disabled={sibuk}
              onClick={() => setModalForm(false)}
              type="button"
            >
              Batal
            </button>
            <button
              className={TOMBOL_UTAMA}
              disabled={sibuk || evalRumusan.status === "melebihi_batas"}
              type="submit"
            >
              {sibuk ? "Menyimpan..." : "Simpan TP"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={modalSalin}
        onClose={() => setModalSalin(false)}
        title="Salin Master TP dari Periode Lain"
      >
        <form className="space-y-3" onSubmit={(e) => void jalankanSalin(e)}>
          {galatSalin ? <p className={GALAT}>{galatSalin}</p> : null}
          <p className="text-slate-300 text-xs">
            Menyalin TP aktif ke periode tujuan: <strong>{semester}</strong>{" "}
            (kode TP yang sudah ada di tujuan akan dilewati).
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <label
                className="block text-slate-300 text-xs"
                htmlFor="tp-salin-ta"
              >
                Tahun Ajaran Sumber
              </label>
              <select
                className={INPUT}
                disabled={sibuk}
                id="tp-salin-ta"
                onChange={(e) => setSumberTa(e.target.value)}
                value={sumberTa}
              >
                {tahunAjaranList.map((ta) => (
                  <option key={ta.id} value={ta.id}>
                    {ta.nama}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label
                className="block text-slate-300 text-xs"
                htmlFor="tp-salin-semester"
              >
                Semester Sumber
              </label>
              <select
                className={INPUT}
                disabled={sibuk}
                id="tp-salin-semester"
                onChange={(e) => setSumberSemester(e.target.value as Semester)}
                value={sumberSemester}
              >
                <option value="Ganjil">Ganjil</option>
                <option value="Genap">Genap</option>
              </select>
            </div>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button
              className={TOMBOL_KEDUA}
              disabled={sibuk}
              onClick={() => setModalSalin(false)}
              type="button"
            >
              Batal
            </button>
            <button className={TOMBOL_UTAMA} disabled={sibuk} type="submit">
              {sibuk ? "Menyalin..." : "Salin TP"}
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        isOpen={modalImpor}
        onClose={() => setModalImpor(false)}
        title="Impor Master TP (.xlsx / .csv)"
      >
        <form className="space-y-3" onSubmit={(e) => void jalankanImpor(e)}>
          {galatImpor ? <p className={GALAT}>{galatImpor}</p> : null}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-slate-300 text-xs">
              Kolom wajib: <code>kode_tp</code> dan <code>rumusan</code>.
            </span>
            <button
              className={TOMBOL_KEDUA}
              onClick={() => void unduhTemplateImpor()}
              type="button"
            >
              Unduh Template .xlsx
            </button>
          </div>
          <div>
            <label
              className="block text-slate-300 text-xs"
              htmlFor="tp-impor-file"
            >
              Pilih Berkas (.xlsx atau .csv)
            </label>
            <input
              accept=".xlsx,.csv"
              className={INPUT}
              disabled={sibuk}
              id="tp-impor-file"
              onChange={(e) =>
                void pilihBerkasImpor(e.target.files?.[0] ?? null)
              }
              type="file"
            />
          </div>
          {imporGalatBaris.length > 0 ? (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2 text-amber-200 text-xs">
              {imporGalatBaris.slice(0, 5).map((g) => (
                <p key={g}>{g}</p>
              ))}
            </div>
          ) : null}
          {imporPreview.length > 0 ? (
            <p className="text-emerald-300 text-xs">
              Siap diimpor: {imporPreview.length} baris TP valid.
            </p>
          ) : null}
          <div className="flex justify-end gap-2 pt-2">
            <button
              className={TOMBOL_KEDUA}
              disabled={sibuk}
              onClick={() => setModalImpor(false)}
              type="button"
            >
              Batal
            </button>
            <button
              className={TOMBOL_UTAMA}
              disabled={sibuk || imporPreview.length === 0}
              type="submit"
            >
              {sibuk ? "Mengimpor..." : "Impor Sekarang"}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
