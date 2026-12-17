export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="mx-auto grid min-h-dvh w-full max-w-sm content-center px-4 py-10">
      <p className="mb-6 leading-tight"><span className="block text-base font-semibold">Nasaq</span><span className="text-muted-foreground">Sales Intelligence</span></p>
      {children}
    </main>
  );
}
