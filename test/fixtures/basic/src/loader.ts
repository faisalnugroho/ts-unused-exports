async function load(): Promise<number> {
  const m = await import("./dyn");
  return m.dynFn();
}

void load();
