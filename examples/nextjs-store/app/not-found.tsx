import Link from "next/link";

export default function NotFound() {
  return (
    <>
      <h1 className="page">This page is not here</h1>
      <p>
        The piece may have sold out for good. <Link href="/shop">See what we have now</Link>
      </p>
    </>
  );
}
