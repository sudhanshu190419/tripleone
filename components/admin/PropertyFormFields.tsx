"use client";

export type PropertyFormValues = {
  title: string;
  price: string;
  rating: string;
  reviews: string;
  description: string;
  phone: string;
  email: string;
  address: string;
  checkIn: string;
  checkOut: string;
};

type FieldProps = {
  form: PropertyFormValues;
  onChange: React.ChangeEventHandler<
    HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement
  >;
  disabled?: boolean;
  errors?: Record<string, string>;
  idPrefix?: string;
};

const inputBase =
  "w-full rounded-md border bg-white px-3 py-2 text-sm text-neutral-900 placeholder:text-neutral-400 focus:outline-none disabled:bg-neutral-50 disabled:text-neutral-500";

export function inputClass(hasError: boolean) {
  return `${inputBase} ${
    hasError
      ? "border-rose-400 focus:border-rose-500"
      : "border-neutral-300 focus:border-neutral-500"
  }`;
}

function Label({
  htmlFor,
  children,
  required,
}: {
  htmlFor: string;
  children: React.ReactNode;
  required?: boolean;
}) {
  return (
    <label
      htmlFor={htmlFor}
      className="mb-1 block text-xs font-medium text-neutral-700"
    >
      {children}
      {required && <span className="text-rose-600"> *</span>}
    </label>
  );
}

function Message({
  id,
  error,
  hint,
}: {
  id: string;
  error?: string;
  hint?: string;
}) {
  if (error) {
    return (
      <p id={id} className="mt-1 text-xs text-rose-600">
        {error}
      </p>
    );
  }
  if (hint) {
    return (
      <p id={id} className="mt-1 text-xs text-neutral-500">
        {hint}
      </p>
    );
  }
  return null;
}

export function FieldShell({
  name,
  label,
  required,
  error,
  hint,
  idPrefix = "",
  className = "",
  children,
}: {
  name: string;
  label: string;
  required?: boolean;
  error?: string;
  hint?: string;
  idPrefix?: string;
  className?: string;
  children: React.ReactNode;
}) {
  const id = `${idPrefix}${name}`;
  return (
    <div className={className}>
      <Label htmlFor={id} required={required}>
        {label}
      </Label>
      {children}
      <Message id={`${id}-message`} error={error} hint={hint} />
    </div>
  );
}

/** Title, pricing and guest-facing numbers. */
export function PropertyCoreFields({
  form,
  onChange,
  disabled,
  errors = {},
  idPrefix,
}: FieldProps) {
  const describedBy = (name: string) => `${idPrefix ?? ""}${name}-message`;

  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FieldShell
        name="title"
        label="Property title"
        required
        error={errors.title}
        idPrefix={idPrefix}
        className="sm:col-span-2"
      >
        <input
          id={`${idPrefix ?? ""}title`}
          name="title"
          type="text"
          value={form.title}
          onChange={onChange}
          disabled={disabled}
          placeholder="e.g. Riverside Cottage with Garden"
          aria-required="true"
          aria-invalid={Boolean(errors.title)}
          aria-describedby={describedBy("title")}
          className={inputClass(Boolean(errors.title))}
        />
      </FieldShell>

      <FieldShell
        name="price"
        label="Price per night (₹)"
        required
        error={errors.price}
        idPrefix={idPrefix}
      >
        <input
          id={`${idPrefix ?? ""}price`}
          name="price"
          type="number"
          min={0}
          step={100}
          inputMode="numeric"
          value={form.price}
          onChange={onChange}
          disabled={disabled}
          placeholder="4500"
          aria-required="true"
          aria-invalid={Boolean(errors.price)}
          aria-describedby={describedBy("price")}
          className={inputClass(Boolean(errors.price))}
        />
      </FieldShell>

      <div className="grid grid-cols-2 gap-4">
        <FieldShell
          name="rating"
          label="Rating"
          hint="0–5"
          idPrefix={idPrefix}
        >
          <input
            id={`${idPrefix ?? ""}rating`}
            name="rating"
            type="number"
            min={0}
            max={5}
            step={0.1}
            value={form.rating}
            onChange={onChange}
            disabled={disabled}
            placeholder="4.8"
            className={inputClass(false)}
          />
        </FieldShell>

        <FieldShell
          name="reviews"
          label="Reviews"
          hint="Count"
          idPrefix={idPrefix}
        >
          <input
            id={`${idPrefix ?? ""}reviews`}
            name="reviews"
            type="number"
            min={0}
            step={1}
            value={form.reviews}
            onChange={onChange}
            disabled={disabled}
            placeholder="24"
            className={inputClass(false)}
          />
        </FieldShell>
      </div>
    </div>
  );
}

/** Long-form description shown on the public property page. */
export function PropertyDescriptionField({
  form,
  onChange,
  disabled,
  idPrefix,
}: FieldProps) {
  const id = `${idPrefix ?? ""}description`;

  return (
    <FieldShell
      name="description"
      label="Description"
      hint="Shown on the property page. Plain text."
      idPrefix={idPrefix}
    >
      <textarea
        id={id}
        name="description"
        rows={5}
        value={form.description}
        onChange={onChange}
        disabled={disabled}
        placeholder="What makes this stay worth booking?"
        className={inputClass(false)}
      />
    </FieldShell>
  );
}

/** Contact and check-in details used by guests. */
export function PropertyContactFields({
  form,
  onChange,
  disabled,
  idPrefix,
  showAddress = true,
}: FieldProps & { showAddress?: boolean }) {
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      <FieldShell name="phone" label="Phone" idPrefix={idPrefix}>
        <input
          id={`${idPrefix ?? ""}phone`}
          name="phone"
          type="tel"
          value={form.phone}
          onChange={onChange}
          disabled={disabled}
          placeholder="+91 98765 43210"
          className={inputClass(false)}
        />
      </FieldShell>

      <FieldShell name="email" label="Email" idPrefix={idPrefix}>
        <input
          id={`${idPrefix ?? ""}email`}
          name="email"
          type="email"
          value={form.email}
          onChange={onChange}
          disabled={disabled}
          placeholder="stay@example.com"
          className={inputClass(false)}
        />
      </FieldShell>

      {showAddress && (
        <FieldShell
          name="address"
          label="Address"
          idPrefix={idPrefix}
          className="sm:col-span-2"
        >
          <input
            id={`${idPrefix ?? ""}address`}
            name="address"
            type="text"
            value={form.address}
            onChange={onChange}
            disabled={disabled}
            placeholder="Street, area, landmark"
            className={inputClass(false)}
          />
        </FieldShell>
      )}

      <FieldShell
        name="checkIn"
        label="Check-in time"
        hint="Shown as-is to guests."
        idPrefix={idPrefix}
      >
        <input
          id={`${idPrefix ?? ""}checkIn`}
          name="checkIn"
          type="text"
          value={form.checkIn}
          onChange={onChange}
          disabled={disabled}
          placeholder="2:00 PM"
          className={inputClass(false)}
        />
      </FieldShell>

      <FieldShell
        name="checkOut"
        label="Check-out time"
        hint="Shown as-is to guests."
        idPrefix={idPrefix}
      >
        <input
          id={`${idPrefix ?? ""}checkOut`}
          name="checkOut"
          type="text"
          value={form.checkOut}
          onChange={onChange}
          disabled={disabled}
          placeholder="11:00 AM"
          className={inputClass(false)}
        />
      </FieldShell>
    </div>
  );
}

/** Section wrapper so both forms share the same rhythm. */
export function FormSection({
  title,
  description,
  children,
  id,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
  id?: string;
}) {
  return (
    <section
      aria-labelledby={id}
      className="rounded-lg border border-neutral-200 bg-white p-4 sm:p-5"
    >
      <div className="mb-4">
        <h2 id={id} className="text-sm font-semibold text-neutral-900">
          {title}
        </h2>
        {description && (
          <p className="mt-0.5 text-xs text-neutral-500">{description}</p>
        )}
      </div>
      <div className="space-y-4">{children}</div>
    </section>
  );
}
