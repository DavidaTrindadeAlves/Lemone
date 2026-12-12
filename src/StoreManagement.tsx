import { useCallback, useEffect, useMemo, useState } from "react";
import type { FormEvent } from "react";
import {
  Archive, ArrowDownLeft, ArrowRight, ArrowUpRight, BookOpen, Boxes, Check,
  CircleAlert, Clock3, Copy, Package, Pencil, Plus, RefreshCw, Search, Wheat, X,
} from "lucide-react";
import { apiRequest } from "./lib/api";
import { MEASURE_UNITS } from "./store-types";
import type {
  InventoryMovement, MeasureUnit, StoreData, StoreIngredient,
  StoreProduct, StoreRecipe, StoreViewName,
} from "./store-types";

type TokenGetter = () => Promise<string | null>;

interface StoreManagementProps {
  view: StoreViewName;
  getToken: TokenGetter;
  onError: (message: string) => void;
  onNotify: (message: string) => void;
}

interface ProductDraft {
  id: string | null;
  name: string;
  category: string;
  description: string;
  image_url: string;
  sale_price: string;
  is_active: boolean;
}

interface IngredientDraft {
  id: string | null;
  name: string;
  category: string;
  unit: MeasureUnit;
  package_quantity: string;
  package_unit: MeasureUnit;
  purchase_price: string;
  supplier: string;
  last_purchase_at: string;
  notes: string;
  minimum_quantity: string;
}

interface RecipeLineDraft {
  ingredient_id: string;
  quantity: string;
  unit: MeasureUnit;
}

interface RecipeDraft {
  id: string | null;
  product_id: string;
  yield_quantity: string;
  yield_unit: string;
  ingredients: RecipeLineDraft[];
}

type Editor =
  | { kind: "product"; draft: ProductDraft }
  | { kind: "ingredient"; draft: IngredientDraft }
  | { kind: "recipe"; draft: RecipeDraft }
  | null;

const EMPTY_DATA: StoreData = { products: [], ingredients: [], recipes: [], movements: [] };
const EMPTY_PRODUCT: ProductDraft = {
  id: null, name: "", category: "", description: "", image_url: "", sale_price: "", is_active: true,
};
const EMPTY_INGREDIENT: IngredientDraft = {
  id: null, name: "", category: "", unit: "unidade", package_quantity: "", package_unit: "unidade",
  purchase_price: "", supplier: "", last_purchase_at: "", notes: "", minimum_quantity: "",
};

function valueNumber(value: unknown): number | null {
  if (value == null || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function numberText(value: unknown): string {
  const parsed = valueNumber(value);
  return parsed == null ? "" : String(parsed);
}

function moneyText(value: unknown): string {
  const parsed = valueNumber(value);
  return parsed == null
    ? "Sem preço"
    : new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(parsed);
}

function quantityText(value: unknown, unit: string): string {
  const parsed = valueNumber(value);
  if (parsed == null) return unit ? `0 ${unit}` : "0";
  const formatted = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 4 }).format(parsed);
  return unit ? `${formatted} ${unit}` : formatted;
}

function nullableValue(value: string): string | null {
  return value.trim() || null;
}

function compatibleUnits(left: MeasureUnit, right: MeasureUnit): boolean {
  if (left === right) return true;
  const mass = new Set<MeasureUnit>(["g", "kg"]);
  const volume = new Set<MeasureUnit>(["ml", "l"]);
  return (mass.has(left) && mass.has(right)) || (volume.has(left) && volume.has(right));
}

function recipeStatus(recipe: StoreRecipe | undefined): { label: string; tone: string } {
  if (!recipe) return { label: "Receita não cadastrada", tone: "missing" };
  if (!recipe.ingredients.length) return { label: "Incompleta", tone: "warning" };
  if (recipe.ingredients.some((line) => !compatibleUnits(line.unit, line.ingredient_unit))) {
    return { label: "Unidades pendentes", tone: "warning" };
  }
  if (valueNumber(recipe.yield_quantity) == null || !recipe.yield_unit) {
    return { label: "Rendimento pendente", tone: "warning" };
  }
  return { label: "Completa", tone: "complete" };
}

function formatMovementType(movement: InventoryMovement): string {
  if (movement.movement_type === "waste") return "Perda";
  if (movement.movement_type === "purchase") return "Compra";
  if (movement.movement_type === "production") return "Produção";
  if (movement.movement_type === "reservation") return "Reserva";
  if (movement.movement_type === "release") return "Liberação";
  return movement.movement_type === "adjustment" ? "Ajuste" : "Movimentação manual";
}

function dateTime(value: string): string {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Data indisponível"
    : new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(date);
}

export function StoreManagement({ view, getToken, onError, onNotify }: StoreManagementProps) {
  const [data, setData] = useState<StoreData>(EMPTY_DATA);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [query, setQuery] = useState("");
  const [editor, setEditor] = useState<Editor>(null);
  const [movement, setMovement] = useState({
    ingredient_id: "", direction: "in" as "in" | "out", movement_type: "manual" as "manual" | "waste" | "adjustment",
    quantity: "", reason: "",
  });
  const [expandedHistory, setExpandedHistory] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const result = await apiRequest<StoreData>(getToken, "/api/store");
      setData(result);
      onError("");
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível carregar os dados da loja.");
    } finally {
      setLoading(false);
    }
  }, [getToken, onError]);

  useEffect(() => {
    void load();
    const intervalId = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 10_000);
    return () => window.clearInterval(intervalId);
  }, [load]);

  const activeProducts = useMemo(() => data.products.filter((product) => product.is_active), [data.products]);
  const recipesByProduct = useMemo(() => new Map(data.recipes.map((recipe) => [recipe.product_id, recipe])), [data.recipes]);
  const filteredProducts = useMemo(() => data.products.filter((product) => {
    const search = `${product.name} ${product.category ?? ""} ${product.description ?? ""}`.toLocaleLowerCase("pt-BR");
    return search.includes(query.toLocaleLowerCase("pt-BR"));
  }), [data.products, query]);
  const filteredIngredients = useMemo(() => data.ingredients.filter((ingredient) => {
    const search = `${ingredient.name} ${ingredient.category ?? ""} ${ingredient.supplier ?? ""}`.toLocaleLowerCase("pt-BR");
    return search.includes(query.toLocaleLowerCase("pt-BR"));
  }), [data.ingredients, query]);

  async function sendAction<T>(payload: Record<string, unknown>): Promise<T> {
    return apiRequest<T>(getToken, "/api/store", { method: "POST", body: JSON.stringify(payload) });
  }

  function editProduct(product?: StoreProduct) {
    setEditor({
      kind: "product",
      draft: product ? {
        id: product.id,
        name: product.name,
        category: product.category ?? "",
        description: product.description ?? "",
        image_url: product.image_url ?? "",
        sale_price: numberText(product.sale_price),
        is_active: product.is_active,
      } : { ...EMPTY_PRODUCT },
    });
  }

  function editIngredient(ingredient?: StoreIngredient) {
    setEditor({
      kind: "ingredient",
      draft: ingredient ? {
        id: ingredient.id,
        name: ingredient.name,
        category: ingredient.category ?? "",
        unit: ingredient.unit,
        package_quantity: numberText(ingredient.package_quantity),
        package_unit: ingredient.package_unit ?? ingredient.unit,
        purchase_price: numberText(ingredient.purchase_price),
        supplier: ingredient.supplier ?? "",
        last_purchase_at: ingredient.last_purchase_at ?? "",
        notes: ingredient.notes ?? "",
        minimum_quantity: numberText(ingredient.minimum_quantity),
      } : { ...EMPTY_INGREDIENT },
    });
  }

  function editRecipe(recipe?: StoreRecipe, duplicate = false, productId = "") {
    const value: RecipeDraft = recipe ? {
      id: duplicate ? null : recipe.id,
      product_id: duplicate ? productId : recipe.product_id,
      yield_quantity: numberText(recipe.yield_quantity),
      yield_unit: recipe.yield_unit ?? "",
      ingredients: recipe.ingredients.map((line) => ({
        ingredient_id: line.ingredient_id,
        quantity: numberText(line.quantity),
        unit: line.unit,
      })),
    } : {
      id: null,
      product_id: productId,
      yield_quantity: "",
      yield_unit: "",
      ingredients: [{ ingredient_id: "", quantity: "", unit: "unidade" }],
    };
    setEditor({ kind: "recipe", draft: value });
  }

  async function saveProduct(draft: ProductDraft, message?: string) {
    const price = draft.sale_price.trim() ? Number(draft.sale_price) : null;
    if (price != null && (!Number.isFinite(price) || price < 0)) throw new Error("Informe um preço válido.");
    await sendAction({
      action: "save_product",
      id: draft.id,
      name: draft.name.trim(),
      category: nullableValue(draft.category),
      description: nullableValue(draft.description),
      image_url: nullableValue(draft.image_url),
      sale_price: price,
      is_active: draft.is_active,
    });
    onNotify(message ?? (draft.id ? "Produto atualizado." : "Produto cadastrado."));
  }

  async function toggleProduct(product: StoreProduct) {
    setSaving(true);
    onError("");
    try {
      await saveProduct({
        id: product.id,
        name: product.name,
        category: product.category ?? "",
        description: product.description ?? "",
        image_url: product.image_url ?? "",
        sale_price: numberText(product.sale_price),
        is_active: !product.is_active,
      }, product.is_active ? "Produto desativado." : "Produto ativado.");
      await load();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível atualizar o produto.");
    } finally {
      setSaving(false);
    }
  }

  async function saveIngredient(draft: IngredientDraft) {
    const packageQuantity = draft.package_quantity.trim() ? Number(draft.package_quantity) : null;
    const purchasePrice = draft.purchase_price.trim() ? Number(draft.purchase_price) : null;
    const minimum = draft.minimum_quantity.trim() ? Number(draft.minimum_quantity) : null;
    if (packageQuantity != null && (!Number.isFinite(packageQuantity) || packageQuantity <= 0)) {
      throw new Error("Informe uma quantidade válida para a embalagem.");
    }
    if (purchasePrice != null && (!Number.isFinite(purchasePrice) || purchasePrice < 0)) {
      throw new Error("Informe um preço de compra válido.");
    }
    if (minimum != null && (!Number.isFinite(minimum) || minimum < 0)) throw new Error("Informe um estoque mínimo válido.");
    await sendAction({
      action: "save_ingredient",
      id: draft.id,
      name: draft.name.trim(),
      category: nullableValue(draft.category),
      unit: draft.unit,
      package_quantity: packageQuantity,
      package_unit: packageQuantity == null ? null : draft.package_unit,
      purchase_price: purchasePrice,
      supplier: nullableValue(draft.supplier),
      last_purchase_at: draft.last_purchase_at || null,
      notes: nullableValue(draft.notes),
      minimum_quantity: minimum,
    });
    onNotify(draft.id ? "Ingrediente atualizado." : "Ingrediente cadastrado.");
  }

  async function saveRecipe(draft: RecipeDraft) {
    if (!draft.product_id) throw new Error("Selecione o produto desta receita.");
    const yieldQuantity = draft.yield_quantity.trim() ? Number(draft.yield_quantity) : null;
    if (yieldQuantity != null && (!Number.isFinite(yieldQuantity) || yieldQuantity <= 0)) {
      throw new Error("Informe um rendimento maior que zero.");
    }
    if ((yieldQuantity == null) !== !draft.yield_unit.trim()) {
      throw new Error("Informe o rendimento e a unidade juntos, ou deixe ambos vazios.");
    }
    const incompleteLine = draft.ingredients.some((line) => {
      const hasAnyValue = Boolean(line.ingredient_id || line.quantity);
      return hasAnyValue && (!line.ingredient_id || !line.quantity.trim() || Number(line.quantity) <= 0);
    });
    if (incompleteLine) throw new Error("Complete ou remova as linhas de ingredientes incompletas.");
    const ingredients = draft.ingredients.filter((line) => line.ingredient_id).map((line) => ({
      ingredient_id: line.ingredient_id,
      quantity: Number(line.quantity),
      unit: line.unit,
    }));
    await sendAction({
      action: "save_recipe",
      id: draft.id,
      product_id: draft.product_id,
      yield_quantity: yieldQuantity,
      yield_unit: yieldQuantity == null ? null : draft.yield_unit.trim(),
      ingredients,
    });
    onNotify(draft.id ? "Nova versão da receita salva." : "Receita cadastrada.");
  }

  async function submitEditor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editor) return;
    setSaving(true);
    onError("");
    try {
      if (editor.kind === "product") await saveProduct(editor.draft);
      else if (editor.kind === "ingredient") await saveIngredient(editor.draft);
      else await saveRecipe(editor.draft);
      setEditor(null);
      await load();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível salvar as alterações.");
    } finally {
      setSaving(false);
    }
  }

  async function addMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const quantity = Number(movement.quantity);
    const invalidQuantity = !Number.isFinite(quantity)
      || (movement.movement_type === "adjustment" ? quantity < 0 : quantity <= 0);
    if (!movement.ingredient_id || invalidQuantity || !movement.reason.trim()) {
      onError("Informe o ingrediente, uma quantidade válida e o motivo da movimentação.");
      return;
    }
    setSaving(true);
    onError("");
    try {
      await sendAction({
        action: "save_movement",
        ingredient_id: movement.ingredient_id,
        direction: movement.direction,
        movement_type: movement.movement_type,
        quantity,
        reason: movement.reason.trim(),
      });
      setMovement((current) => ({ ...current, quantity: "", reason: "" }));
      onNotify("Estoque atualizado e movimentação registrada.");
      await load();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível atualizar o estoque.");
    } finally {
      setSaving(false);
    }
  }

  async function archiveRecipe(recipe: StoreRecipe) {
    if (!window.confirm(`Arquivar a receita de ${recipe.product_name}? O histórico será mantido.`)) return;
    setSaving(true);
    onError("");
    try {
      await sendAction({ action: "archive_recipe", id: recipe.id });
      onNotify("Receita arquivada.");
      await load();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível arquivar a receita.");
    } finally {
      setSaving(false);
    }
  }

  async function restoreRecipe(recipe: StoreRecipe) {
    setSaving(true);
    onError("");
    try {
      await sendAction({ action: "restore_recipe", id: recipe.id });
      onNotify("Receita restaurada.");
      await load();
    } catch (error) {
      onError(error instanceof Error ? error.message : "Não foi possível restaurar a receita.");
    } finally {
      setSaving(false);
    }
  }

  const page = {
    Cardápio: { eyebrow: "PRODUTOS DA LEMONÊ", title: "Cardápio", description: "Cadastre produtos, preços e imagens sem exigir uma receita." },
    Receitas: { eyebrow: "FICHAS DE PRODUÇÃO", title: "Receitas", description: "Organize ingredientes, rendimento e versões de cada receita." },
    Ingredientes: { eyebrow: "CADASTRO DA DESPENSA", title: "Ingredientes", description: "Gerencie unidades, embalagens, fornecedores e estoque mínimo." },
    Estoque: { eyebrow: "SALDO E MOVIMENTAÇÕES", title: "Estoque", description: "Registre entradas, saídas e perdas com histórico auditável." },
  }[view];

  return (
    <div className="store-page">
      <header className="page-heading">
        <div><span className="eyebrow">{page.eyebrow}</span><h1>{page.title}</h1><p>{page.description}</p></div>
        <button className="store-refresh" onClick={() => void load()} disabled={loading} aria-label="Atualizar dados"><RefreshCw size={16} /> Atualizar</button>
      </header>
      {loading && <div className="store-loading"><span className="spinner" /> Carregando dados da loja...</div>}
      {!loading && view === "Cardápio" && (
        <section className="panel store-panel">
          <div className="section-heading">
            <div><span className="eyebrow">CATÁLOGO DE VENDAS</span><h2>{data.products.length} produtos</h2></div>
            <button className="primary-button" onClick={() => editProduct()}><Plus size={16} /> Novo produto</button>
          </div>
          <label className="store-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar produto ou categoria" /></label>
          {filteredProducts.length ? <div className="store-product-grid">{filteredProducts.map((product) => {
            const recipe = recipesByProduct.get(product.id);
            const status = recipeStatus(recipe);
            return <article className={`store-product-card ${!product.is_active ? "store-inactive" : ""}`} key={product.id}>
              {product.image_url ? <img src={product.image_url} alt={product.name} loading="lazy" /> : <div className="store-product-placeholder"><Package size={23} /></div>}
              <div className="store-card-body">
                <div className="store-card-title"><h3>{product.name}</h3><span className={`store-badge ${product.is_active ? "complete" : "muted"}`}>{product.is_active ? "Ativo" : "Inativo"}</span></div>
                <span className="store-product-category">{product.category || "Sem categoria"}</span>
                {product.description && <p>{product.description}</p>}
                <div className="store-product-meta"><b>{moneyText(product.sale_price)}</b><span className={`store-badge ${status.tone}`}>{status.label}</span></div>
                <div className="store-card-actions">
                  <button className="soft-button" onClick={() => editProduct(product)}><Pencil size={14} /> Editar</button>
                  <button className="soft-button" onClick={() => void toggleProduct(product)} disabled={saving}>
                    {product.is_active ? <X size={14} /> : <Check size={14} />}{product.is_active ? "Desativar" : "Ativar"}
                  </button>
                </div>
              </div>
            </article>;
          })}</div> : <EmptyState title="Nenhum produto encontrado" detail="Cadastre seu primeiro produto ou ajuste a busca." />}
        </section>
      )}
      {!loading && view === "Receitas" && (
        <div className="store-section-stack">
          <section className="panel store-panel">
            <div className="section-heading"><div><span className="eyebrow">PRODUTOS SEM FICHA</span><h2>Receitas pendentes</h2></div><span className="heading-count">{activeProducts.filter((product) => !recipesByProduct.has(product.id)).length}</span></div>
            {activeProducts.filter((product) => !recipesByProduct.has(product.id)).length
              ? <div className="store-pending-products">{activeProducts.filter((product) => !recipesByProduct.has(product.id)).map((product) => <div key={product.id}><span><BookOpen size={16} />{product.name}</span><button className="soft-button" onClick={() => editRecipe(undefined, false, product.id)}><Plus size={14} /> Criar receita</button></div>)}</div>
              : <p className="store-muted">Todos os produtos ativos têm uma receita associada.</p>}
          </section>
          <section className="panel store-panel">
            <div className="section-heading"><div><span className="eyebrow">RECEITAS CADASTRADAS</span><h2>{data.recipes.length} receitas</h2></div><button className="primary-button" onClick={() => editRecipe()} disabled={!activeProducts.some((product) => !recipesByProduct.has(product.id))}><Plus size={16} /> Nova receita</button></div>
            <div className="store-recipe-list">{data.recipes.map((recipe) => {
              const status = recipeStatus(recipe);
              const expanded = expandedHistory === recipe.id;
              return <article className={`store-recipe-card ${recipe.archived_at ? "store-inactive" : ""}`} key={recipe.id}>
                <div className="store-recipe-head">
                  <div><h3>{recipe.product_name}</h3><span className={`store-badge ${status.tone}`}>{recipe.archived_at ? "Arquivada" : status.label}</span></div>
                  <span className="store-version">Versão {recipe.version}</span>
                </div>
                {recipe.yield_quantity != null && recipe.yield_unit && <p className="store-yield">Rendimento: {quantityText(recipe.yield_quantity, recipe.yield_unit)}</p>}
                {recipe.ingredients.length ? <ul className="store-recipe-ingredients">{recipe.ingredients.map((line) => <li key={line.id}><span>{line.ingredient_name}</span><b>{quantityText(line.quantity, line.unit)}</b>{!compatibleUnits(line.unit, line.ingredient_unit) && <i title={`Estoque controlado em ${line.ingredient_unit}; conversão não informada.`}>Unidade pendente</i>}</li>)}</ul> : <p className="store-muted">Nenhum ingrediente cadastrado.</p>}
                <div className="store-card-actions">
                  <button className="soft-button" onClick={() => editRecipe(recipe)}><Pencil size={14} /> Editar</button>
                  <button className="soft-button" onClick={() => setExpandedHistory(expanded ? null : recipe.id)}><Clock3 size={14} /> {expanded ? "Ocultar histórico" : "Histórico"}</button>
                  <button className="soft-button" onClick={() => editRecipe(recipe, true)}><Copy size={14} /> Duplicar</button>
                  {!recipe.archived_at
                    ? <button className="soft-button" onClick={() => void archiveRecipe(recipe)} disabled={saving}><Archive size={14} /> Arquivar</button>
                    : <button className="soft-button" onClick={() => void restoreRecipe(recipe)} disabled={saving}><Check size={14} /> Restaurar</button>}
                </div>
                {expanded && <div className="store-history">{recipe.history.map((version) => <details key={version.version}><summary>Versão {version.version} · {dateTime(version.created_at)}</summary><p>Rendimento: {version.yield_quantity == null ? "pendente" : quantityText(version.yield_quantity, version.yield_unit ?? "")}</p><ul>{version.ingredients.map((line) => <li key={`${version.version}-${line.ingredient_id}`}>{line.ingredient_name}: {quantityText(line.quantity, line.unit)}</li>)}</ul></details>)}</div>}
              </article>;
            })}</div>
          </section>
        </div>
      )}
      {!loading && view === "Ingredientes" && (
        <section className="panel store-panel">
          <div className="section-heading"><div><span className="eyebrow">INGREDIENTES E INSUMOS</span><h2>{data.ingredients.length} ingredientes</h2></div><button className="primary-button" onClick={() => editIngredient()}><Plus size={16} /> Novo ingrediente</button></div>
          <label className="store-search"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Buscar ingrediente, categoria ou fornecedor" /></label>
          {filteredIngredients.length ? <div className="store-table-wrap"><table className="store-table"><thead><tr><th>INGREDIENTE</th><th>UNIDADE</th><th>ESTOQUE</th><th>EMBALAGEM</th><th>COMPRA / FORNECEDOR</th><th></th></tr></thead><tbody>{filteredIngredients.map((ingredient) => <tr key={ingredient.id}>
            <td><b>{ingredient.name}</b><small>{ingredient.category || "Sem categoria"}</small></td>
            <td>{ingredient.unit}</td>
            <td>{valueNumber(ingredient.on_hand) == null ? "Não contado" : quantityText(ingredient.on_hand, ingredient.unit)}<small>Mínimo: {ingredient.minimum_quantity == null ? "Não definido" : quantityText(ingredient.minimum_quantity, ingredient.unit)}</small></td>
            <td>{ingredient.package_quantity == null ? "Não informado" : quantityText(ingredient.package_quantity, ingredient.package_unit ?? ingredient.unit)}</td>
            <td>{moneyText(ingredient.purchase_price)}<small>{ingredient.supplier || "Fornecedor não informado"}</small></td>
            <td><button className="icon-button" title={`Editar ${ingredient.name}`} onClick={() => editIngredient(ingredient)}><Pencil size={15} /></button></td>
          </tr>)}</tbody></table></div> : <EmptyState title="Nenhum ingrediente encontrado" detail="Cadastre os ingredientes usados nas receitas." />}
        </section>
      )}
      {!loading && view === "Estoque" && (
        <div className="store-section-stack">
          <section className="panel store-panel">
            <div className="section-heading"><div><span className="eyebrow">MOVIMENTAÇÃO MANUAL</span><h2>Atualizar saldo</h2></div><span className="store-icon-circle"><Boxes size={18} /></span></div>
            {data.ingredients.length ? <form className="store-movement-form" onSubmit={(event) => void addMovement(event)}>
              <label>Ingrediente<select value={movement.ingredient_id} onChange={(event) => setMovement((current) => ({ ...current, ingredient_id: event.target.value }))} required><option value="">Selecione</option>{data.ingredients.map((ingredient) => <option key={ingredient.id} value={ingredient.id}>{ingredient.name} · {ingredient.unit}</option>)}</select></label>
              <label>Tipo<select value={`${movement.movement_type}:${movement.direction}`} onChange={(event) => { const [movement_type, direction] = event.target.value.split(":") as [typeof movement.movement_type, typeof movement.direction]; setMovement((current) => ({ ...current, movement_type, direction })); }}><option value="manual:in">Entrada</option><option value="manual:out">Saída manual</option><option value="waste:out">Perda / desperdício</option><option value="adjustment:in">Contagem / definir saldo</option></select></label>
              <label>{movement.movement_type === "adjustment" ? "Saldo contado" : "Quantidade"}<input type="number" min={movement.movement_type === "adjustment" ? "0" : "0.0001"} step="0.0001" value={movement.quantity} onChange={(event) => setMovement((current) => ({ ...current, quantity: event.target.value }))} required /></label>
              <label>Motivo<input value={movement.reason} onChange={(event) => setMovement((current) => ({ ...current, reason: event.target.value }))} maxLength={500} placeholder="Ex.: compra, uso ou contagem" required /></label>
              <button className="primary-button" type="submit" disabled={saving}>{saving ? "Salvando..." : "Registrar movimentação"} <ArrowRight size={15} /></button>
            </form> : <EmptyState title="Cadastre os ingredientes primeiro" detail="Depois de criar ingredientes, você poderá registrar entradas e saídas." />}
          </section>
          <section className="panel store-panel">
            <div className="section-heading"><div><span className="eyebrow">SALDO DISPONÍVEL</span><h2>Visão do estoque</h2></div><span className="store-icon-circle"><Wheat size={18} /></span></div>
            <p className="store-form-hint">O saldo reservado será atualizado automaticamente após a integração das receitas completas com as encomendas.</p>
            {data.ingredients.length ? <div className="store-stock-list">{data.ingredients.map((ingredient) => {
              const onHand = valueNumber(ingredient.on_hand);
              const reserved = valueNumber(ingredient.reserved_quantity) ?? 0;
              const minimum = valueNumber(ingredient.minimum_quantity);
              const available = onHand == null ? null : onHand - reserved;
              const state = onHand == null ? "Contagem necessária" : onHand <= 0 ? "Sem estoque" : (available ?? 0) <= 0 ? "Crítico" : minimum == null ? "Mínimo pendente" : onHand <= minimum ? "Estoque baixo" : "Suficiente";
              const tone = onHand == null || onHand <= 0 || (available ?? 0) <= 0 ? "missing" : minimum == null || onHand <= minimum ? "warning" : "complete";
              return <article className="store-stock-row" key={ingredient.id}>
                <div className="store-stock-name"><b>{ingredient.name}</b><span>{state}</span></div>
                <div><small>Atual</small><b>{onHand == null ? "Não contado" : quantityText(onHand, ingredient.unit)}</b></div>
                <div><small>Reservado</small><b>{quantityText(reserved, ingredient.unit)}</b></div>
                <div><small>Disponível</small><b>{available == null ? "—" : quantityText(available, ingredient.unit)}</b></div>
                <div><small>Mínimo</small><b>{minimum == null ? "Não definido" : quantityText(minimum, ingredient.unit)}</b></div>
                <span className={`store-badge ${tone}`}>{state}</span>
              </article>;
            })}</div> : <EmptyState title="Estoque vazio" detail="Os saldos aparecem aqui quando os ingredientes forem cadastrados." />}
          </section>
          <section className="panel store-panel">
            <div className="section-heading"><div><span className="eyebrow">AUDITORIA</span><h2>Movimentações recentes</h2></div><span className="heading-count">{data.movements.length}</span></div>
            {data.movements.length ? <div className="store-movement-list">{data.movements.map((item) => <MovementRow key={item.id} movement={item} />)}</div> : <EmptyState title="Ainda sem movimentações" detail="Entradas e saídas registradas ficarão disponíveis neste histórico." />}
          </section>
        </div>
      )}
      {editor && <EditorModal
        editor={editor}
        data={data}
        getToken={getToken}
        saving={saving}
        onClose={() => setEditor(null)}
        onSubmit={submitEditor}
        onProductChange={(draft) => setEditor({ kind: "product", draft })}
        onIngredientChange={(draft) => setEditor({ kind: "ingredient", draft })}
        onRecipeChange={(draft) => setEditor({ kind: "recipe", draft })}
        onCreateIngredient={(ingredient) => {
          if (editor.kind === "recipe") {
            setEditor({
              kind: "recipe",
              draft: {
                ...editor.draft,
                ingredients: [...editor.draft.ingredients, {
                  ingredient_id: ingredient.id,
                  quantity: "",
                  unit: ingredient.unit,
                }],
              },
            });
          }
          void load();
        }}
      />}
    </div>
  );
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="store-empty"><CircleAlert size={20} /><b>{title}</b><span>{detail}</span></div>;
}

function MovementRow({ movement }: { movement: InventoryMovement }) {
  const incoming = movement.direction === "in";
  return <div className="store-movement-row">
    <span className={`store-movement-icon ${incoming ? "incoming" : "outgoing"}`}>{incoming ? <ArrowDownLeft size={16} /> : <ArrowUpRight size={16} />}</span>
    <div className="store-movement-main"><b>{movement.ingredient_name}</b><span>{formatMovementType(movement)} · {movement.reason}</span></div>
    <b className={incoming ? "store-incoming" : "store-outgoing"}>{incoming ? "+" : "−"}{quantityText(movement.quantity, movement.unit)}</b>
    <time>{dateTime(movement.created_at)}</time>
  </div>;
}

function EditorModal({
  editor, data, getToken, saving, onClose, onSubmit, onProductChange, onIngredientChange,
  onRecipeChange, onCreateIngredient,
}: {
  editor: Exclude<Editor, null>;
  data: StoreData;
  getToken: TokenGetter;
  saving: boolean;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onProductChange: (draft: ProductDraft) => void;
  onIngredientChange: (draft: IngredientDraft) => void;
  onRecipeChange: (draft: RecipeDraft) => void;
  onCreateIngredient: (ingredient: { id: string; name: string; unit: MeasureUnit }) => void;
}) {
  const [quickIngredient, setQuickIngredient] = useState<{ name: string; unit: MeasureUnit } | null>(null);
  const [quickSaving, setQuickSaving] = useState(false);
  const [quickError, setQuickError] = useState("");

  async function createQuickIngredient() {
    if (!quickIngredient) return;
    if (!quickIngredient.name.trim()) {
      setQuickError("Informe o nome do ingrediente.");
      return;
    }
    setQuickSaving(true);
    setQuickError("");
    try {
      const response = await apiRequest<{ id: string }>(
        getToken,
        "/api/store",
        { method: "POST", body: JSON.stringify({
          action: "save_ingredient",
          id: null,
          name: quickIngredient.name.trim(),
          category: null,
          unit: quickIngredient.unit,
          package_quantity: null,
          package_unit: null,
          purchase_price: null,
          supplier: null,
          last_purchase_at: null,
          notes: null,
          minimum_quantity: null,
        }) },
      );
      onCreateIngredient({ id: response.id, name: quickIngredient.name.trim(), unit: quickIngredient.unit });
      setQuickIngredient(null);
    } catch (error) {
      setQuickError(error instanceof Error ? error.message : "Não foi possível cadastrar o ingrediente.");
    } finally {
      setQuickSaving(false);
    }
  }

  const title = editor.kind === "product"
    ? editor.draft.id ? "Editar produto" : "Novo produto"
    : editor.kind === "ingredient"
      ? editor.draft.id ? "Editar ingrediente" : "Novo ingrediente"
      : editor.draft.id ? "Editar receita" : "Nova receita";

  return <div className="store-modal-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="store-modal" role="dialog" aria-modal="true" aria-labelledby="store-modal-title">
      <header className="store-modal-head"><div><span className="eyebrow">LEMONÊ · GESTÃO DA LOJA</span><h2 id="store-modal-title">{title}</h2></div><button className="icon-button" onClick={onClose} aria-label="Fechar"><X size={19} /></button></header>
      <form onSubmit={onSubmit}>
        <div className="store-modal-body">
          {editor.kind === "product" && <ProductEditor draft={editor.draft} onChange={onProductChange} />}
          {editor.kind === "ingredient" && <IngredientEditor draft={editor.draft} onChange={onIngredientChange} />}
          {editor.kind === "recipe" && <RecipeEditor
            draft={editor.draft}
            data={data}
            onChange={onRecipeChange}
            onStartQuickIngredient={() => setQuickIngredient({ name: "", unit: "unidade" })}
          />}
          {quickIngredient && editor.kind === "recipe" && <div className="store-quick-ingredient">
            <div className="section-heading"><b>Novo ingrediente</b><button type="button" className="icon-button" onClick={() => setQuickIngredient(null)} aria-label="Fechar"><X size={15} /></button></div>
            <label>Nome<input value={quickIngredient.name} onChange={(event) => setQuickIngredient({ ...quickIngredient, name: event.target.value })} maxLength={200} required /></label>
            <label>Unidade de estoque<select value={quickIngredient.unit} onChange={(event) => setQuickIngredient({ ...quickIngredient, unit: event.target.value as MeasureUnit })}>{MEASURE_UNITS.map((unit) => <option key={unit.value} value={unit.value}>{unit.label}</option>)}</select></label>
            {quickError && <p className="store-inline-error">{quickError}</p>}
            <button className="soft-button" type="button" onClick={() => void createQuickIngredient()} disabled={quickSaving}>{quickSaving ? "Salvando..." : "Cadastrar ingrediente"}</button>
          </div>}
        </div>
        <footer className="store-modal-footer"><button type="button" className="secondary-button" onClick={onClose}>Cancelar</button><button type="submit" className="primary-button" disabled={saving || Boolean(quickIngredient)}>{saving ? "Salvando..." : "Salvar" } <Check size={15} /></button></footer>
      </form>
    </section>
  </div>;
}

function ProductEditor({ draft, onChange }: { draft: ProductDraft; onChange: (draft: ProductDraft) => void }) {
  return <div className="store-form-grid">
    <label className="store-field-wide">Nome do produto<input value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} maxLength={200} required /></label>
    <label>Categoria<input value={draft.category} onChange={(event) => onChange({ ...draft, category: event.target.value })} maxLength={100} placeholder="Ex.: Tortas" /></label>
    <label>Preço de venda<input type="number" min="0" step="0.01" value={draft.sale_price} onChange={(event) => onChange({ ...draft, sale_price: event.target.value })} placeholder="Não informado" /></label>
    <label className="store-field-wide">Foto (URL)<input type="url" value={draft.image_url} onChange={(event) => onChange({ ...draft, image_url: event.target.value })} placeholder="https://..." /></label>
    <label className="store-field-wide">Descrição<textarea rows={3} value={draft.description} onChange={(event) => onChange({ ...draft, description: event.target.value })} maxLength={2000} /></label>
    <label className="store-check-field"><input type="checkbox" checked={draft.is_active} onChange={(event) => onChange({ ...draft, is_active: event.target.checked })} /> Produto ativo no cardápio</label>
  </div>;
}

function IngredientEditor({ draft, onChange }: { draft: IngredientDraft; onChange: (draft: IngredientDraft) => void }) {
  return <div className="store-form-grid">
    <label className="store-field-wide">Nome do ingrediente<input value={draft.name} onChange={(event) => onChange({ ...draft, name: event.target.value })} maxLength={200} required /></label>
    <label>Categoria<input value={draft.category} onChange={(event) => onChange({ ...draft, category: event.target.value })} maxLength={100} /></label>
    <label>Unidade principal<select value={draft.unit} onChange={(event) => onChange({ ...draft, unit: event.target.value as MeasureUnit })}>{MEASURE_UNITS.map((unit) => <option key={unit.value} value={unit.value}>{unit.label}</option>)}</select></label>
    <label>Estoque mínimo<input type="number" min="0" step="0.0001" value={draft.minimum_quantity} onChange={(event) => onChange({ ...draft, minimum_quantity: event.target.value })} placeholder="Não informado" /></label>
    <div className="store-field-group"><label>Quantidade por embalagem<input type="number" min="0.0001" step="0.0001" value={draft.package_quantity} onChange={(event) => onChange({ ...draft, package_quantity: event.target.value })} placeholder="Opcional" /></label><label>Unidade da embalagem<select value={draft.package_unit} onChange={(event) => onChange({ ...draft, package_unit: event.target.value as MeasureUnit })}>{MEASURE_UNITS.map((unit) => <option key={unit.value} value={unit.value}>{unit.label}</option>)}</select></label></div>
    <label>Preço de compra<input type="number" min="0" step="0.01" value={draft.purchase_price} onChange={(event) => onChange({ ...draft, purchase_price: event.target.value })} placeholder="Opcional" /></label>
    <label>Fornecedor<input value={draft.supplier} onChange={(event) => onChange({ ...draft, supplier: event.target.value })} maxLength={200} /></label>
    <label>Última compra<input type="date" value={draft.last_purchase_at} onChange={(event) => onChange({ ...draft, last_purchase_at: event.target.value })} /></label>
    <label className="store-field-wide">Observações<textarea rows={3} value={draft.notes} onChange={(event) => onChange({ ...draft, notes: event.target.value })} maxLength={2000} /></label>
    <p className="store-form-hint store-field-wide">O saldo não é editado aqui. Registre a contagem inicial e as movimentações em Estoque para manter o histórico correto.</p>
  </div>;
}

function RecipeEditor({
  draft, data, onChange, onStartQuickIngredient,
}: {
  draft: RecipeDraft;
  data: StoreData;
  onChange: (draft: RecipeDraft) => void;
  onStartQuickIngredient: () => void;
}) {
  const availableProducts = data.products.filter((product) => product.is_active && (
    !product.recipe_id || product.recipe_id === draft.id || product.id === draft.product_id
  ));
  const ingredientLines = draft.ingredients;
  function updateLine(index: number, patch: Partial<RecipeLineDraft>) {
    onChange({ ...draft, ingredients: ingredientLines.map((line, currentIndex) => currentIndex === index ? { ...line, ...patch } : line) });
  }
  return <div className="store-form-grid">
    <label className="store-field-wide">Produto<select value={draft.product_id} onChange={(event) => onChange({ ...draft, product_id: event.target.value })} required>
      <option value="">Selecione um produto</option>{availableProducts.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}
    </select></label>
    <div className="store-field-group store-field-wide">
      <label>Rendimento<input type="number" min="0.0001" step="0.0001" value={draft.yield_quantity} onChange={(event) => onChange({ ...draft, yield_quantity: event.target.value })} placeholder="Pendente" /></label>
      <label>Unidade do rendimento<input value={draft.yield_unit} onChange={(event) => onChange({ ...draft, yield_unit: event.target.value })} maxLength={80} placeholder="Ex.: tortas, porções" /></label>
    </div>
    <div className="store-recipe-line-editor store-field-wide">
      <div className="store-recipe-editor-head"><b>Ingredientes</b><button type="button" className="soft-button" onClick={onStartQuickIngredient}><Plus size={14} /> Novo ingrediente</button></div>
      {ingredientLines.map((line, index) => {
        const selected = data.ingredients.find((ingredient) => ingredient.id === line.ingredient_id);
        return <div className="store-recipe-input-row" key={`recipe-line-${index}`}>
          <select aria-label="Ingrediente" value={line.ingredient_id} onChange={(event) => {
            const ingredient = data.ingredients.find((item) => item.id === event.target.value);
            updateLine(index, { ingredient_id: event.target.value, unit: ingredient?.unit ?? line.unit });
          }}><option value="">Selecione ingrediente</option>{data.ingredients.map((ingredient) => <option key={ingredient.id} value={ingredient.id}>{ingredient.name}</option>)}</select>
          <input aria-label="Quantidade" type="number" min="0.0001" step="0.0001" value={line.quantity} onChange={(event) => updateLine(index, { quantity: event.target.value })} placeholder="Quantidade" />
          <select aria-label="Unidade usada na receita" value={line.unit} onChange={(event) => updateLine(index, { unit: event.target.value as MeasureUnit })}>{MEASURE_UNITS.map((unit) => <option key={unit.value} value={unit.value}>{unit.label}</option>)}</select>
          <button type="button" className="icon-button" aria-label="Remover ingrediente" onClick={() => onChange({ ...draft, ingredients: ingredientLines.filter((_, currentIndex) => currentIndex !== index) })}><X size={15} /></button>
          {selected && !compatibleUnits(line.unit, selected.unit) && <small className="store-unit-warning">Estoque em {selected.unit}; essa unidade não será convertida automaticamente.</small>}
        </div>;
      })}
      <button type="button" className="add-store-line" onClick={() => onChange({ ...draft, ingredients: [...ingredientLines, { ingredient_id: "", quantity: "", unit: "unidade" }] })}><Plus size={14} /> Adicionar ingrediente</button>
    </div>
    <p className="store-form-hint store-field-wide">Receitas incompletas podem ser salvas. Sem rendimento ou unidade compatível, o consumo não será estimado.</p>
  </div>;
}
