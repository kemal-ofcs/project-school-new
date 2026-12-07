"use client";

import { Calculator, Grid3X3, Sigma } from "lucide-react";
import { useId, useState } from "react";

type ModeBuilder =
  | null
  | "pecahan"
  | "pangkat"
  | "subskrip"
  | "akar"
  | "sistem"
  | "matriks"
  | "tabel";

const SIMBOL_CEPAT: Array<{ label: string; sisip: string; judul: string }> = [
  { label: "×", sisip: "$\\times$", judul: "Perkalian" },
  { label: "÷", sisip: "$\\div$", judul: "Pembagian" },
  { label: "±", sisip: "$\\pm$", judul: "Plus-minus" },
  { label: "≈", sisip: "$\\approx$", judul: "Kira-kira sama dengan" },
  { label: "≠", sisip: "$\\neq$", judul: "Tidak sama dengan" },
  { label: "≤", sisip: "$\\le$", judul: "Kurang dari atau sama dengan" },
  { label: "≥", sisip: "$\\ge$", judul: "Lebih dari atau sama dengan" },
  { label: "°", sisip: "$^\\circ$", judul: "Derajat" },
  { label: "π", sisip: "$\\pi$", judul: "Pi" },
  { label: "∠", sisip: "$\\angle$", judul: "Sudut" },
  { label: "△", sisip: "$\\triangle$", judul: "Segitiga" },
  { label: "→", sisip: "$\\rightarrow$", judul: "Panah reaksi" },
  { label: "∞", sisip: "$\\infty$", judul: "Tak hingga" },
];

const SATUAN_UMUM: Array<{ label: string; sisip: string }> = [
  { label: "cm²", sisip: "$\\text{cm}^2$" },
  { label: "cm³", sisip: "$\\text{cm}^3$" },
  { label: "m/s²", sisip: "$\\text{m/s}^2$" },
  { label: "°C", sisip: "$^\\circ\\text{C}$" },
  { label: "H₂O", sisip: "$\\text{H}_2\\text{O}$" },
  { label: "CO₂", sisip: "$\\text{CO}_2$" },
];

export function PaletRumus({
  onSisipkan,
  sembunyikanTabel = false,
}: {
  onSisipkan: (teks: string) => void;
  sembunyikanTabel?: boolean;
}) {
  const id = useId();
  const [mode, setMode] = useState<ModeBuilder>(null);
  const [arg1, setArg1] = useState("");
  const [arg2, setArg2] = useState("");
  const [barisTabel, setBarisTabel] = useState("2");
  const [kolomTabel, setKolomTabel] = useState("2");

  function bukaMode(target: Exclude<ModeBuilder, null>) {
    if (mode === target) {
      setMode(null);
      return;
    }
    setMode(target);
    if (target === "pecahan") {
      setArg1("1");
      setArg2("2");
    } else if (target === "pangkat") {
      setArg1("x");
      setArg2("2");
    } else if (target === "subskrip") {
      setArg1("H");
      setArg2("2");
    } else if (target === "akar") {
      setArg1("2");
      setArg2("x");
    } else if (target === "sistem") {
      setArg1("2x + y = 7");
      setArg2("x - y = 2");
    } else if (target === "matriks") {
      setArg1("1, 2");
      setArg2("3, 4");
    }
  }

  function terapkanBuilder() {
    if (mode === "pecahan") {
      const a = arg1.trim() || "a";
      const b = arg2.trim() || "b";
      onSisipkan(`$\\frac{${a}}{${b}}$`);
    } else if (mode === "pangkat") {
      const basis = arg1.trim() || "x";
      const eksponen = arg2.trim() || "2";
      onSisipkan(`$${basis}^{${eksponen}}$`);
    } else if (mode === "subskrip") {
      const basis = arg1.trim() || "x";
      const sub = arg2.trim() || "1";
      onSisipkan(`$${basis}_{${sub}}$`);
    } else if (mode === "akar") {
      const indeks = arg1.trim();
      const isi = arg2.trim() || "x";
      if (!indeks || indeks === "2") {
        onSisipkan(`$\\sqrt{${isi}}$`);
      } else {
        onSisipkan(`$\\sqrt[${indeks}]{${isi}}$`);
      }
    } else if (mode === "sistem") {
      const p1 = arg1.trim() || "x + y = 5";
      const p2 = arg2.trim() || "x - y = 1";
      onSisipkan(`$$\\begin{cases} ${p1} \\\\ ${p2} \\end{cases}$$`);
    } else if (mode === "matriks") {
      const r1 = (arg1.trim() || "1, 2")
        .split(",")
        .map((s) => s.trim() || "0")
        .join(" & ");
      const r2 = (arg2.trim() || "3, 4")
        .split(",")
        .map((s) => s.trim() || "0")
        .join(" & ");
      onSisipkan(`$$\\begin{pmatrix} ${r1} \\\\ ${r2} \\end{pmatrix}$$`);
    } else if (mode === "tabel") {
      const jmlBaris = Math.max(1, Math.min(8, Number(barisTabel) || 2));
      const jmlKolom = Math.max(2, Math.min(6, Number(kolomTabel) || 2));
      const header = `| ${Array.from({ length: jmlKolom }, (_, i) => `Kolom ${i + 1}`).join(" | ")} |`;
      const pemisah = `| ${Array.from({ length: jmlKolom }, () => "---").join(" | ")} |`;
      const isi = Array.from(
        { length: jmlBaris },
        () =>
          `| ${Array.from({ length: jmlKolom }, () => "...").join(" | ")} |`,
      ).join("\n");
      onSisipkan(`\n${header}\n${pemisah}\n${isi}\n`);
    }
    setMode(null);
  }

  return (
    <div className="rounded-xl border border-border bg-muted/40 p-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 px-1.5 text-xs font-semibold text-muted-foreground">
          <Calculator className="h-3.5 w-3.5" />
          <span>Rumus:</span>
        </span>

        <button
          type="button"
          onClick={() => bukaMode("pecahan")}
          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
            mode === "pecahan"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-muted"
          }`}
        >
          Pecahan a/b
        </button>
        <button
          type="button"
          onClick={() => bukaMode("pangkat")}
          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
            mode === "pangkat"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-muted"
          }`}
        >
          Pangkat xⁿ
        </button>
        <button
          type="button"
          onClick={() => bukaMode("subskrip")}
          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
            mode === "subskrip"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-muted"
          }`}
        >
          Subskrip xₙ
        </button>
        <button
          type="button"
          onClick={() => bukaMode("akar")}
          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
            mode === "akar"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-muted"
          }`}
        >
          Akar √x
        </button>
        <button
          type="button"
          onClick={() => bukaMode("sistem")}
          className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
            mode === "sistem"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-muted"
          }`}
        >
          <Sigma className="h-3.5 w-3.5" />
          <span>Sistem Persamaan</span>
        </button>
        <button
          type="button"
          onClick={() => bukaMode("matriks")}
          className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
            mode === "matriks"
              ? "border-primary bg-primary text-primary-foreground"
              : "border-border bg-card text-foreground hover:bg-muted"
          }`}
        >
          Matriks
        </button>
        {!sembunyikanTabel ? (
          <button
            type="button"
            onClick={() => bukaMode("tabel")}
            className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
              mode === "tabel"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-card text-foreground hover:bg-muted"
            }`}
          >
            <Grid3X3 className="h-3.5 w-3.5" />
            <span>Tabel</span>
          </button>
        ) : null}
      </div>

      <div className="mt-2 flex flex-wrap items-center gap-1">
        {SIMBOL_CEPAT.map((item) => (
          <button
            key={item.label}
            type="button"
            title={item.judul}
            onClick={() => onSisipkan(item.sisip)}
            className="min-w-7 rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-foreground hover:bg-muted"
          >
            {item.label}
          </button>
        ))}
        <span className="mx-1 h-4 w-px bg-border" />
        {SATUAN_UMUM.map((sat) => (
          <button
            key={sat.label}
            type="button"
            onClick={() => onSisipkan(sat.sisip)}
            className="rounded-md border border-border bg-card px-2 py-1 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {sat.label}
          </button>
        ))}
      </div>

      {mode ? (
        <div className="mt-2.5 flex flex-wrap items-end gap-2 rounded-lg border border-border bg-card p-3">
          {mode === "tabel" ? (
            <>
              <div className="space-y-1">
                <label
                  htmlFor={`${id}-baris`}
                  className="block text-xs font-medium text-muted-foreground"
                >
                  Baris Data
                </label>
                <input
                  id={`${id}-baris`}
                  type="number"
                  min={1}
                  max={8}
                  value={barisTabel}
                  onChange={(e) => setBarisTabel(e.target.value)}
                  className="h-9 w-20 rounded-lg border border-border bg-background px-2.5 text-sm text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={`${id}-kolom`}
                  className="block text-xs font-medium text-muted-foreground"
                >
                  Kolom
                </label>
                <input
                  id={`${id}-kolom`}
                  type="number"
                  min={2}
                  max={6}
                  value={kolomTabel}
                  onChange={(e) => setKolomTabel(e.target.value)}
                  className="h-9 w-20 rounded-lg border border-border bg-background px-2.5 text-sm text-foreground"
                />
              </div>
            </>
          ) : (
            <>
              <div className="space-y-1">
                <label
                  htmlFor={`${id}-arg1`}
                  className="block text-xs font-medium text-muted-foreground"
                >
                  {mode === "pecahan"
                    ? "Pembilang"
                    : mode === "akar"
                      ? "Derajat Akar (2 = √)"
                      : mode === "sistem"
                        ? "Baris 1"
                        : mode === "matriks"
                          ? "Baris 1 (pisah koma)"
                          : "Basis"}
                </label>
                <input
                  id={`${id}-arg1`}
                  type="text"
                  value={arg1}
                  onChange={(e) => setArg1(e.target.value)}
                  className="h-9 w-36 rounded-lg border border-border bg-background px-2.5 text-sm text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label
                  htmlFor={`${id}-arg2`}
                  className="block text-xs font-medium text-muted-foreground"
                >
                  {mode === "pecahan"
                    ? "Penyebut"
                    : mode === "pangkat"
                      ? "Pangkat"
                      : mode === "subskrip"
                        ? "Indeks Bawah"
                        : mode === "akar"
                          ? "Nilai Dalam Akar"
                          : mode === "matriks"
                            ? "Baris 2 (pisah koma)"
                            : "Baris 2"}
                </label>
                <input
                  id={`${id}-arg2`}
                  type="text"
                  value={arg2}
                  onChange={(e) => setArg2(e.target.value)}
                  className="h-9 w-36 rounded-lg border border-border bg-background px-2.5 text-sm text-foreground"
                />
              </div>
            </>
          )}

          <button
            type="button"
            onClick={terapkanBuilder}
            className="h-9 rounded-lg bg-primary px-3 text-xs font-semibold text-primary-foreground hover:opacity-95"
          >
            Sisipkan
          </button>
          <button
            type="button"
            onClick={() => setMode(null)}
            className="h-9 rounded-lg border border-border px-3 text-xs font-medium text-muted-foreground hover:bg-muted"
          >
            Batal
          </button>
        </div>
      ) : null}
    </div>
  );
}
