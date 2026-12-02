"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  PROPERTY_CATEGORY_COLLECTION,
  PROPERTY_LOCATION_COLLECTION,
  TaxonomyItem,
} from "@/lib/propertyTaxonomy";
import { usePropertyTaxonomy } from "@/hooks/usePropertyTaxonomy";
import FormSkeleton from "@/components/skeletons/FormSkeleton";
import PropertyAddressFields from "@/components/admin/PropertyAddressFields";
import PropertyStatusControls from "@/components/admin/PropertyStatusControls";
import StayCategorySelector from "@/components/admin/StayCategorySelector";
import {
  cleanupUnreferencedPropertyImages,
  getAdminPropertyById,
  updateProperty,
} from "@/lib/services/properties";
import {
  getAdminStayCategories,
  getStayCategoryIdsForProperty,
  replacePropertyStayCategories,
} from "@/lib/services/stayCategories";
import { getAdminBlockedDates } from "@/lib/services/availability";
import { getAdminReservations } from "@/lib/services/reservations";
import { formatTimestampInTimeZone } from "@/lib/utils/reservation-date";
import { isServiceError } from "@/lib/services/errors";
import {
  deleteStorageObjectsByUrls,
  uploadPropertyImage,
} from "@/lib/services/storage";
import { formatFileSize } from "@/lib/utils/imageOptimize";
import {
  createEmptyAddressFormState,
  hasStructuredAddress,
  propertyToAddressFormState,
  resolveLegacyCompatibleAddress,
  validatePropertyAddressForm,
  type PropertyAddressFormFields as AddressFormState,
  type StructuredAddressKey,
} from "@/lib/utils/address";
import type {
  PropertyReservation,
  StayCategory,
  UnavailableDate,
  UpdatePropertyInput,
} from "@/lib/types/domain";

const SLOT_LABELS = ["Main Image", "Side Image 1", "Side Image 2"] as const;

const fieldConfigs = [
  { name: "title", type: "text" },
  { name: "price", type: "number" },
  { name: "rating", type: "number" },
  { name: "reviews", type: "number" },
  { name: "phone", type: "text" },
  { name: "email", type: "email" },
  { name: "checkIn", type: "date" },
  { name: "checkOut", type: "date" },
] as const;

const STRUCTURED_ADDRESS_KEYS: readonly StructuredAddressKey[] = [
  "addressLine1",
  "addressLine2",
  "landmark",
  "locality",
  "city",
  "state",
  "postalCode",
  "country",
];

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
});

function sameIdSet(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  return b.every((id) => setA.has(id));
}

export default function EditPropertyPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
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

  // Fixed-position 3-slot image state so removing slot 0 does not shift slots 1 or 2.
  const [existingSlots, setExistingSlots] = useState<(string | null)[]>([
    null,
    null,
    null,
  ]);
  const [extraImages, setExtraImages] = useState<string[]>([]);
  const [initialImages, setInitialImages] = useState<string[]>([]);

  const [legacyBlockedRecords, setLegacyBlockedRecords] = useState<UnavailableDate[]>([]);
  const [propertyReservations, setPropertyReservations] = useState<PropertyReservation[]>([]);
  const [initialLocationId, setInitialLocationId] = useState<string | null>(null);
  const [initialIsPublished, setInitialIsPublished] = useState<boolean>(true);
  const [initialAvailability, setInitialAvailability] = useState<boolean>(true);
  const [initialAddressFields, setInitialAddressFields] = useState<AddressFormState>(
    createEmptyAddressFormState
  );
  const [initialStayCategoryIds, setInitialStayCategoryIds] = useState<string[]>([]);
  const [selectedStayCategoryIds, setSelectedStayCategoryIds] = useState<string[]>([]);
  const [stayCategories, setStayCategories] = useState<StayCategory[]>([]);
  const [stayCategoriesError, setStayCategoriesError] = useState<string | null>(null);

  const [form, setForm] = useState(createInitialForm());
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [propertyLoading, setPropertyLoading] = useState(true);
  const [notFoundError, setNotFoundError] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);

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
    previewUrlsRef.current = previewUrls;
  }, [previewUrls]);

  useEffect(() => {
    return () => {
      for (const url of previewUrlsRef.current) {
        if (url) URL.revokeObjectURL(url);
      }
    };
  }, []);

  // Hook declared unconditionally before any early returns
  useEffect(() => {
    let active = true;

    const fetchProperty = async () => {
      if (!id) {
        if (active) {
          setNotFoundError(true);
          setPropertyLoading(false);
        }
        return;
      }

      try {
        const [property, blocked, resResult, stayCatsResult, assignedIds] = await Promise.all([
          getAdminPropertyById(id),
          getAdminBlockedDates(id),
          getAdminReservations({ propertyId: id, page: 1, pageSize: 25 }).catch(() => ({
            items: [] as PropertyReservation[],
            total: 0,
            page: 1,
            pageSize: 25,
            totalPages: 0,
          })),
          getAdminStayCategories().catch((err) => {
            if (active) {
              setStayCategoriesError(
                isServiceError(err)
                  ? err.userMessage
                  : "Failed to load Stay Categories."
              );
            }
            return [] as StayCategory[];
          }),
          getStayCategoryIdsForProperty(id).catch(() => [] as string[]),
        ]);

        if (!active) return;

        setStayCategories(stayCatsResult);

        if (!property) {
          setNotFoundError(true);
          return;
        }

        const storedImages = property.images || [];
        const loadedLocationId = property.locationId ?? null;
        const loadedIsPublished = property.isPublished ?? true;
        const loadedAvailability = Boolean(property.availability);
        const loadedAddressState = propertyToAddressFormState(property);

        setInitialImages(storedImages);
        setExistingSlots([
          storedImages[0] ?? null,
          storedImages[1] ?? null,
          storedImages[2] ?? null,
        ]);
        setExtraImages(storedImages.slice(3));
        setLegacyBlockedRecords(
          [...blocked].sort((a, b) => a.date.localeCompare(b.date))
        );
        setPropertyReservations(
          resResult.items.filter((r) => r.status !== "Cancelled")
        );
        setInitialLocationId(loadedLocationId);
        setInitialIsPublished(loadedIsPublished);
        setInitialAvailability(loadedAvailability);
        setInitialAddressFields(loadedAddressState);
        setInitialStayCategoryIds(assignedIds);
        setSelectedStayCategoryIds(assignedIds);

        setForm({
          title: property.title || "",
          locationId: loadedLocationId ?? "",
          location: property.location || "",
          category: property.category || "",
          price: property.price?.toString() || "",
          rating: property.rating?.toString() || "",
          reviews: property.reviews?.toString() || "",
          description: property.description || "",
          phone: property.phone || "",
          email: property.email || "",
          ...loadedAddressState,
          checkIn: property.checkIn || "",
          checkOut: property.checkOut || "",
          isPublished: loadedIsPublished,
          availability: loadedAvailability,
        });
      } catch (err) {
        console.error(err);
        if (active) {
          setSubmitError(
            isServiceError(err) ? err.userMessage : "Failed to load property."
          );
        }
      } finally {
        if (active) setPropertyLoading(false);
      }
    };

    void fetchProperty();

    return () => {
      active = false;
    };
  }, [id]);

  const loadingTaxonomy = locationsLoading || categoriesLoading;
  const taxonomyError = locationsError || categoriesError;

  const buildOptions = (items: TaxonomyItem[], currentValue: string) => {
    const values = items.map((item) => item.name);

    if (currentValue.trim()) {
      values.push(currentValue.trim());
    }

    return Array.from(new Set(values));
  };

  if (propertyLoading || loadingTaxonomy) {
    return (
      <div className="max-w-3xl mx-auto py-16 px-6">
        <FormSkeleton />
      </div>
    );
  }

  if (notFoundError) {
    return (
      <div className="max-w-3xl mx-auto py-16 px-6">
        <h1 className="text-2xl font-bold mb-3">Property not found</h1>
        <p className="text-sm text-neutral-600 mb-6">
          The requested property does not exist or could not be loaded.
        </p>
        <button
          type="button"
          onClick={() => router.push("/admin/properties")}
          className="px-5 py-2.5 bg-black text-white rounded-lg text-sm"
        >
          Back to Properties
        </button>
      </div>
    );
  }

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

  const uploadImagesPerSlot = async (newlyUploadedUrls: string[]) => {
    const resolvedSlots = [...existingSlots];
    const totalToUpload = imageFiles.filter(Boolean).length;
    let uploadedCount = 0;

    for (let index = 0; index < imageFiles.length; index += 1) {
      const file = imageFiles[index];
      if (!file) continue;

      uploadedCount += 1;
      setUploadStatus(
        `Optimizing & uploading image ${uploadedCount} of ${totalToUpload}...`
      );

      const uploaded = await uploadPropertyImage(id, file);
      newlyUploadedUrls.push(uploaded.publicUrl);
      resolvedSlots[index] = uploaded.publicUrl;
    }

    return [
      ...resolvedSlots.filter((url): url is string => Boolean(url)),
      ...extraImages.filter(Boolean),
    ];
  };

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

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;

    setSubmitError(null);
    setUploadStatus(null);
    setFieldErrors({});

    const nextLocationId = form.locationId.trim() || null;
    const selectedLocation = nextLocationId
      ? locations.find((loc) => loc.id === nextLocationId)
      : null;

    if (
      !form.title.trim() ||
      !form.category.trim() ||
      (!nextLocationId && !form.location.trim())
    ) {
      setSubmitError("Title, location, and Property Type are required.");
      return;
    }

    if (nextLocationId && !selectedLocation && nextLocationId !== initialLocationId) {
      setSubmitError("Please select a valid location.");
      return;
    }

    // Legacy compatibility: require full structured address when publishing a
    // draft, without blocking unrelated edits on already-published legacy rows.
    const requireCompleteForPublish = form.isPublished && !initialIsPublished;
    const addressValidation = validatePropertyAddressForm(form, {
      requireCompleteForPublish,
    });

    if (!addressValidation.valid) {
      setFieldErrors(addressValidation.errors);
      setSubmitError(
        requireCompleteForPublish
          ? "Complete all required address fields before publishing."
          : "Please fix the highlighted address errors before saving."
      );
      return;
    }

    setSubmitting(true);

    const newlyUploadedUrls: string[] = [];
    let dbUpdated = false;

    try {
      const finalImages = await uploadImagesPerSlot(newlyUploadedUrls);

      setUploadStatus("Saving property updates...");

      const updatePayload: UpdatePropertyInput = {
        title: form.title,
        category: form.category,
        price: Number(form.price) || 0,
        rating: Number(form.rating) || 0,
        reviews: Number(form.reviews) || 0,
        description: form.description,
        phone: form.phone,
        email: form.email,
        checkIn: form.checkIn,
        checkOut: form.checkOut,
        images: finalImages,
      };

      let structuredAddressChanged = false;
      for (const key of STRUCTURED_ADDRESS_KEYS) {
        if (form[key].trim() !== initialAddressFields[key].trim()) {
          updatePayload[key] = form[key].trim();
          structuredAddressChanged = true;
        }
      }

      let nextLegacyAddress = initialAddressFields.address;
      if (structuredAddressChanged && hasStructuredAddress(form)) {
        nextLegacyAddress = resolveLegacyCompatibleAddress(
          form,
          initialAddressFields.address
        );
        if (nextLegacyAddress) {
          updatePayload.address = nextLegacyAddress;
        }
      }

      // Partial-update protection: only send locationId/location if explicitly changed.
      if (nextLocationId !== initialLocationId) {
        updatePayload.locationId = nextLocationId;
        if (selectedLocation) {
          updatePayload.location = selectedLocation.name;
        }
      }

      if (form.isPublished !== initialIsPublished) {
        updatePayload.isPublished = form.isPublished;
      }

      if (form.availability !== initialAvailability) {
        updatePayload.availability = form.availability;
      }

      await updateProperty(id, updatePayload);
      dbUpdated = true;
      setInitialLocationId(nextLocationId);
      setInitialIsPublished(form.isPublished);
      setInitialAvailability(form.availability);
      setInitialAddressFields({
        address: nextLegacyAddress,
        addressLine1: form.addressLine1.trim(),
        addressLine2: form.addressLine2.trim(),
        landmark: form.landmark.trim(),
        locality: form.locality.trim(),
        city: form.city.trim(),
        state: form.state.trim(),
        postalCode: form.postalCode.trim(),
        country: form.country.trim(),
      });

      if (!sameIdSet(initialStayCategoryIds, selectedStayCategoryIds)) {
        setUploadStatus("Updating Stay Categories...");
        await replacePropertyStayCategories(id, selectedStayCategoryIds);
        setInitialStayCategoryIds(selectedStayCategoryIds);
      }

      const removedOrReplacedUrls = initialImages.filter(
        (url) => !finalImages.includes(url)
      );

      let cleanupWarning: string | null = null;
      if (removedOrReplacedUrls.length > 0) {
        const cleanup = await cleanupUnreferencedPropertyImages(
          removedOrReplacedUrls,
          { excludePropertyId: id }
        );
        cleanupWarning = cleanup.cleanupWarning;
      }

      alert(
        cleanupWarning
          ? `Property updated successfully.\n\nNote: ${cleanupWarning}`
          : "Property updated successfully"
      );
      router.push("/admin/properties");
    } catch (error) {
      console.error(error);

      if (!dbUpdated && newlyUploadedUrls.length > 0) {
        try {
          const rollbackRes = await deleteStorageObjectsByUrls(
            newlyUploadedUrls,
            { throwOnError: false }
          );
          if (rollbackRes.failed.length > 0) {
            console.error(
              "[EditPropertyPage] Failed to roll back uploaded images:",
              rollbackRes.failed
            );
          }
        } catch (rollbackErr) {
          console.error(
            "[EditPropertyPage] Rollback cleanup threw error:",
            rollbackErr
          );
        }
      }

      setSubmitError(
        isServiceError(error)
          ? error.userMessage
          : error instanceof Error
          ? error.message
          : "Failed to update property."
      );
    } finally {
      setUploadStatus(null);
      setSubmitting(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto py-16 px-6">
      <h1 className="text-3xl font-bold mb-8">Edit Property</h1>

      <form onSubmit={handleUpdate} className="space-y-4">
        {taxonomyError && (
          <p className="text-sm text-red-600">{taxonomyError}</p>
        )}
        {submitError && (
          <p className="text-sm text-red-600" role="alert">
            {submitError}
          </p>
        )}

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-1.5">
            Destination Location
          </label>
          <select
            name="locationId"
            value={form.locationId}
            onChange={(e) => {
              const nextId = e.target.value;
              const matched = locations.find((loc) => loc.id === nextId);
              setForm((prev) => ({
                ...prev,
                locationId: nextId,
                location: matched?.name ?? prev.location,
              }));
            }}
            className="w-full border p-3 rounded-lg bg-white"
            disabled={loadingTaxonomy || submitting}
          >
            {!initialLocationId && form.location.trim() ? (
              <option value="">
                Keep existing unmapped location: {form.location}
              </option>
            ) : (
              <option value="">Select Location</option>
            )}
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
        </div>

        <div>
          <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-500 mb-1.5">
            Property Type
          </label>
          <select
            name="category"
            value={form.category}
            onChange={handleChange}
            className="w-full border p-3 rounded-lg bg-white"
            disabled={loadingTaxonomy || submitting}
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

        {fieldConfigs.map((field) => (
          <input
            key={field.name}
            name={field.name}
            type={field.type}
            value={form[field.name as keyof typeof form] as string}
            onChange={handleChange}
            placeholder={field.name}
            className="w-full border p-3 rounded-lg"
          />
        ))}

        <textarea
          name="description"
          value={form.description}
          onChange={handleChange}
          placeholder="Description"
          className="w-full border p-3 rounded-lg"
        />

        <PropertyAddressFields
          form={form}
          onChange={handleChange}
          disabled={submitting}
          errors={fieldErrors}
          idPrefix="edit-"
          requireForPublish={form.isPublished && !initialIsPublished}
          destinationLocation={form.location}
        />

        <div className="rounded-xl border border-[#EDE5DB] bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
            <div>
              <p className="text-sm font-semibold text-neutral-900">
                Reservations & Blocked Dates (Read-Only)
              </p>
              <p className="text-xs text-neutral-500">
                Manage reservations, administrative blocks, and legacy day
                blocks from the Availability page to protect guest records.
              </p>
            </div>
            <Link
              href={`/admin/availability?propertyId=${encodeURIComponent(id)}`}
              className="rounded-lg border border-neutral-300 bg-white px-3 py-1.5 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
            >
              Manage in Availability →
            </Link>
          </div>

          {propertyReservations.length > 0 && (
            <div className="mt-3">
              <p className="text-xs font-medium text-neutral-700 mb-1.5">
                Active date-range reservations &amp; blocks ({propertyReservations.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {propertyReservations.slice(0, 8).map((res) => {
                  const tz = res.timezone || "Asia/Kolkata";
                  const inDate = formatTimestampInTimeZone(res.checkInAt, tz).date;
                  const outDate = formatTimestampInTimeZone(res.checkOutAt, tz).date;
                  return (
                    <span
                      key={res.id}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-medium ${
                        res.source === "admin_block"
                          ? "border-amber-200 bg-amber-50 text-amber-900"
                          : "border-emerald-200 bg-emerald-50 text-emerald-900"
                      }`}
                    >
                      {res.source === "admin_block"
                        ? res.reason || "Admin Block"
                        : res.guestName || "Guest"}{" "}
                      · {inDate} → {outDate}
                    </span>
                  );
                })}
              </div>
            </div>
          )}

          {legacyBlockedRecords.length > 0 ? (
            <div className="mt-3">
              <p className="text-xs font-medium text-neutral-700 mb-1.5">
                Legacy individual blocked dates ({legacyBlockedRecords.length})
              </p>
              <div className="flex flex-wrap gap-2">
                {legacyBlockedRecords.map((record) => (
                  <span
                    key={record.id}
                    className="inline-flex items-center gap-1.5 rounded-full border border-[#EDE5DB] bg-[#FFF7F2] px-3 py-1 text-xs font-medium text-[#7A3C1D]"
                  >
                    {record.date}
                    {record.guestName ? ` · ${record.guestName}` : ""}
                    {record.reason ? ` (${record.reason})` : ""}
                  </span>
                ))}
              </div>
            </div>
          ) : (
            propertyReservations.length === 0 && (
              <p className="mt-3 text-xs text-neutral-500">
                No blocked dates or reservations recorded for this property yet.
              </p>
            )
          )}
        </div>

        {SLOT_LABELS.map((label, index) => {
          const currentUrl = existingSlots[index];
          const selectedFile = imageFiles[index];
          const previewUrl = previewUrls[index];

          return (
            <div key={label}>
              <div className="flex items-center justify-between mb-2">
                <label className="block text-sm font-medium">{label}</label>
                {selectedFile ? (
                  <button
                    type="button"
                    onClick={() => handleSelectFile(index, null)}
                    className="text-xs text-red-600 hover:underline"
                  >
                    Clear selected
                  </button>
                ) : (
                  currentUrl && (
                    <button
                      type="button"
                      onClick={() => {
                        setExistingSlots((prev) =>
                          prev.map((url, itemIdx) =>
                            itemIdx === index ? null : url
                          )
                        );
                      }}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Remove current
                    </button>
                  )
                )}
              </div>

              {previewUrl && selectedFile ? (
                <div className="mb-2 flex items-center gap-3">
                  <div className="relative h-16 w-24 overflow-hidden rounded-lg border bg-neutral-100 shrink-0">
                    <Image
                      src={previewUrl}
                      alt={`${label} replacement preview`}
                      fill
                      unoptimized
                      sizes="96px"
                      className="object-cover"
                    />
                  </div>
                  <div className="text-xs text-neutral-600 min-w-0">
                    <p className="truncate font-medium">{selectedFile.name}</p>
                    <p>Original size: {formatFileSize(selectedFile.size)} (WebP on save)</p>
                  </div>
                </div>
              ) : (
                currentUrl && (
                  <div className="mb-2 flex items-center gap-3">
                    <div className="relative h-16 w-24 overflow-hidden rounded-lg border bg-neutral-100 shrink-0">
                      <Image
                        src={currentUrl}
                        alt={`${label} current image`}
                        fill
                        sizes="96px"
                        className="object-cover"
                      />
                    </div>
                    <p className="text-xs text-neutral-500 truncate min-w-0">
                      Current: {currentUrl}
                    </p>
                  </div>
                )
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
          {submitting ? "Updating..." : "Update Property"}
        </button>
      </form>
    </div>
  );
}
