import { buttonClass } from "@/components/styles";
import { signOut } from "./actions";

export function SignOut({ className = "" }: { className?: string }) {
  return (
    <form action={signOut} className={`grid ${className}`}>
      <button type="submit" className={buttonClass.outline}>
        Sair
      </button>
    </form>
  );
}
