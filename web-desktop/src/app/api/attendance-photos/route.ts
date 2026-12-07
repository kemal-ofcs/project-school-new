import type { NextRequest } from "next/server";
import { requireWebPermission } from "@/lib/server/auth/authorize";
import {
  ensureServerDatabaseInitialized,
  getServerDatabase,
} from "@/lib/server/db";
import {
  ApiRequestError,
  noStoreJson,
  readJsonBody,
  toApiErrorResponse,
} from "@/lib/server/http/api-response";
import { assertSameOriginMutation } from "@/lib/server/http/request-security";
import {
  deleteAttendancePhoto,
  purgeAttendancePhotos,
} from "@/lib/server/operational/attendance-photo";

export const runtime = "nodejs";

interface PhotoDeleteBody {
  photoId?: unknown;
  /** Bila diisi, hapus massal foto yang lebih tua dari N hari. */
  olderThanDays?: unknown;
}

/**
 * Penghapusan foto bukti absensi.
 *
 * `attendance_photo.delete` masuk daftar mutasi sensitif: menghapus baris ini
 * menghilangkan satu-satunya bukti visual bahwa sebuah scan benar dilakukan
 * orang yang bersangkutan. Rekap kehadirannya sendiri tidak ikut terhapus.
 */
export async function DELETE(request: NextRequest) {
  try {
    assertSameOriginMutation(request);
    await ensureServerDatabaseInitialized();
    await requireWebPermission(request, "attendance_photo.delete");
    const body = await readJsonBody<PhotoDeleteBody>(request);
    const database = getServerDatabase();

    if (typeof body.photoId === "string") {
      return noStoreJson(await deleteAttendancePhoto(database, body.photoId));
    }
    if (
      typeof body.olderThanDays !== "number" ||
      !Number.isInteger(body.olderThanDays) ||
      body.olderThanDays < 1 ||
      body.olderThanDays > 3650
    ) {
      throw new ApiRequestError(
        "Rentang hari pembersihan harus bilangan bulat 1 sampai 3650 hari.",
        400,
      );
    }
    return noStoreJson(
      await purgeAttendancePhotos(database, body.olderThanDays),
    );
  } catch (error) {
    return toApiErrorResponse(error);
  }
}
