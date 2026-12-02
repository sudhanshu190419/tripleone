import type { PostgrestError } from "@supabase/supabase-js";

export type ServiceErrorCode =
  | "NOT_FOUND"
  | "UNAUTHORIZED"
  | "FORBIDDEN"
  | "DUPLICATE"
  | "CONFLICT"
  | "VALIDATION"
  | "DATABASE_ERROR"
  | "UNKNOWN";

export class ServiceError extends Error {
  readonly code: ServiceErrorCode;
  readonly status: number;
  readonly userMessage: string;
  readonly debugCode?: string;
  readonly debugDetails?: string;

  constructor(options: {
    code: ServiceErrorCode;
    status: number;
    userMessage: string;
    message?: string;
    debugCode?: string;
    debugDetails?: string;
  }) {
    super(options.message ?? options.userMessage);
    this.name = "ServiceError";
    this.code = options.code;
    this.status = options.status;
    this.userMessage = options.userMessage;
    this.debugCode = options.debugCode;
    this.debugDetails = options.debugDetails;
  }
}

export function isServiceError(err: unknown): err is ServiceError {
  return err instanceof ServiceError;
}

/**
 * Maps PostgREST / PostgreSQL errors into sanitized, predictable ServiceError instances.
 * Preserves error codes/details internally for server logs while exposing safe messages.
 */
export function mapSupabaseError(
  error: PostgrestError | Error | unknown,
  context: string,
  overrides?: Partial<Record<ServiceErrorCode, string>>
): ServiceError {
  if (error instanceof ServiceError) {
    return error;
  }

  const pgError = error as Partial<PostgrestError> | null;
  const pgCode = pgError?.code;
  const pgMessage = pgError?.message ?? "Unexpected database error";

  if (process.env.NODE_ENV !== "production") {
    console.error(`[${context}] Supabase error (${pgCode ?? "unknown"}):`, pgMessage);
  }

  if (pgCode === "PGRST116") {
    return new ServiceError({
      code: "NOT_FOUND",
      status: 404,
      userMessage: overrides?.NOT_FOUND ?? "Requested record was not found.",
      message: `${context}: ${pgMessage}`,
      debugCode: pgCode,
      debugDetails: pgError?.details ?? undefined,
    });
  }

  if (pgCode === "23505") {
    return new ServiceError({
      code: "DUPLICATE",
      status: 409,
      userMessage: overrides?.DUPLICATE ?? "This record already exists.",
      message: `${context}: ${pgMessage}`,
      debugCode: pgCode,
      debugDetails: pgError?.details ?? undefined,
    });
  }

  if (pgCode === "23P01") {
    return new ServiceError({
      code: "CONFLICT",
      status: 409,
      userMessage:
        overrides?.CONFLICT ??
        "The selected dates conflict with an existing reservation or blocked date.",
      message: `${context}: ${pgMessage}`,
      debugCode: pgCode,
      debugDetails: pgError?.details ?? undefined,
    });
  }

  if (pgCode === "42501") {
    return new ServiceError({
      code: "FORBIDDEN",
      status: 403,
      userMessage:
        overrides?.FORBIDDEN ??
        "You do not have permission to perform this action.",
      message: `${context}: ${pgMessage}`,
      debugCode: pgCode,
      debugDetails: pgError?.details ?? undefined,
    });
  }

  if (
    pgCode === "22023" ||
    pgCode === "22P02" ||
    pgCode === "23502" ||
    pgCode === "23503" ||
    pgCode === "23514"
  ) {
    return new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage:
        overrides?.VALIDATION ?? "Invalid request parameters or field values.",
      message: `${context}: ${pgMessage}`,
      debugCode: pgCode,
      debugDetails: pgError?.details ?? undefined,
    });
  }

  return new ServiceError({
    code: "DATABASE_ERROR",
    status: 500,
    userMessage:
      overrides?.DATABASE_ERROR ??
      "A data service error occurred. Please try again later.",
    message: `${context}: ${pgMessage}`,
    debugCode: pgCode,
    debugDetails: pgError?.details ?? undefined,
  });
}
