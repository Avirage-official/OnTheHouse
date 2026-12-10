export default function Flash({ ok, err }: { ok?: string; err?: string }) {
  if (!ok && !err) return null;
  return (
    <p className={err ? "notice bad" : "notice good"} role={err ? "alert" : "status"}>
      {err ?? ok}
    </p>
  );
}
