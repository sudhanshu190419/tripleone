"use client";

import {
  FieldShell,
  FormSection,
  inputClass,
} from "@/components/admin/PropertyFormFields";
import {
  buildGoogleMapsSearchUrl,
  hasStructuredAddress,
  type PropertyAddressFormFields as AddressFormState,
} from "@/lib/utils/address";

interface PropertyAddressFieldsProps {
  form: AddressFormState;
  onChange: React.ChangeEventHandler<HTMLInputElement>;
  disabled?: boolean;
  errors?: Record<string, string>;
  idPrefix?: string;
  requireForPublish?: boolean;
  destinationLocation?: string;
  children?: React.ReactNode;
}

export default function PropertyAddressFields({
  form,
  onChange,
  disabled = false,
  errors = {},
  idPrefix = "",
  requireForPublish = false,
  destinationLocation,
  children,
}: PropertyAddressFieldsProps) {
  const describedBy = (name: string) => `${idPrefix}${name}-message`;
  const canPreviewMaps =
    hasStructuredAddress(form) || Boolean(form.address.trim());
  const mapsPreviewUrl = canPreviewMaps
    ? buildGoogleMapsSearchUrl({ ...form, location: destinationLocation })
    : null;

  return (
    <FormSection
      id={`${idPrefix}address-section`}
      title="Property Address & Location"
      description={
        requireForPublish
          ? "Complete the physical street address before publishing. Draft listings may save partial details."
          : "Physical street address shown to guests. Edit or complete structured fields without overwriting legacy notes."
      }
    >
      {form.address.trim().length > 0 && (
        <div className="rounded-md border border-amber-200 bg-amber-50/70 px-3 py-2.5 text-xs text-amber-900">
          <p className="font-semibold">Preserved legacy address</p>
          <p className="mt-0.5 text-amber-800">{form.address}</p>
          <p className="mt-1 text-[11px] text-amber-700">
            This earlier free-text value remains preserved automatically while
            you fill in the structured fields below.
          </p>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <FieldShell
          name="addressLine1"
          label="Address Line 1"
          required={requireForPublish}
          error={errors.addressLine1}
          idPrefix={idPrefix}
          className="sm:col-span-2"
        >
          <input
            id={`${idPrefix}addressLine1`}
            name="addressLine1"
            type="text"
            value={form.addressLine1}
            onChange={onChange}
            disabled={disabled}
            placeholder="House / plot / building number and street name"
            aria-required={requireForPublish}
            aria-invalid={Boolean(errors.addressLine1)}
            aria-describedby={describedBy("addressLine1")}
            className={inputClass(Boolean(errors.addressLine1))}
          />
        </FieldShell>

        <FieldShell
          name="addressLine2"
          label="Address Line 2"
          hint="Optional"
          error={errors.addressLine2}
          idPrefix={idPrefix}
          className="sm:col-span-2"
        >
          <input
            id={`${idPrefix}addressLine2`}
            name="addressLine2"
            type="text"
            value={form.addressLine2}
            onChange={onChange}
            disabled={disabled}
            placeholder="Floor, apartment, wing, or block (optional)"
            aria-invalid={Boolean(errors.addressLine2)}
            aria-describedby={describedBy("addressLine2")}
            className={inputClass(Boolean(errors.addressLine2))}
          />
        </FieldShell>

        <FieldShell
          name="landmark"
          label="Landmark / Nearby Reference"
          hint="Optional"
          error={errors.landmark}
          idPrefix={idPrefix}
        >
          <input
            id={`${idPrefix}landmark`}
            name="landmark"
            type="text"
            value={form.landmark}
            onChange={onChange}
            disabled={disabled}
            placeholder="e.g. Near Botanical Garden Metro"
            aria-invalid={Boolean(errors.landmark)}
            aria-describedby={describedBy("landmark")}
            className={inputClass(Boolean(errors.landmark))}
          />
        </FieldShell>

        <FieldShell
          name="locality"
          label="Locality / Area"
          required={requireForPublish}
          error={errors.locality}
          idPrefix={idPrefix}
        >
          <input
            id={`${idPrefix}locality`}
            name="locality"
            type="text"
            value={form.locality}
            onChange={onChange}
            disabled={disabled}
            placeholder="e.g. Sector 62, Tapovan"
            aria-required={requireForPublish}
            aria-invalid={Boolean(errors.locality)}
            aria-describedby={describedBy("locality")}
            className={inputClass(Boolean(errors.locality))}
          />
        </FieldShell>

        <FieldShell
          name="city"
          label="City / Town"
          required={requireForPublish}
          hint="Municipal city or town (may differ from Destination Location)."
          error={errors.city}
          idPrefix={idPrefix}
        >
          <input
            id={`${idPrefix}city`}
            name="city"
            type="text"
            value={form.city}
            onChange={onChange}
            disabled={disabled}
            placeholder="e.g. Noida"
            aria-required={requireForPublish}
            aria-invalid={Boolean(errors.city)}
            aria-describedby={describedBy("city")}
            className={inputClass(Boolean(errors.city))}
          />
        </FieldShell>

        <FieldShell
          name="state"
          label="State"
          required={requireForPublish}
          error={errors.state}
          idPrefix={idPrefix}
        >
          <input
            id={`${idPrefix}state`}
            name="state"
            type="text"
            value={form.state}
            onChange={onChange}
            disabled={disabled}
            placeholder="e.g. Uttar Pradesh"
            aria-required={requireForPublish}
            aria-invalid={Boolean(errors.state)}
            aria-describedby={describedBy("state")}
            className={inputClass(Boolean(errors.state))}
          />
        </FieldShell>

        <FieldShell
          name="postalCode"
          label="PIN Code"
          required={requireForPublish}
          error={errors.postalCode}
          idPrefix={idPrefix}
        >
          <input
            id={`${idPrefix}postalCode`}
            name="postalCode"
            type="text"
            inputMode="numeric"
            value={form.postalCode}
            onChange={onChange}
            disabled={disabled}
            placeholder="e.g. 201301"
            aria-required={requireForPublish}
            aria-invalid={Boolean(errors.postalCode)}
            aria-describedby={describedBy("postalCode")}
            className={inputClass(Boolean(errors.postalCode))}
          />
        </FieldShell>

        <FieldShell
          name="country"
          label="Country"
          required={requireForPublish}
          error={errors.country}
          idPrefix={idPrefix}
        >
          <input
            id={`${idPrefix}country`}
            name="country"
            type="text"
            value={form.country}
            onChange={onChange}
            disabled={disabled}
            placeholder="India"
            aria-required={requireForPublish}
            aria-invalid={Boolean(errors.country)}
            aria-describedby={describedBy("country")}
            className={inputClass(Boolean(errors.country))}
          />
        </FieldShell>
      </div>

      {mapsPreviewUrl && (
        <div className="flex items-center justify-end border-t border-neutral-100 pt-3">
          <a
            href={mapsPreviewUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 text-xs font-semibold text-neutral-800 underline underline-offset-4 hover:text-neutral-950"
          >
            Preview Address on Google Maps ↗
          </a>
        </div>
      )}

      {children && (
        <div className="border-t border-neutral-200 pt-4">{children}</div>
      )}
    </FormSection>
  );
}
