import { z } from "zod";
import { authenticate, ensureMethod, getDatabase, HttpError, sendError } from "../server/api.js";
import type { ApiRequest, ApiResponse } from "../server/api.js";

const units = ["g", "kg", "ml", "l", "unidade", "caixa", "pacote", "tablete"] as const;
const unitSchema = z.enum(units);
const nullableText = (max: number) => z.string().trim().max(max).nullable();
const idSchema = z.string().uuid().nullable().optional();
const imageUrlSchema = z.union([
  z.string().trim().url().max(2048).refine((value) => /^https?:\/\//i.test(value)),
  z.literal(""),
]).nullable();

const productSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(200),
  category: nullableText(100),
  description: nullableText(2000),
  image_url: imageUrlSchema,
  sale_price: z.number().finite().nonnegative().nullable(),
  is_active: z.boolean(),
});

const ingredientSchema = z.object({
  id: idSchema,
  name: z.string().trim().min(1).max(200),
  category: nullableText(100),
  unit: unitSchema,
  package_quantity: z.number().finite().positive().nullable(),
  package_unit: unitSchema.nullable(),
  purchase_price: z.number().finite().nonnegative().nullable(),
  supplier: nullableText(200),
  last_purchase_at: z.iso.date().nullable(),
  notes: nullableText(2000),
  minimum_quantity: z.number().finite().nonnegative().nullable(),
}).refine(
  (value) => (value.package_quantity === null) === (value.package_unit === null),
  "Informe a quantidade e a unidade da embalagem juntas.",
);

const recipeSchema = z.object({
  id: idSchema,
  product_id: z.string().uuid(),
  yield_quantity: z.number().finite().positive().nullable(),
  yield_unit: z.string().trim().min(1).max(80).nullable(),
  ingredients: z.array(z.object({
    ingredient_id: z.string().uuid(),
    quantity: z.number().finite().positive(),
    unit: unitSchema,
  })),
}).refine(
  (value) => (value.yield_quantity === null) === (value.yield_unit === null),
  "Informe o rendimento e a unidade juntos.",
);

const movementSchema = z.object({
  ingredient_id: z.string().uuid(),
  direction: z.enum(["in", "out"]),
  movement_type: z.enum(["manual", "waste", "adjustment"]),
  quantity: z.number().finite().nonnegative(),
  reason: z.string().trim().min(1).max(500),
}).refine((value) => value.movement_type === "adjustment" || value.quantity > 0, "A quantidade deve ser maior que zero.");

function parseBody<T>(schema: z.ZodType<T>, body: unknown, message: string): T {
  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new HttpError(400, message);
  return parsed.data;
}

function sendStoreError(response: ApiResponse, error: unknown) {
  if (typeof error === "object" && error !== null) {
    if ("code" in error && error.code === "23505") {
      return response.status(409).json({ error: "Já existe um registro com esse nome ou vínculo." });
    }
    if ("code" in error && error.code === "P0001" && "message" in error && typeof error.message === "string") {
      if (error.message.includes("initial stock count")) {
        return response.status(409).json({ error: "Faça a contagem inicial do ingrediente antes de registrar entradas ou saídas." });
      }
      if (error.message.startsWith("Insufficient inventory")) {
        return response.status(409).json({ error: "O saldo contado é insuficiente para essa saída." });
      }
      if (error.message === "Recipe not found") {
        return response.status(404).json({ error: "Receita não encontrada." });
      }
    }
  }
  return sendError(response, error);
}

export default async function handler(request: ApiRequest, response: ApiResponse) {
  try {
    ensureMethod(request, ["GET", "POST"]);
    const userId = await authenticate(request);
    const sql = getDatabase();

    if (request.method === "GET") {
      const [products, ingredients, recipes, movements] = await Promise.all([
        sql`
          select products.id, products.name, products.category, products.description,
            products.image_url, products.sale_price, products.is_active,
            recipes.id as recipe_id, recipes.yield_quantity, recipes.yield_unit,
            recipes.version as recipe_version, recipes.archived_at
          from public.products
          left join public.recipes on recipes.product_id = products.id
          order by products.is_active desc, products.name
        `,
        sql`
          select ingredients.id, ingredients.name, ingredients.category, ingredients.unit,
            ingredients.package_quantity, ingredients.package_unit, ingredients.purchase_price,
            ingredients.supplier, ingredients.last_purchase_at::text as last_purchase_at,
            ingredients.notes, inventory.on_hand, inventory.minimum_quantity,
            coalesce(reservations.quantity, 0) as reserved_quantity
          from public.ingredients
          join public.inventory on inventory.ingredient_id = ingredients.id
          left join (
            select ingredient_id, sum(quantity) as quantity
            from public.stock_reservations
            where status = 'reserved'
            group by ingredient_id
          ) reservations on reservations.ingredient_id = ingredients.id
          order by ingredients.name
        `,
        sql`
          select recipes.id, recipes.product_id, products.name as product_name,
            recipes.yield_quantity, recipes.yield_unit, recipes.version, recipes.archived_at,
            coalesce((
              select json_agg(json_build_object(
                'id', recipe_ingredients.id,
                'ingredient_id', ingredients.id,
                'ingredient_name', ingredients.name,
                'ingredient_unit', ingredients.unit,
                'quantity', recipe_ingredients.quantity,
                'unit', recipe_ingredients.unit
              ) order by ingredients.name)
              from public.recipe_ingredients
              join public.ingredients on ingredients.id = recipe_ingredients.ingredient_id
              where recipe_ingredients.recipe_id = recipes.id
            ), '[]'::json) as ingredients,
            coalesce((
              select json_agg(json_build_object(
                'version', recipe_versions.version,
                'yield_quantity', recipe_versions.yield_quantity,
                'yield_unit', recipe_versions.yield_unit,
                'ingredients', recipe_versions.ingredients,
                'created_at', recipe_versions.created_at
              ) order by recipe_versions.version desc)
              from public.recipe_versions
              where recipe_versions.recipe_id = recipes.id
            ), '[]'::json) as history
          from public.recipes
          join public.products on products.id = recipes.product_id
          order by recipes.archived_at nulls first, products.name
        `,
        sql`
          select movements.id, movements.ingredient_id, ingredients.name as ingredient_name,
            ingredients.unit, movements.direction, movements.movement_type, movements.quantity,
            movements.reason, movements.created_by, movements.created_at
          from public.inventory_movements movements
          join public.ingredients on ingredients.id = movements.ingredient_id
          order by movements.created_at desc
          limit 100
        `,
      ]);
      return response.status(200).json({ products, ingredients, recipes, movements });
    }

    const body = request.body;
    if (typeof body !== "object" || body === null || !("action" in body) || typeof body.action !== "string") {
      throw new HttpError(400, "Ação de cadastro inválida.");
    }

    if (body.action === "save_product") {
      const input = parseBody(productSchema, body, "Confira os dados do produto.");
      const [saved] = await sql`
        insert into public.products (
          id, name, category, description, image_url, sale_price, is_active, created_by
        ) values (
          coalesce(${input.id ?? null}::uuid, gen_random_uuid()),
          ${input.name}, ${input.category}, ${input.description},
          ${input.image_url || null}, ${input.sale_price}, ${input.is_active}, ${userId}
        )
        on conflict (id) do update set
          name = excluded.name,
          category = excluded.category,
          description = excluded.description,
          image_url = excluded.image_url,
          sale_price = excluded.sale_price,
          is_active = excluded.is_active,
          updated_at = now()
        returning id`;
      return response.status(200).json({ id: saved.id });
    }

    if (body.action === "save_ingredient") {
      const input = parseBody(ingredientSchema, body, "Confira os dados do ingrediente.");
      const [saved] = await sql`
        with saved as (
          insert into public.ingredients (
            id, name, category, unit, package_quantity, package_unit, purchase_price,
            supplier, last_purchase_at, notes, created_by
          ) values (
            coalesce(${input.id ?? null}::uuid, gen_random_uuid()),
            ${input.name}, ${input.category}, ${input.unit}, ${input.package_quantity},
            ${input.package_unit}, ${input.purchase_price}, ${input.supplier},
            ${input.last_purchase_at}::date, ${input.notes}, ${userId}
          )
          on conflict (id) do update set
            name = excluded.name,
            category = excluded.category,
            unit = excluded.unit,
            package_quantity = excluded.package_quantity,
            package_unit = excluded.package_unit,
            purchase_price = excluded.purchase_price,
            supplier = excluded.supplier,
            last_purchase_at = excluded.last_purchase_at,
            notes = excluded.notes,
            updated_at = now()
          returning id
        )
        insert into public.inventory (ingredient_id, minimum_quantity)
        select id, ${input.minimum_quantity} from saved
        on conflict (ingredient_id) do update set
          minimum_quantity = excluded.minimum_quantity,
          updated_at = now()
        returning ingredient_id as id`;
      return response.status(200).json({ id: saved.id });
    }

    if (body.action === "save_recipe") {
      const input = parseBody(recipeSchema, body, "Confira o rendimento e os ingredientes da receita.");
      const [saved] = await sql`
        select id, version from public.save_recipe(
          ${input.id ?? null}::uuid,
          ${input.product_id}::uuid,
          ${input.yield_quantity},
          ${input.yield_unit},
          ${JSON.stringify(input.ingredients)}::jsonb,
          ${userId}
        )`;
      return response.status(200).json({ id: saved.id, version: saved.version });
    }

    if (body.action === "archive_recipe") {
      const input = parseBody(z.object({ id: z.string().uuid() }), body, "Receita inválida.");
      const [updated] = await sql`
        update public.recipes
        set archived_at = coalesce(archived_at, now()), updated_at = now()
        where id = ${input.id}::uuid
        returning id`;
      if (!updated) throw new HttpError(404, "Receita não encontrada.");
      return response.status(200).json({ id: updated.id });
    }

    if (body.action === "restore_recipe") {
      const input = parseBody(z.object({ id: z.string().uuid() }), body, "Receita inválida.");
      const [updated] = await sql`
        update public.recipes
        set archived_at = null, updated_at = now()
        where id = ${input.id}::uuid
        returning id`;
      if (!updated) throw new HttpError(404, "Receita não encontrada.");
      return response.status(200).json({ id: updated.id });
    }

    if (body.action === "save_movement") {
      const input = parseBody(movementSchema, body, "Confira a movimentação de estoque.");
      const [saved] = await sql`
        select public.apply_inventory_movement(
          ${input.ingredient_id}::uuid,
          ${input.direction},
          ${input.movement_type},
          ${input.quantity},
          ${input.reason},
          ${userId}
        ) as id`;
      return response.status(200).json({ id: saved.id });
    }

    throw new HttpError(400, "Ação de cadastro não reconhecida.");
  } catch (error) {
    return sendStoreError(response, error);
  }
}
