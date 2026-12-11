import { EntryIdentifier } from "../../../components/EntryIdentifier";
import { isStaticTransportActive } from "../../../utils/api";
import type { School } from "../../../types";

export function SchoolLink({
  school,
}: {
  school: School;
  onUpdated: (school: School) => void;
}) {
  return (
    <div className="space-y-1">
      <EntryIdentifier kind="مدرسه" value={school.slug} />
      {isStaticTransportActive() && (
        <p className="text-xs text-amber-600">
          حالت محلی: ورود با این شناسه روی دستگاه دیگر به اتصال همهٔ دستگاه‌ها به
          سرور مشترک نیاز دارد.
        </p>
      )}
    </div>
  );
}
