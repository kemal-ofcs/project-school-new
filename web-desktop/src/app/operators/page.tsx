"use client";

import { redirect } from "next/navigation";
import type { FormEvent, ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AppShell } from "@/components/AppShell";
import { BuatAkunMassal } from "@/components/operators/BuatAkunMassal";
import { FeedbackBanner } from "@/components/ui/FeedbackBanner";
import { Icon } from "@/components/ui/Icon";
import { Modal } from "@/components/ui/Modal";
import { PageHeader } from "@/components/ui/PageHeader";
import { PilihCari } from "@/components/ui/PilihCari";
import { StatusBadge } from "@/components/ui/StatusBadge";
import { TabBar } from "@/components/ui/TabBar";
import { hasPermission } from "@/lib/auth/access";
import { useAuth } from "@/lib/context/AuthContext";
import {
  muatOrgKepegawaian,
  type PegawaiKepegawaian,
} from "@/lib/gateways/hris";
import {
  createOperator,
  createRole,
  deleteMasterOperator,
  deleteRole,
  getMasterOperators,
  getRoleRecords,
  setRolePermissions,
  updateMasterOperator,
  updateRole,
} from "@/lib/gateways/master-operator";
import { getScanSecurity } from "@/lib/gateways/scan-security";
import { subscribeSyncCompleted } from "@/lib/gateways/sync-status";
import { adminDisableTwoFactor } from "@/lib/gateways/two-factor";
import { useConfirmDialog } from "@/lib/hooks/useConfirmDialog";
import { useHydrated } from "@/lib/hooks/useHydrated";
import type { OperatorDraft, OperatorRecord } from "@/lib/operators/types";
import {
  PERMISSION_CATALOG,
  PERMISSION_HINTS,
  type PermissionKey,
  SUPERADMIN_ONLY_PERMISSIONS,
} from "@/lib/rbac/catalog";
import type { RoleRecord } from "@/lib/rbac/types";
import { isDesktopRuntime } from "@/lib/runtime/app-runtime";

type ActiveTab = "operators" | "roles";

const EMPTY_OPERATOR: OperatorDraft = {
  kodeOperator: "",
  name: "",
  username: "",
  email: "",
  noHp: "",
  password: "",
  roleId: 0,
  status: "Aktif",
  idKaryawan: "",
};

const EDITABLE_PERMISSION_GROUPS = PERMISSION_CATALOG.filter(
  ({ key }) => !SUPERADMIN_ONLY_PERMISSIONS.has(key),
).reduce<Record<string, (typeof PERMISSION_CATALOG)[number][]>>(
  (groups, permission) => {
    groups[permission.group] = [
      ...(groups[permission.group] ?? []),
      permission,
    ];
    return groups;
  },
  {},
);

interface RoleFormState {
  name: string;
  description: string;
  status: "Aktif" | "Nonaktif";
  requireTotp: boolean;
  requireScanPhoto: boolean;
  requireScanIpAllowlist: boolean;
}

function errorMessage(error: unknown) {
  if (!(error instanceof Error)) return "Operasi tidak dapat diselesaikan.";
  if (error.message.includes("UNIQUE")) {
    return "Kode operator, username, atau nama role sudah digunakan.";
  }
  return error.message;
}

export default function MasterOperatorPage() {
  // Penjaga anti klik ganda (Aturan 5). `useState` tidak cukup: pembaruannya
  // dijadwalkan, sehingga dua klik dalam satu tick React sama-sama membaca
  // nilai lama dan keduanya lolos. Dideklarasikan di ATAS, sebelum setiap
  // early return, supaya urutan hook tidak pernah berubah antar-render.
  const isSubmittingRef = useRef(false);
  const { konfirmasi, dialogKonfirmasi } = useConfirmDialog();

  const isHydrated = useHydrated();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const [activeTab, setActiveTab] = useState<ActiveTab>("operators");
  const [operators, setOperators] = useState<OperatorRecord[]>([]);
  const [roles, setRoles] = useState<RoleRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{
    tone: "success" | "error";
    message: string;
  } | null>(null);
  const [operatorModal, setOperatorModal] = useState(false);
  const [akunMassal, setAkunMassal] = useState(false);
  // Edit massal: akun yang dicentang, lalu role dan/atau status baru.
  // Superadmin dan akun sendiri tidak bisa dicentang.
  const [terpilih, setTerpilih] = useState<Set<number>>(new Set());
  const [massalRole, setMassalRole] = useState(0);
  const [massalStatus, setMassalStatus] = useState<"" | "Aktif" | "Nonaktif">(
    "",
  );
  const [editingOperator, setEditingOperator] = useState<OperatorRecord | null>(
    null,
  );
  const [operatorDraft, setOperatorDraft] =
    useState<OperatorDraft>(EMPTY_OPERATOR);
  const [roleModal, setRoleModal] = useState(false);
  const [editingRole, setEditingRole] = useState<RoleRecord | null>(null);
  const [roleDraft, setRoleDraft] = useState<RoleFormState>({
    name: "",
    description: "",
    status: "Aktif",
    requireTotp: false,
    requireScanPhoto: false,
    requireScanIpAllowlist: false,
  });
  const [selectedPermissions, setSelectedPermissions] = useState<
    Set<PermissionKey>
  >(new Set());
  const [deleteTarget, setDeleteTarget] = useState<
    | { type: "operator"; item: OperatorRecord }
    | { type: "role"; item: RoleRecord }
    | null
  >(null);
  // Sakelar per role di bawah hanya berlaku bila fiturnya dihidupkan di
  // Pengaturan. Tanpa penanda ini, Superadmin akan menyalakan sakelar role dan
  // mengira absensi sudah dijaga padahal fiturnya mati.
  const [scanSecurity, setScanSecurity] = useState({
    photoEnabled: false,
    ipRestrictionEnabled: false,
  });

  const loadData = useCallback(
    async (silent = false) => {
      if (!user?.isSuperadmin) return;
      if (!silent) setLoading(true);
      try {
        const [operatorData, roleData, security] = await Promise.all([
          getMasterOperators(user.id),
          getRoleRecords(user.id),
          getScanSecurity(),
        ]);
        setOperators(operatorData);
        setRoles(roleData);
        setScanSecurity({
          photoEnabled: security.photoEnabled,
          ipRestrictionEnabled: security.ipRestrictionEnabled,
        });
      } catch (error) {
        if (!silent) {
          setFeedback({ tone: "error", message: errorMessage(error) });
        }
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [user],
  );

  useEffect(() => {
    loadData();
  }, [loadData]);

  useEffect(() => {
    return subscribeSyncCompleted(() => {
      void loadData(true);
    });
  }, [loadData]);

  const bisaDipilih = (operator: OperatorRecord) =>
    !operator.isSuperadmin && operator.id !== user?.id;

  const terapkanMassal = async () => {
    if (!user || isSubmittingRef.current) return;
    const sasaran = operators.filter(
      (operator) => terpilih.has(operator.id) && bisaDipilih(operator),
    );
    if (sasaran.length === 0 || (massalRole < 1 && !massalStatus)) return;
    isSubmittingRef.current = true;
    setSaving(true);
    const gagal: string[] = [];
    try {
      // Satu per satu lewat jalur Edit yang sama, dengan data akun itu
      // sendiri; hanya role dan/atau status yang berganti.
      for (const operator of sasaran) {
        try {
          await updateMasterOperator(user.id, operator.id, {
            kodeOperator: operator.kodeOperator,
            name: operator.name,
            username: operator.username,
            email: operator.email,
            noHp: operator.noHp,
            password: "",
            roleId: massalRole > 0 ? massalRole : operator.roleId,
            status: massalStatus || operator.status,
            idKaryawan: operator.idKaryawan,
          });
        } catch (error: unknown) {
          gagal.push(
            `${operator.name}: ${error instanceof Error ? error.message : "gagal diubah"}`,
          );
        }
      }
      setTerpilih(new Set());
      setMassalRole(0);
      setMassalStatus("");
      setFeedback(
        gagal.length === 0
          ? { tone: "success", message: `${sasaran.length} akun diperbarui.` }
          : {
              tone: "error",
              message: `${sasaran.length - gagal.length} dari ${sasaran.length} akun diperbarui. ${gagal.join("; ")}`,
            },
      );
      await loadData(true);
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const openNewOperator = () => {
    const firstRole =
      roles.find((role) => role.status === "Aktif" && !role.isSuperadmin) ??
      roles.find((role) => role.status === "Aktif");
    setEditingOperator(null);
    setOperatorDraft({ ...EMPTY_OPERATOR, roleId: firstRole?.id ?? 0 });
    setOperatorModal(true);
  };

  const openEditOperator = (operator: OperatorRecord) => {
    setEditingOperator(operator);
    setOperatorDraft({
      kodeOperator: operator.kodeOperator,
      name: operator.name,
      username: operator.username,
      email: operator.email,
      noHp: operator.noHp,
      password: "",
      roleId: operator.roleId,
      status: operator.status,
      idKaryawan: operator.idKaryawan,
    });
    setOperatorModal(true);
  };

  const submitOperator = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    if (!user) return;
    setSaving(true);
    setFeedback(null);
    isSubmittingRef.current = true;
    try {
      if (editingOperator) {
        await updateMasterOperator(user.id, editingOperator.id, operatorDraft);
      } else {
        await createOperator(user.id, operatorDraft);
      }
      setOperatorModal(false);
      await loadData();
      setFeedback({
        tone: "success",
        message: editingOperator
          ? "Operator berhasil diperbarui."
          : "Operator berhasil ditambahkan.",
      });
    } catch (error) {
      setFeedback({ tone: "error", message: errorMessage(error) });
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const openNewRole = () => {
    setEditingRole(null);
    setRoleDraft({
      name: "",
      description: "",
      status: "Aktif",
      requireTotp: false,
      requireScanPhoto: false,
      requireScanIpAllowlist: false,
    });
    setSelectedPermissions(new Set());
    setRoleModal(true);
  };

  const resetOperatorTwoFactor = async (operator: OperatorRecord) => {
    if (!user || isSubmittingRef.current) return;
    const setuju = await konfirmasi({
      title: "Matikan verifikasi dua langkah?",
      description: (
        <>
          Verifikasi dua langkah (2FA) milik{" "}
          <strong className="text-white">{operator.name}</strong> (@
          {operator.username}) akan dimatikan beserta kode cadangannya. Pastikan
          pemilik akun sudah dikonfirmasi secara langsung.
        </>
      ),
      preserved:
        "Password dan data akun tidak berubah. Pemilik akun tetap harus mengaktifkan 2FA ulang bila rolenya mewajibkan 2FA.",
      confirmLabel: "Ya, matikan 2FA",
      tone: "danger",
    });
    if (!setuju || isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setSaving(true);
    setFeedback(null);
    try {
      await adminDisableTwoFactor(operator.id);
      setFeedback({
        tone: "success",
        message: `Verifikasi dua langkah ${operator.name} dimatikan. Minta yang bersangkutan mengaktifkannya lagi dari Pengaturan.`,
      });
      await loadData();
    } catch (error) {
      setFeedback({ tone: "error", message: errorMessage(error) });
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const openEditRole = (role: RoleRecord) => {
    setEditingRole(role);
    setRoleDraft({
      name: role.name,
      description: role.description,
      status: role.status,
      requireTotp: role.requireTotp,
      requireScanPhoto: role.requireScanPhoto,
      requireScanIpAllowlist: role.requireScanIpAllowlist,
    });
    setSelectedPermissions(new Set(role.permissions));
    setRoleModal(true);
  };

  const submitRole = async (event: FormEvent) => {
    event.preventDefault();
    if (isSubmittingRef.current) return;
    if (!user) return;
    setSaving(true);
    setFeedback(null);
    isSubmittingRef.current = true;
    try {
      if (editingRole) {
        await updateRole(user.id, editingRole.id, roleDraft, {
          isSuperadmin: editingRole.isSuperadmin,
        });
        // Permission Superadmin selalu penuh dan ditolak backend bila dikirim.
        if (!editingRole.isSuperadmin) {
          await setRolePermissions(user.id, editingRole.id, [
            ...selectedPermissions,
          ]);
        }
      } else {
        await createRole(user.id, roleDraft, [...selectedPermissions]);
      }
      setRoleModal(false);
      await loadData();
      setFeedback({
        tone: "success",
        message: editingRole
          ? "Role dan permission berhasil diperbarui."
          : "Role baru berhasil dibuat.",
      });
    } catch (error) {
      setFeedback({ tone: "error", message: errorMessage(error) });
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  const confirmDelete = async () => {
    if (isSubmittingRef.current) return;
    if (!user || !deleteTarget) return;
    setSaving(true);
    setFeedback(null);
    isSubmittingRef.current = true;
    try {
      if (deleteTarget.type === "operator") {
        await deleteMasterOperator(user.id, deleteTarget.item.id);
      } else {
        await deleteRole(user.id, deleteTarget.item.id);
      }
      setDeleteTarget(null);
      await loadData();
      setFeedback({ tone: "success", message: "Data berhasil dihapus." });
    } catch (error) {
      setDeleteTarget(null);
      setFeedback({ tone: "error", message: errorMessage(error) });
    } finally {
      isSubmittingRef.current = false;
      setSaving(false);
    }
  };

  if (!isHydrated || authLoading)
    return <div className="min-h-dvh bg-slate-950" />;
  if (!isAuthenticated) redirect("/login");
  if (!user?.isSuperadmin) redirect("/forbidden");

  return (
    <AppShell>
      <PageHeader
        eyebrow="Administrasi akses"
        title="Master Operator"
        description="Kelola akun, role dinamis, dan permission. Perubahan keamanan hanya dapat dilakukan Superadmin saat online."
        actions={
          <StatusBadge tone="warning">
            <Icon name="lock" className="size-3.5" />
            Superadmin saja
          </StatusBadge>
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

      <div className="app-group-bar flex flex-col gap-3 rounded-2xl border border-white/10 bg-white/[0.04] p-3 sm:flex-row sm:items-center sm:justify-between">
        <TabBar
          ariaLabel="Bagian manajemen akses"
          idPrefix="operators"
          panelId="panel-operators"
          className="w-full sm:w-auto"
          value={activeTab}
          onChange={setActiveTab}
          tabs={[
            { id: "operators", label: `Pengguna (${operators.length})` },
            { id: "roles", label: `Role & Akses (${roles.length})` },
          ]}
        />
        <div className="flex flex-wrap gap-2">
          {activeTab === "operators" ? (
            <button
              type="button"
              onClick={() => setAkunMassal(true)}
              disabled={loading}
              className="min-h-11 rounded-xl border border-amber-300/40 px-4 text-xs font-black text-amber-200 transition hover:bg-amber-300/10 disabled:opacity-50"
            >
              Buat akun massal
            </button>
          ) : null}
          <button
            type="button"
            onClick={activeTab === "operators" ? openNewOperator : openNewRole}
            disabled={loading}
            className="min-h-11 rounded-xl bg-amber-300 px-4 text-xs font-black text-slate-950 transition hover:bg-amber-200 disabled:opacity-50"
          >
            {activeTab === "operators" ? "Tambah operator" : "Buat role baru"}
          </button>
        </div>
      </div>

      {akunMassal ? (
        <BuatAkunMassal
          actorId={user.id}
          operators={operators}
          roles={roles}
          onClose={() => setAkunMassal(false)}
          onSelesai={() => void loadData(true)}
        />
      ) : null}

      {loading ? (
        <div className="app-panel grid min-h-72 place-items-center rounded-3xl text-sm text-slate-400">
          Memuat Master Operator...
        </div>
      ) : activeTab === "operators" ? (
        <>
          {terpilih.size > 0 ? (
            <div className="flex flex-wrap items-end gap-3 rounded-2xl border border-sky-400/30 bg-slate-900/95 p-4">
              <span className="self-center text-xs font-bold text-white">
                {terpilih.size} akun dipilih
              </span>
              <label className="grid gap-1 text-[11px] font-semibold text-slate-400">
                Ganti role
                <select
                  value={massalRole}
                  onChange={(event) =>
                    setMassalRole(Number(event.target.value))
                  }
                  className="app-input"
                >
                  <option value={0}>Tetap</option>
                  {roles
                    .filter(
                      (role) => role.status === "Aktif" && !role.isSuperadmin,
                    )
                    .map((role) => (
                      <option key={role.id} value={role.id}>
                        {role.name}
                      </option>
                    ))}
                </select>
              </label>
              <label className="grid gap-1 text-[11px] font-semibold text-slate-400">
                Ganti status
                <select
                  value={massalStatus}
                  onChange={(event) =>
                    setMassalStatus(
                      event.target.value as "" | "Aktif" | "Nonaktif",
                    )
                  }
                  className="app-input"
                >
                  <option value="">Tetap</option>
                  <option value="Aktif">Aktif</option>
                  <option value="Nonaktif">Nonaktif</option>
                </select>
              </label>
              <button
                type="button"
                data-konfirmasi
                onClick={() => void terapkanMassal()}
                disabled={saving || (massalRole < 1 && !massalStatus)}
                className="min-h-11 rounded-xl bg-amber-300 px-4 text-xs font-black text-slate-950 disabled:opacity-50"
              >
                {saving ? "Menyimpan..." : `Terapkan ke ${terpilih.size} akun`}
              </button>
              <button
                type="button"
                onClick={() => setTerpilih(new Set())}
                disabled={saving}
                className="min-h-11 rounded-xl border border-white/10 px-4 text-xs font-bold text-slate-300"
              >
                Batal pilih
              </button>
            </div>
          ) : null}
          <OperatorTable
            operators={operators}
            currentUserId={user.id}
            terpilih={terpilih}
            bisaDipilih={bisaDipilih}
            onPilih={(ids, centang) =>
              setTerpilih((lama) => {
                const baru = new Set(lama);
                for (const id of ids) {
                  if (centang) baru.add(id);
                  else baru.delete(id);
                }
                return baru;
              })
            }
            saving={saving}
            canResetTwoFactor={hasPermission(user, "two_factor.reset")}
            onEdit={openEditOperator}
            onResetTwoFactor={(item) => void resetOperatorTwoFactor(item)}
            onDelete={(item) => setDeleteTarget({ type: "operator", item })}
          />
        </>
      ) : (
        <RoleGrid
          roles={roles}
          onEdit={openEditRole}
          onDelete={(item) => setDeleteTarget({ type: "role", item })}
        />
      )}

      {operatorModal ? (
        <OperatorFormModal
          editingOperator={editingOperator}
          draft={operatorDraft}
          roles={roles}
          saving={saving}
          onChange={setOperatorDraft}
          onClose={() => setOperatorModal(false)}
          onSubmit={submitOperator}
        />
      ) : null}

      {roleModal ? (
        <RoleFormModal
          editingRole={editingRole}
          scanSecurity={scanSecurity}
          draft={roleDraft}
          permissions={selectedPermissions}
          saving={saving}
          onDraftChange={setRoleDraft}
          onPermissionsChange={setSelectedPermissions}
          onClose={() => setRoleModal(false)}
          onSubmit={submitRole}
        />
      ) : null}

      {deleteTarget ? (
        <Modal
          title="Konfirmasi penghapusan"
          titleId="delete-modal-title"
          onClose={() => setDeleteTarget(null)}
        >
          <p className="text-sm leading-6 text-slate-300">
            Hapus {deleteTarget.type === "operator" ? "operator" : "role"}{" "}
            <strong className="text-white">{deleteTarget.item.name}</strong>?
            Data dengan histori transaksi akan ditolak dan harus dinonaktifkan.
          </p>
          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={() => setDeleteTarget(null)}
              className="min-h-11 rounded-xl border border-white/10 px-4 text-sm font-bold text-slate-300"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={confirmDelete}
              disabled={saving}
              className="min-h-11 rounded-xl bg-rose-500 px-4 text-sm font-black text-white disabled:opacity-50"
            >
              {saving ? "Menghapus..." : "Hapus"}
            </button>
          </div>
        </Modal>
      ) : null}
      {dialogKonfirmasi}
    </AppShell>
  );
}

function OperatorFormModal({
  editingOperator,
  draft,
  roles,
  saving,
  onChange,
  onClose,
  onSubmit,
}: {
  editingOperator: OperatorRecord | null;
  draft: OperatorDraft;
  roles: RoleRecord[];
  saving: boolean;
  onChange: (draft: OperatorDraft) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  // `update_operator` di Rust (Desktop/Mobile) tidak menyimpan kode operator
  // maupun username — perubahannya dibuang diam-diam sementara layar melapor
  // berhasil. Keduanya juga tercatat di `log_scan` & `koreksi_admin`, jadi
  // mengubahnya bukan sekadar mengganti satu kolom. Web tetap boleh
  // mengubahnya karena jalur servernya memang menyimpan.
  const lockIdentity = Boolean(editingOperator) && isDesktopRuntime();
  // Tautan akun ke personil (A-2): pegawai aktif, bukan siswa.
  const [pegawai, setPegawai] = useState<PegawaiKepegawaian[]>([]);
  useEffect(() => {
    let aktif = true;
    muatOrgKepegawaian()
      .then((org) => {
        if (aktif) setPegawai(org.pegawai);
      })
      .catch(() => {
        if (aktif) setPegawai([]);
      });
    return () => {
      aktif = false;
    };
  }, []);
  return (
    <Modal
      title={editingOperator ? "Edit operator" : "Tambah operator"}
      titleId="operator-modal-title"
      onClose={onClose}
    >
      <form className="space-y-4" onSubmit={onSubmit}>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Kode operator" htmlFor="operator-code">
            <input
              id="operator-code"
              required
              disabled={lockIdentity}
              value={draft.kodeOperator}
              onChange={(event) =>
                onChange({ ...draft, kodeOperator: event.target.value })
              }
              className="app-input"
            />
          </FormField>
          <FormField label="Username" htmlFor="operator-username">
            <input
              id="operator-username"
              required
              disabled={lockIdentity}
              autoComplete="username"
              value={draft.username}
              onChange={(event) =>
                onChange({ ...draft, username: event.target.value })
              }
              className="app-input"
            />
          </FormField>
        </div>
        {lockIdentity ? (
          <p className="text-xs leading-5 text-slate-400">
            Kode operator dan username tidak dapat diubah dari aplikasi Desktop.
            Untuk menggantinya, buat akun operator baru lalu nonaktifkan akun
            lama.
          </p>
        ) : null}
        <FormField label="Nama operator" htmlFor="operator-name">
          <input
            id="operator-name"
            required
            value={draft.name}
            onChange={(event) =>
              onChange({ ...draft, name: event.target.value })
            }
            className="app-input"
          />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField
            label={draft.idKaryawan ? "Email (opsional)" : "Email"}
            htmlFor="operator-email"
          >
            <input
              id="operator-email"
              type="email"
              required={!draft.idKaryawan}
              autoComplete="email"
              placeholder="operator@sppg.id"
              value={draft.email}
              onChange={(event) =>
                onChange({ ...draft, email: event.target.value })
              }
              className="app-input"
            />
          </FormField>
          <FormField label="Nomor HP" htmlFor="operator-phone">
            <input
              id="operator-phone"
              type="tel"
              required
              inputMode="tel"
              autoComplete="tel"
              placeholder="08xxxxxxxxxx"
              value={draft.noHp}
              onChange={(event) =>
                onChange({ ...draft, noHp: event.target.value })
              }
              className="app-input"
            />
          </FormField>
        </div>
        <p className="text-xs text-slate-500">
          Email dan nomor HP wajib diisi. Email dipakai untuk mengirim link
          pemulihan pada fitur Lupa Password, jadi akun tanpa email tidak dapat
          memulihkan passwordnya sendiri.
        </p>
        <FormField
          label={
            editingOperator
              ? "Password baru (opsional, min. 12 karakter, huruf besar, huruf kecil, angka)"
              : "Password (min. 12 karakter, huruf besar, huruf kecil, angka)"
          }
          htmlFor="operator-password"
        >
          <input
            id="operator-password"
            type="password"
            required={!editingOperator}
            minLength={12}
            autoComplete="new-password"
            value={draft.password}
            onChange={(event) =>
              onChange({ ...draft, password: event.target.value })
            }
            className="app-input"
          />
        </FormField>
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Role" htmlFor="operator-role">
            {editingOperator?.isSuperadmin ? (
              <div className="space-y-1.5">
                <input
                  id="operator-role"
                  disabled
                  value={editingOperator.roleName || "Superadmin"}
                  className="app-input cursor-not-allowed opacity-75"
                />
                <p className="text-[11px] text-amber-400">
                  Role Superadmin sistem terkunci dan tidak dapat diubah.
                </p>
              </div>
            ) : (
              <PilihCari
                id="operator-role"
                value={draft.roleId}
                onChange={(event) =>
                  onChange({ ...draft, roleId: Number(event.target.value) })
                }
                className="app-input"
              >
                {roles
                  .filter(
                    (role) =>
                      !role.isSuperadmin &&
                      (role.status === "Aktif" || role.id === draft.roleId),
                  )
                  .map((role) => (
                    <option key={role.id} value={role.id}>
                      {role.name}
                    </option>
                  ))}
              </PilihCari>
            )}
          </FormField>
          <FormField label="Status" htmlFor="operator-status">
            <select
              id="operator-status"
              disabled={editingOperator?.isSuperadmin}
              value={draft.status}
              onChange={(event) =>
                onChange({
                  ...draft,
                  status: event.target.value as "Aktif" | "Nonaktif",
                })
              }
              className={`app-input ${
                editingOperator?.isSuperadmin
                  ? "cursor-not-allowed opacity-75"
                  : ""
              }`}
            >
              <option value="Aktif">Aktif</option>
              {!editingOperator?.isSuperadmin ? (
                <option value="Nonaktif">Nonaktif</option>
              ) : null}
            </select>
          </FormField>
          <FormField label="Personil (opsional)" htmlFor="operator-personil">
            <PilihCari
              id="operator-personil"
              value={draft.idKaryawan ?? ""}
              onChange={(event) =>
                onChange({ ...draft, idKaryawan: event.target.value })
              }
              className="app-input"
            >
              <option value="">Tidak ditautkan</option>
              {pegawai
                .filter(
                  (p) =>
                    p.status_aktif === "Aktif" ||
                    p.id_unik === draft.idKaryawan,
                )
                .map((p) => (
                  <option key={p.id_unik} value={p.id_unik}>
                    {p.nama}
                    {p.kode_karyawan ? ` (${p.kode_karyawan})` : ""}
                  </option>
                ))}
            </PilihCari>
          </FormField>
        </div>
        <ModalActions saving={saving} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function RoleFormModal({
  editingRole,
  scanSecurity,
  draft,
  permissions,
  saving,
  onDraftChange,
  onPermissionsChange,
  onClose,
  onSubmit,
}: {
  editingRole: RoleRecord | null;
  scanSecurity: { photoEnabled: boolean; ipRestrictionEnabled: boolean };
  draft: RoleFormState;
  permissions: Set<PermissionKey>;
  saving: boolean;
  onDraftChange: (draft: RoleFormState) => void;
  onPermissionsChange: (permissions: Set<PermissionKey>) => void;
  onClose: () => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <Modal
      title={editingRole ? "Edit role & akses" : "Buat role baru"}
      titleId="role-modal-title"
      onClose={onClose}
    >
      <form className="space-y-5" onSubmit={onSubmit}>
        <FormField label="Nama role" htmlFor="role-name">
          <input
            id="role-name"
            required
            minLength={3}
            disabled={editingRole?.isSuperadmin}
            value={draft.name}
            onChange={(event) =>
              onDraftChange({ ...draft, name: event.target.value })
            }
            className="app-input"
          />
        </FormField>
        <FormField label="Deskripsi" htmlFor="role-description">
          <textarea
            id="role-description"
            rows={3}
            disabled={editingRole?.isSuperadmin}
            value={draft.description}
            onChange={(event) =>
              onDraftChange({ ...draft, description: event.target.value })
            }
            className="app-input py-3"
          />
        </FormField>
        {!editingRole?.isSuperadmin ? (
          <fieldset>
            <legend className="text-xs font-black uppercase tracking-wider text-slate-300">
              Permission role
            </legend>
            <div className="mt-3 max-h-72 space-y-4 overflow-y-auto rounded-2xl border border-white/10 bg-slate-950/60 p-4">
              {Object.entries(EDITABLE_PERMISSION_GROUPS).map(
                ([group, groupPermissions]) => (
                  <div key={group}>
                    <p className="mb-2 text-[10px] font-black uppercase tracking-[0.2em] text-sky-300">
                      {group}
                    </p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {groupPermissions.map((permission) => {
                        const hint = PERMISSION_HINTS[permission.key];
                        return (
                          <label
                            key={permission.key}
                            className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-white/10 bg-white/[0.04] px-3 py-2 text-xs text-slate-200"
                          >
                            <input
                              type="checkbox"
                              checked={permissions.has(permission.key)}
                              onChange={(event) => {
                                const next = new Set(permissions);
                                if (event.target.checked)
                                  next.add(permission.key);
                                else next.delete(permission.key);
                                onPermissionsChange(next);
                              }}
                              className="mt-0.5 size-4 shrink-0 accent-sky-400"
                            />
                            <span className="leading-5">
                              <span className="block">{permission.name}</span>
                              {hint ? (
                                <span className="block text-[11px] leading-4 text-slate-400">
                                  {hint}
                                </span>
                              ) : null}
                            </span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ),
              )}
            </div>
          </fieldset>
        ) : (
          <FeedbackBanner tone="success">
            Superadmin selalu memiliki seluruh permission.
          </FeedbackBanner>
        )}
        {editingRole && !editingRole.isSuperadmin ? (
          <FormField label="Status role" htmlFor="role-status">
            <select
              id="role-status"
              value={draft.status}
              onChange={(event) =>
                onDraftChange({
                  ...draft,
                  status: event.target.value as "Aktif" | "Nonaktif",
                })
              }
              className="app-input"
            >
              <option value="Aktif">Aktif</option>
              <option value="Nonaktif">Nonaktif</option>
            </select>
          </FormField>
        ) : null}
        {!editingRole?.isSuperadmin ? (
          <label className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/50 p-3">
            <input
              type="checkbox"
              checked={draft.requireTotp}
              onChange={(event) =>
                onDraftChange({ ...draft, requireTotp: event.target.checked })
              }
              className="mt-0.5 size-4 shrink-0"
            />
            <span className="text-xs leading-5 text-slate-300">
              <strong className="text-white">
                Wajibkan verifikasi dua langkah
              </strong>
              <br />
              Operator dengan role ini tidak dapat login sampai mengaktifkan 2FA
              di Pengaturan. Nyalakan hanya setelah mereka sempat
              mendaftarkannya — bila tidak, mereka akan tertahan di layar login
              dan perlu dibukakan Admin.
            </span>
          </label>
        ) : null}
        {!scanSecurity.photoEnabled || !scanSecurity.ipRestrictionEnabled ? (
          <p className="rounded-2xl border border-amber-300/25 bg-amber-300/10 p-3 text-[11px] leading-5 text-amber-100">
            {!scanSecurity.photoEnabled && !scanSecurity.ipRestrictionEnabled
              ? "Fitur foto bukti dan pembatasan IP sedang NONAKTIF di Pengaturan, jadi kedua sakelar di bawah belum berpengaruh."
              : !scanSecurity.photoEnabled
                ? "Fitur foto bukti sedang NONAKTIF di Pengaturan, jadi sakelar foto di bawah belum berpengaruh."
                : "Fitur pembatasan IP sedang NONAKTIF di Pengaturan, jadi sakelar IP di bawah belum berpengaruh."}
          </p>
        ) : null}
        <label className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/50 p-3">
          <input
            type="checkbox"
            checked={draft.requireScanPhoto}
            onChange={(event) =>
              onDraftChange({
                ...draft,
                requireScanPhoto: event.target.checked,
              })
            }
            className="mt-0.5 size-4 shrink-0"
          />
          <span className="text-xs leading-5 text-slate-300">
            <strong className="text-white">Wajibkan foto bukti absensi</strong>
            <br />
            Setiap scan oleh operator role ini harus menyertakan foto dari
            kamera terminal. Scan tanpa foto ditolak dan tetap tercatat di log
            scan sebagai bukti percobaan. Fotonya dapat ditinjau di halaman Foto
            Absensi.
          </span>
        </label>
        <label className="flex items-start gap-3 rounded-2xl border border-white/10 bg-slate-950/50 p-3">
          <input
            type="checkbox"
            checked={draft.requireScanIpAllowlist}
            onChange={(event) =>
              onDraftChange({
                ...draft,
                requireScanIpAllowlist: event.target.checked,
              })
            }
            className="mt-0.5 size-4 shrink-0"
          />
          <span className="text-xs leading-5 text-slate-300">
            <strong className="text-white">Batasi absensi ke daftar IP</strong>
            <br />
            Operator role ini hanya dapat melakukan scan dari alamat IP yang
            terdaftar di Pengaturan. Selama daftar itu masih kosong, pembatasan
            belum berlaku — isi daftarnya agar sakelar ini benar benar menjaga.
          </span>
        </label>
        {editingRole?.isSuperadmin ? (
          <p className="text-[11px] leading-5 text-slate-400">
            Nama, deskripsi, dan permission Superadmin terkunci. Yang tersimpan
            dari layar ini hanya dua kewajiban absensi di atas.
          </p>
        ) : null}
        <ModalActions saving={saving} onCancel={onClose} />
      </form>
    </Modal>
  );
}

function OperatorTable({
  operators,
  currentUserId,
  terpilih,
  bisaDipilih,
  onPilih,
  saving,
  canResetTwoFactor,
  onEdit,
  onResetTwoFactor,
  onDelete,
}: {
  operators: OperatorRecord[];
  currentUserId: number;
  terpilih: Set<number>;
  bisaDipilih: (operator: OperatorRecord) => boolean;
  onPilih: (ids: number[], centang: boolean) => void;
  saving: boolean;
  canResetTwoFactor: boolean;
  onEdit: (operator: OperatorRecord) => void;
  onResetTwoFactor: (operator: OperatorRecord) => void;
  onDelete: (operator: OperatorRecord) => void;
}) {
  const dapatDipilih = operators.filter(bisaDipilih).map((o) => o.id);
  const semuaTercentang =
    dapatDipilih.length > 0 && dapatDipilih.every((id) => terpilih.has(id));
  return (
    <div className="overflow-hidden rounded-3xl border border-white/10 bg-slate-900/80">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-xs">
          <thead className="border-b border-white/10 bg-slate-950/70 text-slate-400">
            <tr>
              <th className="w-10 p-4">
                <input
                  type="checkbox"
                  aria-label="Pilih semua akun yang bisa diubah"
                  checked={semuaTercentang}
                  disabled={dapatDipilih.length === 0}
                  onChange={(event) =>
                    onPilih(dapatDipilih, event.target.checked)
                  }
                  className="size-4 accent-sky-500"
                />
              </th>
              <th className="p-4">Operator</th>
              <th className="p-4">Kode / Username</th>
              <th className="p-4">Role</th>
              <th className="p-4">2FA</th>
              <th className="p-4">Status</th>
              <th className="p-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/10">
            {operators.map((operator) => (
              <tr key={operator.id} className="text-slate-300">
                <td className="p-4">
                  <input
                    type="checkbox"
                    aria-label={`Pilih ${operator.name}`}
                    checked={terpilih.has(operator.id)}
                    disabled={!bisaDipilih(operator)}
                    onChange={(event) =>
                      onPilih([operator.id], event.target.checked)
                    }
                    className="size-4 accent-sky-500 disabled:opacity-30"
                  />
                </td>
                <td className="p-4">
                  <p className="font-bold text-white">{operator.name}</p>
                  {operator.id === currentUserId ? (
                    <span className="text-[10px] text-emerald-300">
                      Akun aktif
                    </span>
                  ) : null}
                </td>
                <td className="p-4 font-mono">
                  <p>{operator.kodeOperator}</p>
                  <p className="text-slate-500">@{operator.username}</p>
                  <p className="text-slate-500">
                    {operator.email || "Email belum diisi"}
                  </p>
                  <p className="text-slate-500">
                    {operator.noHp || "Nomor HP belum diisi"}
                  </p>
                </td>
                <td className="p-4">
                  <StatusBadge
                    tone={operator.isSuperadmin ? "warning" : "info"}
                  >
                    {operator.roleName}
                  </StatusBadge>
                </td>
                <td className="p-4">
                  <StatusBadge
                    tone={operator.totpEnabled ? "success" : "neutral"}
                  >
                    {operator.totpEnabled ? "Aktif" : "Mati"}
                  </StatusBadge>
                </td>
                <td className="p-4">
                  <StatusBadge
                    tone={operator.status === "Aktif" ? "success" : "neutral"}
                  >
                    {operator.status}
                  </StatusBadge>
                </td>
                <td className="p-4">
                  <div className="flex justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => onEdit(operator)}
                      className="min-h-10 rounded-lg border border-sky-300/20 bg-sky-300/10 px-3 font-bold text-sky-200"
                    >
                      Edit
                    </button>
                    {canResetTwoFactor && operator.totpEnabled ? (
                      <button
                        type="button"
                        onClick={() => onResetTwoFactor(operator)}
                        disabled={saving}
                        title="Matikan verifikasi dua langkah operator ini"
                        className="min-h-10 rounded-lg border border-violet-300/20 bg-violet-300/10 px-3 font-bold text-violet-200 disabled:opacity-40"
                      >
                        Reset 2FA
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={() => onDelete(operator)}
                      disabled={operator.id === currentUserId}
                      className="min-h-10 rounded-lg border border-rose-300/20 bg-rose-300/10 px-3 font-bold text-rose-200 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      Hapus
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function RoleGrid({
  roles,
  onEdit,
  onDelete,
}: {
  roles: RoleRecord[];
  onEdit: (role: RoleRecord) => void;
  onDelete: (role: RoleRecord) => void;
}) {
  return (
    <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
      {roles.map((role) => (
        <article key={role.id} className="app-panel rounded-3xl p-5">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-black text-white">{role.name}</h2>
                {role.isSystem ? (
                  <StatusBadge tone="neutral">Sistem</StatusBadge>
                ) : null}
              </div>
              <p className="mt-1 font-mono text-[10px] text-slate-500">
                {role.roleKey}
              </p>
            </div>
            <StatusBadge tone={role.status === "Aktif" ? "success" : "neutral"}>
              {role.status}
            </StatusBadge>
          </div>
          <p className="mt-4 min-h-10 text-xs leading-5 text-slate-400">
            {role.description || "Belum ada deskripsi role."}
          </p>
          {role.requireTotp ||
          role.requireScanPhoto ||
          role.requireScanIpAllowlist ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {role.requireTotp ? (
                <StatusBadge tone="info">Wajib 2FA</StatusBadge>
              ) : null}
              {role.requireScanPhoto ? (
                <StatusBadge tone="info">Wajib foto absensi</StatusBadge>
              ) : null}
              {role.requireScanIpAllowlist ? (
                <StatusBadge tone="info">Absensi dibatasi IP</StatusBadge>
              ) : null}
            </div>
          ) : null}
          <div className="mt-4 grid grid-cols-2 gap-2 rounded-2xl border border-white/10 bg-slate-950/50 p-3 text-center">
            <div>
              <p className="text-lg font-black text-white">
                {role.operatorCount}
              </p>
              <p className="text-[10px] text-slate-500">Operator</p>
            </div>
            <div>
              <p className="text-lg font-black text-sky-200">
                {role.isSuperadmin ? "Semua" : role.permissions.length}
              </p>
              <p className="text-[10px] text-slate-500">Permission</p>
            </div>
          </div>
          <div className="mt-4 flex gap-2">
            <button
              type="button"
              onClick={() => onEdit(role)}
              className="min-h-10 flex-1 rounded-xl bg-sky-400/10 px-3 text-xs font-black text-sky-200"
            >
              {role.isSuperadmin ? "Lihat" : "Atur akses"}
            </button>
            {!role.isSystem ? (
              <button
                type="button"
                onClick={() => onDelete(role)}
                className="min-h-10 rounded-xl bg-rose-400/10 px-3 text-xs font-black text-rose-200"
              >
                Hapus
              </button>
            ) : null}
          </div>
        </article>
      ))}
    </div>
  );
}

function FormField({
  label,
  htmlFor,
  children,
}: {
  label: string;
  htmlFor: string;
  children: ReactNode;
}) {
  return (
    <div>
      <label
        htmlFor={htmlFor}
        className="mb-2 block text-xs font-bold text-slate-300"
      >
        {label}
      </label>
      {children}
    </div>
  );
}

function ModalActions({
  saving,
  onCancel,
}: {
  saving: boolean;
  onCancel: () => void;
}) {
  return (
    <div className="flex flex-col-reverse gap-3 border-t border-white/10 pt-5 sm:flex-row sm:justify-end">
      <button
        type="button"
        onClick={onCancel}
        className="min-h-11 rounded-xl border border-white/10 px-4 text-sm font-bold text-slate-300"
      >
        Batal
      </button>
      <button
        type="submit"
        disabled={saving}
        className="min-h-11 rounded-xl bg-sky-700 px-5 text-sm font-black text-on-accent disabled:opacity-50"
      >
        {saving ? "Menyimpan..." : "Simpan"}
      </button>
    </div>
  );
}
