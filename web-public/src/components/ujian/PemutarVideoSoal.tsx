"use client";

export function PemutarVideoSoal({
  idVideo,
  label = "Video soal",
  compact = false,
}: {
  idVideo: string;
  label?: string;
  compact?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-border bg-muted/30 p-2">
      {/* biome-ignore lint/a11y/useMediaCaption: video soal guru diunggah langsung tanpa trek takarir terpisah */}
      <video
        controls
        controlsList="nodownload"
        disablePictureInPicture
        playsInline
        preload="metadata"
        src={`/api/ujian/video/${encodeURIComponent(idVideo)}`}
        aria-label={label}
        className={
          compact
            ? "max-h-56 w-full rounded-lg bg-black object-contain"
            : "max-h-80 w-full rounded-lg bg-black object-contain"
        }
      />
    </div>
  );
}
