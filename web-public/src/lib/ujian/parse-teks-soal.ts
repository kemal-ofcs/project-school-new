export type TokenInlineSoal =
  | { jenis: "teks"; nilai: string }
  | { jenis: "rumus_inline"; nilai: string };

export type BlokTeksSoal =
  | { jenis: "paragraf"; isi: TokenInlineSoal[] }
  | { jenis: "rumus_blok"; nilai: string }
  | { jenis: "tabel"; header: string[]; baris: string[][] };

function pecahSelTabel(baris: string): string[] {
  const rapi = baris.trim();
  const tanpaUjung = rapi.replace(/^\|/, "").replace(/\|$/, "");
  const sel: string[] = [];
  let buf = "";
  let dalamRumus = false;

  for (let i = 0; i < tanpaUjung.length; i++) {
    const ch = tanpaUjung[i];
    const next = tanpaUjung[i + 1];
    if (ch === "\\" && (next === "$" || next === "|")) {
      if (next === "|") {
        buf += "|";
      } else {
        buf += "\\$";
      }
      i++;
      continue;
    }
    if (ch === "$") {
      dalamRumus = !dalamRumus;
      buf += ch;
      continue;
    }
    if (ch === "|" && !dalamRumus) {
      sel.push(buf.trim());
      buf = "";
      continue;
    }
    buf += ch;
  }
  sel.push(buf.trim());
  return sel;
}

function adalahGarisPemisahTabel(baris: string): boolean {
  const sel = pecahSelTabel(baris);
  return sel.length >= 2 && sel.every((s) => /^:?-{3,}:?$/.test(s));
}

export function parseInlineSoal(teks: string): TokenInlineSoal[] {
  const hasil: TokenInlineSoal[] = [];
  let buf = "";
  let i = 0;

  while (i < teks.length) {
    if (teks[i] === "\\" && teks[i + 1] === "$") {
      buf += "$";
      i += 2;
      continue;
    }

    if (teks[i] === "$") {
      // Cari penutup `$` di baris yang sama atau teks berikut (bukan `$$`)
      if (teks[i + 1] === "$") {
        const tutupBlok = teks.indexOf("$$", i + 2);
        if (tutupBlok !== -1) {
          if (buf) {
            hasil.push({ jenis: "teks", nilai: buf });
            buf = "";
          }
          const isi = teks.slice(i + 2, tutupBlok).trim();
          if (isi) hasil.push({ jenis: "rumus_inline", nilai: isi });
          i = tutupBlok + 2;
          continue;
        }
      }

      let j = i + 1;
      let ketemu = -1;
      while (j < teks.length) {
        if (teks[j] === "\\" && teks[j + 1] === "$") {
          j += 2;
          continue;
        }
        if (teks[j] === "\n") break;
        if (teks[j] === "$") {
          ketemu = j;
          break;
        }
        j++;
      }

      if (ketemu > i + 1) {
        const isi = teks.slice(i + 1, ketemu).trim();
        if (isi) {
          if (buf) {
            hasil.push({ jenis: "teks", nilai: buf });
            buf = "";
          }
          hasil.push({ jenis: "rumus_inline", nilai: isi });
          i = ketemu + 1;
          continue;
        }
      }
    }

    buf += teks[i];
    i++;
  }

  if (buf) {
    hasil.push({ jenis: "teks", nilai: buf });
  }
  return hasil;
}

export function parseTeksSoal(mentah: string): BlokTeksSoal[] {
  const teks = mentah.replace(/\r\n/g, "\n");
  const barisList = teks.split("\n");
  const blok: BlokTeksSoal[] = [];

  let i = 0;
  let paragrafAktif: string[] = [];

  const flushParagraf = () => {
    const gabung = paragrafAktif.join("\n").trim();
    if (gabung) {
      blok.push({ jenis: "paragraf", isi: parseInlineSoal(gabung) });
    }
    paragrafAktif = [];
  };

  while (i < barisList.length) {
    const baris = barisList[i] ?? "";
    const rapi = baris.trim();

    // 1. Blok rumus `$$ ... $$`
    if (rapi.startsWith("$$")) {
      const tutupPertama = rapi.indexOf("$$", 2);
      if (
        rapi.endsWith("$$") &&
        rapi.length > 4 &&
        tutupPertama === rapi.length - 2
      ) {
        flushParagraf();
        blok.push({
          jenis: "rumus_blok",
          nilai: rapi.slice(2, -2).trim(),
        });
        i++;
        continue;
      }
      // Multi-baris `$$` hanya dibuka jika tidak ada penutup `$$` lain di baris ini
      if (tutupPertama === -1) {
        let j = i + 1;
        const isiRumus: string[] = [rapi.slice(2)];
        let ketemu = false;
        while (j < barisList.length) {
          const b = (barisList[j] ?? "").trim();
          if (b.endsWith("$$")) {
            isiRumus.push(b.slice(0, -2));
            ketemu = true;
            break;
          }
          isiRumus.push(barisList[j] ?? "");
          j++;
        }
        if (ketemu) {
          flushParagraf();
          blok.push({ jenis: "rumus_blok", nilai: isiRumus.join("\n").trim() });
          i = j + 1;
          continue;
        }
      }
    }

    // 2. Tabel Markdown sederhana (`| a | b |` + `| --- | --- |`)
    const barisBerikut = barisList[i + 1] ?? "";
    if (
      rapi.includes("|") &&
      barisBerikut.includes("|") &&
      adalahGarisPemisahTabel(barisBerikut)
    ) {
      flushParagraf();
      const header = pecahSelTabel(baris);
      const barisTabel: string[][] = [];
      let j = i + 2;
      while (j < barisList.length) {
        const calon = (barisList[j] ?? "").trim();
        if (!calon.includes("|")) break;
        barisTabel.push(pecahSelTabel(calon));
        j++;
      }
      blok.push({ jenis: "tabel", header, baris: barisTabel });
      i = j;
      continue;
    }

    // 3. Pemisah paragraf kosong
    if (!rapi) {
      flushParagraf();
      i++;
      continue;
    }

    paragrafAktif.push(baris);
    i++;
  }

  flushParagraf();
  return blok;
}
