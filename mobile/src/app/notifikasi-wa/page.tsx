"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { MobileAppShell } from "@/components/MobileAppShell";
import { WaQueueEmptyDiagnostic } from "@/components/notifikasi-wa/WaQueueEmptyDiagnostic";
import { WaTemplateDialog } from "@/components/notifikasi-wa/WaTemplateDialog";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Modal } from "@/components/ui/Modal";
import { canAccessArea, hasPermission } from "@/lib/auth/access";
import { triggerHaptic } from "@/lib/client/haptics";
import { openWhatsAppChat } from "@/lib/client/open-url";
import { useAuth } from "@/lib/context/AuthContext";
import {
  cancelWaNotificationGateway,
  drainWaQueueGateway,
  getWaConfigGateway,
  listWaNotificationsGateway,
  saveWaConfigGateway,
  sendWaTestGateway,
  type WaConfig,
  type WaNotificationItem,
} from "@/lib/gateways/wa-notification";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import { tanggalTampil } from "@/lib/validations/tutup-buku";
import { WA_TEMPLATE_KINDS_DISUNTING } from "@/lib/validations/wa-notification";

/**
 * Tinjauan antrean WhatsApp versi genggam — HANYA BACA, dan dari CLOUD.
 *
 * `notifikasi_wa` berada di luar `SNAPSHOT_TABLES`: barisnya lahir di perangkat
 * yang melakukan pemindaian, didorong ke cloud, dan TIDAK pernah ditarik
 * kembali. Membaca tabel lokal di ponsel yang bukan terminal karena itu selalu
 * menghasilkan daftar kosong — dan kosong tidak bisa dibedakan dari "tidak ada
 * notifikasi". Karena itu gateway-nya bercabang ke `mobile_list_wa_notifications`
 * yang membaca cloud.
 *
 * Konsekuensinya halaman ini MENUNTUT JARINGAN, dan kegagalannya wajib berkata
 * apa adanya alih-alih menampilkan daftar kosong.
 *
 * PARITAS DENGAN DESKTOP. Versi pertama halaman ini sengaja hanya-baca, dengan
 * alasan "membatalkan menyentuh pengiriman pesan ke nomor wali, dan itu pantas
 * dibuat di layar besar". Alasan itu keliru sebagai aturan: justru pembatalan
 * adalah tindakan yang paling mendesak waktunya — pesan yang salah harus
 * dihentikan SEBELUM terkirim, dan orang yang menyadarinya sering sedang tidak
 * di depan laptop. Menutupnya tidak membuat keputusan itu lebih hati-hati, ia
 * hanya membuatnya terlambat.
 *
 * Yang dijaga bukan kewenangannya melainkan kebenarannya: pembatalan dan
 * pengantrean di Mobile menuju CLOUD lewat `mobile_cancel_wa_notification` dan
 * `mobile_queue_wa_notification`. Memakai ulang command Desktop di sini akan
 * mengubah SQLite lokal yang tidak pernah punya barisnya — `UPDATE` mengenai
 * nol baris, tidak ada event outbox, dan tombolnya mengembalikan sukses tanpa
 * membatalkan apa pun. Tombol yang berbohong lebih buruk daripada tombol yang
 * tidak ada.
 */

const BATAS_ANTREAN = 200;

const STATUS_PILIHAN = ["Semua", "Menunggu", "Terkirim", "Gagal", "Dibatalkan"];

const JENIS_LABEL: Record<string, string> = {
  scan_masuk: "Scan Masuk",
  scan_pulang: "Scan Pulang",
  bolos: "Bolos",
  ambang_alfa: "Ambang Alfa",
  koreksi_admin: "Koreksi Admin",
  import_manual: "Import Manual",
  uks: "Kunjungan UKS",
  tagihan: "Pengingat Tagihan",
  tutup_buku: "Tutup Buku",
  rapor: "Pengumuman Rapor",
};

const NAMA_HARI_PENGINGAT = [
  "Tidak dipakai",
  "Senin",
  "Selasa",
  "Rabu",
  "Kamis",
  "Jumat",
  "Sabtu",
  "Minggu",
];

/**
 * Sakelar jenis notifikasi, sama dengan kartu Notifikasi WhatsApp di
 * Pengaturan Web/Desktop. Disimpan bersama konfigurasi gateway lewat
 * `saveWaConfigGateway`, yang juga menulis cerminannya ke setting tersinkron.
 */
const SAKELAR_JENIS: ReadonlyArray<
  readonly [
    (
      | "scanMasukEnabled"
      | "scanPulangEnabled"
      | "bolosEnabled"
      | "ambangAlfaEnabled"
      | "koreksiAdminEnabled"
      | "importManualEnabled"
      | "uksEnabled"
      | "tagihanEnabled"
      | "raporEnabled"
    ),
    string,
  ]
> = [
  ["scanMasukEnabled", "Scan masuk"],
  ["scanPulangEnabled", "Scan pulang"],
  ["bolosEnabled", "Tidak ikut pelajaran (bolos)"],
  ["ambangAlfaEnabled", "Ambang alfa"],
  ["koreksiAdminEnabled", "Koreksi admin"],
  ["importManualEnabled", "Input manual"],
  ["uksEnabled", "Kunjungan UKS"],
  ["tagihanEnabled", "Pengingat tagihan siswa"],
  ["raporEnabled", "Pengumuman terbit rapor"],
];

function warnaStatus(status: string) {
  if (status === "Terkirim")
    return "border-emerald-400/30 bg-emerald-400/10 text-emerald-200";
  if (status === "Gagal")
    return "border-rose-400/30 bg-rose-400/10 text-rose-200";
  if (status === "Dibatalkan")
    return "border-slate-400/30 bg-slate-400/10 text-slate-300";
  return "border-amber-400/30 bg-amber-400/10 text-amber-200";
}

function formatWaktu(value: string) {
  if (!value) return "-";
  const bersih = value.replace(" ", "T");
  const waktu = new Date(bersih.endsWith("Z") ? bersih : `${bersih}Z`);
  if (Number.isNaN(waktu.getTime())) return value;
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  }).format(waktu);
}

export default function NotifikasiWaMobilePage() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const canView = canAccessArea(user, "notifikasi_wa");

  const [items, setItems] = useState<WaNotificationItem[]>([]);
  const [status, setStatus] = useState("Semua");
  const [tanggal, setTanggal] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [kabar, setKabar] = useState("");
  const [modalConfig, setModalConfig] = useState(false);
  const [modalTemplate, setModalTemplate] = useState(false);
  const [config, setConfig] = useState<WaConfig | null>(null);
  const [testPhone, setTestPhone] = useState("");
  const [sendingTest, setSendingTest] = useState(false);
  const [testFeedback, setTestFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();

  /**
   * Penjaga klik ganda.
   *
   * Di halaman ini akibatnya bukan data ganda melainkan pembatalan yang
   * berlomba: dua permintaan pada baris yang sama, dan yang kedua menemukan
   * statusnya sudah bukan `Menunggu` lalu melapor gagal — padahal pembatalannya
   * berhasil. Pengguna akan mengira pesannya tetap terkirim.
   */
  const isSubmittingRef = useRef(false);

  // Mobile memakai static export dan tidak punya rute `/forbidden`, jadi
  // proteksinya lewat `router.replace`, bukan `redirect()`.
  useEffect(() => {
    if (authLoading) return;
    if (!isAuthenticated) {
      router.replace("/login");
      return;
    }
    if (!canView) {
      router.replace("/dashboard");
    }
  }, [authLoading, isAuthenticated, canView, router]);

  const muat = useCallback(async () => {
    setLoading(true);
    try {
      const hasil = await listWaNotificationsGateway({
        status: status === "Semua" ? null : status,
        tanggal: tanggal || null,
        // Antrean tumbuh ±1.600 baris per hari pada sekolah 800 siswa; batas
        // ini yang menjaga balasannya tetap wajar di perangkat genggam.
        limit: BATAS_ANTREAN,
      });
      setItems(hasil.items);
      setError(null);
    } catch (err) {
      setItems([]);
      setError(
        err instanceof Error
          ? `${err.message} — antrean dibaca dari cloud, jadi tinjauan ini membutuhkan koneksi.`
          : "Gagal memuat antrean. Tinjauan notifikasi membutuhkan koneksi jaringan.",
      );
    } finally {
      setLoading(false);
    }
  }, [status, tanggal]);

  useEffect(() => {
    if (authLoading || !isAuthenticated || !canView) return;
    void muat();
    getWaConfigGateway()
      .then(setConfig)
      .catch(() => null);
  }, [authLoading, isAuthenticated, canView, muat]);

  const bolehBatalkan = hasPermission(user, "notification.delete");
  const bolehKelola = hasPermission(user, "notification.manage");
  const bolehKirim = hasPermission(user, "notification.send");
  const bolehUbahTeks = hasPermission(user, "notification.template");
  const totalMenunggu = items.filter((i) => i.status === "Menunggu").length;

  async function batalkan(item: WaNotificationItem) {
    const setuju = await konfirmasi({
      title: "Batalkan pesan ini?",
      description: (
        <>
          Pesan untuk <strong>{item.nama_siswa || item.tujuan_nomor}</strong>{" "}
          tidak akan dikirim. Pembatalan hanya berlaku selama pesannya masih
          berstatus Menunggu.
        </>
      ),
      preserved:
        "Pesan lain dalam antrean dan riwayat pengiriman tidak terpengaruh.",
      confirmLabel: "Batalkan pesan",
      tone: "warning",
    });
    if (!setuju) return;

    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setError(null);
    try {
      await cancelWaNotificationGateway(item.id_notifikasi);
      setKabar("Pesan dibatalkan.");
      await muat();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pesan gagal dibatalkan.");
    } finally {
      isSubmittingRef.current = false;
    }
  }

  /**
   * Kuras antrean sekarang, tanpa menunggu penjadwal.
   *
   * Jalur pengirimannya per build — lihat `drainWaQueueGateway`.
   * Hasilnya dilaporkan apa adanya termasuk saat nol pesan terkirim: sebuah
   * tombol yang selalu menjawab "berhasil" tidak membedakan antrean kosong dari
   * gateway yang menolak.
   */
  async function kirimAntrean() {
    if (isSubmittingRef.current || !bolehKirim) return;
    const setuju = await konfirmasi({
      title: `Kirim ${totalMenunggu} pesan menunggu sekarang?`,
      description:
        "Pesan dikirim ke nomor wali murid lewat gateway WhatsApp dan tidak dapat ditarik kembali.",
      preserved:
        "Hanya baris berstatus Menunggu yang dikirim. Baris yang sudah Terkirim, Gagal, atau Dibatalkan tidak disentuh.",
      confirmLabel: "Ya, kirim sekarang",
      tone: "warning",
    });
    if (!setuju) return;

    isSubmittingRef.current = true;
    setError(null);
    try {
      const hasil = await drainWaQueueGateway();
      // Muat ulang DULU: `muat()` mengosongkan `error` saat berhasil, jadi
      // pesan pengirim yang ditulis sebelumnya ("Gateway belum diaktifkan")
      // terhapus seketika dan tombolnya tampak hanya me-refresh halaman.
      await muat();
      if (hasil.sukses) setKabar(hasil.message);
      else setError(hasil.message);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Antrean gagal dikuras.");
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function bukaWhatsApp(item: WaNotificationItem) {
    setError(null);
    const terbuka = await openWhatsAppChat(item.tujuan_nomor, item.isi_pesan);
    if (!terbuka) {
      setError(
        "WhatsApp tidak bisa dibuka. Periksa nomor wali atau pasang aplikasi WhatsApp.",
      );
    }
  }

  async function bukaPengaturan() {
    setError(null);
    try {
      setConfig(await getWaConfigGateway());
      setTestFeedback(null);
      setModalConfig(true);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Pengaturan gateway gagal dimuat.",
      );
    }
  }

  async function simpanPengaturan(peristiwa: React.FormEvent<HTMLFormElement>) {
    peristiwa.preventDefault();
    if (!config) return;
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setError(null);

    try {
      await saveWaConfigGateway(config);
      setKabar("Pengaturan gateway disimpan.");
      setModalConfig(false);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Pengaturan gagal disimpan.",
      );
    } finally {
      isSubmittingRef.current = false;
    }
  }

  async function kirimPesanUji() {
    if (!config || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSendingTest(true);
    setTestFeedback(null);
    try {
      const hasil = await sendWaTestGateway({
        phone: testPhone,
        provider: config.provider,
        apiKey: config.apiKey,
        apiUrl: config.apiUrl,
        senderNumber: config.senderNumber,
      });
      setTestFeedback({ tone: "success", message: hasil.message });
    } catch (err) {
      setTestFeedback({
        tone: "error",
        message:
          err instanceof Error ? err.message : "Gagal mengirim pesan uji.",
      });
    } finally {
      setSendingTest(false);
      isSubmittingRef.current = false;
    }
  }

  return (
    <MobileAppShell>
      <div className="flex flex-col gap-4 text-slate-100">
        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => {
              triggerHaptic("light");
              router.push("/dashboard");
            }}
            aria-label="Kembali ke Dasbor"
            className="grid size-9 place-items-center rounded-2xl bg-white/5 text-slate-300 transition hover:bg-white/10 active:scale-95"
          >
            <svg
              className="size-5"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <title>Kembali</title>
              <path d="m15 18-6-6 6-6" />
            </svg>
          </button>
          <div className="min-w-[10rem] flex-1">
            <h1 className="font-black text-lg text-white">Antrean WhatsApp</h1>
            <p className="text-[11px] text-slate-400">
              Dibaca dari cloud · membutuhkan koneksi
            </p>
          </div>
          {bolehKirim ? (
            <button
              className="shrink-0 rounded-xl bg-emerald-600 px-3 py-2 font-bold text-[11px] text-on-accent disabled:opacity-50"
              disabled={loading || totalMenunggu === 0}
              onClick={() => {
                triggerHaptic("light");
                void kirimAntrean();
              }}
              type="button"
            >
              Kirim ({totalMenunggu})
            </button>
          ) : null}
          {bolehKelola ? (
            <button
              className="shrink-0 rounded-xl border border-white/15 px-3 py-2 font-bold text-[11px] text-white"
              onClick={() => {
                triggerHaptic("light");
                void bukaPengaturan();
              }}
              type="button"
            >
              Gateway
            </button>
          ) : null}
          {bolehUbahTeks ? (
            <button
              className="shrink-0 rounded-xl border border-white/15 px-3 py-2 font-bold text-[11px] text-white"
              onClick={() => {
                triggerHaptic("light");
                setModalTemplate(true);
              }}
              type="button"
            >
              Teks Pesan
            </button>
          ) : null}
        </div>

        {error ? (
          <FeedbackBanner
            message={error}
            onClose={() => setError(null)}
            type="error"
          />
        ) : null}
        {kabar ? (
          <FeedbackBanner
            message={kabar}
            onClose={() => setKabar("")}
            type="success"
          />
        ) : null}

        <div className="rounded-3xl border border-white/10 bg-slate-900/80 p-3">
          <label
            htmlFor="wa-filter-status"
            className="text-[10px] font-semibold uppercase tracking-wide text-slate-400"
          >
            Filter status
          </label>
          <select
            id="wa-filter-status"
            value={status}
            onChange={(event) => setStatus(event.target.value)}
            className="mt-1.5 w-full rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
          >
            {STATUS_PILIHAN.map((pilihan) => (
              <option key={pilihan} value={pilihan}>
                {pilihan}
              </option>
            ))}
          </select>

          <label
            htmlFor="wa-filter-tanggal"
            className="mt-3 block text-[10px] font-semibold uppercase tracking-wide text-slate-400"
          >
            Filter tanggal
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="wa-filter-tanggal"
              type="date"
              value={tanggal}
              onChange={(event) => setTanggal(event.target.value)}
              className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950/60 px-3 py-2 text-sm text-white"
            />
            <button
              type="button"
              onClick={() => {
                triggerHaptic("light");
                void muat();
              }}
              className="rounded-xl bg-indigo-500 px-4 py-2 text-xs font-black text-on-accent transition hover:bg-indigo-400 active:scale-95"
            >
              Muat
            </button>
          </div>
        </div>

        {loading ? (
          <div className="grid place-items-center py-16">
            <div className="size-8 animate-spin rounded-full border-4 border-indigo-500 border-t-transparent" />
          </div>
        ) : items.length === 0 && !error ? (
          <WaQueueEmptyDiagnostic
            config={config}
            hasActiveFilter={status !== "Semua" || Boolean(tanggal)}
            onResetFilter={() => {
              setStatus("Semua");
              setTanggal("");
            }}
            onOpenConfig={bukaPengaturan}
            canManage={bolehKelola}
          />
        ) : (
          <ul className="flex flex-col gap-2">
            {items.map((item) => (
              <li
                key={item.id_notifikasi}
                className="rounded-2xl border border-white/10 bg-slate-900/80 p-3"
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-bold text-white">
                      {item.nama_siswa || item.tujuan_nomor}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      {item.nama_rombel ? `${item.nama_rombel} · ` : ""}
                      {item.tujuan_nomor}
                    </div>
                  </div>
                  <span
                    className={`shrink-0 rounded-full border px-2 py-0.5 text-[9px] font-bold uppercase tracking-wide ${warnaStatus(item.status)}`}
                  >
                    {item.status}
                  </span>
                </div>
                <p className="mt-2 line-clamp-3 whitespace-pre-line text-xs text-slate-300">
                  {item.isi_pesan}
                </p>
                {item.last_error ? (
                  <p className="mt-1 text-[11px] text-rose-200">
                    {item.last_error}
                  </p>
                ) : null}
                <div className="mt-2 flex flex-wrap items-center gap-3 text-[10px] text-slate-500">
                  <span className="uppercase tracking-wide">
                    {JENIS_LABEL[item.jenis] ?? item.jenis}
                  </span>
                  <span>{formatWaktu(item.created_at)}</span>
                  {item.attempt_count > 0 ? (
                    <span>{item.attempt_count}x percobaan</span>
                  ) : null}
                </div>
                {/* Hanya baris yang masih Menunggu yang bisa dibatalkan —
                    pesan yang sudah terkirim tidak bisa ditarik kembali, dan
                    menawarkan tombolnya hanya menjanjikan yang tidak bisa
                    ditepati. */}
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  {/* Kirim manual lewat aplikasi WhatsApp di ponsel ini. Status
                      sengaja tidak diubah: aplikasi tidak bisa tahu apakah
                      tombol kirim di WhatsApp benar-benar ditekan. */}
                  {bolehKirim &&
                  (item.status === "Menunggu" || item.status === "Gagal") ? (
                    <button
                      className="min-h-11 rounded-xl bg-emerald-600 px-3 font-bold text-[11px] text-on-accent"
                      onClick={() => {
                        triggerHaptic("light");
                        void bukaWhatsApp(item);
                      }}
                      type="button"
                    >
                      Buka di WhatsApp
                    </button>
                  ) : null}
                  {bolehBatalkan && item.status === "Menunggu" ? (
                    <button
                      className="rounded-xl border border-amber-400/40 px-3 py-1.5 font-bold text-[11px] text-amber-200"
                      onClick={() => {
                        triggerHaptic("light");
                        void batalkan(item);
                      }}
                      type="button"
                    >
                      Batalkan pesan
                    </button>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <WaTemplateDialog
        isOpen={modalTemplate}
        onClose={() => setModalTemplate(false)}
        onSaved={setKabar}
        kinds={WA_TEMPLATE_KINDS_DISUNTING}
      />
      <Modal
        isOpen={modalConfig}
        onClose={() => setModalConfig(false)}
        title="Gateway WhatsApp"
      >
        {config ? (
          <form className="space-y-3 text-sm" onSubmit={simpanPengaturan}>
            <div>
              <label
                className="block text-slate-400 text-xs"
                htmlFor="wa-cfg-provider"
              >
                Provider
              </label>
              <select
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-white"
                id="wa-cfg-provider"
                onChange={(e) =>
                  setConfig((c) => {
                    if (!c) return c;
                    const nextProvider = e.target.value as WaConfig["provider"];
                    return {
                      ...c,
                      provider: nextProvider,
                      intervalEnabled:
                        nextProvider === "gowa" ? true : c.intervalEnabled,
                    };
                  })
                }
                value={config.provider}
              >
                <option value="fonnte">Fonnte</option>
                <option value="wablas">Wablas</option>
                <option value="gowa">GOWA (go-whatsapp-web-multidevice)</option>
                <option value="custom">Custom</option>
              </select>
            </div>
            <div>
              <label
                className="block text-slate-400 text-xs"
                htmlFor="wa-cfg-daily-limit"
              >
                Batas harian (pesan/hari)
              </label>
              <input
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-white"
                id="wa-cfg-daily-limit"
                min={1}
                max={50000}
                onChange={(e) =>
                  setConfig((c) =>
                    c
                      ? {
                          ...c,
                          dailyLimit: parseInt(e.target.value, 10) || 1000,
                        }
                      : c,
                  )
                }
                type="number"
                value={config.dailyLimit}
              />
              {config.provider === "gowa" ? (
                <p className="mt-1 text-[11px] text-amber-300">
                  Saran aman GOWA: maksimal 250 pesan/hari.
                </p>
              ) : null}
            </div>
            <div>
              <label
                className="block text-slate-400 text-xs"
                htmlFor="wa-cfg-key"
              >
                {config.provider === "gowa"
                  ? "Basic Auth GOWA (username:password)"
                  : "API key"}
              </label>
              <input
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-white"
                id="wa-cfg-key"
                placeholder={
                  config.hasApiKey
                    ? "Tersimpan (kosongkan jika tidak diubah)"
                    : config.provider === "gowa"
                      ? "admin:passwordrahasia"
                      : ""
                }
                onChange={(e) =>
                  setConfig((c) => (c ? { ...c, apiKey: e.target.value } : c))
                }
                type="password"
                value={config.apiKey ?? ""}
              />
            </div>
            <div>
              <label
                className="block text-slate-400 text-xs"
                htmlFor="wa-cfg-url"
              >
                {config.provider === "gowa" ? "URL Server GOWA" : "API URL"}{" "}
                {config.provider !== "gowa" ? (
                  <span className="text-[10px]">(opsional)</span>
                ) : null}
              </label>
              <input
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-white"
                id="wa-cfg-url"
                placeholder={
                  config.provider === "gowa" ? "http://192.168.1.10:3000" : ""
                }
                onChange={(e) =>
                  setConfig((c) => (c ? { ...c, apiUrl: e.target.value } : c))
                }
                type="url"
                value={config.apiUrl ?? ""}
              />
            </div>
            <div>
              <label
                className="block text-slate-400 text-xs"
                htmlFor="wa-cfg-sender"
              >
                {config.provider === "gowa"
                  ? "Device ID GOWA (X-Device-Id, opsional)"
                  : "Nomor pengirim / Device ID (opsional)"}
              </label>
              <input
                className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-white"
                id="wa-cfg-sender"
                onChange={(e) =>
                  setConfig((c) =>
                    c ? { ...c, senderNumber: e.target.value } : c,
                  )
                }
                type="text"
                value={config.senderNumber ?? ""}
              />
            </div>
            <div className="flex items-center gap-2">
              <input
                checked={config.isActive}
                id="wa-cfg-aktif"
                onChange={(e) =>
                  setConfig((c) =>
                    c ? { ...c, isActive: e.target.checked } : c,
                  )
                }
                type="checkbox"
              />
              <label className="text-slate-300 text-xs" htmlFor="wa-cfg-aktif">
                Aktifkan pengiriman WhatsApp
              </label>
            </div>
            <div className="flex items-center gap-2">
              <input
                checked={config.autoSendEnabled}
                id="wa-cfg-otomatis"
                onChange={(e) =>
                  setConfig((c) =>
                    c ? { ...c, autoSendEnabled: e.target.checked } : c,
                  )
                }
                type="checkbox"
              />
              <label
                className="text-slate-300 text-xs"
                htmlFor="wa-cfg-otomatis"
              >
                Kirim otomatis tanpa menekan tombol
              </label>
            </div>
            <p className="text-[11px] text-slate-400 leading-relaxed">
              Antrean dikuras sendiri setiap menit selama aplikasi terbuka oleh
              operator yang berizin mengirim notifikasi. Di Android, aplikasi
              yang di-minimize berhenti mengirim.
            </p>
            <fieldset className="space-y-2 rounded-xl border border-white/10 p-3">
              <legend className="px-1 text-slate-400 text-xs">
                Jenis notifikasi yang diantre
              </legend>
              {SAKELAR_JENIS.map(([kunci, label]) => (
                <div className="flex items-center gap-2" key={kunci}>
                  <input
                    checked={config[kunci]}
                    id={`wa-cfg-${kunci}`}
                    onChange={(e) =>
                      setConfig((c) =>
                        c ? { ...c, [kunci]: e.target.checked } : c,
                      )
                    }
                    type="checkbox"
                  />
                  <label
                    className="text-slate-300 text-xs"
                    htmlFor={`wa-cfg-${kunci}`}
                  >
                    {label}
                  </label>
                </div>
              ))}
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Ikut sinkronisasi ke semua perangkat dan dibaca saat pesan
                diantre. Jenis yang dimatikan tidak diantre lagi, dan pesannya
                yang masih menunggu dibatalkan saat antrean dikirim.
              </p>
            </fieldset>
            <fieldset className="space-y-2 rounded-xl border border-white/10 p-3">
              <legend className="px-1 text-slate-400 text-xs">
                Pengingat tagihan otomatis
              </legend>
              <div className="flex items-center gap-2">
                <input
                  checked={config.pengingatOtomatis ?? false}
                  id="wa-cfg-pengingat-otomatis"
                  onChange={(e) =>
                    setConfig((c) =>
                      c ? { ...c, pengingatOtomatis: e.target.checked } : c,
                    )
                  }
                  type="checkbox"
                />
                <label
                  className="text-slate-300 text-xs"
                  htmlFor="wa-cfg-pengingat-otomatis"
                >
                  Kirim pengingat otomatis
                </label>
              </div>
              <div>
                <label
                  className="block text-slate-400 text-xs"
                  htmlFor="wa-cfg-pengingat-sebelum"
                >
                  Ingatkan sebelum jatuh tempo
                </label>
                <select
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-white"
                  id="wa-cfg-pengingat-sebelum"
                  onChange={(e) =>
                    setConfig((c) =>
                      c
                        ? { ...c, pengingatHariSebelum: Number(e.target.value) }
                        : c,
                    )
                  }
                  value={config.pengingatHariSebelum ?? 3}
                >
                  <option value={0}>Tidak dipakai</option>
                  {Array.from({ length: 14 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {n} hari sebelumnya
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  className="block text-slate-400 text-xs"
                  htmlFor="wa-cfg-pengingat-lewat"
                >
                  Ingatkan yang lewat jatuh tempo setiap
                </label>
                <select
                  className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-white"
                  id="wa-cfg-pengingat-lewat"
                  onChange={(e) =>
                    setConfig((c) =>
                      c
                        ? { ...c, pengingatHariLewat: Number(e.target.value) }
                        : c,
                    )
                  }
                  value={config.pengingatHariLewat ?? 1}
                >
                  {NAMA_HARI_PENGINGAT.map((nama, n) => (
                    <option key={nama} value={n}>
                      {nama}
                    </option>
                  ))}
                </select>
              </div>
              {!config.tagihanEnabled && config.pengingatOtomatis ? (
                <p role="alert" className="text-[11px] text-amber-300">
                  Belum berjalan: sakelar Pengingat tagihan siswa di atas masih
                  mati.
                </p>
              ) : null}
              {config.pengingatOtomatis &&
              (config.pengingatHariSebelum ?? 3) === 0 &&
              (config.pengingatHariLewat ?? 1) === 0 ? (
                <p role="alert" className="text-[11px] text-amber-300">
                  Kedua jadwal tidak dipakai, jadi tidak ada pengingat yang
                  diantre.
                </p>
              ) : null}
              <p className="text-[11px] text-slate-400">
                {config.pengingatTerakhir
                  ? `Terakhir dijalankan ${tanggalTampil(config.pengingatTerakhir)}.`
                  : "Belum pernah dijalankan."}
              </p>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Butuh sakelar Pengingat tagihan siswa di atas menyala. Berjalan
                selama aplikasi terbuka oleh pemegang izin Kelola Tagihan,
                paling banyak satu pesan per siswa per hari.
              </p>
            </fieldset>
            <fieldset className="space-y-2 rounded-xl border border-white/10 p-3">
              <legend className="px-1 text-slate-400 text-xs">
                Aturan waktu & interval anti-ban
              </legend>
              <div className="flex items-center gap-2">
                <input
                  checked={
                    config.provider === "gowa" ? true : config.intervalEnabled
                  }
                  disabled={config.provider === "gowa"}
                  id="wa-cfg-interval-enabled"
                  onChange={(e) =>
                    setConfig((c) =>
                      c ? { ...c, intervalEnabled: e.target.checked } : c,
                    )
                  }
                  type="checkbox"
                />
                <label
                  className="text-slate-300 text-xs"
                  htmlFor="wa-cfg-interval-enabled"
                >
                  Aktifkan interval anti-ban
                  {config.provider === "gowa" ? " (Wajib untuk GOWA)" : ""}
                </label>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label
                    className="block text-slate-400 text-[11px]"
                    htmlFor="wa-cfg-interval-min"
                  >
                    Jeda min (detik)
                  </label>
                  <input
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-1.5 text-white"
                    id="wa-cfg-interval-min"
                    min={5}
                    max={300}
                    onChange={(e) =>
                      setConfig((c) =>
                        c
                          ? {
                              ...c,
                              intervalMinSec:
                                parseInt(e.target.value, 10) || 15,
                            }
                          : c,
                      )
                    }
                    type="number"
                    value={config.intervalMinSec}
                  />
                </div>
                <div>
                  <label
                    className="block text-slate-400 text-[11px]"
                    htmlFor="wa-cfg-interval-max"
                  >
                    Jeda max (detik)
                  </label>
                  <input
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-1.5 text-white"
                    id="wa-cfg-interval-max"
                    min={5}
                    max={300}
                    onChange={(e) =>
                      setConfig((c) =>
                        c
                          ? {
                              ...c,
                              intervalMaxSec:
                                parseInt(e.target.value, 10) || 35,
                            }
                          : c,
                      )
                    }
                    type="number"
                    value={config.intervalMaxSec}
                  />
                </div>
                <div>
                  <label
                    className="block text-slate-400 text-[11px]"
                    htmlFor="wa-cfg-cooldown-every"
                  >
                    Istirahat tiap (pesan)
                  </label>
                  <input
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-1.5 text-white"
                    id="wa-cfg-cooldown-every"
                    min={0}
                    max={500}
                    onChange={(e) =>
                      setConfig((c) =>
                        c
                          ? {
                              ...c,
                              cooldownEvery: parseInt(e.target.value, 10) || 0,
                            }
                          : c,
                      )
                    }
                    type="number"
                    value={config.cooldownEvery}
                  />
                </div>
                <div>
                  <label
                    className="block text-slate-400 text-[11px]"
                    htmlFor="wa-cfg-cooldown-minutes"
                  >
                    Lama istirahat (menit)
                  </label>
                  <input
                    className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-1.5 text-white"
                    id="wa-cfg-cooldown-minutes"
                    min={1}
                    max={60}
                    onChange={(e) =>
                      setConfig((c) =>
                        c
                          ? {
                              ...c,
                              cooldownMinutes:
                                parseInt(e.target.value, 10) || 5,
                            }
                          : c,
                      )
                    }
                    type="number"
                    value={config.cooldownMinutes}
                  />
                </div>
              </div>
              <div className="flex items-center gap-2">
                <input
                  checked={config.activeHoursEnabled}
                  id="wa-cfg-active-hours"
                  onChange={(e) =>
                    setConfig((c) =>
                      c ? { ...c, activeHoursEnabled: e.target.checked } : c,
                    )
                  }
                  type="checkbox"
                />
                <label
                  className="text-slate-300 text-xs"
                  htmlFor="wa-cfg-active-hours"
                >
                  Batasi jam aktif WIB
                </label>
              </div>
              {config.activeHoursEnabled ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label
                      className="block text-slate-400 text-[11px]"
                      htmlFor="wa-cfg-active-start"
                    >
                      Jam mulai WIB
                    </label>
                    <input
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-1.5 text-white"
                      id="wa-cfg-active-start"
                      min={0}
                      max={23}
                      onChange={(e) =>
                        setConfig((c) =>
                          c
                            ? {
                                ...c,
                                activeStartHour:
                                  parseInt(e.target.value, 10) || 0,
                              }
                            : c,
                        )
                      }
                      type="number"
                      value={config.activeStartHour}
                    />
                  </div>
                  <div>
                    <label
                      className="block text-slate-400 text-[11px]"
                      htmlFor="wa-cfg-active-end"
                    >
                      Jam selesai WIB
                    </label>
                    <input
                      className="mt-1 w-full rounded-xl border border-white/10 bg-slate-950 px-3 py-1.5 text-white"
                      id="wa-cfg-active-end"
                      min={1}
                      max={24}
                      onChange={(e) =>
                        setConfig((c) =>
                          c
                            ? {
                                ...c,
                                activeEndHour:
                                  parseInt(e.target.value, 10) || 21,
                              }
                            : c,
                        )
                      }
                      type="number"
                      value={config.activeEndHour}
                    />
                  </div>
                </div>
              ) : null}
            </fieldset>
            <fieldset className="space-y-2 rounded-xl border border-emerald-400/20 p-3">
              <legend className="px-1 text-emerald-300 text-xs">
                Kirim pesan uji
              </legend>
              <label
                className="block text-slate-400 text-[11px]"
                htmlFor="wa-cfg-test-phone"
              >
                Nomor tujuan uji
              </label>
              <div className="flex gap-2">
                <input
                  className="min-w-0 flex-1 rounded-xl border border-white/10 bg-slate-950 px-3 py-2 text-white"
                  id="wa-cfg-test-phone"
                  placeholder="081234567890"
                  onChange={(e) => setTestPhone(e.target.value)}
                  type="tel"
                  value={testPhone}
                />
                <button
                  className="shrink-0 rounded-xl bg-emerald-600 px-3 py-2 font-bold text-xs text-on-accent disabled:opacity-50"
                  disabled={sendingTest || !testPhone.trim()}
                  onClick={() => void kirimPesanUji()}
                  type="button"
                >
                  {sendingTest ? "Mengirim..." : "Uji"}
                </button>
              </div>
              {testFeedback ? (
                <p
                  role="status"
                  className={`text-[11px] ${
                    testFeedback.tone === "success"
                      ? "text-emerald-300"
                      : "text-rose-300"
                  }`}
                >
                  {testFeedback.message}
                </p>
              ) : null}
            </fieldset>
            <button
              className="w-full rounded-xl bg-indigo-500 px-4 py-3 font-bold text-sm text-on-accent"
              type="submit"
            >
              Simpan pengaturan
            </button>
          </form>
        ) : null}
      </Modal>

      {dialogKonfirmasi}
    </MobileAppShell>
  );
}
