"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LoginPage() {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  return (
    <main className="grid min-h-screen place-items-center px-4">
      <form
        className="w-full max-w-sm rounded-2xl bg-card p-6 ring-1 ring-foreground/10"
        onSubmit={async (event) => {
          event.preventDefault();
          setPending(true);
          setError(null);
          const response = await fetch("/api/auth/login", {
            method: "POST",
            headers: { "content-type": "application/json" },
            body: JSON.stringify({ password }),
          });
          const body = await response.json().catch(() => ({}));
          setPending(false);
          if (!response.ok) {
            setError(body.error || "Could not sign in");
            return;
          }
          router.push("/overview");
          router.refresh();
        }}
      >
        <p className="text-xs tracking-[0.18em] text-primary uppercase">LoominHaus</p>
        <h1 className="mt-2 text-2xl font-semibold">Command Center</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Owner sign-in for the lighting desk. Team logins are not open yet.
        </p>
        <div className="mt-5 space-y-2">
          <Label htmlFor="password">Password</Label>
          <Input
            id="password"
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            required
          />
        </div>
        {error ? <p className="mt-3 text-sm text-destructive">{error}</p> : null}
        <Button className="mt-4 w-full" type="submit" disabled={pending}>
          {pending ? "Checking" : "Enter"}
        </Button>
      </form>
    </main>
  );
}
