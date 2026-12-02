"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import FormSkeleton from "@/components/skeletons/FormSkeleton";
import PropertyAddressFields from "@/components/admin/PropertyAddressFields";
import {
  PropertyContactFields,
  PropertyCoreFields,
  PropertyDescriptionField,
} from "@/components/admin/PropertyFormFields";
import PropertyStatusControls from "@/components/admin/PropertyStatusControls";
import StayCategorySelector from "@/components/admin/StayCategorySelector";
import { PageHeader, secondaryButton } from "@/components/admin/ui";
import {
  PROPERTY_CATEGORY_COLLECTION,
  PROPERTY_LOCATION_COLLECTION,
  TaxonomyItem,
} from "@/lib/propertyTaxonomy";
import { usePropertyTaxonomy } from "@/hooks/usePropertyTaxonomy";
import { createProperty } from "@/lib/services/properties";
import {
  getAdminStayCategories,
  replacePropertyStayCategories,
} from "@/lib/services/stayCategories";
import { addBlockedDate } from "@/lib/services/availability";
import { isServiceError } from "@/lib/services/errors";
import {
  deleteStorageObjectsByUrls,
  uploadPropertyImage,
} from "@/lib/services/storage";
import { formatFileSize } from "@/lib/utils/imageOptimize";
import {
  createEmptyAddressFormState,
  resolveLegacyCompatibleAddress,
  validatePropertyAddressForm,
} from "@/lib/utils/address";
import type { StayCategory } from "@/lib/types/domain";

const SLOT_LABELS = ["Main Image", "Side Image 1", "Side Image 2"] as const;

const createInitialForm = () => ({
  title: "",
  locationId: "",
  location: "",
  category: "",
  price: "",
  rating: "",
  reviews: "",
  description: "",
  phone: "",
  email: "",
  ...createEmptyAddressFormState(),
  checkIn: "",
  checkOut: "",
  isPublished: true,
  availability: true,
  unavailableDates: [] as string[],
});

export default function AddPropertyPage() {
  const [imageFiles, setImageFiles] = useState<(File | null)[]>([
    null,
    null,
    null,
  ]);
  const [previewUrls, setPreviewUrls] = useState<(string | null)[]>([
    null,
    null,
    null,
  ]);
  const previewUrlsRef = useRef<(string | null)[]>([null, null, null]);
  const fileInputRefs = useRef<(HTMLInputElement | null)[]>([null, null, null]);

  const [form, setForm] = useState(createInitialForm());
  const [selectedStayCategoryIds, setSelectedStayCategoryIds] = useState<string[]>([]);
  const [stayCategories, setStayCategories] = useState<StayCategory[]>([]);
  const [stayCategoriesLoading, setStayCategoriesLoading] = useState(true);
  const [stayCategoriesError, setStayCategoriesError] = useState<string | null>(null);

  const [dateInput, setDateInput] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [partialFailurePropertyId, setPartialFailurePropertyId] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const {
    items: locations,
    loading: locationsLoading,
    error: locationsError,
  } = usePropertyTaxonomy(PROPERTY_LOCATION_COLLECTION);
  const {
    items: categories,
    loading: categoriesLoading,
    error: categoriesError,
  } = usePropertyTaxonomy(PROPERTY_CATEGORY_COLLECTION);

  useEffect(() => {
    let active = true;
    const loadStayCategories = async () => {
      try {
        const list = await getAdminStayCategories();
        if (active) setStayCategories(list);
      } catch (err) {
        if (active) {
          setStayCategoriesError(
            isServiceError(err)
              ? err.userMessage
              : "Failed to load Stay Categories."
          );
        }
      } finally {
        if (active) setStayCategoriesLoading(false);
      }
    };
    void loadStayCategories();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    previewUrlsRef.current = previewUrls;
  }, [previewUrls]);

  useEffect(() => {
    return () => {
      for (const url of previewUrlsRef.current) {
        if (url) URL.revokeObjectURL(url);
      }
    };
  }, []);

  const loadingTaxonomy = locationsLoading || categoriesLoading;
  const taxonomyError = locationsError || categoriesError;

  const buildOptions = (items: TaxonomyItem[], currentValue: string) => {
    const values = items.map((item) => item.name);

    if (currentValue.trim()) {
      values.push(currentValue.trim());
    }

    return Array.from(new Set(values));
  };

  if (loadingTaxonomy) {
    return (
      <div className="max-w-3xl mx-auto py-16 px-6">
        <FormSkeleton />
      </div>
    );
  }

  const handleChange = (
    e: React.ChangeEvent<
      HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
    >
  ) => {
    const { name, value } = e.target;

    setForm((prev) => ({
      ...prev,
      [name]: value,
    }));

    setFieldErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  };

  const handleSelectFile = (index: number, file: File | null) => {
    setPreviewUrls((prev) => {
      const next = [...prev];
      if (next[index]) {
        URL.revokeObjectURL(next[index]);
      }
      next[index] = file ? URL.createObjectURL(file) : null;
      return next;
    });

    setImageFiles((prev) => {
      const next = [...prev];
      next[index] = file;
      return next;
    });

    if (!file && fileInputRefs.current[index]) {
      fileInputRefs.current[index]!.value = "";
    }
  };

  const resetAllSlots = () => {
    setPreviewUrls((prev) => {
      for (const url of prev) {
        if (url) URL.revokeObjectURL(url);
      }
      return [null, null, null];
    });
    setImageFiles([null, null, null]);
    for (const input of fileInputRefs.current) {
      if (input) input.value = "";
    }
  };

  const uploadImagesSequentially = async (
    propertyId: string,
    uploadedUrlsForRollback: string[]
  ): Promise<string[]> => {
    const slotUrls: (string | null)[] = [null, null, null];
    const totalToUpload = imageFiles.filter(Boolean).length;
    let uploadedCount = 0;

    for (let index = 0; index < imageFiles.length; index += 1) {
      const file = imageFiles[index];
      if (!file) continue;

      uploadedCount += 1;
      setUploadStatus(
        `Optimizing & uploading image ${uploadedCount} of ${totalToUpload}...`
      );

      const uploaded = await uploadPropertyImage(propertyId, file);
      uploadedUrlsForRollback.push(uploaded.publicUrl);
      slotUrls[index] = uploaded.publicUrl;
    }

    return slotUrls.filter((url): url is string => Boolean(url));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitError(null);
    setSuccessMessage(null);
    setPartialFailurePropertyId(null);
    setUploadStatus(null);
    setFieldErrors({});

    const selectedLocation = locations.find((loc) => loc.id === form.locationId);
    const nextFieldErrors: Record<string, string> = {};
    if (!form.title.trim()) {
      nextFieldErrors.title = "Property title is required.";
    }
    if (
      form.price.trim() &&
      (!Number.isFinite(Number(form.price)) || Number(form.price) < 0)
    ) {
      nextFieldErrors.price = "Enter a valid non-negative price.";
    }

    const addressValidation = validatePropertyAddressForm(form, {
      requireCompleteForPublish: form.isPublished,
    });
    Object.assign(nextFieldErrors, addressValidation.errors);

    const missingCoreBase =
      !form.title.trim() ||
      !form.locationId.trim() ||
      !selectedLocation ||
      !form.category.trim();

    if (missingCoreBase || Object.keys(nextFieldErrors).length > 0) {
      setFieldErrors(nextFieldErrors);
      setSubmitError(
        missingCoreBase
          ? "Title, destination location, and Property Type are required."
          : form.isPublished && !addressValidation.valid
          ? "Complete all required address fields before publishing (or save as Draft / Hidden)."
          : "Please fix the highlighted validation errors before saving."
      );
      return;
    }

    setSubmitting(true);

    const propertyId = crypto.randomUUID();
    const uploadedUrlsForRollback: string[] = [];
    let createdPropertyId: string | null = null;

    try {
      const imageUrls = await uploadImagesSequentially(
        propertyId,
        uploadedUrlsForRollback
      );

      setUploadStatus("Saving property...");

      const legacyCompatibleAddress = resolveLegacyCompatibleAddress(
        form,
        form.address
      );

      const created = await createProperty({
        id: propertyId,
        title: form.title,
        locationId: selectedLocation.id,
        location: selectedLocation.name,
        category: form.category,
        price: Number(form.price) || 0,
        rating: Number(form.rating) || 0,
        reviews: Number(form.reviews) || 0,
        description: form.description,
        phone: form.phone,
        email: form.email,
        address: legacyCompatibleAddress,
        addressLine1: form.addressLine1,
        addressLine2: form.addressLine2,
        landmark: form.landmark,
        locality: form.locality,
        city: form.city,
        state: form.state,
        postalCode: form.postalCode,
        country: form.country,
        checkIn: form.checkIn,
        checkOut: form.checkOut,
        isPublished: form.isPublished,
        availability: form.availability,
        images: imageUrls,
        amenities: [],
      });
      createdPropertyId = created.id;

      if (selectedStayCategoryIds.length > 0) {
        setUploadStatus("Assigning Stay Categories...");
        try {
          await replacePropertyStayCategories(
            created.id,
            selectedStayCategoryIds
          );
        } catch (assignErr) {
          const detail = isServiceError(assignErr)
            ? assignErr.userMessage
            : assignErr instanceof Error
            ? assignErr.message
            : "Stay category assignment failed.";
          setPartialFailurePropertyId(created.id);
          setSubmitError(
            `Property "${created.title}" was created, but assigning Stay Categories failed: ${detail} Open Edit Property to retry assignments without recreating the property.`
          );
          return;
        }
      }

      if (form.unavailableDates.length > 0) {
        setUploadStatus("Saving blocked dates...");
        await Promise.all(
          form.unavailableDates.map((date) =>
            addBlockedDate({
              propertyId: created.id,
              date,
              reason: "Booked",
              status: "Confirmed",
            })
          )
        );
      }

      setSuccessMessage(
        `Property "${created.title}" added successfully (${
          created.isPublished ? "Published" : "Draft / Hidden"
        }, ${created.availability ? "Available" : "Currently Unavailable"}).`
      );

      setForm(createInitialForm());
      setFieldErrors({});
      setSelectedStayCategoryIds([]);
      resetAllSlots();
      setDateInput("");
    } catch (error) {
      console.error(error);

      if (!createdPropertyId && uploadedUrlsForRollback.length > 0) {
        try {
          const rollbackRes = await deleteStorageObjectsByUrls(
            uploadedUrlsForRollback,
            { throwOnError: false }
          );
          if (rollbackRes.failed.length > 0) {
            console.error(
              "[AddPropertyPage] Failed to roll back uploaded images:",
              rollbackRes.failed
            );
          }
        } catch (rollbackErr) {
          console.error(
            "[AddPropertyPage] Rollback cleanup threw error:",
            rollbackErr
          );
        }
      }

      setSubmitError(
        isServiceError(error)
          ? error.userMessage
          : error instanceof Error
          ? error.message
          : "Failed to add property."
      );
    } finally {
      setUploadStatus(null);
      setSubmitting(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Add property"
        description="Title, location, property type and price are required. Everything else can be filled in later."
        actions={
          <Link href="/admin/properties" className={secondaryButton}>
            All properties
          </Link>
        }
      />

      <form onSubmit={handleSubmit} className="space-y-4">
        {taxonomyError && (
          <p className="text-sm text-red-600">{taxonomyError}</p>
        )}
        {successMessage && (
          <div
            role="status"
            className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
          >
            {successMessage}
          </div>
        )}
        {submitError && (
          <div
            role="alert"
            className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
          >
            <p>{submitError}</p>
            {partialFailurePropertyId && (
              <Link
                href={`/admin/properties/${partialFailurePropertyId}`}
                className="mt-2 inline-block font-semibold underline text-red-900"
              >
                Open Edit Property to retry category assignments &rarr;
              </Link>
            )}
          </div>
        )}

        <div>
          <label
            htmlFor="add-locationId"
            className="mb-1 block text-xs font-semibold uppercase tracking-wider text-neutral-500"
          >
            Destination Location
          </label>
          <select
            id="add-locationId"
            value={form.locationId}
            onChange={(e) => {
              const nextId = e.target.value;
              const matched = locations.find((loc) => loc.id === nextId);
              setForm((prev) => ({
                ...prev,
                locationId: nextId,
                location: matched?.name ?? "",
              }));
            }}
            className="w-full rounded-lg border border-neutral-300 bg-white p-3 text-sm focus:border-neutral-500 focus:outline-none"
            disabled={loadingTaxonomy || submitting}
            aria-required="true"
          >
            <option value="">Select Location</option>
            {locations.map((loc) => (
              <option key={loc.id} value={loc.id}>
                {loc.name}
              </option>
            ))}
          </select>
          <p className="mt-1 text-xs text-neutral-500">
            Destination grouping used for TripleOne search and discovery. This
            may differ from the property&apos;s actual municipal address.
          </p>
          {locations.length === 0 && (
            <p className="mt-1 text-xs text-amber-700">
              No locations configured. Add cities under{" "}
              <Link href="/admin/settings/locations" className="underline">
                Locations
              </Link>
              .
            </p>
          )}
        </div>

        <div>
          <label
            htmlFor="add-category"
            className="mb-1 block text-xs font-semibold uppercase tracking-wider text-neutral-500"
          >
            Property Type
          </label>
          <select
            id="add-category"
            name="category"
            value={form.category}
            onChange={handleChange}
            className="w-full rounded-lg border border-neutral-300 bg-white p-3 text-sm focus:border-neutral-500 focus:outline-none"
            disabled={loadingTaxonomy || submitting}
            aria-required="true"
          >
            <option value="">Select Property Type</option>
            {buildOptions(categories, form.category).map((category) => (
              <option key={category} value={category}>
                {category}
              </option>
            ))}
          </select>
        </div>

        <StayCategorySelector
          categories={stayCategories}
          selectedIds={selectedStayCategoryIds}
          onChange={setSelectedStayCategoryIds}
          loading={stayCategoriesLoading}
          error={stayCategoriesError}
          disabled={submitting}
        />

        <PropertyStatusControls
          isPublished={form.isPublished}
          availability={form.availability}
          onPublishedChange={(value) =>
            setForm((prev) => ({ ...prev, isPublished: value }))
          }
          onAvailabilityChange={(value) =>
            setForm((prev) => ({ ...prev, availability: value }))
          }
          disabled={submitting}
        />

        <PropertyCoreFields
          form={form}
          onChange={handleChange}
          disabled={submitting}
          errors={fieldErrors}
          idPrefix="add-"
        />

        <PropertyDescriptionField
          form={form}
          onChange={handleChange}
          disabled={submitting}
          idPrefix="add-"
        />

        <PropertyContactFields
          form={form}
          onChange={handleChange}
          disabled={submitting}
          idPrefix="add-"
          showAddress={false}
        />

        <PropertyAddressFields
          form={form}
          onChange={handleChange}
          disabled={submitting}
          errors={fieldErrors}
          idPrefix="add-"
          requireForPublish={form.isPublished}
          destinationLocation={form.location}
        />

        <div className="rounded-xl border border-[#EDE5DB] bg-white p-4">
          <p className="text-sm font-semibold mb-2">Unavailable Dates</p>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <label className="block text-xs font-medium text-neutral-500 mb-2">
                Mark dates as unavailable
              </label>
              <input
                type="date"
                value={dateInput}
                onChange={(e) => setDateInput(e.target.value)}
                className="w-full border p-3 rounded-lg"
              />
            </div>
            <button
              type="button"
              onClick={() => {
                if (!dateInput) return;
                if (form.unavailableDates.includes(dateInput)) return;
                setForm((prev) => ({
                  ...prev,
                  unavailableDates: [...prev.unavailableDates, dateInput].sort(),
                }));
                setDateInput("");
              }}
              className="px-4 py-3 rounded-lg bg-black text-white text-sm"
            >
              Add date
            </button>
          </div>

          {form.unavailableDates.length > 0 ? (
            <div className="mt-3 flex flex-wrap gap-2">
              {form.unavailableDates.map((date) => (
                <button
                  key={date}
                  type="button"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      unavailableDates: prev.unavailableDates.filter(
                        (d) => d !== date
                      ),
                    }))
                  }
                  className="inline-flex items-center gap-2 rounded-full border border-[#EDE5DB] bg-[#FFF7F2] px-3 py-1 text-xs font-semibold text-[#B65D34]"
                >
                  {date}
                  <span className="text-[11px]">×</span>
                </button>
              ))}
            </div>
          ) : (
            <p className="mt-3 text-xs text-neutral-500">
              No dates marked unavailable yet.
            </p>
          )}
        </div>

        {SLOT_LABELS.map((label, index) => {
          const selectedFile = imageFiles[index];
          const previewUrl = previewUrls[index];

          return (
            <div key={label}>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-sm font-medium">{label}</label>
                {selectedFile && (
                  <button
                    type="button"
                    onClick={() => handleSelectFile(index, null)}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Remove selected
                  </button>
                )}
              </div>

              {previewUrl && selectedFile && (
                <div className="mb-2 flex items-center gap-3">
                  <div className="relative h-16 w-24 overflow-hidden rounded-lg border bg-neutral-100 shrink-0">
                    <Image
                      src={previewUrl}
                      alt={`${label} preview`}
                      fill
                      unoptimized
                      sizes="96px"
                      className="object-cover"
                    />
                  </div>
                  <div className="text-xs text-neutral-600 min-w-0">
                    <p className="truncate font-medium">{selectedFile.name}</p>
                    <p>Original size: {formatFileSize(selectedFile.size)} (WebP on upload)</p>
                  </div>
                </div>
              )}

              <input
                ref={(el) => {
                  fileInputRefs.current[index] = el;
                }}
                type="file"
                accept="image/webp,image/jpeg,image/png"
                onChange={(e) => {
                  const file = e.target.files?.[0] ?? null;
                  handleSelectFile(index, file);
                }}
                className="w-full border p-3 rounded-lg"
              />
            </div>
          );
        })}

        {uploadStatus && (
          <p className="text-sm text-neutral-600" role="status">
            {uploadStatus}
          </p>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="px-6 py-3 bg-black text-white rounded-lg disabled:opacity-60"
        >
          {submitting ? "Adding..." : "Add Property"}
        </button>
      </form>
    </div>
  );
}
