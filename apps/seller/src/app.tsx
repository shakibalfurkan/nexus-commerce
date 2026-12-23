import { Button } from "@nexus/ui/components/button";
import { Card, CardContent, CardHeader, CardTitle } from "@nexus/ui/components/card";
import { Input } from "@nexus/ui/components/input";
import { Route, Routes } from "react-router";
import { env } from "../env";

function Home() {
  return (
    <main className="min-h-screen bg-background text-foreground">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-6 py-16">
        <div className="space-y-3">
          <p className="text-sm font-medium text-muted-foreground">{env.VITE_CLIENT_TYPE}</p>
          <h1 className="text-4xl font-semibold tracking-tight">Nexus Seller</h1>
          <p className="text-base leading-7 text-muted-foreground">
            Setup-only surface. Features come later.
          </p>
        </div>

        <Card>
          <CardHeader>
            <CardTitle>Shared UI check</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-wrap items-center gap-3">
            <Input placeholder="Search" aria-label="Search" className="max-w-xs" />
            <Button type="button">Browse</Button>
          </CardContent>
        </Card>
      </div>
    </main>
  );
}

export function App() {
  return (
    <Routes>
      <Route path="/" element={<Home />} />
    </Routes>
  );
}
