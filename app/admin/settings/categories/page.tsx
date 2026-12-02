import TaxonomyManager from "@/components/admin/TaxonomyManager";
import { PROPERTY_CATEGORY_COLLECTION } from "@/lib/propertyTaxonomy";

export default function AdminCategoriesPage() {
  return (
    <TaxonomyManager
      collectionName={PROPERTY_CATEGORY_COLLECTION}
      title="Manage Property Types"
      description="Add or remove property types (e.g. Villa, Penthouse, Boutique Hotel) used in property forms. Stay discovery categories are managed separately under Stay Categories."
      placeholder="Enter property type name"
    />
  );
}