import { Suspense } from "react";
import { notFound } from "next/navigation";
import Workbench from "@/components/Workbench";
import { SUBJECTS, subjectById } from "@/lib/data";

export function generateStaticParams() {
  return SUBJECTS.map((s) => ({ id: s.id }));
}

export async function generateMetadata(props: PageProps<"/price/[id]">) {
  const { id } = await props.params;
  const s = subjectById(id);
  return { title: s ? `${s.title} · RentSense` : "RentSense" };
}

async function PriceContent({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!subjectById(id)) notFound();
  return <Workbench id={id} />;
}

export default function PricePage(props: PageProps<"/price/[id]">) {
  return (
    <Suspense
      fallback={
        <main className="page">
          <div className="empty">Loading pricing workbench…</div>
        </main>
      }
    >
      <PriceContent params={props.params} />
    </Suspense>
  );
}
