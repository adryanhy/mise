import Link from "next/link";

export default function ProductNotFound() {
  return (
    <>
      <h1 className="text-2xl font-semibold">Produto não encontrado</h1>
      <p className="mt-2 text-base">
        <Link href="/catalogo" className="underline">
          Voltar ao catálogo
        </Link>
      </p>
    </>
  );
}
