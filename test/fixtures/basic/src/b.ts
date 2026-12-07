import { UsedClass, UsedEnum, usedConst, usedFn } from "./a";
import type { UsedIface, UsedType } from "./a";

function run(): string {
  const iface: UsedIface = { x: usedConst };
  const t: UsedType = "hello";
  const e = UsedEnum.A;
  const c = new UsedClass();
  return `${usedFn()}${iface.x}${t}${e}${c.greet()}`;
}

console.log(run());
