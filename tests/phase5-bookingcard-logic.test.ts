import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

import {
  deriveBookingCardState,
  sanitizeHostPhone,
} from "@/lib/utils/booking-card";
import type { PropertyAvailabilitySummary } from "@/lib/types/domain";

function makeSummary(
  overrides: Partial<PropertyAvailabilitySummary>
): PropertyAvailabilitySummary {
  return {
    propertyId: "74436c4a-b757-4542-92fe-06a3e6879a45",
    propertyAvailable: true,
    isPublished: true,
    blockedDates: [],
    isAvailable: false,
    availabilityState: "booked",
    checkedCheckIn: "2026-12-02",
    checkedCheckOut: "2026-12-03",
    checkedNights: 1,
    ...overrides,
  };
}

test("Phone sanitization rejects empty, non-digit, and too-short strings while normalizing valid numbers", () => {
  assert.equal(sanitizeHostPhone("+91 98765-43210"), "+919876543210");
  assert.equal(sanitizeHostPhone("8888888888"), "8888888888");
  assert.equal(sanitizeHostPhone("(011) 2345 6789"), "01123456789");
  assert.equal(sanitizeHostPhone(""), "");
  assert.equal(sanitizeHostPhone("   "), "");
  assert.equal(sanitizeHostPhone("+"), "");
  assert.equal(sanitizeHostPhone("---abc---"), "");
  assert.equal(sanitizeHostPhone("12345"), "");
});

test("Booked -> Available transition (including intermediate invalid step) clears errors and re-enables host contact", () => {
  const validPhone = "+91 98001-12233";

  // 1. Selected dates overlap reservation -> disabled
  const booked = deriveBookingCardState({
    phone: validPhone,
    propertyAvailability: true,
    loading: false,
    hasSelectedDates: true,
    inputValidationError: null,
    availabilityError: null,
    availability: makeSummary({ availabilityState: "booked", isAvailable: false }),
  });
  assert.equal(booked.currentState, "booked");
  assert.equal(booked.availabilityLabel, "Unavailable for Dates");
  assert.equal(booked.canContactHost, false);

  // 2. Intermediate step while changing Check-in past old Check-out -> invalid range
  const intermediateInvalid = deriveBookingCardState({
    phone: validPhone,
    propertyAvailability: true,
    loading: false,
    hasSelectedDates: true,
    inputValidationError: "Check-out date must be after check-in date.",
    availabilityError: "Check-out date must be after check-in date.",
    availability: null,
  });
  assert.equal(intermediateInvalid.currentState, "error");
  assert.equal(intermediateInvalid.canContactHost, false);

  // 3. Loading state while checking new available range -> still disabled
  const reloading = deriveBookingCardState({
    phone: validPhone,
    propertyAvailability: true,
    loading: true,
    hasSelectedDates: true,
    inputValidationError: null,
    availabilityError: null,
    availability: null,
  });
  assert.equal(reloading.canContactHost, false);

  // 4. New valid available dates finish loading -> re-enabled
  const available = deriveBookingCardState({
    phone: validPhone,
    propertyAvailability: true,
    loading: false,
    hasSelectedDates: true,
    inputValidationError: null,
    availabilityError: null,
    availability: makeSummary({
      availabilityState: "available",
      isAvailable: true,
      checkedCheckIn: "2026-12-03",
      checkedCheckOut: "2026-12-05",
      checkedNights: 2,
    }),
  });
  assert.equal(available.currentState, "available");
  assert.equal(available.isDateVerifiedAvailable, true);
  assert.equal(available.availabilityLabel, "Available for Dates");
  assert.equal(available.sanitizedPhone, "+919800112233");
  assert.equal(available.canContactHost, true);

  // 5. Selecting booked dates again disables buttons again
  const bookedAgain = deriveBookingCardState({
    phone: validPhone,
    propertyAvailability: true,
    loading: false,
    hasSelectedDates: true,
    inputValidationError: null,
    availabilityError: null,
    availability: makeSummary({ availabilityState: "booked", isAvailable: false }),
  });
  assert.equal(bookedAgain.currentState, "booked");
  assert.equal(bookedAgain.canContactHost, false);
});

test("Disabled conditions enforce all non-available states (invalid, currently unavailable, missing phone, unpublished, unspecified, RPC error)", () => {
  const validPhone = "+919876543210";

  // Available -> Currently Unavailable
  const globallyClosed = deriveBookingCardState({
    phone: validPhone,
    propertyAvailability: false,
    loading: false,
    hasSelectedDates: true,
    inputValidationError: null,
    availabilityError: null,
    availability: makeSummary({
      propertyAvailable: false,
      availabilityState: "currently_unavailable",
      isAvailable: false,
    }),
  });
  assert.equal(globallyClosed.currentState, "currently_unavailable");
  assert.equal(globallyClosed.canContactHost, false);

  // Missing phone on available dates (reproduces `find section` production state)
  const missingPhone = deriveBookingCardState({
    phone: "",
    propertyAvailability: true,
    loading: false,
    hasSelectedDates: true,
    inputValidationError: null,
    availabilityError: null,
    availability: makeSummary({
      availabilityState: "available",
      isAvailable: true,
    }),
  });
  assert.equal(missingPhone.currentState, "available");
  assert.equal(missingPhone.isDateVerifiedAvailable, true);
  assert.equal(missingPhone.hasValidHostPhone, false);
  assert.equal(missingPhone.canContactHost, false);

  // Unpublished property
  const unpublished = deriveBookingCardState({
    phone: validPhone,
    propertyAvailability: true,
    loading: false,
    hasSelectedDates: true,
    inputValidationError: null,
    availabilityError: null,
    availability: makeSummary({
      isPublished: false,
      availabilityState: "unpublished",
      isAvailable: false,
    }),
  });
  assert.equal(unpublished.currentState, "unpublished");
  assert.equal(unpublished.canContactHost, false);

  // No dates selected (unspecified)
  const unspecified = deriveBookingCardState({
    phone: validPhone,
    propertyAvailability: true,
    loading: false,
    hasSelectedDates: false,
    inputValidationError: null,
    availabilityError: null,
    availability: makeSummary({
      availabilityState: "unspecified",
      isAvailable: false,
      checkedCheckIn: null,
      checkedCheckOut: null,
      checkedNights: null,
    }),
  });
  assert.equal(unspecified.currentState, "unspecified");
  assert.equal(unspecified.canContactHost, false);

  // Availability RPC error overrides any stale summary
  const rpcError = deriveBookingCardState({
    phone: validPhone,
    propertyAvailability: true,
    loading: false,
    hasSelectedDates: true,
    inputValidationError: null,
    availabilityError: "Unable to verify availability right now.",
    availability: makeSummary({
      availabilityState: "available",
      isAvailable: true,
    }),
  });
  assert.equal(rpcError.currentState, "error");
  assert.equal(rpcError.canContactHost, false);
});

test("Out-of-order async responses cannot overwrite newer availability state", async () => {
  let currentSeq = 0;
  let stateAvailability: PropertyAvailabilitySummary | null = null;
  let stateError: string | null = null;
  let stateLoading = false;

  const startRequest = (
    delayMs: number,
    result: PropertyAvailabilitySummary
  ): Promise<void> => {
    const seq = ++currentSeq;
    stateAvailability = null;
    stateError = null;
    stateLoading = true;

    return new Promise((resolve) => {
      setTimeout(() => {
        if (seq === currentSeq) {
          stateError = null;
          stateAvailability = result;
          stateLoading = false;
        }
        resolve();
      }, delayMs);
    });
  };

  // Slow booked request #1 vs fast available request #2 -> Available must win
  const slowBooked = startRequest(
    45,
    makeSummary({ availabilityState: "booked", isAvailable: false })
  );
  const fastAvailable = startRequest(
    5,
    makeSummary({ availabilityState: "available", isAvailable: true })
  );

  await Promise.all([slowBooked, fastAvailable]);

  const derivedAfterFast = deriveBookingCardState({
    phone: "+919876543210",
    propertyAvailability: true,
    loading: stateLoading,
    hasSelectedDates: true,
    inputValidationError: null,
    availabilityError: stateError,
    availability: stateAvailability,
  });
  assert.equal(derivedAfterFast.currentState, "available");
  assert.equal(derivedAfterFast.canContactHost, true);

  // Slow available request #3 vs fast booked request #4 -> Booked must win
  const slowAvailable = startRequest(
    45,
    makeSummary({ availabilityState: "available", isAvailable: true })
  );
  const fastBooked = startRequest(
    5,
    makeSummary({ availabilityState: "booked", isAvailable: false })
  );

  await Promise.all([slowAvailable, fastBooked]);

  const derivedBookedWins = deriveBookingCardState({
    phone: "+919876543210",
    propertyAvailability: true,
    loading: stateLoading,
    hasSelectedDates: true,
    inputValidationError: null,
    availabilityError: stateError,
    availability: stateAvailability,
  });
  assert.equal(derivedBookedWins.currentState, "booked");
  assert.equal(derivedBookedWins.canContactHost, false);
});

test("BookingCard binds both WhatsApp Host and Call Host identically to canContactHost", () => {
  const source = fs.readFileSync(
    path.join(process.cwd(), "components", "property", "BookingCard.tsx"),
    "utf8"
  );

  const ariaDisabledMatches = source.match(/aria-disabled=\{!canContactHost\}/g);
  assert.equal(
    ariaDisabledMatches?.length,
    2,
    "Expected both WhatsApp Host and Call Host anchors to bind aria-disabled={!canContactHost}"
  );
  assert.match(source, /href=\{\s*canContactHost\s*\?\s*`https:\/\/wa\.me\//);
  assert.match(source, /href=\{canContactHost \? `tel:/);
});
