import { Suspense } from "react";
import { TopNav } from "@/components/app/TopNav";
import { QuizWorkspace } from "@/components/book/QuizWorkspace";

export default function QuizLibrariesPage() {
  return (
    <div className="flex min-h-dvh flex-col">
      <TopNav />
      <main className="mx-auto w-full max-w-6xl flex-1 space-y-6 px-4 pb-24 pt-6 sm:space-y-8 sm:px-6 sm:py-8">
        <Suspense fallback={<p className="t-label-13 text-gray-800">正在载入题库…</p>}>
          <QuizWorkspace defaultView="libraries" />
        </Suspense>
      </main>
    </div>
  );
}
