export type ServicePrices = {
  firstPrice: number;
  singlePrice: number;
  pack5Price: number;
  pack10Price: number;
};

export const PACK5_MAX_DISCOUNT = 0.15;
export const PACK10_MAX_DISCOUNT = 0.25;

/** Price of one session paid on its own. New clients get the first-visit price. */
export function sessionPrice(service: ServicePrices, isFirstVisit: boolean): number {
  return isFirstVisit ? service.firstPrice : service.singlePrice;
}

export function packPrice(service: ServicePrices, sessions: 5 | 10): number {
  return sessions === 5 ? service.pack5Price : service.pack10Price;
}

export function packPricePerSession(service: ServicePrices, sessions: 5 | 10): number {
  return packPrice(service, sessions) / sessions;
}

/** Discount of a pack against the single price, as a fraction (0.13 = 13% off). */
export function packDiscount(service: ServicePrices, sessions: 5 | 10): number {
  return 1 - packPricePerSession(service, sessions) / service.singlePrice;
}

/**
 * Checks the pricing rule: a 5-session pack may be at most 15% off the single
 * price and a 10-session pack at most 25% off. Returns the problems found.
 */
export function packDiscountProblems(service: ServicePrices): string[] {
  const problems: string[] = [];
  const d5 = packDiscount(service, 5);
  const d10 = packDiscount(service, 10);
  // A tiny tolerance keeps an exact 25.0% from failing on floating point rounding.
  if (d5 > PACK5_MAX_DISCOUNT + 1e-9) problems.push("5-session pack discount is more than 15%");
  if (d10 > PACK10_MAX_DISCOUNT + 1e-9) problems.push("10-session pack discount is more than 25%");
  if (d5 < 0) problems.push("5-session pack costs more per session than a single session");
  if (d10 < 0) problems.push("10-session pack costs more per session than a single session");
  return problems;
}
