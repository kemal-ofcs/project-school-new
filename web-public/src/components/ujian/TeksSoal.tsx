"use client";

import katex from "katex";
import "katex/dist/katex.min.css";
import { Fragment, useEffect, useRef } from "react";
import { parseInlineSoal, parseTeksSoal } from "@/lib/ujian/parse-teks-soal";
import { cn } from "@/lib/utils";

function RumusKatex({
  ekspresi,
  displayMode = false,
}: {
  ekspresi: string;
  displayMode?: boolean;
}) {
  const containerRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    katex.render(ekspresi, el, {
      displayMode,
      trust: false,
      throwOnError: false,
      strict: "ignore",
      maxSize: 10,
      maxExpand: 200,
    });
  }, [ekspresi, displayMode]);

  return (
    <span
      ref={containerRef}
      className={cn(
        displayMode
          ? "my-2 block overflow-x-auto py-1 text-center"
          : "inline-block align-middle",
      )}
    />
  );
}

function beriKunciUnik<T>(
  daftar: ReadonlyArray<T>,
  ekstrakLabel: (item: T) => string,
): Array<{ key: string; item: T }> {
  const hitung = new Map<string, number>();
  return daftar.map((item) => {
    const dasar = ekstrakLabel(item);
    const ke = (hitung.get(dasar) ?? 0) + 1;
    hitung.set(dasar, ke);
    return { key: `${dasar}#${ke}`, item };
  });
}

function BarisInline({ teks }: { teks: string }) {
  const token = beriKunciUnik(
    parseInlineSoal(teks),
    (t) => `${t.jenis}:${t.nilai.slice(0, 24)}`,
  );
  return (
    <>
      {token.map(({ key, item }) =>
        item.jenis === "rumus_inline" ? (
          <RumusKatex key={key} ekspresi={item.nilai} />
        ) : (
          <Fragment key={key}>{item.nilai}</Fragment>
        ),
      )}
    </>
  );
}

export function TeksSoal({
  teks,
  className,
}: {
  teks: string;
  className?: string;
}) {
  const blok = beriKunciUnik(parseTeksSoal(teks), (b) => {
    if (b.jenis === "rumus_blok") return `rb:${b.nilai.slice(0, 24)}`;
    if (b.jenis === "tabel")
      return `tbl:${b.header.join("|")}:${b.baris.length}`;
    return `p:${b.isi
      .map((t) => t.nilai)
      .join("")
      .slice(0, 24)}`;
  });

  if (blok.length === 0) {
    return null;
  }

  return (
    <div
      className={cn("space-y-2.5 leading-relaxed text-foreground", className)}
    >
      {blok.map(({ key, item }) => {
        if (item.jenis === "rumus_blok") {
          return <RumusKatex key={key} ekspresi={item.nilai} displayMode />;
        }

        if (item.jenis === "tabel") {
          const headerBerkey = beriKunciUnik(item.header, (h) => `h:${h}`);
          const barisBerkey = beriKunciUnik(
            item.baris,
            (r) => `r:${r.join("|").slice(0, 24)}`,
          );
          return (
            <div key={key} className="overflow-x-auto">
              <table className="w-full border-collapse rounded-lg border border-border text-sm">
                <thead>
                  <tr className="bg-muted/70">
                    {headerBerkey.map(({ key: hKey, item: h }) => (
                      <th
                        key={hKey}
                        className="border border-border px-3 py-1.5 text-left font-semibold text-foreground"
                      >
                        <BarisInline teks={h} />
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {barisBerkey.map(({ key: rKey, item: row }) => {
                    const selBerkey = beriKunciUnik(row, (s) => `c:${s}`);
                    return (
                      <tr key={rKey} className="bg-card">
                        {selBerkey.map(({ key: cKey, item: sel }) => (
                          <td
                            key={cKey}
                            className="border border-border px-3 py-1.5 text-foreground"
                          >
                            <BarisInline teks={sel} />
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          );
        }

        const isiBerkey = beriKunciUnik(
          item.isi,
          (t) => `${t.jenis}:${t.nilai.slice(0, 24)}`,
        );
        return (
          <p key={key} className="whitespace-pre-wrap">
            {isiBerkey.map(({ key: tKey, item: tok }) =>
              tok.jenis === "rumus_inline" ? (
                <RumusKatex key={tKey} ekspresi={tok.nilai} />
              ) : (
                <Fragment key={tKey}>{tok.nilai}</Fragment>
              ),
            )}
          </p>
        );
      })}
    </div>
  );
}
