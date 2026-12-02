import { createClient as createBrowserClient } from "@/lib/supabase/client";
import { mapSupabaseError, ServiceError } from "@/lib/services/errors";
import type { AppSupabaseClient, TaxonomyItem } from "@/lib/types/domain";

export const PROPERTY_LOCATION_COLLECTION = "property_locations" as const;
export const PROPERTY_CATEGORY_COLLECTION = "property_categories" as const;

export type TaxonomyTableName =
  | typeof PROPERTY_LOCATION_COLLECTION
  | typeof PROPERTY_CATEGORY_COLLECTION;

export function normalizeTaxonomyName(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function getClient(client?: AppSupabaseClient): AppSupabaseClient {
  return client ?? createBrowserClient();
}

async function listTaxonomy(
  table: TaxonomyTableName,
  client?: AppSupabaseClient
): Promise<TaxonomyItem[]> {
  const supabase = getClient(client);
  const { data, error } = await supabase
    .from(table)
    .select("id, name, created_at")
    .order("name", { ascending: true });

  if (error) {
    throw mapSupabaseError(error, `taxonomy.list(${table})`);
  }

  return (data ?? [])
    .map((row) => ({
      id: row.id,
      name: row.name.trim(),
      createdAt: row.created_at ?? null,
    }))
    .filter((item) => item.name.length > 0)
    .sort((a, b) => a.name.localeCompare(b.name));
}

async function createTaxonomy(
  table: TaxonomyTableName,
  name: string,
  client?: AppSupabaseClient
): Promise<TaxonomyItem> {
  const normalizedName = normalizeTaxonomyName(name);

  if (!normalizedName) {
    throw new ServiceError({
      code: "VALIDATION",
      status: 400,
      userMessage: "Name cannot be empty",
    });
  }

  const supabase = getClient(client);
  const { data, error } = await supabase
    .from(table)
    .insert({ name: normalizedName })
    .select("id, name, created_at")
    .single();

  if (error) {
    throw mapSupabaseError(error, `taxonomy.create(${table})`, {
      DUPLICATE: "This value already exists",
      FORBIDDEN: "Only administrators can modify taxonomy settings.",
    });
  }

  return {
    id: data.id,
    name: data.name,
    createdAt: data.created_at ?? null,
  };
}

async function removeTaxonomy(
  table: TaxonomyTableName,
  id: string,
  client?: AppSupabaseClient
): Promise<void> {
  const supabase = getClient(client);
  const { error } = await supabase.from(table).delete().eq("id", id);

  if (error) {
    throw mapSupabaseError(error, `taxonomy.delete(${table})`, {
      FORBIDDEN: "Only administrators can delete taxonomy settings.",
    });
  }
}

export async function getLocations(
  client?: AppSupabaseClient
): Promise<TaxonomyItem[]> {
  return listTaxonomy(PROPERTY_LOCATION_COLLECTION, client);
}

export async function addLocation(
  name: string,
  client?: AppSupabaseClient
): Promise<TaxonomyItem> {
  return createTaxonomy(PROPERTY_LOCATION_COLLECTION, name, client);
}

export async function deleteLocation(
  id: string,
  client?: AppSupabaseClient
): Promise<void> {
  return removeTaxonomy(PROPERTY_LOCATION_COLLECTION, id, client);
}

export async function getCategories(
  client?: AppSupabaseClient
): Promise<TaxonomyItem[]> {
  return listTaxonomy(PROPERTY_CATEGORY_COLLECTION, client);
}

export async function addCategory(
  name: string,
  client?: AppSupabaseClient
): Promise<TaxonomyItem> {
  return createTaxonomy(PROPERTY_CATEGORY_COLLECTION, name, client);
}

export async function deleteCategory(
  id: string,
  client?: AppSupabaseClient
): Promise<void> {
  return removeTaxonomy(PROPERTY_CATEGORY_COLLECTION, id, client);
}
