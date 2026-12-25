import type { Metadata } from "next";
import { Toaster } from "sonner";
import { Providers } from "./Providers";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: "Nexus Storefront",
    template: "%s | Nexus Storefront",
  },
  description: "Nexus customer storefront",
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-background text-foreground antialiased">
        <Providers>
          {children}
          <Toaster richColors position="top-right" />
        </Providers>
      </body>
    </html>
  );
}
