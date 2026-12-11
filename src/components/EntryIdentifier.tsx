import { useState } from "react";

/** Share the stable identifier, never a deployment-specific URL. */
export function EntryIdentifier({
  value,
  kind = "کلاس",
}: {
  value: string;
  kind?: "مدرسه" | "کلاس";
}) {
  const [message, setMessage] = useState("");
  return (
    <div className="text-sm space-y-1" data-testid="entry-identifier">
      <p>
        شناسهٔ {kind}:{" "}
        <b dir="ltr" className="font-mono select-all break-all">
          {value}
        </b>
      </p>
      <button
        type="button"
        className="text-cyan-600 underline"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(value);
            setMessage("شناسه کپی شد.");
          } catch {
            setMessage("کپی خودکار ممکن نشد؛ شناسه را انتخاب و کپی کنید.");
          }
        }}
      >
        کپی شناسهٔ {kind}
      </button>
      {message && (
        <p role="status" className="text-xs">
          {message}
        </p>
      )}
    </div>
  );
}
