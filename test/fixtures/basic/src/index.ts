// Barrel / entry point: everything exported here counts as used.
export { reExported } from "./c";

export function entryFn(): number {
  return 3;
}
