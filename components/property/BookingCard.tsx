"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Lottie, { type LottieRefCurrentProps } from "lottie-react";
import { ShieldCheck } from "lucide-react";
import callAnim from "@/public/lottie/call.json";
import whatsappAnim from "@/public/lottie/whatsapp.json";
import { getPropertyAvailability } from "@/lib/services/availability";
import { isServiceError } from "@/lib/services/errors";
import type { PropertyAvailabilitySummary } from "@/lib/types/domain";
import {
  addDaysToYYYYMMDD,
  diffCalendarDays,
  isValidYYYYMMDD,
} from "@/lib/utils/date";
import {
  DEFAULT_RESERVATION_TIMEZONE,
  getCurrentDateInTimeZone,
} from "@/lib/utils/reservation-date";
import {
  buildPropertyDetailHref,
  buildWhatsAppInquiryMessage,
  type SearchDateSelection,
} from "@/lib/utils/search-filters";
import { deriveBookingCardState } from "@/lib/utils/booking-card";

interface Property {
  id: number | string;
  title?: string;
  price: number;
  rating: number;
  phone: string;
  availability: boolean;
  checkIn?: string;
}

function AnimatedIcon({
  animation,
  darkOnLight = false,
}: {
  animation: unknown;
  darkOnLight?: boolean;
}) {
  const lottieRef = useRef<LottieRefCurrentProps | null>(null);

  return (
    <div
      onMouseEnter={() => lottieRef.current?.play()}
      onMouseLeave={() => lottieRef.current?.goToAndStop(0, true)}
      className="h-5 w-5 shrink-0"
      style={darkOnLight ? { filter: "brightness(0)" } : undefined}
    >
      <Lottie
        lottieRef={lottieRef}
        animationData={animation}
        loop={false}
        autoplay={false}
      />
    </div>
  );
}

function validateBookingInputs(
  checkIn: string,
  checkOut: string,
  singleDate: string | null
): string | null {
  if (checkIn && checkOut) {
    if (!isValidYYYYMMDD(checkIn) || !isValidYYYYMMDD(checkOut)) {
      return "Check-in and check-out dates must be valid.";
    }
    const nights = diffCalendarDays(checkIn, checkOut);
    if (nights <= 0) {
      return "Check-out date must be after check-in date.";
    }
    if (nights > 90) {
      return "Date-range availability queries cannot exceed 90 nights.";
    }
    return null;
  }

  if (checkOut && !checkIn) {
    return "Select a check-in date along with your check-out date.";
  }

  const single = checkIn || singleDate;
  if (single && !isValidYYYYMMDD(single)) {
    return "Selected date must be valid.";
  }

  return null;
}

export default function BookingCard({
  property,
  searchDates,
  initialAvailability = null,
  initialAvailabilityError = null,
}: {
  property: Property;
  searchDates?: SearchDateSelection;
  initialAvailability?: PropertyAvailabilitySummary | null;
  initialAvailabilityError?: string | null;
}) {
  const router = useRouter();
  const initialCheckIn =
    searchDates?.checkIn?.trim() || searchDates?.date?.trim() || "";
  const initialCheckOut = searchDates?.checkOut?.trim() || "";

  const [checkInInput, setCheckInInput] = useState(initialCheckIn);
  const [checkOutInput, setCheckOutInput] = useState(initialCheckOut);
  const [availability, setAvailability] =
    useState<PropertyAvailabilitySummary | null>(initialAvailability);
  const [availabilityError, setAvailabilityError] = useState<string | null>(
    initialAvailabilityError
  );
  const [loading, setLoading] = useState(
    !initialAvailability && !initialAvailabilityError && Boolean(initialCheckIn || initialCheckOut)
  );
  const requestSeqRef = useRef(0);

  const todayStr = useMemo(
    () => getCurrentDateInTimeZone(DEFAULT_RESERVATION_TIMEZONE),
    []
  );

  const activeSingleDate =
    !checkInInput && !checkOutInput ? (searchDates?.date?.trim() || null) : null;
  const inputValidationError = validateBookingInputs(
    checkInInput,
    checkOutInput,
    activeSingleDate
  );

  const activeNights = useMemo(() => {
    if (
      checkInInput &&
      checkOutInput &&
      isValidYYYYMMDD(checkInInput) &&
      isValidYYYYMMDD(checkOutInput)
    ) {
      const diff = diffCalendarDays(checkInInput, checkOutInput);
      return diff > 0 ? diff : null;
    }
    return null;
  }, [checkInInput, checkOutInput]);

  useEffect(() => {
    if (
      initialAvailability ||
      initialAvailabilityError ||
      (!initialCheckIn && !initialCheckOut)
    ) {
      return;
    }

    const validationErr = validateBookingInputs(
      initialCheckIn,
      initialCheckOut,
      null
    );
    if (validationErr) {
      return;
    }

    let active = true;
    const seq = ++requestSeqRef.current;

    const checkRange =
      initialCheckIn && initialCheckOut
        ? { checkIn: initialCheckIn, checkOut: initialCheckOut }
        : { date: initialCheckIn };

    void getPropertyAvailability(String(property.id), undefined, {
      ...checkRange,
      requireDates: true,
    })
      .then((summary) => {
        if (!active || seq !== requestSeqRef.current) return;
        setAvailabilityError(null);
        setAvailability(summary);
      })
      .catch((error) => {
        console.error("Failed to fetch availability:", error);
        if (!active || seq !== requestSeqRef.current) return;
        setAvailability(null);
        setAvailabilityError(
          isServiceError(error) && error.code === "VALIDATION"
            ? error.message
            : "Unable to verify availability right now."
        );
      })
      .finally(() => {
        if (active && seq === requestSeqRef.current) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [
    property.id,
    initialCheckIn,
    initialCheckOut,
    initialAvailability,
    initialAvailabilityError,
  ]);

  const handleDateChange = (nextCheckIn: string, nextCheckOut: string) => {
    setCheckInInput(nextCheckIn);
    setCheckOutInput(nextCheckOut);

    const validationErr = validateBookingInputs(nextCheckIn, nextCheckOut, null);
    const seq = ++requestSeqRef.current;

    if (validationErr) {
      setAvailability(null);
      setAvailabilityError(validationErr);
      setLoading(false);
      return;
    }

    if (!nextCheckIn && !nextCheckOut) {
      setAvailabilityError(null);
      setAvailability({
        propertyId: String(property.id),
        propertyAvailable: Boolean(property.availability),
        isPublished: true,
        blockedDates: [],
        isAvailable: false,
        availabilityState: property.availability
          ? "unspecified"
          : "currently_unavailable",
        checkedCheckIn: null,
        checkedCheckOut: null,
        checkedNights: null,
      });
      setLoading(false);
      router.replace(buildPropertyDetailHref(String(property.id)), {
        scroll: false,
      });
      return;
    }

    setAvailability(null);
    setAvailabilityError(null);
    setLoading(true);

    const nextSelection =
      nextCheckIn && nextCheckOut
        ? { checkIn: nextCheckIn, checkOut: nextCheckOut }
        : { date: nextCheckIn };

    void getPropertyAvailability(String(property.id), undefined, {
      ...nextSelection,
      requireDates: true,
    })
      .then((summary) => {
        if (seq !== requestSeqRef.current) return;
        setAvailabilityError(null);
        setAvailability(summary);
      })
      .catch((error) => {
        console.error("Failed to fetch availability:", error);
        if (seq !== requestSeqRef.current) return;
        setAvailability(null);
        setAvailabilityError(
          isServiceError(error) && error.code === "VALIDATION"
            ? error.message
            : "Unable to verify availability right now."
        );
      })
      .finally(() => {
        if (seq === requestSeqRef.current) setLoading(false);
      });

    router.replace(buildPropertyDetailHref(String(property.id), nextSelection), {
      scroll: false,
    });
  };

  const {
    sanitizedPhone,
    hasValidHostPhone,
    currentState,
    isDateVerifiedAvailable,
    isBookedOrUnavailable,
    canContactHost,
    availabilityLabel,
  } = deriveBookingCardState({
    phone: property.phone,
    propertyAvailability: Boolean(property.availability),
    loading,
    hasSelectedDates: Boolean(checkInInput || checkOutInput || activeSingleDate),
    inputValidationError,
    availabilityError,
    availability,
  });

  const availabilityPillClass =
    currentState === "available"
      ? "border border-[#CEE0D1] bg-[#EDF6EE] text-[#154D2F]"
      : isBookedOrUnavailable
        ? "border border-rose-200 bg-rose-50 text-rose-700"
        : "border border-[#E5DDD0] bg-[#FAF7F2] text-[#5C544B]";

  const availabilityDotClass =
    currentState === "available"
      ? "bg-[#1A6B40]"
      : isBookedOrUnavailable
        ? "bg-rose-500"
        : "bg-[#9B8E7F]";

  const formatPrice = (n: number) =>
    new Intl.NumberFormat("en-IN", {
      style: "currency",
      currency: "INR",
      maximumFractionDigits: 0,
    }).format(n);

  const whatsappText = buildWhatsAppInquiryMessage({
    propertyTitle: property.title?.trim() || `property ${property.id}`,
    checkIn: !inputValidationError ? checkInInput || null : null,
    checkOut: !inputValidationError ? checkOutInput || null : null,
    date:
      !inputValidationError && !checkOutInput
        ? checkInInput || activeSingleDate
        : null,
    datesUnavailable: currentState === "booked",
    propertyUnavailable: currentState === "currently_unavailable",
  });

  return (
    <div className="rounded-[22px] border border-[#E5DDD0] bg-white p-5 sm:p-6 shadow-[0_14px_40px_-14px_rgba(18,40,28,0.12)]">
      {/* Top Price & Availability */}
      <div className="border-b border-[#EFE9DE] pb-4">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-baseline gap-1.5">
            <h2
              className="text-[28px] sm:text-[32px] font-semibold tracking-tight leading-none text-[#16231C]"
              style={{ fontFamily: "var(--font-display), 'Cormorant Garamond', Georgia, serif" }}
            >
              {formatPrice(property.price)}
            </h2>
            <span className="text-[13.5px] font-medium text-[#6B645C]">/ night</span>
          </div>

          {loading ? (
            <div className="h-6 w-28 rounded-full bg-[#EFE9DF] animate-pulse" />
          ) : (
            <div
              className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${availabilityPillClass}`}
            >
              <span className={`h-1.5 w-1.5 rounded-full ${availabilityDotClass}`} />
              {availabilityLabel}
            </div>
          )}
        </div>

        <p className="mt-2.5 text-[13px] text-[#6B645C]">
          Check-in from {property.checkIn?.trim() || "12:00 PM"}.
        </p>
      </div>

      {/* Selected Stay Dates */}
      <div className="mt-4 rounded-xl border border-[#EFE9DE] bg-[#FAF7F2]/70 p-3">
        <div className="mb-2 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[#5D564E]">
            Check Stay Dates
          </span>
          {(checkInInput || checkOutInput) && (
            <button
              type="button"
              onClick={() => handleDateChange("", "")}
              className="text-[11px] font-semibold text-[#7A5C3E] underline-offset-2 hover:underline"
            >
              Clear dates
            </button>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div>
            <label
              htmlFor={`booking-checkin-${property.id}`}
              className="mb-1 block text-[10.5px] font-medium text-[#6B645C]"
            >
              Check-in
            </label>
            <input
              id={`booking-checkin-${property.id}`}
              type="date"
              min={todayStr}
              value={checkInInput}
              onChange={(e) => handleDateChange(e.target.value, checkOutInput)}
              className="w-full rounded-lg border border-[#DED5C8] bg-white px-2.5 py-1.5 text-[12px] text-[#17231C] outline-none focus:border-[#0D3D27]"
            />
          </div>
          <div>
            <label
              htmlFor={`booking-checkout-${property.id}`}
              className="mb-1 block text-[10.5px] font-medium text-[#6B645C]"
            >
              Check-out
            </label>
            <input
              id={`booking-checkout-${property.id}`}
              type="date"
              min={addDaysToYYYYMMDD(checkInInput || todayStr, 1)}
              value={checkOutInput}
              onChange={(e) => handleDateChange(checkInInput, e.target.value)}
              className="w-full rounded-lg border border-[#DED5C8] bg-white px-2.5 py-1.5 text-[12px] text-[#17231C] outline-none focus:border-[#0D3D27]"
            />
          </div>
        </div>

        {activeNights !== null && !inputValidationError && (
          <p className="mt-2 text-[12px] font-medium text-[#17231C]">
            Selected stay: {activeNights} {activeNights === 1 ? "night" : "nights"} ({checkInInput} → {checkOutInput})
          </p>
        )}
      </div>

      {/* Availability Status Message */}
      {!loading && currentState === "currently_unavailable" && (
        <div
          role="status"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12.5px] text-rose-700"
        >
          This property is currently marked unavailable for new stays.
        </div>
      )}

      {!loading && currentState === "booked" && (
        <div
          role="status"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12.5px] text-rose-700"
        >
          The selected dates are unavailable because they overlap an existing reservation or blocked stay window. Try selecting different dates above.
        </div>
      )}

      {!loading && currentState === "error" && (
        <div
          role="alert"
          className="mt-3 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2.5 text-[12.5px] text-rose-700"
        >
          {inputValidationError || availabilityError}
        </div>
      )}

      {!loading && currentState === "unspecified" && (
        <p className="mt-3 text-[12px] leading-relaxed text-[#6B645C]">
          Select your check-in and check-out dates above to check availability before contacting the host.
        </p>
      )}

      {!loading && isDateVerifiedAvailable && (
        <p className="mt-3 text-[12px] font-medium text-[#154D2F]">
          {activeNights
            ? hasValidHostPhone
              ? `Available for your ${activeNights}-night stay. Enquire with the host via WhatsApp or Call.`
              : `Available for your ${activeNights}-night stay.`
            : hasValidHostPhone
              ? `Available for check-in on ${checkInInput}. Add a check-out date or enquire with the host.`
              : `Available for check-in on ${checkInInput}.`}
        </p>
      )}

      {!loading && !hasValidHostPhone && currentState !== "unpublished" && (
        <div
          role="status"
          className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900"
        >
          Host contact details are not configured for this property, so WhatsApp and phone enquiry are currently unavailable.
        </div>
      )}

      {/* Primary Action: WhatsApp Host + Call Host */}
      <div className="mt-4 space-y-2.5">
        <a
          href={
            canContactHost
              ? `https://wa.me/${sanitizedPhone}?text=${encodeURIComponent(whatsappText)}`
              : undefined
          }
          target="_blank"
          rel="noopener noreferrer"
          aria-disabled={!canContactHost}
          tabIndex={canContactHost ? undefined : -1}
          onClick={(e) => {
            if (!canContactHost) e.preventDefault();
          }}
          className={`flex h-12 w-full items-center justify-center gap-2 rounded-xl text-[14px] font-semibold transition-colors ${
            canContactHost
              ? "bg-[#0D3D27] text-[#FAF6EE] hover:bg-[#135235]"
              : "bg-neutral-100 text-neutral-400 pointer-events-none"
          }`}
        >
          <AnimatedIcon animation={whatsappAnim} />
          <span>WhatsApp Host</span>
        </a>

        <a
          href={canContactHost ? `tel:${sanitizedPhone || property.phone}` : undefined}
          aria-disabled={!canContactHost}
          tabIndex={canContactHost ? undefined : -1}
          onClick={(e) => {
            if (!canContactHost) e.preventDefault();
          }}
          className={`flex h-11 w-full items-center justify-center gap-2 rounded-xl border text-[13.5px] font-semibold transition-colors ${
            canContactHost
              ? "border-[#DED5C8] bg-[#FAF7F2] text-[#17261E] hover:border-[#0D3D27] hover:bg-[#F3EDE3]"
              : "border-neutral-100 bg-neutral-50 text-neutral-400 pointer-events-none"
          }`}
        >
          <AnimatedIcon animation={callAnim} darkOnLight />
          <span>Call Host</span>
        </a>
      </div>

      {/* Security Note */}
      <div className="mt-4 flex items-center justify-center gap-2 border-t border-[#EFE9DE] pt-3.5 text-[#5D564E]">
        <ShieldCheck size={15} className="shrink-0 text-[#1A4D33]" aria-hidden="true" />
        <p className="text-[12px] leading-snug text-[#6D665D]">
          Secure communication. No booking charges applied.
        </p>
      </div>
    </div>
  );
}
