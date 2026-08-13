import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { BookFlow } from "@/components/book/BookFlow";
import "@/components/book/book.css";
import {
  fetchPublicBookPage,
  PublicBookApiError,
} from "@/lib/http/public-book";

type PageProps = {
  params: Promise<{ slug: string }>;
};

export async function generateMetadata({
  params,
}: PageProps): Promise<Metadata> {
  const { slug } = await params;
  try {
    const page = await fetchPublicBookPage(slug);
    return {
      title: `Book with ${page.name}`,
      description: `Book an appointment online with ${page.name}.`,
    };
  } catch {
    return {
      title: "Booking unavailable",
    };
  }
}

export default async function PublicBookPage({ params }: PageProps) {
  const { slug } = await params;

  let page;
  let loadError: unknown = null;
  try {
    page = await fetchPublicBookPage(slug);
  } catch (err) {
    if (err instanceof PublicBookApiError && err.status === 404) {
      notFound();
    }
    loadError = err;
  }

  if (loadError) {
    return (
      <div className="bk-empty">
        <div>
          <h1>Something went wrong</h1>
          <p>
            {loadError instanceof PublicBookApiError
              ? loadError.message
              : "Could not load this booking page."}
          </p>
        </div>
      </div>
    );
  }

  if (!page) {
    notFound();
  }

  return <BookFlow page={page} />;
}
