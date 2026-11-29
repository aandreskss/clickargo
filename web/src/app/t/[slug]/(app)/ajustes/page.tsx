import { redirect } from "next/navigation";

export default async function AjustesIndex({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  redirect(`/t/${slug}/ajustes/empresa`);
}
