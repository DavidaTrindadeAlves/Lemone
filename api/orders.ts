import { z } from "zod";
import { authenticate, ensureMethod, getDatabase, HttpError, sendError } from "../server/api.js";
import type { ApiRequest, ApiResponse } from "../server/api.js";

const paymentStatuses = ["pending", "partial", "paid", "not_informed"] as const;
const productionStatuses = ["to_do", "in_progress", "ready", "delivered", "cancelled"] as const;
const deliveryTimeSchema = z.string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/)
  .transform((value) => value.slice(0, 5))
  .nullable();
const itemSchema = z.object({
  product_name: z.string().trim().min(1).max(200),
  quantity: z.number().int().positive(),
  unit_price: z.number().finite().nonnegative().nullable(),
  item_payment_status: z.enum(paymentStatuses),
});
const saveSchema = z.object({
  id: z.string().uuid().nullable().optional(),
  customer_name: z.string().trim().max(200).nullable(),
  customer_phone: z.string().trim().max(50).nullable(),
  order_date: z.iso.date(),
  delivery_date: z.iso.date().nullable(),
  delivery_time: deliveryTimeSchema,
  delivery_period: z.string().trim().max(60).nullable(),
  notes: z.string().trim().max(5000).nullable(),
  production_status: z.enum(productionStatuses),
  payment_status: z.enum(paymentStatuses),
  total_amount: z.number().finite().nonnegative().nullable(),
  needs_confirmation: z.boolean(),
  items: z.array(itemSchema).min(1).max(100),
  payment_amount: z.number().finite().positive().nullable(),
  payment_date: z.iso.date(),
  payment_method: z.string().trim().max(100).nullable(),
  payment_note: z.string().trim().max(1000).nullable(),
});
const statusSchema = z.object({ production_status: z.enum(productionStatuses) });

function finiteAmount(value: unknown): number | null {
  if (value == null || value === "") return null;
  const amount = typeof value === "number" ? value : Number(value);
  return Number.isFinite(amount) ? amount : null;
}

export default async function handler(request: ApiRequest, response: ApiResponse) {
  try {
    ensureMethod(request, ["GET", "POST", "PATCH", "DELETE"]);
    const userId = await authenticate(request);
    const sql = getDatabase();

    if (request.method === "GET") {
      const rows = await sql`
        select
          orders.id,
          orders.seed_key,
          orders.customer_name,
          orders.customer_phone,
          orders.order_date::text as order_date,
          orders.delivery_date::text as delivery_date,
          to_char(orders.delivery_time, 'HH24:MI') as delivery_time,
          orders.delivery_period,
          orders.notes,
          orders.production_status,
          orders.payment_status,
          orders.total_amount,
          orders.needs_confirmation,
          orders.created_by,
          orders.created_at,
          orders.updated_at,
          profiles.name as creator_name,
          coalesce((
            select json_agg(json_build_object(
              'id', item.id,
              'product_id', item.product_id,
              'product_name', item.product_name,
              'quantity', item.quantity,
              'unit_price', item.unit_price,
              'item_payment_status', item.item_payment_status
            ) order by item.created_at, item.id)
            from public.order_items item
            where item.order_id = orders.id
          ), '[]'::json) as items,
          coalesce((
            select json_agg(json_build_object(
              'id', payment.id,
              'amount', payment.amount,
              'payment_date', payment.payment_date,
              'payment_method', payment.payment_method,
              'notes', payment.notes
            ) order by payment.payment_date, payment.created_at)
            from public.payments payment
            where payment.order_id = orders.id
          ), '[]'::json) as payments
        from public.orders
        left join public.profiles on profiles.id = orders.created_by
        order by orders.delivery_date nulls last, orders.delivery_time nulls last, orders.created_at desc`;
      const orders = rows.map((order) => ({
        ...order,
        total_amount: finiteAmount(order.total_amount),
        items: order.items.map((item: Record<string, unknown>) => ({
          ...item,
          unit_price: finiteAmount(item.unit_price),
        })),
        payments: order.payments.map((payment: Record<string, unknown>) => ({
          ...payment,
          amount: finiteAmount(payment.amount),
        })),
      }));
      return response.status(200).json({ orders });
    }

    if (request.method === "POST") {
      const input = saveSchema.safeParse(request.body);
      if (!input.success) throw new HttpError(400, "Confira os dados da encomenda e tente novamente.");
      const order = input.data;
      const [saved] = await sql`
        select public.save_order(
          ${order.id ?? null}::uuid,
          ${userId},
          ${order.customer_name},
          ${order.customer_phone},
          ${order.order_date}::date,
          ${order.delivery_date}::date,
          ${order.delivery_time}::time,
          ${order.delivery_period},
          ${order.notes},
          ${order.production_status},
          ${order.payment_status},
          ${order.total_amount},
          ${order.needs_confirmation},
          ${JSON.stringify(order.items)}::jsonb,
          ${order.payment_amount},
          ${order.payment_date}::date,
          ${order.payment_method},
          ${order.payment_note}
        ) as id`;
      return response.status(200).json({ id: saved.id });
    }

    const orderId = z.string().uuid().safeParse(request.query.id);
    if (!orderId.success) throw new HttpError(400, "Identificador de encomenda inválido.");

    if (request.method === "PATCH") {
      const input = statusSchema.safeParse(request.body);
      if (!input.success) throw new HttpError(400, "Situação de produção inválida.");
      const [updated] = await sql`
        update public.orders
        set production_status = ${input.data.production_status}, updated_at = now()
        where id = ${orderId.data}::uuid
        returning id`;
      if (!updated) throw new HttpError(404, "Encomenda não encontrada.");
      return response.status(200).json({ ok: true });
    }

    const [deleted] = await sql`
      delete from public.orders where id = ${orderId.data}::uuid returning id`;
    if (!deleted) throw new HttpError(404, "Encomenda não encontrada.");
    return response.status(200).json({ ok: true });
  } catch (error) {
    return sendError(response, error);
  }
}
