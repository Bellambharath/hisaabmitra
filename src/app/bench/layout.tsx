import type { Metadata } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "Benchmark" };

export default function BenchLayout({ children }: { children: ReactNode }) {
  return children;
}
