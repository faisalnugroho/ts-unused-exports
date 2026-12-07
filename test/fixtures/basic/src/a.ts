// A mix of used and unused exports of every kind.
export function usedFn(): number {
  return 1;
}

export function unusedFn(): number {
  return 2;
}

export const usedConst = 1;
export const unusedConst = 2;

export interface UsedIface {
  x: number;
}

export interface UnusedIface {
  y: number;
}

export type UsedType = string;
export type UnusedType = number;

export enum UsedEnum {
  A = "a",
}

export enum UnusedEnum {
  B = "b",
}

export class UsedClass {
  greet(): string {
    return "hi";
  }
}

export class UnusedClass {
  greet(): string {
    return "bye";
  }
}
