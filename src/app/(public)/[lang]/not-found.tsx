import { NotFoundView } from "@/components/guest/NotFoundView";

/** 公开页内 notFound() 的兜底（页框由 [lang]/layout 提供） */
export default function NotFound() {
  return <NotFoundView />;
}
