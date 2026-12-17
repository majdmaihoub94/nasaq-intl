import { Empty } from "@/components/app/page";

export default function NotFound() {
  return <Empty title="Nothing here" action={{ href: "/today", label: "Go to Today" }}>This page does not exist, or the item was removed.</Empty>;
}
