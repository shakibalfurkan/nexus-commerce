import Link from "next/link";

export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center bg-muted/30 px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center">
          <Link
            href="/"
            className="text-sm font-semibold tracking-tight text-foreground"
          >
            Nexus Storefront
          </Link>
        </div>
        {children}
      </div>
    </main>
  );
}
