"use client";

import Image, { type ImageProps } from "next/image";
import { useState } from "react";
import type { CatalogueProduct } from "@/lib/api";

const defaultImage = "/assets/workshop-poster.webp";
const apiBase = process.env.NEXT_PUBLIC_API_BASE_URL ?? "";
const imageOrigin =
  process.env.NEXT_PUBLIC_LISTING_IMAGE_ORIGIN ||
  (/^https?:\/\//.test(apiBase)
    ? new URL(apiBase).origin
    : process.env.NODE_ENV === "development"
      ? "http://localhost:4000"
      : "https://capstone-partsarc-api.onrender.com");

const categoryImages: Record<string, string> = {
  filtration: "/assets/stock-air-filter.jpg",
  braking: "/assets/brake.jpg",
  suspension: "/assets/shock.jpg",
};

type Props = Omit<ImageProps, "src" | "alt" | "unoptimized"> & {
  product: CatalogueProduct;
};

export function CatalogueImage({ product, ...props }: Props) {
  const [failedSource, setFailedSource] = useState<string>();
  const fallback = categoryImages[product.category.slug] ?? defaultImage;
  const code = product.catalogueCode;
  const bundledImage =
    code && /^PA-(?:00[1-9]|0[12][0-9]|030)$/.test(code)
      ? `/assets/catalogue/${code}.webp`
      : null;
  const path =
    bundledImage ?? product.imagePath ?? product.category.imagePath ?? fallback;
  const source = path.startsWith("/api/v1/catalogue/listing-images/")
    ? new URL(path, imageOrigin).href
    : path;
  return (
    <Image
      {...props}
      src={failedSource === source ? fallback : source}
      alt={product.name}
      unoptimized
      onError={() => setFailedSource(source)}
    />
  );
}
