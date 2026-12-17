const zone = "Asia/Dubai";
const date = new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short", year: "numeric" });
const dateTime = new Intl.DateTimeFormat("en-GB", { timeZone: zone, day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
const number = new Intl.NumberFormat("en");
const usd = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const formatDate = (value: Date) => date.format(value);
export const formatDateTime = (value: Date) => dateTime.format(value);
export const formatNumber = (value: number) => number.format(value);
export const formatUsd = (value: number) => (value > 0 && value < 0.01 ? "under $0.01" : usd.format(value));
export const personName = (name: string | null | undefined, email: string | null | undefined) => name ?? email ?? "Unknown";
export const count = (n: number, one: string, many = `${one}s`) => `${formatNumber(n)} ${n === 1 ? one : many}`;
