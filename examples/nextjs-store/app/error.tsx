"use client";
export default function ErrorPage({ reset }: { reset: () => void }) {
  return (
    <>
      <h1 className="page">The shop did not answer</h1>
      <p>Check that the commerce API is running, then try again.</p>
      <button type="button" className="button" onClick={reset}>
        Try again
      </button>
    </>
  );
}
