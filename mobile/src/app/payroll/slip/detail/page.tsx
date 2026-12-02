import { Suspense } from "react";
import SlipDetailClient from "./SlipDetailClient";

export default function MobileSlipDetailPage() {
  return (
    <Suspense fallback={<div className="min-h-dvh bg-slate-950" />}>
      <SlipDetailClient />
    </Suspense>
  );
}
