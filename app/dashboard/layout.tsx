import { Sidebar } from "@/components/Sidebar";

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 w-full flex-col lg:flex-row">
      <Sidebar />
      <main className="min-w-0 flex-1 bg-slate-50 p-4 dark:bg-black sm:p-6 xl:p-8 min-h-[calc(100dvh-4rem)]">
        <div className="mx-auto max-w-7xl min-w-0">
          {children}
        </div>
      </main>
    </div>
  );
}
