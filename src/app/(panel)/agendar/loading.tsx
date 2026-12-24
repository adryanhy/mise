import { Loading, Skeleton } from "@/components/skeleton";

export default function BookingLoading() {
  return (
    <Loading label="Carregando o agendamento">
      <Skeleton className="h-11 w-3/4" />
      {["h-13", "h-32", "h-12", "h-12"].map((height, index) => (
        <div key={index} className="mt-6">
          <Skeleton className="h-4 w-24" />
          <Skeleton className={`mt-2 ${height}`} />
        </div>
      ))}
    </Loading>
  );
}
