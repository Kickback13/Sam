import type { Metadata } from "next";

import { PublicWebFormThanks } from "@/features/web-forms/components/public-page";

export const metadata: Metadata = { title: "Contact us", robots: { index: false } };

export default async function Page({ params }: PageProps<"/f/[slug]/embed/thanks">) {
  const { slug } = await params;
  return <PublicWebFormThanks slug={slug} embed />;
}
