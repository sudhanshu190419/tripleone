"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Plus, Pencil, Trash2, Check, X, ImageIcon } from "lucide-react";
import {
  createStayCategory,
  deleteStayCategory,
  getAdminStayCategories,
  getAdminStayCategoryStatsMap,
  isValidStayCategorySlug,
  normalizeStayCategorySlug,
  setStayCategoryActive,
  updateStayCategory,
  type StayCategoryAdminStats,
} from "@/lib/services/stayCategories";
import { isServiceError } from "@/lib/services/errors";
import {
  cleanupOrphanedStayCategoryImage,
  removeUnusedStayCategoryImage,
  replaceStayCategoryCoverImage,
  uploadStayCategoryImage,
} from "@/lib/services/storage";
import {
  ALLOWED_INPUT_MIME_TYPES,
  formatFileSize,
} from "@/lib/utils/imageOptimize";
import type { StayCategory } from "@/lib/types/domain";

type FormState = {
  name: string;
  slug: string;
  description: string;
  displayOrder: string;
  isActive: boolean;
  seoTitle: string;
  seoDescription: string;
};

const EMPTY_FORM: FormState = {
  name: "",
  slug: "",
  description: "",
  displayOrder: "100",
  isActive: true,
  seoTitle: "",
  seoDescription: "",
};

function slugifyName(name: string): string {
  return name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
}

function formatDateLabel(iso: string): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return new Intl.DateTimeFormat("en-IN", {
    day: "2-digit",
    month: "short",
    year: "numeric",
  }).format(parsed);
}

export default function StayCategoryManager() {
  const [categories, setCategories] = useState<StayCategory[]>([]);
  const [statsMap, setStatsMap] = useState<Record<string, StayCategoryAdminStats>>({});
  const [loading, setLoading] = useState(true);

  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  // Create / Edit modal state
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingCategory, setEditingCategory] = useState<StayCategory | null>(null);
  const [form, setForm] = useState<FormState>(EMPTY_FORM);
  const [slugTouched, setSlugTouched] = useState(false);
  const [coverFile, setCoverFile] = useState<File | null>(null);
  const [coverPreviewUrl, setCoverPreviewUrl] = useState<string | null>(null);
  const [removeExistingCover, setRemoveExistingCover] = useState(false);
  const coverPreviewRef = useRef<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Toggle / Delete states
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [confirmDeleteCategory, setConfirmDeleteCategory] =
    useState<StayCategory | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  useEffect(() => {
    coverPreviewRef.current = coverPreviewUrl;
  }, [coverPreviewUrl]);

  useEffect(() => {
    return () => {
      if (coverPreviewRef.current) URL.revokeObjectURL(coverPreviewRef.current);
    };
  }, []);

  const loadData = useCallback(async () => {
    try {
      const [cats, stats] = await Promise.all([
        getAdminStayCategories(),
        getAdminStayCategoryStatsMap(),
      ]);
      setCategories(cats);
      setStatsMap(stats);
    } catch (err) {
      setError(
        isServiceError(err)
          ? err.userMessage
          : "Failed to load stay categories."
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const clearCoverSelection = useCallback(() => {
    setCoverPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setCoverFile(null);
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }, []);

  const openCreateModal = () => {
    setEditingCategory(null);
    setForm(EMPTY_FORM);
    setSlugTouched(false);
    setRemoveExistingCover(false);
    setFormError(null);
    setUploadStatus(null);
    clearCoverSelection();
    setEditorOpen(true);
  };

  const openEditModal = (category: StayCategory) => {
    setEditingCategory(category);
    setForm({
      name: category.name,
      slug: category.slug,
      description: category.description,
      displayOrder: String(category.displayOrder),
      isActive: category.isActive,
      seoTitle: category.seoTitle,
      seoDescription: category.seoDescription,
    });
    setSlugTouched(true);
    setRemoveExistingCover(false);
    setFormError(null);
    setUploadStatus(null);
    clearCoverSelection();
    setEditorOpen(true);
  };

  const closeEditor = () => {
    if (submitting) return;
    setEditorOpen(false);
    setEditingCategory(null);
    setFormError(null);
    setUploadStatus(null);
    clearCoverSelection();
  };

  const handleFileChange = (file: File | null) => {
    setFormError(null);
    if (!file) {
      clearCoverSelection();
      return;
    }

    if (!ALLOWED_INPUT_MIME_TYPES.has(file.type.toLowerCase())) {
      setFormError(
        "Unsupported image format. Please choose a WebP, JPEG, or PNG image."
      );
      if (fileInputRef.current) fileInputRef.current.value = "";
      return;
    }

    setCoverPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return URL.createObjectURL(file);
    });
    setCoverFile(file);
    setRemoveExistingCover(false);
  };

  const inlineValidation = useMemo(() => {
    const trimmedName = form.name.trim();
    const normalizedSlug = normalizeStayCategorySlug(form.slug);
    const parsedOrder = Number(form.displayOrder);
    const excludeId = editingCategory?.id;

    let nameError: string | null = null;
    if (trimmedName.length > 0) {
      const duplicateName = categories.some(
        (c) =>
          c.id !== excludeId &&
          c.name.trim().toLowerCase() === trimmedName.toLowerCase()
      );
      if (duplicateName) {
        nameError = "Another stay category already uses this name.";
      }
    }

    let slugError: string | null = null;
    if (normalizedSlug.length > 0) {
      if (!isValidStayCategorySlug(normalizedSlug)) {
        slugError =
          "Slug must use lowercase letters, numbers, and single hyphens only (e.g. romantic-escapes).";
      } else {
        const duplicateSlug = categories.some(
          (c) => c.id !== excludeId && c.slug.toLowerCase() === normalizedSlug
        );
        if (duplicateSlug) {
          slugError = "Another stay category already uses this slug.";
        }
      }
    }

    let orderError: string | null = null;
    if (
      form.displayOrder.trim() !== "" &&
      (!Number.isInteger(parsedOrder) || parsedOrder < 0)
    ) {
      orderError = "Display order must be zero or a positive whole number.";
    }

    return { nameError, slugError, orderError };
  }, [categories, editingCategory?.id, form.displayOrder, form.name, form.slug]);

  const handleSave = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;

    setFormError(null);
    setError(null);
    setWarning(null);
    setSuccessMessage(null);

    const name = form.name.trim();
    const slug = normalizeStayCategorySlug(form.slug);
    const displayOrder =
      form.displayOrder.trim() === "" ? 100 : Number(form.displayOrder);

    if (!name) {
      setFormError("Category name is required.");
      return;
    }
    if (!slug || !isValidStayCategorySlug(slug)) {
      setFormError(
        "Valid URL slug is required (lowercase letters, numbers, and hyphens)."
      );
      return;
    }
    if (
      inlineValidation.nameError ||
      inlineValidation.slugError ||
      inlineValidation.orderError
    ) {
      setFormError(
        inlineValidation.nameError ??
          inlineValidation.slugError ??
          inlineValidation.orderError
      );
      return;
    }

    setSubmitting(true);

    try {
      if (!editingCategory) {
        const categoryId = crypto.randomUUID();
        let uploadedCoverUrl = "";

        if (coverFile) {
          setUploadStatus("Optimizing & uploading cover image...");
          const uploaded = await uploadStayCategoryImage(categoryId, coverFile);
          uploadedCoverUrl = uploaded.publicUrl;
        }

        try {
          setUploadStatus("Creating stay category...");
          await createStayCategory({
            id: categoryId,
            name,
            slug,
            description: form.description.trim(),
            coverImageUrl: uploadedCoverUrl,
            displayOrder,
            isActive: form.isActive,
            seoTitle: form.seoTitle.trim(),
            seoDescription: form.seoDescription.trim(),
          });
        } catch (createErr) {
          if (uploadedCoverUrl) {
            await cleanupOrphanedStayCategoryImage(uploadedCoverUrl);
          }
          throw createErr;
        }

        setSuccessMessage(`Stay category "${name}" created.`);
      } else {
        const categoryId = editingCategory.id;
        const previousCoverUrl = editingCategory.coverImageUrl?.trim() ?? "";

        if (coverFile) {
          setUploadStatus("Uploading replacement cover image...");
          const replaced = await replaceStayCategoryCoverImage({
            categoryId,
            file: coverFile,
            previousImageUrl: previousCoverUrl,
            onPersist: (newCoverUrl) => {
              setUploadStatus("Saving category changes...");
              return updateStayCategory(categoryId, {
                name,
                slug,
                description: form.description.trim(),
                coverImageUrl: newCoverUrl,
                displayOrder,
                isActive: form.isActive,
                seoTitle: form.seoTitle.trim(),
                seoDescription: form.seoDescription.trim(),
              });
            },
          });

          if (replaced.cleanupWarning) {
            setWarning(replaced.cleanupWarning);
          }
        } else {
          setUploadStatus("Saving category changes...");
          await updateStayCategory(categoryId, {
            name,
            slug,
            description: form.description.trim(),
            ...(removeExistingCover ? { coverImageUrl: "" } : {}),
            displayOrder,
            isActive: form.isActive,
            seoTitle: form.seoTitle.trim(),
            seoDescription: form.seoDescription.trim(),
          });

          if (removeExistingCover && previousCoverUrl) {
            const cleanup = await removeUnusedStayCategoryImage(
              previousCoverUrl,
              { excludeStayCategoryId: categoryId }
            );
            if (cleanup.cleanupWarning) {
              setWarning(cleanup.cleanupWarning);
            }
          }
        }

        setSuccessMessage(`Stay category "${name}" updated.`);
      }

      setEditorOpen(false);
      setEditingCategory(null);
      clearCoverSelection();
      await loadData();
    } catch (err) {
      setFormError(
        isServiceError(err)
          ? err.userMessage
          : err instanceof Error
          ? err.message
          : "Failed to save stay category."
      );
    } finally {
      setUploadStatus(null);
      setSubmitting(false);
    }
  };

  const handleToggleActive = async (category: StayCategory) => {
    if (togglingId || deletingId) return;
    setError(null);
    setWarning(null);
    setSuccessMessage(null);
    setTogglingId(category.id);

    try {
      const updated = await setStayCategoryActive(
        category.id,
        !category.isActive
      );
      setCategories((prev) =>
        prev.map((item) => (item.id === updated.id ? updated : item))
      );
      setSuccessMessage(
        updated.isActive
          ? `"${updated.name}" is now active and visible on the public website.`
          : `"${updated.name}" deactivated. Existing property assignments were preserved.`
      );
    } catch (err) {
      setError(
        isServiceError(err)
          ? err.userMessage
          : "Failed to update stay category status."
      );
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDelete = async () => {
    if (!confirmDeleteCategory || deletingId) return;
    const target = confirmDeleteCategory;
    setError(null);
    setWarning(null);
    setSuccessMessage(null);
    setDeletingId(target.id);

    try {
      const res = await deleteStayCategory(target.id);
      setConfirmDeleteCategory(null);
      if (res.cleanupWarning) {
        setWarning(res.cleanupWarning);
      }
      setSuccessMessage(`Stay category "${target.name}" deleted.`);
      await loadData();
    } catch (err) {
      setError(
        isServiceError(err)
          ? err.userMessage
          : "Failed to delete stay category."
      );
    } finally {
      setDeletingId(null);
    }
  };

  if (loading) {
    return (
      <div className="max-w-6xl mx-auto py-8 px-2 sm:px-4 space-y-4">
        <div className="h-9 w-64 rounded-xl bg-neutral-200 animate-pulse" />
        <div className="h-4 w-96 rounded-lg bg-neutral-200 animate-pulse" />
        <div className="grid gap-4 md:grid-cols-2 mt-6">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-40 rounded-2xl border border-neutral-200 bg-white animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto py-6 px-2 sm:px-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between mb-6">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-neutral-900">
            Stay Categories
          </h1>
          <p className="text-sm text-neutral-600 mt-1">
            Curate mood &amp; discovery categories (e.g. Romantic Escapes, Luxury
            Stays). Separate from Property Types under Settings.
          </p>
        </div>

        <button
          type="button"
          onClick={openCreateModal}
          className="inline-flex items-center justify-center gap-2 rounded-xl bg-black px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800 transition shrink-0"
        >
          <Plus className="h-4 w-4" />
          New Stay Category
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      {warning && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800"
        >
          {warning}
        </div>
      )}

      {successMessage && (
        <div
          role="status"
          className="mb-4 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {successMessage}
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {confirmDeleteCategory && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-stay-category-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
        >
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl border border-neutral-200">
            <h2
              id="delete-stay-category-title"
              className="text-lg font-bold text-neutral-900"
            >
              Delete &ldquo;{confirmDeleteCategory.name}&rdquo;?
            </h2>
            {(() => {
              const count =
                statsMap[confirmDeleteCategory.id]?.assignedPropertyCount ?? 0;
              return (
                <div className="mt-3 space-y-2 text-sm text-neutral-600">
                  <p className="font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2">
                    Currently assigned to {count}{" "}
                    {count === 1 ? "property" : "properties"}.
                  </p>
                  <p>
                    Deleting this Stay Category removes all of its property
                    assignments via database cascade and cleans up any unreferenced
                    cover image. Properties and Property Types are never deleted.
                  </p>
                  <p className="text-xs text-neutral-500">
                    Tip: To hide the category from visitors without losing property
                    assignments, deactivate it instead.
                  </p>
                </div>
              );
            })()}

            <div className="mt-6 flex flex-wrap justify-end gap-2">
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={() => setConfirmDeleteCategory(null)}
                className="rounded-lg border border-neutral-300 px-4 py-2 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={Boolean(deletingId)}
                onClick={handleConfirmDelete}
                className="rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
              >
                {deletingId ? "Deleting..." : "Delete Permanently"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Create / Edit Modal */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="stay-category-editor-title"
          className="fixed inset-0 z-40 flex items-center justify-center bg-black/50 p-4 overflow-y-auto"
        >
          <div className="my-8 w-full max-w-2xl rounded-2xl bg-white p-6 shadow-xl border border-neutral-200 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between mb-5">
              <h2
                id="stay-category-editor-title"
                className="text-xl font-bold text-neutral-900"
              >
                {editingCategory ? "Edit Stay Category" : "Create Stay Category"}
              </h2>
              <button
                type="button"
                onClick={closeEditor}
                disabled={submitting}
                aria-label="Close editor"
                className="rounded-lg p-1.5 text-neutral-500 hover:bg-neutral-100"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              {formError && (
                <div
                  role="alert"
                  className="rounded-xl border border-red-200 bg-red-50 px-3.5 py-2.5 text-sm text-red-700"
                >
                  {formError}
                </div>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-neutral-800 mb-1">
                    Category Name <span className="text-red-500">*</span>
                  </label>
                  <input
                    type="text"
                    value={form.name}
                    onChange={(e) => {
                      const nextName = e.target.value;
                      setForm((prev) => ({
                        ...prev,
                        name: nextName,
                        slug:
                          !editingCategory && !slugTouched
                            ? slugifyName(nextName)
                            : prev.slug,
                      }));
                    }}
                    placeholder="e.g. Romantic Escapes"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                  />
                  {inlineValidation.nameError && (
                    <p className="mt-1 text-xs text-red-600">
                      {inlineValidation.nameError}
                    </p>
                  )}
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-sm font-medium text-neutral-800">
                      URL Slug <span className="text-red-500">*</span>
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        setSlugTouched(false);
                        setForm((prev) => ({
                          ...prev,
                          slug: slugifyName(prev.name),
                        }));
                      }}
                      className="text-xs text-neutral-500 hover:text-black underline"
                    >
                      Generate from name
                    </button>
                  </div>
                  <input
                    type="text"
                    value={form.slug}
                    onChange={(e) => {
                      setSlugTouched(true);
                      setForm((prev) => ({
                        ...prev,
                        slug: e.target.value.toLowerCase(),
                      }));
                    }}
                    placeholder="e.g. romantic-escapes"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm font-mono"
                  />
                  {inlineValidation.slugError && (
                    <p className="mt-1 text-xs text-red-600">
                      {inlineValidation.slugError}
                    </p>
                  )}
                </div>
              </div>

              <div>
                <label className="block text-sm font-medium text-neutral-800 mb-1">
                  Description
                </label>
                <textarea
                  rows={3}
                  value={form.description}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, description: e.target.value }))
                  }
                  placeholder="Short editorial tagline shown to guests..."
                  className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-neutral-800 mb-1">
                    Display Order
                  </label>
                  <input
                    type="number"
                    min={0}
                    step={1}
                    value={form.displayOrder}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        displayOrder: e.target.value,
                      }))
                    }
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                  />
                  {inlineValidation.orderError && (
                    <p className="mt-1 text-xs text-red-600">
                      {inlineValidation.orderError}
                    </p>
                  )}
                </div>

                <div className="flex items-end pb-1.5">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                      }
                      className="h-4 w-4 rounded border-neutral-300 accent-black"
                    />
                    <span className="text-sm font-medium text-neutral-800">
                      Active on public website
                    </span>
                  </label>
                </div>
              </div>

              {/* Cover image uploader */}
              <div className="rounded-xl border border-neutral-200 bg-neutral-50 p-4">
                <div className="flex items-center justify-between mb-2">
                  <label className="text-sm font-medium text-neutral-800">
                    Cover Image (WebP, JPEG, PNG — max 5 MB)
                  </label>
                  {coverFile ? (
                    <button
                      type="button"
                      onClick={clearCoverSelection}
                      className="text-xs text-red-600 hover:underline"
                    >
                      Clear new image
                    </button>
                  ) : (
                    editingCategory?.coverImageUrl &&
                    !removeExistingCover && (
                      <button
                        type="button"
                        onClick={() => setRemoveExistingCover(true)}
                        className="text-xs text-red-600 hover:underline"
                      >
                        Remove current cover
                      </button>
                    )
                  )}
                </div>

                {coverPreviewUrl && coverFile ? (
                  <div className="mb-3 flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={coverPreviewUrl}
                      alt="New stay category cover preview"
                      className="h-20 w-28 rounded-lg object-cover border border-neutral-200 bg-white shrink-0"
                    />
                    <div className="min-w-0 text-xs text-neutral-600">
                      <p className="font-medium truncate">{coverFile.name}</p>
                      <p>
                        Size: {formatFileSize(coverFile.size)} (optimized to WebP on
                        save)
                      </p>
                    </div>
                  </div>
                ) : editingCategory?.coverImageUrl && !removeExistingCover ? (
                  <div className="mb-3 flex items-center gap-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={editingCategory.coverImageUrl}
                      alt={`${editingCategory.name} cover`}
                      className="h-20 w-28 rounded-lg object-cover border border-neutral-200 bg-white shrink-0"
                    />
                    <p className="text-xs text-neutral-500 truncate min-w-0">
                      Current cover stored safely in Supabase Storage
                    </p>
                  </div>
                ) : (
                  <div className="mb-3 flex items-center gap-2 text-xs text-neutral-500">
                    <ImageIcon className="h-4 w-4" />
                    <span>No cover image selected.</span>
                  </div>
                )}

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/webp,image/jpeg,image/png"
                  onChange={(e) => handleFileChange(e.target.files?.[0] ?? null)}
                  className="w-full rounded-lg border border-neutral-300 bg-white px-3 py-2 text-xs"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-medium text-neutral-800 mb-1">
                    SEO Title
                  </label>
                  <input
                    type="text"
                    value={form.seoTitle}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, seoTitle: e.target.value }))
                    }
                    placeholder="Optional search meta title"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-neutral-800 mb-1">
                    SEO Description
                  </label>
                  <input
                    type="text"
                    value={form.seoDescription}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        seoDescription: e.target.value,
                      }))
                    }
                    placeholder="Optional meta description"
                    className="w-full rounded-lg border border-neutral-300 px-3 py-2 text-sm"
                  />
                </div>
              </div>

              {uploadStatus && (
                <p className="text-sm text-neutral-600" role="status">
                  {uploadStatus}
                </p>
              )}

              <div className="pt-2 flex justify-end gap-2">
                <button
                  type="button"
                  disabled={submitting}
                  onClick={closeEditor}
                  className="rounded-xl border border-neutral-300 px-4 py-2.5 text-sm font-medium text-neutral-700 hover:bg-neutral-100"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 rounded-xl bg-black px-5 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800 disabled:opacity-60"
                >
                  <Check className="h-4 w-4" />
                  {submitting
                    ? "Saving..."
                    : editingCategory
                    ? "Save Changes"
                    : "Create Category"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Categories List */}
      {categories.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-neutral-300 bg-white p-10 text-center">
          <p className="text-base font-semibold text-neutral-800">
            No Stay Categories created yet
          </p>
          <p className="text-sm text-neutral-500 mt-1">
            Create your first curated category (for example: Romantic Escapes,
            Luxury Stays, Scenic Stays) to organize properties independently of
            cities and property types.
          </p>
          <button
            type="button"
            onClick={openCreateModal}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-black px-4 py-2.5 text-sm font-semibold text-white hover:bg-neutral-800"
          >
            <Plus className="h-4 w-4" />
            Create First Stay Category
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {categories.map((cat) => {
            const stats = statsMap[cat.id] ?? {
              assignedPropertyCount: 0,
              publishedPropertyCount: 0,
              destinationCount: 0,
            };
            const isToggling = togglingId === cat.id;

            return (
              <div
                key={cat.id}
                className="rounded-2xl border border-neutral-200 bg-white p-4 sm:p-5 flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between shadow-[0_1px_3px_rgba(0,0,0,0.03)]"
              >
                <div className="flex items-start gap-4 min-w-0">
                  {cat.coverImageUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={cat.coverImageUrl}
                      alt={cat.name}
                      className="h-20 w-24 rounded-xl object-cover border border-neutral-200 shrink-0"
                    />
                  ) : (
                    <div className="h-20 w-24 rounded-xl border border-neutral-200 bg-neutral-100 flex items-center justify-center text-neutral-400 shrink-0">
                      <ImageIcon className="h-6 w-6" />
                    </div>
                  )}

                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-bold text-neutral-900">
                        {cat.name}
                      </h2>
                      <span
                        className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${
                          cat.isActive
                            ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                            : "bg-neutral-100 text-neutral-600 border border-neutral-200"
                        }`}
                      >
                        {cat.isActive ? "Active" : "Inactive"}
                      </span>
                      <span className="rounded-md bg-neutral-100 px-2 py-0.5 text-xs font-mono text-neutral-600">
                        /{cat.slug}
                      </span>
                    </div>

                    {cat.description && (
                      <p className="mt-1 text-sm text-neutral-600 line-clamp-2">
                        {cat.description}
                      </p>
                    )}

                    <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-neutral-500">
                      <span>
                        <strong className="text-neutral-800">
                          {stats.assignedPropertyCount}
                        </strong>{" "}
                        assigned{" "}
                        {stats.assignedPropertyCount === 1
                          ? "property"
                          : "properties"}
                      </span>
                      <span>
                        <strong className="text-neutral-800">
                          {stats.destinationCount}
                        </strong>{" "}
                        {stats.destinationCount === 1
                          ? "destination"
                          : "destinations"}
                      </span>
                      <span>
                        Order:{" "}
                        <strong className="text-neutral-800">
                          {cat.displayOrder}
                        </strong>
                      </span>
                      <span>Updated {formatDateLabel(cat.updatedAt)}</span>
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={isToggling}
                    onClick={() => handleToggleActive(cat)}
                    className={`rounded-xl border px-3.5 py-2 text-xs font-semibold transition ${
                      cat.isActive
                        ? "border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100"
                        : "border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                    } disabled:opacity-60`}
                  >
                    {isToggling
                      ? "Updating..."
                      : cat.isActive
                      ? "Deactivate"
                      : "Activate"}
                  </button>

                  <button
                    type="button"
                    onClick={() => openEditModal(cat)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-neutral-300 bg-white px-3.5 py-2 text-xs font-semibold text-neutral-800 hover:bg-neutral-50"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>

                  <button
                    type="button"
                    onClick={() => setConfirmDeleteCategory(cat)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-red-200 bg-red-50 px-3.5 py-2 text-xs font-semibold text-red-700 hover:bg-red-100"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
