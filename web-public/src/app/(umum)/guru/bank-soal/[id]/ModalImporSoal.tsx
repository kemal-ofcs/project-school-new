"use client";

import {
  AlertTriangle,
  CheckCircle2,
  ClipboardPaste,
  Eye,
  FileText,
  FileUp,
  KeyRound,
  Loader2,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { TeksSoal } from "@/components/ujian/TeksSoal";
import { siapkanGambarUjian } from "@/lib/client/siapkan-gambar-ujian";
import { bacaBerkasDocx } from "@/lib/ujian/impor-docx";
import {
  type DrafButirImpor,
  ekstrakTeksDariHtmlWord,
  type GambarLokalImpor,
  parseImporSoalDariTeks,
  terapkanKunciTerpisahKeDraf,
} from "@/lib/ujian/impor-soal-parser";
import {
  type ButirUjianInput,
  LABEL_TIPE_BUTIR,
  MAKS_BUTIR_PER_PAKET,
  MAKS_IMPOR_BUTIR_SEKALI,
  TIPE_BUTIR_UJIAN,
  type TipeButirUjian,
  uraiAngkaIndonesia,
} from "@/lib/validations/ujian-bank-soal";

function validasiDrafItem(item: DrafButirImpor): string | null {
  if (!item.pertanyaanTeks.trim()) {
    return "Pertanyaan wajib diisi.";
  }
  if (!Number.isFinite(item.bobotPoin) || item.bobotPoin <= 0) {
    return "Bobot poin harus lebih dari 0.";
  }
  if (item.tipe === "pg") {
    if (item.opsi.length < 4 || item.opsi.length > 5) {
      return "Pilihan ganda wajib memiliki 4 atau 5 opsi.";
    }
    if (item.opsi.some((o) => !o.teks.trim() && !o.gambarLokal)) {
      return "Semua opsi PG harus memiliki teks atau gambar.";
    }
    if (!item.kunciPg || !item.opsi.some((o) => o.kunci === item.kunciPg)) {
      return "Kunci jawaban PG belum dipilih.";
    }
  } else if (item.tipe === "isian_angka") {
    const hasil = uraiAngkaIndonesia(item.kunciAngkaTeks);
    if (!hasil.ok) return hasil.pesan;
    const tol = uraiAngkaIndonesia(item.toleransiTeks || "0");
    if (!tol.ok || tol.nilai < 0) return "Toleransi angka tidak valid.";
  } else if (item.tipe === "isian_singkat") {
    const variasi = item.variasiSingkatTeks
      .split(/\r?\n/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (variasi.length === 0) {
      return "Isi minimal 1 variasi jawaban benar.";
    }
  }
  return null;
}

type TabSumber = "tempel" | "docx";
type LangkahModal = "sumber" | "pratinjau";

export function ModalImporSoal({
  open,
  onOpenChange,
  idPaket,
  jumlahButirSaatIni,
  totalBobotSaatIni,
  onBerhasil,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  idPaket: string;
  jumlahButirSaatIni: number;
  totalBobotSaatIni: number;
  onBerhasil: (jumlahTersimpan: number) => Promise<void>;
}) {
  const id = useId();
  const isSubmittingRef = useRef(false);
  const kartuRefs = useRef<Map<string, HTMLElement>>(new Map());
  const objectUrlMapRef = useRef<Map<string, string>>(new Map());

  const [langkah, setLangkah] = useState<LangkahModal>("sumber");
  const [tabSumber, setTabSumber] = useState<TabSumber>("tempel");

  // Langkah 1: Sumber
  const [teksMentah, setTeksMentah] = useState("");
  const [teksPolosTerakhir, setTeksPolosTerakhir] = useState<string | null>(
    null,
  );
  const [kunciTerpisahAwal, setKunciTerpisahAwal] = useState("");
  const [sedangBacaDocx, setSedangBacaDocx] = useState(false);
  const [galatSumber, setGalatSumber] = useState<string | null>(null);

  // Langkah 2: Pratinjau & Edit Cepat
  const [drafList, setDrafList] = useState<DrafButirImpor[]>([]);
  const [peringatanGlobal, setPeringatanGlobal] = useState<string[]>([]);
  const [hanyaPerluLengkap, setHanyaPerluLengkap] = useState(false);
  const [bobotMassal, setBobotMassal] = useState("1");
  const [panelKunciTerbuka, setPanelKunciTerbuka] = useState(false);
  const [kunciCepatTeks, setKunciCepatTeks] = useState("");
  const [infoKunciCepat, setInfoKunciCepat] = useState<string | null>(null);
  const [pratinjauKartu, setPratinjauKartu] = useState<Record<string, boolean>>(
    {},
  );
  const [galatValidasiId, setGalatValidasiId] = useState<string | null>(null);
  const [galatSimpan, setGalatSimpan] = useState<string | null>(null);
  const [menyimpan, setMenyimpan] = useState(false);
  const [progresSimpan, setProgresSimpan] = useState<string | null>(null);

  function bersihkanObjectUrls() {
    for (const url of objectUrlMapRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    objectUrlMapRef.current.clear();
  }

  useEffect(() => {
    const urls = objectUrlMapRef.current;
    return () => {
      for (const url of urls.values()) {
        URL.revokeObjectURL(url);
      }
      urls.clear();
    };
  }, []);

  function resetSemua() {
    bersihkanObjectUrls();
    setLangkah("sumber");
    setTeksMentah("");
    setTeksPolosTerakhir(null);
    setKunciTerpisahAwal("");
    setGalatSumber(null);
    setDrafList([]);
    setPeringatanGlobal([]);
    setHanyaPerluLengkap(false);
    setPanelKunciTerbuka(false);
    setKunciCepatTeks("");
    setInfoKunciCepat(null);
    setPratinjauKartu({});
    setGalatValidasiId(null);
    setGalatSimpan(null);
    setProgresSimpan(null);
  }

  function ambilUrlPreviewGambar(gambar: GambarLokalImpor): string {
    const sudah = objectUrlMapRef.current.get(gambar.key);
    if (sudah) return sudah;
    const blob = new Blob([new Uint8Array(gambar.bytes)], {
      type: gambar.mimeType,
    });
    const url = URL.createObjectURL(blob);
    objectUrlMapRef.current.set(gambar.key, url);
    return url;
  }

  const ringkasan = useMemo(() => {
    let butuhPerhatian = 0;
    let totalBobotDraf = 0;
    const perTipe = new Map<TipeButirUjian, number>();
    for (const item of drafList) {
      if (validasiDrafItem(item) !== null) butuhPerhatian++;
      const b =
        Number.isFinite(item.bobotPoin) && item.bobotPoin > 0
          ? item.bobotPoin
          : 0;
      totalBobotDraf += b;
      perTipe.set(item.tipe, (perTipe.get(item.tipe) ?? 0) + b);
    }
    const bobotDrafBulat = Math.round(totalBobotDraf * 100) / 100;
    const totalPaket =
      Math.round((totalBobotSaatIni + bobotDrafBulat) * 100) / 100;
    const rincianTipe =
      perTipe.size > 1
        ? Array.from(perTipe.entries())
            .map(
              ([t, v]) =>
                `${LABEL_TIPE_BUTIR[t]}: ${Math.round(v * 100) / 100}`,
            )
            .join(" + ")
        : null;
    return {
      total: drafList.length,
      siap: drafList.length - butuhPerhatian,
      butuhPerhatian,
      totalBobotDraf: bobotDrafBulat,
      totalBobotPaket: totalPaket,
      rincianTipe,
    };
  }, [drafList, totalBobotSaatIni]);

  const drafDitampilkan = useMemo(() => {
    if (!hanyaPerluLengkap) return drafList;
    return drafList.filter((item) => validasiDrafItem(item) !== null);
  }, [drafList, hanyaPerluLengkap]);

  function handlePasteWord(e: React.ClipboardEvent<HTMLTextAreaElement>) {
    const html = e.clipboardData.getData("text/html");
    const plain = e.clipboardData.getData("text/plain");
    if (!html || !/<(?:ol|ul|table|p|div|b|strong|li)\b/i.test(html)) {
      setTeksPolosTerakhir(null);
      return;
    }

    const hasilHtml = ekstrakTeksDariHtmlWord(html);
    if (!hasilHtml.trim()) return;

    e.preventDefault();
    setTeksPolosTerakhir(plain || null);
    const el = e.currentTarget;
    const start = el.selectionStart ?? teksMentah.length;
    const end = el.selectionEnd ?? teksMentah.length;
    const gabungan =
      teksMentah.slice(0, start) + hasilHtml + teksMentah.slice(end);
    setTeksMentah(gabungan);
  }

  function prosesTeksTempel() {
    setGalatSumber(null);
    if (!teksMentah.trim()) {
      setGalatSumber("Tempel teks soal dari Word terlebih dahulu.");
      return;
    }
    const hasil = parseImporSoalDariTeks(teksMentah, {
      kunciTerpisah: kunciTerpisahAwal,
    });
    if (hasil.draf.length === 0) {
      setGalatSumber(
        "Belum ada butir soal yang terdeteksi. Pastikan setiap soal diawali nomor (mis. 1. Pertanyaan...).",
      );
      return;
    }
    bersihkanObjectUrls();
    setDrafList(hasil.draf);
    setPeringatanGlobal(hasil.peringatanGlobal);
    setGalatSimpan(null);
    setGalatValidasiId(null);
    setLangkah("pratinjau");
  }

  async function prosesFileDocx(file: File) {
    setGalatSumber(null);
    setSedangBacaDocx(true);
    try {
      const hasil = await bacaBerkasDocx(file, {
        kunciTerpisah: kunciTerpisahAwal,
      });
      if (hasil.draf.length === 0) {
        setGalatSumber(
          "Tidak ada butir soal yang terdeteksi di berkas .docx ini.",
        );
        return;
      }
      bersihkanObjectUrls();
      setDrafList(hasil.draf);
      setPeringatanGlobal(hasil.peringatanGlobal);
      setGalatSimpan(null);
      setGalatValidasiId(null);
      setLangkah("pratinjau");
    } catch (error) {
      setGalatSumber(
        error instanceof Error ? error.message : "Gagal membaca berkas .docx.",
      );
    } finally {
      setSedangBacaDocx(false);
    }
  }

  function perbaruiDraf(
    idSementara: string,
    pengubah: (item: DrafButirImpor) => DrafButirImpor,
  ) {
    setDrafList((prev) =>
      prev.map((item) =>
        item.idSementara === idSementara ? pengubah(item) : item,
      ),
    );
  }

  function hapusDraf(idSementara: string) {
    setDrafList((prev) =>
      prev.filter((item) => item.idSementara !== idSementara),
    );
  }

  function terapkanBobotMassal() {
    const nilai = Number(bobotMassal.replace(",", "."));
    if (!Number.isFinite(nilai) || nilai <= 0 || nilai > 1000) return;
    setDrafList((prev) => prev.map((item) => ({ ...item, bobotPoin: nilai })));
  }

  function terapkanKunciCepat() {
    const { draf, jumlahCocok } = terapkanKunciTerpisahKeDraf(
      drafList,
      kunciCepatTeks,
    );
    setDrafList(draf);
    setInfoKunciCepat(
      jumlahCocok > 0
        ? `${jumlahCocok} kunci jawaban PG berhasil diterapkan.`
        : "Tidak ada format kunci yang cocok (contoh: 1. B, 2. A).",
    );
  }

  async function unggahGambarLokal(gambar: GambarLokalImpor): Promise<string> {
    const file = new File([new Uint8Array(gambar.bytes)], gambar.namaBerkas, {
      type: gambar.mimeType,
    });
    const disiapkan = await siapkanGambarUjian(file);
    if (!disiapkan.ok) {
      throw new Error(`Gambar '${gambar.namaBerkas}': ${disiapkan.pesan}`);
    }
    const res = await fetch("/api/guru/bank-soal/gambar", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ dataUrl: disiapkan.dataUrl }),
    });
    const isi = await res.json().catch(() => null);
    if (!res.ok || typeof isi?.idGambar !== "string") {
      throw new Error(
        String(
          isi?.message ?? `Gagal mengunggah gambar '${gambar.namaBerkas}'.`,
        ),
      );
    }
    return isi.idGambar;
  }

  async function simpanSemua() {
    if (isSubmittingRef.current || drafList.length === 0) return;

    setGalatSimpan(null);
    setGalatValidasiId(null);

    if (drafList.length > MAKS_IMPOR_BUTIR_SEKALI) {
      setGalatSimpan(
        `Maksimal ${MAKS_IMPOR_BUTIR_SEKALI} butir soal per sekali impor.`,
      );
      return;
    }

    if (jumlahButirSaatIni + drafList.length > MAKS_BUTIR_PER_PAKET) {
      const sisa = Math.max(0, MAKS_BUTIR_PER_PAKET - jumlahButirSaatIni);
      setGalatSimpan(
        `Total soal akan melebihi batas ${MAKS_BUTIR_PER_PAKET} per paket (tersisa ${sisa} slot lagi). Hapus sebagian kartu atau buat paket baru.`,
      );
      return;
    }

    for (const item of drafList) {
      const masalah = validasiDrafItem(item);
      if (masalah) {
        setGalatValidasiId(item.idSementara);
        setGalatSimpan(
          `Soal #${item.nomorAsli ?? drafList.indexOf(item) + 1}: ${masalah}`,
        );
        kartuRefs.current
          .get(item.idSementara)
          ?.scrollIntoView({ behavior: "smooth", block: "center" });
        return;
      }
    }

    isSubmittingRef.current = true;
    setMenyimpan(true);

    try {
      // 1. Kumpulkan & unggah gambar unik yang masih dipertahankan
      const gambarUnik = new Map<string, GambarLokalImpor>();
      for (const item of drafList) {
        if (item.gambarSoal)
          gambarUnik.set(item.gambarSoal.key, item.gambarSoal);
        if (item.tipe === "pg") {
          for (const o of item.opsi) {
            if (o.gambarLokal) gambarUnik.set(o.gambarLokal.key, o.gambarLokal);
          }
        }
      }

      const idGambarMap = new Map<string, string>();
      const daftarGambar = Array.from(gambarUnik.values());
      for (let i = 0; i < daftarGambar.length; i++) {
        const g = daftarGambar[i];
        if (!g) continue;
        setProgresSimpan(
          `Mengunggah gambar ${i + 1}/${daftarGambar.length}...`,
        );
        const idGambar = await unggahGambarLokal(g);
        idGambarMap.set(g.key, idGambar);
      }

      // 2. Bangun payload canonical ButirUjianInput[]
      setProgresSimpan(`Menyimpan ${drafList.length} butir soal...`);
      const butirList: ButirUjianInput[] = drafList.map((item) => {
        const idGambarSoal = item.gambarSoal
          ? (idGambarMap.get(item.gambarSoal.key) ?? null)
          : null;
        const pembahasanTeks = item.pembahasanTeks.trim() || null;

        if (item.tipe === "pg") {
          return {
            tipe: "pg",
            pertanyaanTeks: item.pertanyaanTeks.trim(),
            idGambarSoal,
            pembahasanTeks,
            bobotPoin: item.bobotPoin,
            opsi: item.opsi.map((o) => ({
              kunci: o.kunci,
              teks: o.teks.trim(),
              idGambar: o.gambarLokal
                ? (idGambarMap.get(o.gambarLokal.key) ?? null)
                : null,
            })),
            kunci: { jawaban: item.kunciPg ?? "A" },
          };
        }

        if (item.tipe === "isian_angka") {
          const nilaiRes = uraiAngkaIndonesia(item.kunciAngkaTeks);
          const tolRes = uraiAngkaIndonesia(item.toleransiTeks || "0");
          return {
            tipe: "isian_angka",
            pertanyaanTeks: item.pertanyaanTeks.trim(),
            idGambarSoal,
            pembahasanTeks,
            bobotPoin: item.bobotPoin,
            kunci: {
              nilai: nilaiRes.ok ? nilaiRes.nilai : 0,
              toleransi: tolRes.ok ? Math.max(0, tolRes.nilai) : 0,
              izinkanPecahan: true,
              satuan: item.satuanAngka.trim() || null,
            },
          };
        }

        if (item.tipe === "isian_singkat") {
          const variasi = item.variasiSingkatTeks
            .split(/\r?\n/)
            .map((s) => s.trim())
            .filter(Boolean);
          return {
            tipe: "isian_singkat",
            pertanyaanTeks: item.pertanyaanTeks.trim(),
            idGambarSoal,
            pembahasanTeks,
            bobotPoin: item.bobotPoin,
            kunci: {
              jawabanBenar: variasi,
              pekaHurufBesar: false,
            },
          };
        }

        return {
          tipe: "uraian",
          pertanyaanTeks: item.pertanyaanTeks.trim(),
          idGambarSoal,
          pembahasanTeks,
          bobotPoin: item.bobotPoin,
          izinkanFotoJawaban: item.izinkanFotoJawaban,
          kunci: {
            pedomanPenskoran: item.pedomanUraian.trim(),
          },
        };
      });

      const res = await fetch("/api/guru/bank-soal/butir/impor", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ idPaket, butirList }),
      });
      const isi = await res.json().catch(() => null);
      if (!res.ok) {
        setGalatSimpan(
          String(isi?.message ?? "Gagal menyimpan hasil impor soal."),
        );
        return;
      }

      const jumlah = Number(isi?.jumlahTersimpan ?? butirList.length);
      resetSemua();
      await onBerhasil(jumlah);
    } catch (error) {
      setGalatSimpan(
        error instanceof Error
          ? error.message
          : "Terjadi kesalahan saat menyimpan soal.",
      );
    } finally {
      isSubmittingRef.current = false;
      setMenyimpan(false);
      setProgresSimpan(null);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (menyimpan) return;
        if (!next) resetSemua();
        onOpenChange(next);
      }}
    >
      <DialogContent className="flex max-h-[90vh] max-w-5xl flex-col overflow-hidden p-0">
        <DialogHeader className="border-b border-border px-6 py-4">
          <DialogTitle>
            {langkah === "sumber"
              ? "Impor Cepat Soal dari Word / Teks"
              : `Pratinjau & Edit Cepat (${drafList.length} Soal)`}
          </DialogTitle>
          <DialogDescription>
            {langkah === "sumber"
              ? "Salin-tempel langsung dari Microsoft Word atau unggah berkas .docx beserta kunci jawabannya."
              : "Periksa hasil pemecahan soal, lengkapi kunci jawaban yang belum terdeteksi, lalu simpan sekaligus."}
          </DialogDescription>
        </DialogHeader>

        {langkah === "sumber" ? (
          <div className="flex-1 space-y-5 overflow-y-auto px-6 py-5">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  setTabSumber("tempel");
                  setGalatSumber(null);
                }}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
                  tabSumber === "tempel"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted"
                }`}
              >
                <ClipboardPaste className="h-4 w-4" />
                <span>Tempel dari Word / Teks</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setTabSumber("docx");
                  setGalatSumber(null);
                }}
                className={`inline-flex items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
                  tabSumber === "docx"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-card text-foreground hover:bg-muted"
                }`}
              >
                <FileUp className="h-4 w-4" />
                <span>Unggah Berkas Word (.docx)</span>
              </button>
            </div>

            {tabSumber === "tempel" ? (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label
                    htmlFor={`${id}-teks-soal`}
                    className="text-sm font-medium text-foreground"
                  >
                    Tempel Soal dari Word (Ctrl+V)
                  </label>
                  {teksPolosTerakhir ? (
                    <button
                      type="button"
                      onClick={() => {
                        setTeksMentah(teksPolosTerakhir);
                        setTeksPolosTerakhir(null);
                      }}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Gunakan teks polos saja
                    </button>
                  ) : null}
                </div>
                <textarea
                  id={`${id}-teks-soal`}
                  rows={10}
                  value={teksMentah}
                  onPaste={handlePasteWord}
                  onChange={(e) => setTeksMentah(e.target.value)}
                  placeholder={
                    "1. Ibu kota Provinsi Jawa Tengah adalah...\nA. Surabaya\nB. Semarang\nC. Bandung\nD. Yogyakarta\n\nKUNCI JAWABAN\n1. B"
                  }
                  className="w-full rounded-xl border border-border bg-background p-3 font-mono text-xs text-foreground focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
                />
                <p className="text-xs text-muted-foreground">
                  Penomoran otomatis Word, tabel, opsi bold/highlight, dan
                  bagian{" "}
                  <span className="font-semibold text-foreground">
                    KUNCI JAWABAN
                  </span>{" "}
                  di akhir dokumen akan dikenali otomatis.
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <label
                  htmlFor={`${id}-file-docx`}
                  className="flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed border-border bg-muted/20 px-6 py-10 text-center transition hover:border-primary/60 hover:bg-muted/40"
                >
                  {sedangBacaDocx ? (
                    <Loader2 className="h-8 w-8 animate-spin text-primary" />
                  ) : (
                    <FileText className="h-8 w-8 text-primary" />
                  )}
                  <span className="mt-3 text-sm font-semibold text-foreground">
                    {sedangBacaDocx
                      ? "Membaca isi berkas .docx..."
                      : "Klik untuk memilih berkas Word (.docx)"}
                  </span>
                  <span className="mt-1 text-xs text-muted-foreground">
                    Maksimal 15 MB · Mendukung auto-numbering, tabel, rumus
                    Equation, dan gambar tersemat
                  </span>
                  <input
                    id={`${id}-file-docx`}
                    type="file"
                    accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
                    disabled={sedangBacaDocx}
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void prosesFileDocx(file);
                      e.target.value = "";
                    }}
                    className="sr-only"
                  />
                </label>
              </div>
            )}

            <div className="space-y-1.5">
              <label
                htmlFor={`${id}-kunci-terpisah`}
                className="block text-sm font-medium text-foreground"
              >
                Kunci Jawaban Terpisah (Opsional)
              </label>
              <textarea
                id={`${id}-kunci-terpisah`}
                rows={3}
                value={kunciTerpisahAwal}
                onChange={(e) => setKunciTerpisahAwal(e.target.value)}
                placeholder="Isi jika kunci ada di dokumen berbeda, misal: 1. B, 2. A, 3. D atau satu nomor per baris."
                className="w-full rounded-xl border border-border bg-background p-3 font-mono text-xs text-foreground"
              />
            </div>

            {galatSumber ? (
              <div
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3 text-xs text-destructive"
              >
                {galatSumber}
              </div>
            ) : null}
          </div>
        ) : (
          <div className="flex flex-1 flex-col overflow-hidden">
            {/* Bar Ringkasan & Aksi Massal */}
            <div className="space-y-3 border-b border-border bg-muted/20 px-6 py-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <span className="rounded-full bg-primary/10 px-2.5 py-1 font-semibold text-primary">
                    {ringkasan.total} terdeteksi
                  </span>
                  <span className="rounded-full bg-accent/15 px-2.5 py-1 font-semibold text-accent">
                    {ringkasan.siap} siap simpan
                  </span>
                  {ringkasan.butuhPerhatian > 0 ? (
                    <span className="rounded-full bg-destructive/15 px-2.5 py-1 font-semibold text-destructive">
                      {ringkasan.butuhPerhatian} perlu dilengkapi
                    </span>
                  ) : null}
                  <span
                    title={ringkasan.rincianTipe ?? undefined}
                    className={`rounded-full px-2.5 py-1 font-semibold ${
                      ringkasan.totalBobotPaket === 100
                        ? "bg-accent/15 text-accent"
                        : "bg-muted text-foreground"
                    }`}
                  >
                    {totalBobotSaatIni > 0
                      ? `Bobot impor: ${ringkasan.totalBobotDraf} · Total paket: ${ringkasan.totalBobotPaket} poin`
                      : `Total bobot: ${ringkasan.totalBobotDraf} poin`}
                    {ringkasan.rincianTipe ? ` (${ringkasan.rincianTipe})` : ""}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs text-foreground">
                    <input
                      type="checkbox"
                      checked={hanyaPerluLengkap}
                      onChange={(e) => setHanyaPerluLengkap(e.target.checked)}
                      className="h-3.5 w-3.5 accent-primary"
                    />
                    <span>Hanya yang perlu dilengkapi</span>
                  </label>

                  <div className="flex items-center gap-1 rounded-lg border border-border bg-card px-2 py-1 text-xs">
                    <span className="text-muted-foreground">Bobot semua:</span>
                    <input
                      type="number"
                      min="0.5"
                      max="1000"
                      step="0.5"
                      aria-label="Bobot semua soal"
                      value={bobotMassal}
                      onChange={(e) => setBobotMassal(e.target.value)}
                      className="h-6 w-14 rounded border border-border bg-background px-1.5 text-xs text-foreground"
                    />
                    <button
                      type="button"
                      onClick={terapkanBobotMassal}
                      className="rounded bg-primary px-2 py-0.5 text-[11px] font-semibold text-primary-foreground"
                    >
                      Terapkan
                    </button>
                  </div>

                  <button
                    type="button"
                    onClick={() => setPanelKunciTerbuka((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-muted"
                  >
                    <KeyRound className="h-3.5 w-3.5 text-primary" />
                    <span>Tempel Kunci Cepat</span>
                  </button>
                </div>
              </div>

              {panelKunciTerbuka ? (
                <div className="space-y-2 rounded-xl border border-border bg-card p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-foreground">
                      Tempel Daftar Kunci Jawaban (misal: 1. B, 2. A, 3. D)
                    </span>
                    <button
                      type="button"
                      onClick={terapkanKunciCepat}
                      className="rounded-lg bg-primary px-3 py-1 text-xs font-semibold text-primary-foreground"
                    >
                      Cocokkan ke Semua Soal PG
                    </button>
                  </div>
                  <textarea
                    rows={2}
                    aria-label="Daftar kunci jawaban cepat"
                    value={kunciCepatTeks}
                    onChange={(e) => setKunciCepatTeks(e.target.value)}
                    placeholder="1. B   2. A   3. C   4. D"
                    className="w-full rounded-lg border border-border bg-background p-2 font-mono text-xs text-foreground"
                  />
                  {infoKunciCepat ? (
                    <p className="text-xs text-muted-foreground">
                      {infoKunciCepat}
                    </p>
                  ) : null}
                </div>
              ) : null}

              {peringatanGlobal.length > 0 ? (
                <div className="rounded-xl border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                  {peringatanGlobal.map((p) => (
                    <p key={p}>• {p}</p>
                  ))}
                </div>
              ) : null}

              {galatSimpan ? (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                >
                  {galatSimpan}
                </div>
              ) : null}
            </div>

            {/* Daftar Kartu Draf */}
            <div className="flex-1 space-y-4 overflow-y-auto px-6 py-4">
              {drafDitampilkan.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">
                  Semua butir soal sudah lengkap dan siap disimpan.
                </p>
              ) : (
                drafDitampilkan.map((item) => {
                  const indeksAsli = drafList.indexOf(item);
                  const masalah = validasiDrafItem(item);
                  const disorotError = galatValidasiId === item.idSementara;
                  const sedangPratinjau = Boolean(
                    pratinjauKartu[item.idSementara],
                  );

                  return (
                    <article
                      key={item.idSementara}
                      ref={(el) => {
                        if (el) kartuRefs.current.set(item.idSementara, el);
                        else kartuRefs.current.delete(item.idSementara);
                      }}
                      className={`space-y-3 rounded-2xl border p-4 ${
                        disorotError || masalah
                          ? "border-destructive/50 bg-destructive/5"
                          : "border-border bg-card"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="flex h-7 min-w-7 items-center justify-center rounded-lg bg-primary px-2 text-xs font-bold text-primary-foreground">
                            {indeksAsli + 1}
                          </span>
                          <select
                            aria-label={`Tipe soal ${indeksAsli + 1}`}
                            value={item.tipe}
                            onChange={(e) => {
                              const tipeBaru = e.target.value as TipeButirUjian;
                              perbaruiDraf(item.idSementara, (d) => ({
                                ...d,
                                tipe: tipeBaru,
                              }));
                            }}
                            className="h-8 rounded-lg border border-border bg-background px-2 text-xs font-medium text-foreground"
                          >
                            {TIPE_BUTIR_UJIAN.map((t) => (
                              <option key={t} value={t}>
                                {LABEL_TIPE_BUTIR[t]}
                              </option>
                            ))}
                          </select>
                          <label className="flex items-center gap-1 text-xs text-muted-foreground">
                            <span>Bobot</span>
                            <input
                              type="number"
                              min="0.5"
                              max="1000"
                              step="0.5"
                              value={item.bobotPoin}
                              onChange={(e) => {
                                const v = Number(e.target.value);
                                perbaruiDraf(item.idSementara, (d) => ({
                                  ...d,
                                  bobotPoin: Number.isFinite(v) ? v : 1,
                                }));
                              }}
                              className="h-8 w-16 rounded-lg border border-border bg-background px-2 text-xs text-foreground"
                            />
                            {ringkasan.totalBobotPaket > 0 &&
                            Number.isFinite(item.bobotPoin) &&
                            item.bobotPoin > 0 ? (
                              <span className="text-[11px] text-muted-foreground">
                                (
                                {Math.round(
                                  (item.bobotPoin / ringkasan.totalBobotPaket) *
                                    1000,
                                ) / 10}
                                %)
                              </span>
                            ) : null}
                          </label>
                          {masalah ? (
                            <span className="inline-flex items-center gap-1 rounded-full bg-destructive/15 px-2.5 py-0.5 text-[11px] font-semibold text-destructive">
                              <AlertTriangle className="h-3 w-3" />
                              <span>{masalah}</span>
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 rounded-full bg-accent/15 px-2.5 py-0.5 text-[11px] font-semibold text-accent">
                              <CheckCircle2 className="h-3 w-3" />
                              <span>Siap</span>
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() =>
                              setPratinjauKartu((prev) => ({
                                ...prev,
                                [item.idSementara]: !prev[item.idSementara],
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:bg-muted"
                          >
                            <Eye className="h-3.5 w-3.5" />
                            <span>
                              {sedangPratinjau ? "Edit" : "Pratinjau"}
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => hapusDraf(item.idSementara)}
                            aria-label={`Hapus draf soal ${indeksAsli + 1}`}
                            className="rounded-lg border border-border p-1.5 text-destructive hover:bg-destructive/10"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      {sedangPratinjau ? (
                        <div className="rounded-xl border border-border bg-muted/20 p-3">
                          <TeksSoal
                            teks={item.pertanyaanTeks}
                            className="text-sm"
                          />
                        </div>
                      ) : (
                        <textarea
                          rows={3}
                          aria-label={`Teks pertanyaan soal ${indeksAsli + 1}`}
                          value={item.pertanyaanTeks}
                          onChange={(e) => {
                            const val = e.target.value;
                            perbaruiDraf(item.idSementara, (d) => ({
                              ...d,
                              pertanyaanTeks: val,
                            }));
                          }}
                          className="w-full rounded-xl border border-border bg-background p-2.5 text-sm text-foreground"
                        />
                      )}

                      {item.gambarSoal ? (
                        <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/20 p-2.5">
                          {/* biome-ignore lint/performance/noImgElement: pratinjau gambar lokal dari berkas .docx sebelum diunggah */}
                          <img
                            src={ambilUrlPreviewGambar(item.gambarSoal)}
                            alt={`Pratinjau gambar soal ${indeksAsli + 1}`}
                            className="max-h-32 rounded-lg object-contain"
                          />
                          <button
                            type="button"
                            onClick={() =>
                              perbaruiDraf(item.idSementara, (d) => ({
                                ...d,
                                gambarSoal: null,
                              }))
                            }
                            className="inline-flex items-center gap-1 rounded-lg border border-border bg-card px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/10"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Hapus Gambar</span>
                          </button>
                        </div>
                      ) : null}

                      {item.tipe === "pg" ? (
                        <div className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="text-xs font-medium text-muted-foreground">
                                Kunci:
                              </span>
                              {item.opsi.map((o) => {
                                const aktif = item.kunciPg === o.kunci;
                                return (
                                  <button
                                    key={o.kunci}
                                    type="button"
                                    onClick={() =>
                                      perbaruiDraf(item.idSementara, (d) => ({
                                        ...d,
                                        kunciPg: o.kunci,
                                      }))
                                    }
                                    className={`h-7 min-w-7 rounded-lg border px-2 text-xs font-bold transition ${
                                      aktif
                                        ? "border-accent bg-accent text-accent-foreground"
                                        : item.kunciPg === null
                                          ? "border-destructive/50 bg-background text-foreground hover:bg-muted"
                                          : "border-border bg-background text-foreground hover:bg-muted"
                                    }`}
                                  >
                                    {o.kunci}
                                  </button>
                                );
                              })}
                            </div>

                            {item.opsi.length < 5 ? (
                              <button
                                type="button"
                                onClick={() =>
                                  perbaruiDraf(item.idSementara, (d) => ({
                                    ...d,
                                    opsi: [
                                      ...d.opsi,
                                      {
                                        kunci: "E",
                                        teks: "",
                                        gambarLokal: null,
                                      },
                                    ],
                                  }))
                                }
                                className="inline-flex items-center gap-1 rounded-lg border border-border px-2 py-1 text-xs text-foreground hover:bg-muted"
                              >
                                <Plus className="h-3 w-3" />
                                <span>Tambah Opsi E</span>
                              </button>
                            ) : (
                              <button
                                type="button"
                                onClick={() =>
                                  perbaruiDraf(item.idSementara, (d) => ({
                                    ...d,
                                    opsi: d.opsi.slice(0, 4),
                                    kunciPg:
                                      d.kunciPg === "E" ? null : d.kunciPg,
                                  }))
                                }
                                className="text-xs text-muted-foreground hover:text-foreground"
                              >
                                Hapus Opsi E
                              </button>
                            )}
                          </div>

                          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                            {item.opsi.map((opsi, opsiIdx) => (
                              <div
                                key={opsi.kunci}
                                className="flex items-center gap-2 rounded-xl border border-border bg-background px-2.5 py-1.5"
                              >
                                <span className="text-xs font-bold text-foreground">
                                  {opsi.kunci}.
                                </span>
                                <input
                                  type="text"
                                  value={opsi.teks}
                                  aria-label={`Opsi ${opsi.kunci} soal ${indeksAsli + 1}`}
                                  onChange={(e) => {
                                    const val = e.target.value;
                                    perbaruiDraf(item.idSementara, (d) => ({
                                      ...d,
                                      opsi: d.opsi.map((x, k) =>
                                        k === opsiIdx ? { ...x, teks: val } : x,
                                      ),
                                    }));
                                  }}
                                  className="h-8 flex-1 bg-transparent text-xs text-foreground focus:outline-none"
                                />
                                {opsi.gambarLokal ? (
                                  <div className="flex items-center gap-1">
                                    {/* biome-ignore lint/performance/noImgElement: pratinjau gambar opsi lokal dari berkas .docx */}
                                    <img
                                      src={ambilUrlPreviewGambar(
                                        opsi.gambarLokal,
                                      )}
                                      alt={`Gambar opsi ${opsi.kunci}`}
                                      className="h-8 w-8 rounded object-cover"
                                    />
                                    <button
                                      type="button"
                                      onClick={() =>
                                        perbaruiDraf(item.idSementara, (d) => ({
                                          ...d,
                                          opsi: d.opsi.map((x, k) =>
                                            k === opsiIdx
                                              ? { ...x, gambarLokal: null }
                                              : x,
                                          ),
                                        }))
                                      }
                                      aria-label={`Hapus gambar opsi ${opsi.kunci}`}
                                      className="text-destructive"
                                    >
                                      <X className="h-3.5 w-3.5" />
                                    </button>
                                  </div>
                                ) : null}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}

                      {item.tipe === "isian_angka" ? (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                          <input
                            type="text"
                            aria-label={`Kunci angka soal ${indeksAsli + 1}`}
                            placeholder="Kunci angka (mis. 31,4)"
                            value={item.kunciAngkaTeks}
                            onChange={(e) => {
                              const val = e.target.value;
                              perbaruiDraf(item.idSementara, (d) => ({
                                ...d,
                                kunciAngkaTeks: val,
                              }));
                            }}
                            className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
                          />
                          <input
                            type="text"
                            aria-label={`Toleransi angka soal ${indeksAsli + 1}`}
                            placeholder="Toleransi (mis. 0)"
                            value={item.toleransiTeks}
                            onChange={(e) => {
                              const val = e.target.value;
                              perbaruiDraf(item.idSementara, (d) => ({
                                ...d,
                                toleransiTeks: val,
                              }));
                            }}
                            className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
                          />
                          <input
                            type="text"
                            aria-label={`Satuan angka soal ${indeksAsli + 1}`}
                            placeholder="Satuan (opsional)"
                            value={item.satuanAngka}
                            onChange={(e) => {
                              const val = e.target.value;
                              perbaruiDraf(item.idSementara, (d) => ({
                                ...d,
                                satuanAngka: val,
                              }));
                            }}
                            className="h-9 rounded-lg border border-border bg-background px-2.5 text-xs text-foreground"
                          />
                        </div>
                      ) : null}

                      {item.tipe === "isian_singkat" ? (
                        <textarea
                          rows={2}
                          aria-label={`Variasi jawaban benar soal ${indeksAsli + 1}`}
                          placeholder="Variasi jawaban benar (satu per baris)"
                          value={item.variasiSingkatTeks}
                          onChange={(e) => {
                            const val = e.target.value;
                            perbaruiDraf(item.idSementara, (d) => ({
                              ...d,
                              variasiSingkatTeks: val,
                            }));
                          }}
                          className="w-full rounded-lg border border-border bg-background p-2 text-xs text-foreground"
                        />
                      ) : null}

                      {item.tipe === "uraian" ? (
                        <div className="space-y-2">
                          <textarea
                            rows={2}
                            aria-label={`Pedoman penskoran uraian soal ${indeksAsli + 1}`}
                            placeholder="Pedoman penskoran / rubrik uraian (opsional)"
                            value={item.pedomanUraian}
                            onChange={(e) => {
                              const val = e.target.value;
                              perbaruiDraf(item.idSementara, (d) => ({
                                ...d,
                                pedomanUraian: val,
                              }));
                            }}
                            className="w-full rounded-lg border border-border bg-background p-2 text-xs text-foreground"
                          />
                          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-foreground">
                            <input
                              type="checkbox"
                              checked={item.izinkanFotoJawaban}
                              onChange={(e) => {
                                const cek = e.target.checked;
                                perbaruiDraf(item.idSementara, (d) => ({
                                  ...d,
                                  izinkanFotoJawaban: cek,
                                }));
                              }}
                              className="h-3.5 w-3.5 accent-primary"
                            />
                            <span>Izinkan unggah foto jawaban siswa</span>
                          </label>
                        </div>
                      ) : null}
                    </article>
                  );
                })
              )}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border bg-card px-6 py-4">
          {langkah === "sumber" ? (
            <>
              <button
                type="button"
                onClick={() => onOpenChange(false)}
                className="rounded-xl border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted"
              >
                Batal
              </button>
              {tabSumber === "tempel" ? (
                <button
                  type="button"
                  onClick={prosesTeksTempel}
                  className="rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:opacity-95"
                >
                  Proses &amp; Pratinjau Soal
                </button>
              ) : null}
            </>
          ) : (
            <>
              <button
                type="button"
                disabled={menyimpan}
                onClick={() => {
                  setLangkah("sumber");
                  setGalatSimpan(null);
                }}
                className="rounded-xl border border-border px-4 py-2 text-sm font-medium text-foreground hover:bg-muted disabled:opacity-50"
              >
                Kembali ke Sumber
              </button>
              <button
                type="button"
                disabled={menyimpan || drafList.length === 0}
                onClick={simpanSemua}
                className="inline-flex items-center gap-2 rounded-xl bg-primary px-5 py-2 text-sm font-semibold text-primary-foreground hover:opacity-95 disabled:opacity-50"
              >
                {menyimpan ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>{progresSimpan ?? "Menyimpan..."}</span>
                  </>
                ) : (
                  <span>Simpan Semua ({drafList.length} Soal)</span>
                )}
              </button>
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
