import { Loading, Skeleton } from "@/components/skeleton";
import { groupClass } from "./list";

export default function ClinicLoading() {
  return (
    <Loading label="Carregando a clínica">
      <Skeleton className="h-11 w-3/5" />
      <div className={`mt-6 ${groupClass}`}>
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex min-h-14 items-center px-[16px]">
            {/* Another color, to show over the group. */}
            <Skeleton className="h-4 w-1/2 bg-line!" />
          </div>
        ))}
      </div>
    </Loading>
  );
}
