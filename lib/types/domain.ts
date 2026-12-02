import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/types/database";

export type AppSupabaseClient = SupabaseClient<Database>;

export type BookingStatus = "Confirmed" | "Pending" | "Checked-in";

export type ReservationSource =
  | "manual_booking"
  | "admin_block"
  | "online_booking";

export type ReservationStatus =
  | "Pending"
  | "Confirmed"
  | "Checked-in"
  | "Checked-out"
  | "Cancelled";

export interface Property {
  id: string;
  title: string;
  location: string;
  locationId?: string | null;
  category: string;
  price: number;
  rating: number;
  reviews: number;
  description: string;
  images: string[];
  amenities: string[];
  phone: string;
  email: string;
  address: string;
  addressLine1: string;
  addressLine2: string;
  landmark: string;
  locality: string;
  city: string;
  state: string;
  postalCode: string;
  country: string;
  latitude: number | null;
  longitude: number | null;
  checkIn: string;
  checkOut: string;
  availability: boolean;
  isPublished?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CreatePropertyInput {
  id?: string;
  title: string;
  location: string;
  locationId?: string | null;
  category: string;
  price: number;
  rating?: number;
  reviews?: number;
  description?: string;
  images?: string[];
  amenities?: string[];
  phone?: string;
  email?: string;
  address?: string;
  addressLine1?: string;
  addressLine2?: string;
  landmark?: string;
  locality?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  country?: string;
  latitude?: number | null;
  longitude?: number | null;
  checkIn?: string;
  checkOut?: string;
  availability?: boolean;
  isPublished?: boolean;
}

export type UpdatePropertyInput = Partial<CreatePropertyInput>;

export interface PropertyFilters {
  location?: string | null;
  locationId?: string | null;
  stayCategorySlug?: string | null;
  type?: string | null;
  budget?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  availability?: boolean | string | null;
  isPublished?: boolean | null;
  includeUnpublished?: boolean;
  date?: string | null;
  checkIn?: string | null;
  checkOut?: string | null;
  search?: string | null;
  sort?: string | null;
  page?: number;
  pageSize?: number;
}

export interface PaginatedResult<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
  totalPages: number;
}

export interface UnavailableDate {
  id: string;
  propertyId: string;
  date: string;
  reason: string;
  guestName: string;
  guestPhone: string;
  status: BookingStatus;
  createdAt: string;
}

export interface UpsertBlockedDateInput {
  propertyId: string;
  date: string;
  reason?: string;
  guestName?: string;
  guestPhone?: string;
  status?: BookingStatus;
}

export interface UpdateBlockedDateInput {
  reason?: string;
  guestName?: string;
  guestPhone?: string;
  status?: BookingStatus;
}

export interface PublicBlockedDate {
  propertyId: string;
  date: string;
}

export interface PropertyReservation {
  id: string;
  propertyId: string;
  source: ReservationSource;
  status: ReservationStatus;
  checkInAt: string;
  checkOutAt: string;
  timezone: string;
  guestName: string | null;
  guestPhone: string | null;
  guestEmail: string | null;
  reason: string | null;
  notes: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateReservationInput {
  propertyId: string;
  source: ReservationSource;
  status?: ReservationStatus;
  checkInAt: string;
  checkOutAt: string;
  timezone?: string;
  guestName?: string | null;
  guestPhone?: string | null;
  guestEmail?: string | null;
  reason?: string | null;
  notes?: string | null;
}

export interface UpdateReservationInput {
  propertyId?: string;
  source?: ReservationSource;
  status?: ReservationStatus;
  checkInAt?: string;
  checkOutAt?: string;
  timezone?: string;
  guestName?: string | null;
  guestPhone?: string | null;
  guestEmail?: string | null;
  reason?: string | null;
  notes?: string | null;
}

export interface ReservationFilters {
  propertyId?: string | null;
  status?: ReservationStatus | ReservationStatus[] | null;
  source?: ReservationSource | null;
  fromDate?: string | null;
  toDate?: string | null;
  page?: number;
  pageSize?: number;
}

export type PropertyAvailabilityState =
  | "available"
  | "currently_unavailable"
  | "booked"
  | "unpublished"
  | "unspecified";

export interface PropertyAvailabilityRangeOptions {
  checkIn?: string | null;
  checkOut?: string | null;
  date?: string | null;
  /**
   * When true, omits any default-day availability fallback if no dates were selected
   * and returns `"unspecified"` instead of inferring future availability.
   */
  requireDates?: boolean;
}

export interface PropertyAvailabilitySummary {
  propertyId: string;
  propertyAvailable: boolean;
  isPublished?: boolean;
  blockedDates: string[];
  isAvailable: boolean;
  availabilityState?: PropertyAvailabilityState;
  checkedCheckIn?: string | null;
  checkedCheckOut?: string | null;
  checkedNights?: number | null;
}

export interface CarouselImage {
  id: string;
  src: string;
  alt: string;
  order: number;
  createdAt: string;
}

export interface CreateCarouselImageInput {
  src: string;
  alt?: string;
  order?: number;
}

export interface UpdateCarouselImageInput {
  src?: string;
  alt?: string;
  order?: number;
}

export interface TaxonomyItem {
  id: string;
  name: string;
  createdAt: string | null;
}

export interface StayCategory {
  id: string;
  name: string;
  slug: string;
  description: string;
  coverImageUrl: string;
  displayOrder: number;
  isActive: boolean;
  seoTitle: string;
  seoDescription: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateStayCategoryInput {
  id?: string;
  name: string;
  slug: string;
  description?: string;
  coverImageUrl?: string;
  displayOrder?: number;
  isActive?: boolean;
  seoTitle?: string;
  seoDescription?: string;
}

export type UpdateStayCategoryInput = Partial<CreateStayCategoryInput>;

export interface PropertyStayCategory {
  id: string;
  propertyId: string;
  categoryId: string;
  createdAt: string;
}

export interface StayCategoryLocationOption {
  locationId: string;
  locationName: string;
  propertyCount: number;
}

export interface StayCategoryWithCounts {
  id: string;
  name: string;
  slug: string;
  description: string;
  coverImageUrl: string;
  displayOrder: number;
  seoTitle: string;
  seoDescription: string;
  propertyCount: number;
  locationCount: number;
}

export interface DashboardStats {
  totalProperties: number;
  publishedProperties?: number;
  draftProperties?: number;
  availableProperties: number;
  bookedProperties: number;
  recentProperties: Property[];
}
