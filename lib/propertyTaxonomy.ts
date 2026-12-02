import {
  addCategory,
  addLocation,
  deleteCategory,
  deleteLocation,
  getCategories,
  getLocations,
  normalizeTaxonomyName,
  PROPERTY_CATEGORY_COLLECTION,
  PROPERTY_LOCATION_COLLECTION,
  type TaxonomyTableName,
} from "@/lib/services/taxonomy";
import type { TaxonomyItem } from "@/lib/types/domain";

export {
  PROPERTY_LOCATION_COLLECTION,
  PROPERTY_CATEGORY_COLLECTION,
  normalizeTaxonomyName,
};

export type TaxonomyCollectionName = TaxonomyTableName;
export type { TaxonomyItem };

export async function fetchTaxonomyItems(
  collectionName: TaxonomyCollectionName
): Promise<TaxonomyItem[]> {
  return collectionName === PROPERTY_LOCATION_COLLECTION
    ? getLocations()
    : getCategories();
}

export async function addTaxonomyItem(
  collectionName: TaxonomyCollectionName,
  name: string
): Promise<TaxonomyItem> {
  return collectionName === PROPERTY_LOCATION_COLLECTION
    ? addLocation(name)
    : addCategory(name);
}

export async function deleteTaxonomyItem(
  collectionName: TaxonomyCollectionName,
  id: string
): Promise<void> {
  return collectionName === PROPERTY_LOCATION_COLLECTION
    ? deleteLocation(id)
    : deleteCategory(id);
}
