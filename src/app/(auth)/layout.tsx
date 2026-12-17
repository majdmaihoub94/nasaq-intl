import Image from "next/image";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-md content-center px-4 py-10">
      <div className="mb-6 flex flex-col items-center gap-2 text-center">
        <Image src="/brand/logo.png" alt="Nasaq Solutions" width={560} height={236} priority unoptimized className="h-16 w-auto" />
        <p className="text-sm font-medium text-muted-foreground">Sales Intelligence</p>
      </div>
      <div className="surface rounded-3xl p-6 md:p-8">{children}</div>
    </main>
  );
}
