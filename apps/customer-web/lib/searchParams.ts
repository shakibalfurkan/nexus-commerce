export type PageSearchParams = Record<
  string,
  string | string[] | undefined
>;

export function firstSearchParam(
  value: string | string[] | undefined,
): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export function hasSearchFlag(
  params: PageSearchParams,
  key: string,
  expected = "success",
): boolean {
  const value = firstSearchParam(params[key]);
  return value === expected || value === "1" || value === "true";
}
