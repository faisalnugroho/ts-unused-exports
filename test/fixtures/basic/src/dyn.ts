// Dynamic import counts as usage of every export of the target module
// (namespace-level treatment — see README limitations).
export function dynFn(): number {
  return 1;
}
