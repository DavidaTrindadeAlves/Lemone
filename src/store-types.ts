export type StoreViewName = "Cardápio" | "Receitas" | "Ingredientes" | "Estoque";
export type MeasureUnit = "g" | "kg" | "ml" | "l" | "unidade" | "caixa" | "pacote" | "tablete";
export type QuantityValue = number | string | null;

export interface StoreProduct {
  id: string;
  name: string;
  category: string | null;
  description: string | null;
  image_url: string | null;
  sale_price: QuantityValue;
  is_active: boolean;
  recipe_id: string | null;
  yield_quantity: QuantityValue;
  yield_unit: string | null;
  recipe_version: number | null;
  archived_at: string | null;
}

export interface StoreIngredient {
  id: string;
  name: string;
  category: string | null;
  unit: MeasureUnit;
  package_quantity: QuantityValue;
  package_unit: MeasureUnit | null;
  purchase_price: QuantityValue;
  supplier: string | null;
  last_purchase_at: string | null;
  notes: string | null;
  on_hand: QuantityValue;
  minimum_quantity: QuantityValue;
  reserved_quantity: QuantityValue;
}

export interface RecipeIngredient {
  id: string;
  ingredient_id: string;
  ingredient_name: string;
  ingredient_unit: MeasureUnit;
  quantity: QuantityValue;
  unit: MeasureUnit;
}

export interface RecipeVersion {
  version: number;
  yield_quantity: QuantityValue;
  yield_unit: string | null;
  ingredients: Array<{
    ingredient_id: string;
    ingredient_name: string;
    quantity: QuantityValue;
    unit: MeasureUnit;
  }>;
  created_at: string;
}

export interface StoreRecipe {
  id: string;
  product_id: string;
  product_name: string;
  yield_quantity: QuantityValue;
  yield_unit: string | null;
  version: number;
  archived_at: string | null;
  ingredients: RecipeIngredient[];
  history: RecipeVersion[];
}

export interface InventoryMovement {
  id: string;
  ingredient_id: string;
  ingredient_name: string;
  unit: MeasureUnit;
  direction: "in" | "out";
  movement_type: "purchase" | "manual" | "waste" | "adjustment" | "reservation" | "release" | "production";
  quantity: QuantityValue;
  reason: string;
  created_by: string | null;
  created_at: string;
}

export interface StoreData {
  products: StoreProduct[];
  ingredients: StoreIngredient[];
  recipes: StoreRecipe[];
  movements: InventoryMovement[];
}

export const MEASURE_UNITS: { value: MeasureUnit; label: string }[] = [
  { value: "g", label: "g" },
  { value: "kg", label: "kg" },
  { value: "ml", label: "ml" },
  { value: "l", label: "L" },
  { value: "unidade", label: "unidade" },
  { value: "caixa", label: "caixa" },
  { value: "pacote", label: "pacote" },
  { value: "tablete", label: "tablete" },
];
