import { cn } from "cn";

export function NativeSelect({ className, ...props }: React.ComponentProps<"select">) {
  return (
    <select
      className={cn(
        "h-9 max-md:h-10 w-full min-w-0 appearance-none rounded-xl border border-input/80 bg-white/85 shadow-xs bg-[url('/chevron.svg')] bg-[length:16px] bg-[right_10px_center] bg-no-repeat pe-8 ps-3 rtl:bg-[left_10px_center] text-base md:text-sm",
        "disabled:opacity-50 aria-invalid:border-destructive",
        className,
      )}
      {...props}
    />
  );
}
