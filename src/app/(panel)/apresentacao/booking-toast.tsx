"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { useToast } from "@/components/toast";
import { businessNow } from "@/lib/business-date";
import { nearDay } from "@/lib/day-text";
import type { NewBooking } from "@/server/panel/agenda";

/** Says once that the agent booked a time. */
export function BookingToast({ booking }: { booking: NewBooking | null }) {
  const router = useRouter();
  const showToast = useToast();
  const lastShown = useRef<string>(undefined);

  useEffect(() => {
    if (!booking || booking.id === lastShown.current) return;
    lastShown.current = booking.id;
    const { date, time } = booking;
    const day = nearDay(date, businessNow(new Date()).date);
    showToast({
      text: `Novo agendamento pelo agente: ${day}, ${time}`,
      icon: "agent",
      action: { label: "Ver", onPress: () => router.push(`/?data=${date}`) },
    });
  }, [booking, router, showToast]);
  return null;
}
