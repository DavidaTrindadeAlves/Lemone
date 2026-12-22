export type ProductionStatus = "to_do" | "in_progress" | "ready" | "delivered" | "cancelled";
export type PaymentStatus = "pending" | "partial" | "paid" | "not_informed";
export type ViewName = "Início" | "Encomendas" | "Calendário" | "Produção" | "Receitas do dia" | "Cardápio" | "Receitas" | "Ingredientes" | "Estoque" | "Financeiro";

export interface OrderItem {
  id?: string;
  product_id?: string | null;
  product_name: string;
  quantity: number;
  unit_price: number | null;
  item_payment_status: PaymentStatus;
}

export interface OrderDraftItem extends Omit<OrderItem, "unit_price"> {
  unit_price: string;
}

export interface Payment {
  id: string;
  amount: number | null;
  payment_date: string;
  payment_method: string | null;
  notes: string | null;
}

export interface Order {
  id: string;
  seed_key: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  order_date: string;
  delivery_date: string | null;
  delivery_time: string | null;
  delivery_period: string | null;
  notes: string | null;
  production_status: ProductionStatus;
  payment_status: PaymentStatus;
  total_amount: number | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  needs_confirmation: boolean;
  items: OrderItem[];
  payments: Payment[];
  creator_name?: string;
}

export interface OrderDraft {
  customer_name: string;
  customer_phone: string;
  order_date: string;
  delivery_date: string;
  delivery_time: string;
  delivery_period: string;
  notes: string;
  production_status: ProductionStatus;
  payment_status: PaymentStatus;
  total_amount: string;
  needs_confirmation: boolean;
  items: OrderDraftItem[];
  payment_amount: string;
  payment_method: string;
  payment_note: string;
}
