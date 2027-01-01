"use client";
import { useRouter } from "next/navigation";

export { default as Link } from "next/link";
export const useGo = () => useRouter().push;
