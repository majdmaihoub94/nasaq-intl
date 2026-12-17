import { cn } from "cn";

export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-8 max-md:h-10 w-full min-w-0 appearance-none rounded-lg border border-input bg-card bg-[url('/chevron.svg')] bg-[length:16px] bg-[right_8px_center] bg-no-repeat pr-7 pl-2.5 text-base md:text-sm",
        "disabled:opacity-50 aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}
