"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { signOutAdmin, verifyClientAdminSession } from "@/lib/services/auth";

export default function AdminGuard({
  children,
}: {
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const supabase = createClient();

    const checkSession = async () => {
      try {
        const status = await verifyClientAdminSession();

        if (!active) return;

        if (!status.authenticated) {
          router.replace("/login");
          return;
        }

        if (!status.isAdmin) {
          await signOutAdmin();
          if (!active) return;
          router.replace("/login?error=access_denied");
          return;
        }

        setLoading(false);
      } catch {
        if (!active) return;
        router.replace("/login");
      }
    };

    void checkSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || !session) {
        router.replace("/login");
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, [router]);

  if (loading) {
    return (
      <div
        className="flex min-h-[60vh] flex-col items-center justify-center gap-2 text-sm text-neutral-500"
        role="status"
      >
        <span
          className="h-4 w-4 animate-spin rounded-full border-2 border-neutral-300 border-t-neutral-700"
          aria-hidden="true"
        />
        Checking access…
      </div>
    );
  }

  return <>{children}</>;
}
