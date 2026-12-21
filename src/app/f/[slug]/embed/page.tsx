import type { Metadata } from "next";

import { PublicWebFormPage } from "@/features/web-forms/components/public-page";

export const metadata: Metadata = { title: "Contact us", robots: { index: false } };

export default async function Page({ params }: PageProps<"/f/[slug]/embed">) {
  const { slug } = await params;
  return <PublicWebFormPage slug={slug} embed />;
}
