import { getProduct, getProductOrNotFound, productMetadata } from "@xevnox/commerce-next/server";
import type { Metadata } from "next";
import { ProductView } from "@/components/products";

type Props = { params: Promise<{ slug: string }> };
export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getProduct((await params).slug);
  return product ? productMetadata(product) : {};
}
export default async function ProductPage({ params }: Props) {
  return <ProductView product={await getProductOrNotFound((await params).slug)} />;
}
