import type { ModuleKey } from './constants';

export interface Profile {
  id: string;
  full_name: string;
  email: string | null;
  role: 'owner' | 'employee';
  active: boolean;
  modules: ModuleKey[];
  can_view_payroll: boolean;
  allow_negative_stock: boolean;
  created_at: string;
}

export interface Category { id: string; name: string; description: string | null }

export interface Supplier {
  id: string; name: string; trade_name: string | null; document: string | null; phone: string | null;
  email: string | null; contact_name: string | null; address: string | null; notes: string | null; active: boolean;
}

export interface Product {
  id: string;
  name: string;
  kind: 'ingrediente' | 'embalagem' | 'produto_acabado' | 'mercadoria';
  category_id: string | null;
  unit: string;
  current_qty: number;
  /** quanto do saldo está na vitrine; o restante (current_qty - showcase_qty) está no estoque */
  showcase_qty: number;
  min_qty: number;
  avg_cost: number;
  sale_price: number | null;
  supplier_id: string | null;
  expiry_date: string | null;
  storage_location: string | null;
  sku: string | null;
  ncm: string | null;
  image_path: string | null;
  /** do que é feito — aparece no cardápio */
  description: string | null;
  /** escolhido para os destaques do cardápio */
  featured: boolean;
  active: boolean;
  created_at: string;
  product_categories?: { name: string } | null;
  suppliers?: { name: string } | null;
}

export interface StockMovement {
  id: string; product_id: string; movement_type: string; quantity: number; unit_cost: number; balance_after: number;
  reference_type: string | null; reference_id: string | null; notes: string | null; created_at: string;
  products?: { name: string; unit: string } | null;
}

export interface FinancialCategory { id: string; name: string; type: 'receita' | 'despesa'; in_result: boolean; is_system: boolean; active: boolean }

export interface FinancialTransaction {
  id: string; type: 'receita' | 'despesa'; category_id: string; description: string; amount: number;
  competence_date: string; due_date: string | null; status: 'pendente' | 'pago' | 'cancelado'; paid_at: string | null;
  payment_method: string | null; source_type: string; source_id: string | null; counterparty: string | null;
  is_confidential: boolean; attachment_path: string | null; notes: string | null; cancel_reason: string | null;
  created_at: string; financial_categories?: { name: string } | null;
}

export interface Purchase {
  id: string; purchase_number: number; supplier_id: string | null; purchase_date: string; invoice_number: string | null;
  invoice_key: string | null; payment_method: string; due_date: string | null; is_paid: boolean; paid_at: string | null;
  freight: number; discount: number; items_total: number; total: number; status: 'rascunho' | 'confirmada' | 'cancelada';
  attachment_path: string | null; notes: string | null; cancel_reason: string | null; created_at: string;
  suppliers?: { name: string } | null;
}

export interface PurchaseItem {
  id: string; purchase_id: string; product_id: string; quantity: number; unit_cost: number; total: number; notes: string | null;
  products?: { name: string; unit: string } | null;
}

export interface Sale {
  id: string; sale_number: number; sale_date: string; origin: string; customer_name: string | null; customer_phone: string | null;
  delivery_date: string | null; payment_method: string; subtotal: number; discount: number; total: number; returned_amount: number;
  is_paid: boolean; due_date: string | null; status: string; fair_id: string | null; stock_from_fair: boolean; notes: string | null;
  cancel_reason: string | null; created_at: string; fairs?: { name: string } | null;
}

export interface SaleItem {
  id: string; sale_id: string; product_id: string; quantity: number; unit_price: number; discount: number; total: number;
  unit_cost: number; returned_qty: number; products?: { name: string; unit: string } | null;
}

export interface Recipe {
  id: string; name: string; product_id: string; yield_qty: number; prep_time_minutes: number | null; responsible: string | null;
  instructions: string | null; active: boolean; products?: { name: string; unit: string } | null;
}

export interface RecipeItem {
  id: string; recipe_id: string; ingredient_id: string; quantity: number; notes: string | null;
  products?: { name: string; unit: string; avg_cost: number; current_qty: number } | null;
}

export interface ProductionOrder {
  id: string; order_number: number; production_date: string; responsible: string | null; status: string; notes: string | null;
  completed_at: string | null; cancel_reason: string | null; created_at: string;
  production_items?: ProductionItem[];
}

export interface ProductionItem {
  id: string; order_id: string; recipe_id: string; product_id: string; planned_qty: number; produced_qty: number;
  total_cost: number; unit_cost: number; notes: string | null;
  products?: { name: string; unit: string } | null; recipes?: { name: string; yield_qty: number } | null;
}

export interface WasteRecord {
  id: string; product_id: string; quantity: number; unit: string; reason: string; reason_detail: string | null; waste_date: string;
  responsible: string | null; unit_cost: number; estimated_loss: number; source_type: string; status: string; reverse_reason: string | null;
  created_at: string; products?: { name: string } | null;
}

export interface Fair {
  id: string; name: string; location: string | null; fair_date: string; start_time: string | null; end_time: string | null;
  responsible: string | null; expected_expenses: number; status: string; notes: string | null; closing_summary: FairResult | null;
  closed_at: string | null; created_at: string;
}

export interface FairProduct {
  id: string; fair_id: string; product_id: string; qty_sent: number; dispatched_qty: number; unit_cost: number; sale_price: number;
  qty_returned: number; qty_lost: number; qty_damaged: number; products?: { name: string; unit: string; current_qty: number; avg_cost: number } | null;
}

export interface FairSale {
  id: string; fair_id: string; sale_id: string; product_id: string; quantity: number; unit_price: number; total: number;
  payment_method: string; sold_at: string; cancelled: boolean; products?: { name: string; unit: string } | null;
  sales?: { sale_number: number } | null;
}

export interface FairExpense {
  id: string; fair_id: string; category: string; description: string | null; amount: number; expense_date: string;
  payment_method: string; is_paid: boolean; status: string;
}

export interface FairResult {
  fair_id: string; name: string; location: string | null; fair_date: string; status: string; responsible: string | null;
  expected_expenses: number; total_sent: number; total_sold: number; total_returned: number; total_lost: number;
  revenue: number; expenses: number; cmv: number; loss_cost: number; profit: number; margin: number | null;
}

export interface Invoice {
  id: string; direction: 'entrada' | 'saida'; model: string; number: string | null; series: string | null; access_key: string | null;
  issue_date: string | null; supplier_id: string | null; customer_name: string | null; customer_document: string | null;
  amount: number; status: string; purchase_id: string | null; sale_id: string | null; xml_path: string | null; pdf_path: string | null;
  provider: string | null; provider_message: string | null; authorized_at: string | null; notes: string | null; created_at: string;
  suppliers?: { name: string } | null;
}

export interface Employee {
  id: string; name: string; role_title: string | null; admission_date: string | null; termination_date: string | null;
  salary: number; contract_type: string; status: string; document: string | null; phone: string | null; email: string | null;
  pix_key: string | null; notes: string | null;
}

export interface PayrollRecord {
  id: string; employee_id: string; reference_month: string; type: string; description: string | null; amount: number;
  payment_date: string | null; payment_method: string | null; status: string; receipt_path: string | null; notes: string | null;
  cancel_reason: string | null; created_at: string; employees?: { name: string } | null;
}

export interface AuditLog {
  id: number; table_name: string; record_id: string | null; action: string; old_data: Record<string, unknown> | null;
  new_data: Record<string, unknown> | null; user_email: string | null; created_at: string;
}
