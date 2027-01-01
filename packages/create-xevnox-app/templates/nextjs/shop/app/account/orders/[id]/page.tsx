import { CustomerOrderView } from "@/components/account";

export default async function Page({ params }: { params: Promise<{ id: string }> }) {
  return <CustomerOrderView id={(await params).id} />;
}
