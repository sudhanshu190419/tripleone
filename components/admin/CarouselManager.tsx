"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { Trash2 } from "lucide-react";
import {
  addCarouselImage,
  deleteCarouselImage,
  getAdminCarouselImages,
  updateCarouselImage,
  validateCarouselImageSrc,
} from "@/lib/services/carousel";
import { isServiceError } from "@/lib/services/errors";
import {
  deleteStorageObjectsByUrls,
  extractManagedStoragePath,
  uploadCarouselImage,
} from "@/lib/services/storage";
import { formatFileSize } from "@/lib/utils/imageOptimize";
import type { CarouselImage } from "@/lib/types/domain";

type FormState = {
  src: string;
  alt: string;
  order: string;
};

const DEFAULT_ORDER = 9999;

export default function CarouselManager() {
  const [items, setItems] = useState<CarouselImage[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  // Add form state (supports either file upload or external URL)
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [filePreviewUrl, setFilePreviewUrl] = useState<string | null>(null);
  const filePreviewRef = useRef<string | null>(null);
  const addFileInputRef = useRef<HTMLInputElement | null>(null);

  // Edit row state (supports updating alt, order, external URL, or uploaded file)
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editSrc, setEditSrc] = useState("");
  const [editAlt, setEditAlt] = useState("");
  const [editOrder, setEditOrder] = useState("");
  const [editFile, setEditFile] = useState<File | null>(null);
  const [editPreviewUrl, setEditPreviewUrl] = useState<string | null>(null);
  const editPreviewRef = useRef<string | null>(null);
  const editFileInputRef = useRef<HTMLInputElement | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const [form, setForm] = useState<FormState>({
    src: "",
    alt: "",
    order: "",
  });

  useEffect(() => {
    filePreviewRef.current = filePreviewUrl;
  }, [filePreviewUrl]);

  useEffect(() => {
    editPreviewRef.current = editPreviewUrl;
  }, [editPreviewUrl]);

  useEffect(() => {
    return () => {
      if (filePreviewRef.current) URL.revokeObjectURL(filePreviewRef.current);
      if (editPreviewRef.current) URL.revokeObjectURL(editPreviewRef.current);
    };
  }, []);

  const previewAlt = useMemo(() => {
    if (form.alt.trim()) return form.alt.trim();
    if (selectedFile || form.src.trim()) return "Carousel preview";
    return "";
  }, [form.alt, form.src, selectedFile]);

  const externalUrlPreview = useMemo(() => {
    if (selectedFile || !form.src.trim()) return null;
    try {
      return validateCarouselImageSrc(form.src);
    } catch {
      return null;
    }
  }, [form.src, selectedFile]);

  const loadImages = useCallback(async () => {
    try {
      const nextItems = await getAdminCarouselImages();
      setItems(nextItems);
    } catch (err) {
      const message = isServiceError(err)
        ? err.userMessage
        : err instanceof Error
        ? err.message
        : "Failed to load carousel images.";
      setError(message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadImages();
  }, [loadImages]);

  const clearAddFileSelection = () => {
    setFilePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setSelectedFile(null);
    if (addFileInputRef.current) {
      addFileInputRef.current.value = "";
    }
  };

  const clearEditFileSelection = () => {
    setEditPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return null;
    });
    setEditFile(null);
    if (editFileInputRef.current) {
      editFileInputRef.current.value = "";
    }
  };

  const handleSelectAddFile = (file: File | null) => {
    setFilePreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
    setSelectedFile(file);
    if (file) {
      setForm((prev) => ({ ...prev, src: "" }));
    } else if (addFileInputRef.current) {
      addFileInputRef.current.value = "";
    }
  };

  const handleSelectEditFile = (file: File | null) => {
    setEditPreviewUrl((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return file ? URL.createObjectURL(file) : null;
    });
    setEditFile(file);
    if (!file && editFileInputRef.current) {
      editFileInputRef.current.value = "";
    }
  };

  const handleChange =
    (field: keyof FormState) =>
    (event: React.ChangeEvent<HTMLInputElement>) => {
      const value = event.target.value;
      if (field === "src" && value.trim() && selectedFile) {
        clearAddFileSelection();
      }
      setForm((prev) => ({ ...prev, [field]: value }));
    };

  const handleAdd = async (event: React.FormEvent) => {
    event.preventDefault();
    if (submitting) return;

    setError(null);
    setWarning(null);
    setSuccessMessage(null);

    const rawUrl = form.src.trim();

    if (!selectedFile && !rawUrl) {
      setError("Please upload an image file or enter an image URL.");
      return;
    }

    if (!selectedFile) {
      try {
        validateCarouselImageSrc(rawUrl);
      } catch (err) {
        setError(
          isServiceError(err)
            ? err.userMessage
            : "Please enter a valid image URL."
        );
        return;
      }
    }

    const alt = form.alt.trim();
    const orderNumber = Number(form.order);
    const order =
      form.order.trim() !== "" && Number.isFinite(orderNumber)
        ? orderNumber
        : DEFAULT_ORDER;

    setSubmitting(true);

    let uploadedUrlForRollback: string | null = null;
    let dbInserted = false;

    try {
      let finalSrc = rawUrl;

      if (selectedFile) {
        setUploadStatus("Optimizing & uploading carousel image...");
        const uploaded = await uploadCarouselImage(selectedFile);
        uploadedUrlForRollback = uploaded.publicUrl;
        finalSrc = uploaded.publicUrl;
      }

      setUploadStatus("Saving carousel item...");
      await addCarouselImage({ src: finalSrc, alt, order });
      dbInserted = true;

      setForm({
        src: "",
        alt: "",
        order: "",
      });
      clearAddFileSelection();
      setSuccessMessage("Carousel image added successfully.");

      await loadImages();
    } catch (err) {
      if (!dbInserted && uploadedUrlForRollback) {
        try {
          const rollbackRes = await deleteStorageObjectsByUrls(
            [uploadedUrlForRollback],
            { throwOnError: false }
          );
          if (rollbackRes.failed.length > 0) {
            console.error(
              "[CarouselManager.handleAdd] Failed to roll back uploaded image:",
              rollbackRes.failed
            );
          }
        } catch (rollbackErr) {
          console.error(
            "[CarouselManager.handleAdd] Rollback cleanup threw error:",
            rollbackErr
          );
        }
      }

      const message = isServiceError(err)
        ? err.userMessage
        : err instanceof Error
        ? err.message
        : "Failed to add image.";
      setError(message);
    } finally {
      setUploadStatus(null);
      setSubmitting(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    if (savingEdit) return;

    setError(null);
    setWarning(null);
    setSuccessMessage(null);

    const trimmedEditSrc = editSrc.trim();
    if (!editFile) {
      try {
        validateCarouselImageSrc(trimmedEditSrc);
      } catch (err) {
        setError(
          isServiceError(err)
            ? err.userMessage
            : "Please enter a valid image URL."
        );
        return;
      }
    }

    const parsedOrder = Number(editOrder);
    const order =
      editOrder.trim() !== "" && Number.isFinite(parsedOrder)
        ? parsedOrder
        : DEFAULT_ORDER;

    setSavingEdit(true);

    let newlyUploadedUrl: string | null = null;
    let dbUpdated = false;

    try {
      let nextSrc = trimmedEditSrc;

      if (editFile) {
        setUploadStatus("Optimizing & uploading replacement image...");
        const uploaded = await uploadCarouselImage(editFile);
        newlyUploadedUrl = uploaded.publicUrl;
        nextSrc = uploaded.publicUrl;
      }

      setUploadStatus("Saving carousel updates...");
      const updated = await updateCarouselImage(id, {
        src: nextSrc,
        alt: editAlt.trim(),
        order,
      });
      dbUpdated = true;

      clearEditFileSelection();
      setEditingId(null);
      setSuccessMessage("Carousel image updated successfully.");
      if (updated.cleanupWarning) {
        setWarning(updated.cleanupWarning);
      }

      await loadImages();
    } catch (err) {
      if (!dbUpdated && newlyUploadedUrl) {
        try {
          const rollbackRes = await deleteStorageObjectsByUrls(
            [newlyUploadedUrl],
            { throwOnError: false }
          );
          if (rollbackRes.failed.length > 0) {
            console.error(
              "[CarouselManager.handleSaveEdit] Failed to roll back uploaded image:",
              rollbackRes.failed
            );
          }
        } catch (rollbackErr) {
          console.error(
            "[CarouselManager.handleSaveEdit] Rollback cleanup threw error:",
            rollbackErr
          );
        }
      }

      const message = isServiceError(err)
        ? err.userMessage
        : err instanceof Error
        ? err.message
        : "Failed to update image.";
      setError(message);
    } finally {
      setUploadStatus(null);
      setSavingEdit(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (deletingId) return;

    const confirmed = confirm("Remove this carousel image?");
    if (!confirmed) return;

    setError(null);
    setWarning(null);
    setSuccessMessage(null);
    setDeletingId(id);

    try {
      const res = await deleteCarouselImage(id);
      if (editingId === id) {
        clearEditFileSelection();
        setEditingId(null);
      }
      setSuccessMessage("Carousel image deleted successfully.");
      if (res.cleanupWarning) {
        setWarning(res.cleanupWarning);
      }
      await loadImages();
    } catch (err) {
      const message = isServiceError(err)
        ? err.userMessage
        : err instanceof Error
        ? err.message
        : "Failed to delete image.";
      setError(message);
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div className="max-w-5xl mx-auto px-4 py-10 sm:px-6 sm:py-16">
      <h1 className="text-3xl font-bold mb-3">Carousel Gallery</h1>
      <p className="text-neutral-500 mb-8">
        Update the images shown in the “A glimpse into our spaces, stories &amp;
        stays” carousel. Upload an image or paste a Google Drive or direct
        image URL to update the carousel.
      </p>

      <form
        onSubmit={handleAdd}
        className="grid gap-4 rounded-2xl border bg-white p-4 shadow-sm sm:p-6"
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-neutral-700">
                Upload image (recommended)
              </label>
              {selectedFile && (
                <button
                  type="button"
                  onClick={clearAddFileSelection}
                  className="text-xs text-red-600 hover:underline"
                >
                  Remove selected
                </button>
              )}
            </div>
            <input
              ref={addFileInputRef}
              type="file"
              accept="image/webp,image/jpeg,image/png"
              disabled={submitting}
              onChange={(e) => {
                const file = e.target.files?.[0] ?? null;
                handleSelectAddFile(file);
              }}
              className="w-full rounded-lg border px-3 py-2 text-sm file:mr-3 file:rounded-md file:border-0 file:bg-neutral-100 file:px-3 file:py-1 file:text-xs file:font-semibold"
            />
            {filePreviewUrl && selectedFile && (
              <div className="flex items-center gap-3 rounded-lg border bg-neutral-50 p-2">
                <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-md border bg-white">
                  <Image
                    src={filePreviewUrl}
                    alt={previewAlt || "Selected carousel upload"}
                    fill
                    unoptimized
                    sizes="80px"
                    className="object-cover"
                  />
                </div>
                <div className="min-w-0 text-xs text-neutral-600">
                  <p className="truncate font-medium">{selectedFile.name}</p>
                  <p>
                    Original size: {formatFileSize(selectedFile.size)} (WebP on
                    upload)
                  </p>
                </div>
              </div>
            )}
          </div>

          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium text-neutral-700">
              Or paste external image URL
            </label>
            <input
              value={form.src}
              onChange={handleChange("src")}
              disabled={submitting || Boolean(selectedFile)}
              placeholder="Paste image URL"
              className="w-full rounded-lg border px-3 py-2.5 text-sm disabled:bg-neutral-50 disabled:text-neutral-400"
            />
            {externalUrlPreview && (
              <div className="flex items-center gap-3 rounded-lg border bg-neutral-50 p-2">
                <div className="relative h-14 w-20 shrink-0 overflow-hidden rounded-md border bg-white">
                  <Image
                    src={externalUrlPreview}
                    alt={previewAlt || "External URL preview"}
                    fill
                    unoptimized={!extractManagedStoragePath(externalUrlPreview)}
                    sizes="80px"
                    className="object-cover"
                  />
                </div>
                <p className="truncate text-xs text-neutral-600">
                  External URL preview ready
                </p>
              </div>
            )}
          </div>
        </div>

        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium text-neutral-700">
              Alt text (optional)
            </label>
            <input
              value={form.alt}
              onChange={handleChange("alt")}
              disabled={submitting}
              placeholder="Luxury suite interior"
              className="w-full rounded-lg border px-3 py-2.5 text-sm"
            />
          </div>
          <div className="flex flex-col gap-2">
            <label className="text-sm font-medium text-neutral-700">
              Order (optional)
            </label>
            <input
              value={form.order}
              onChange={handleChange("order")}
              disabled={submitting}
              placeholder="1"
              type="number"
              min="0"
              className="w-full rounded-lg border px-3 py-2.5 text-sm"
            />
          </div>
        </div>

        {error && (
          <p className="text-sm text-red-600" role="alert">
            {error}
          </p>
        )}
        {warning && (
          <p className="text-sm text-amber-700" role="status">
            {warning}
          </p>
        )}
        {successMessage && (
          <p className="text-sm text-emerald-700" role="status">
            {successMessage}
          </p>
        )}
        {uploadStatus && (
          <p className="text-sm text-neutral-600" role="status">
            {uploadStatus}
          </p>
        )}

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="text-sm text-neutral-500">
            {previewAlt && <span>Preview alt text: {previewAlt}</span>}
          </div>
          <button
            type="submit"
            disabled={submitting}
            className="inline-flex w-full items-center justify-center rounded-lg bg-black px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60 sm:w-auto"
          >
            {submitting
              ? selectedFile
                ? "Uploading & saving..."
                : "Saving..."
              : "Add image"}
          </button>
        </div>
      </form>

      <div className="mt-10">
        {loading ? (
          <p>Loading...</p>
        ) : items.length > 0 ? (
          <div className="grid gap-4">
            {items.map((item) => {
              const isEditing = editingId === item.id;
              const activeSrc =
                isEditing && editPreviewUrl ? editPreviewUrl : item.src;
              const isManaged = Boolean(extractManagedStoragePath(activeSrc));

              return (
                <div
                  key={item.id}
                  className="flex flex-col gap-4 rounded-2xl border bg-white p-4 shadow-sm sm:flex-row sm:items-center"
                >
                  <div className="relative h-[140px] w-full shrink-0 overflow-hidden rounded-xl border bg-neutral-50 sm:w-[180px]">
                    <Image
                      src={activeSrc}
                      alt={item.alt || "Carousel image"}
                      fill
                      unoptimized={!isManaged}
                      sizes="(max-width: 640px) 100vw, 180px"
                      className="object-cover"
                    />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-semibold text-neutral-900 break-all">
                      {item.src}
                    </p>
                    {isEditing ? (
                      <div className="mt-2 space-y-2">
                        <div className="grid gap-2 sm:grid-cols-2">
                          <input
                            value={editAlt}
                            onChange={(e) => setEditAlt(e.target.value)}
                            disabled={savingEdit}
                            placeholder="Alt text"
                            className="rounded-lg border px-3 py-1.5 text-sm"
                          />
                          <input
                            type="number"
                            min="0"
                            value={editOrder}
                            onChange={(e) => setEditOrder(e.target.value)}
                            disabled={savingEdit}
                            placeholder="Order"
                            className="rounded-lg border px-3 py-1.5 text-sm"
                          />
                        </div>
                        <input
                          value={editSrc}
                          onChange={(e) => {
                            if (editFile) clearEditFileSelection();
                            setEditSrc(e.target.value);
                          }}
                          disabled={savingEdit || Boolean(editFile)}
                          placeholder="Image URL"
                          className="w-full rounded-lg border px-3 py-1.5 text-sm disabled:bg-neutral-50 disabled:text-neutral-400"
                        />
                        <div className="flex flex-wrap items-center gap-2">
                          <input
                            ref={editFileInputRef}
                            type="file"
                            accept="image/webp,image/jpeg,image/png"
                            disabled={savingEdit}
                            onChange={(e) => {
                              const file = e.target.files?.[0] ?? null;
                              handleSelectEditFile(file);
                            }}
                            className="text-xs file:mr-2 file:rounded-md file:border-0 file:bg-neutral-100 file:px-2.5 file:py-1 file:text-xs file:font-semibold"
                          />
                          {editFile && (
                            <button
                              type="button"
                              onClick={clearEditFileSelection}
                              className="text-xs text-red-600 hover:underline"
                            >
                              Clear replacement
                            </button>
                          )}
                        </div>
                      </div>
                    ) : (
                      <>
                        <p className="text-sm text-neutral-500">
                          Alt: {item.alt || "—"}
                        </p>
                        <p className="text-xs text-neutral-400">
                          Order: {item.order}
                        </p>
                      </>
                    )}
                  </div>
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                    {isEditing ? (
                      <>
                        <button
                          type="button"
                          disabled={savingEdit}
                          onClick={() => void handleSaveEdit(item.id)}
                          className="inline-flex items-center justify-center rounded-lg bg-black px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                        >
                          {savingEdit ? "Saving..." : "Save"}
                        </button>
                        <button
                          type="button"
                          disabled={savingEdit}
                          onClick={() => {
                            clearEditFileSelection();
                            setEditingId(null);
                          }}
                          className="inline-flex items-center justify-center rounded-lg border px-4 py-2 text-sm font-semibold text-neutral-700 disabled:opacity-60"
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        disabled={deletingId === item.id}
                        onClick={() => {
                          clearEditFileSelection();
                          setEditingId(item.id);
                          setEditSrc(item.src);
                          setEditAlt(item.alt);
                          setEditOrder(String(item.order));
                        }}
                        className="inline-flex items-center justify-center rounded-lg border px-4 py-2 text-sm font-semibold text-neutral-700 disabled:opacity-60"
                      >
                        Edit
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={deletingId === item.id || savingEdit}
                      onClick={() => void handleDelete(item.id)}
                      className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-red-500 px-4 py-2 text-sm font-semibold text-white disabled:opacity-60 sm:w-auto"
                    >
                      <Trash2 size={16} />
                      {deletingId === item.id ? "Deleting..." : "Delete"}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <p className="text-neutral-500">No carousel images yet.</p>
        )}
      </div>
    </div>
  );
}
