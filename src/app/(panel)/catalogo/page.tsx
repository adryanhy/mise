import type { Metadata } from "next";
import Link from "next/link";
import { formatCents } from "@/lib/money";
import { getCurrentStore, requireUser } from "@/server/auth";
import { listProducts, type CatalogProduct } from "@/server/catalog/products";
import { getStoreSettings } from "@/server/store/settings";
import { ActiveToggle } from "./active-toggle";
import { primaryClass, secondaryClass } from "./styles";

export const metadata: Metadata = { title: "Catálogo | Mise" };

export default async function CatalogPage({
  searchParams,
}: PageProps<"/catalogo">) {
  const { id } = await requireUser();
  // The layout explains that the access is not granted yet.
  if (!(await getCurrentStore())) return null;
  const [products, { deliveryFeeCents }, { salvo }] = await Promise.all([
    listProducts(id),
    getStoreSettings(id),
    searchParams,
  ]);
  const needsFee =
    deliveryFeeCents === null &&
    products.some(({ allowsDelivery }) => allowsDelivery);

  return (
    <>
      <h1 className="text-2xl font-semibold">Catálogo</h1>
      <p role="status" className="mt-2 text-sm font-medium text-green-800">
        {salvo ? "Produto salvo." : null}
      </p>
      {needsFee && (
        <p className="mt-4 rounded-lg border border-amber-700 bg-amber-50 p-4 text-base">
          Configure a taxa de entrega. Até lá, o bot oferece só retirada.{" "}
          <Link href="/configuracoes" className="underline">
            Configurar a taxa
          </Link>
        </p>
      )}
      {products.length === 0 && (
        <p className="mt-4 text-base">
          Seu catálogo está vazio. Adicione o primeiro produto, com preço e
          antecedência, para começar a vender.
        </p>
      )}
      <Link href="/catalogo/novo" className={`mt-4 ${primaryClass}`}>
        Adicionar produto
      </Link>
      {products.length > 0 && (
        <ul className="mt-6 space-y-4">
          {products.map((product) => (
            <ProductItem key={product.id} product={product} />
          ))}
        </ul>
      )}
    </>
  );
}

function ProductItem({ product }: { product: CatalogProduct }) {
  return (
    <li className="rounded-lg border border-neutral-300 p-4">
      <h2 className="text-lg font-semibold wrap-break-word">{product.name}</h2>
      {!product.active && (
        <p className="text-sm font-medium text-red-700">Desativado</p>
      )}
      <p className="mt-1 text-base">{priceOf(product)}</p>
      <p className="text-sm text-neutral-700">
        Antecedência (dias): {product.leadDays} · Aceita entrega:{" "}
        {product.allowsDelivery ? "sim" : "não"} · Peso na agenda:{" "}
        {product.agendaWeight}
      </p>
      <div className="mt-3 flex flex-wrap items-start gap-3">
        <Link
          href={`/catalogo/${product.id}`}
          aria-label={`Editar ${product.name}`}
          className={secondaryClass}
        >
          Editar
        </Link>
        <ActiveToggle
          id={product.id}
          name={product.name}
          active={product.active}
          updatedAt={product.updatedAt.toISOString()}
        />
      </div>
    </li>
  );
}

/** The variants come ordered by price. */
function priceOf({ variants }: CatalogProduct): string {
  const [cheapest] = variants;
  if (!cheapest) return "Sem preço";
  const price = `R$ ${formatCents(cheapest.priceCents)}`;
  return variants.length === 1
    ? price
    : `${variants.length} variações, a partir de ${price}`;
}
