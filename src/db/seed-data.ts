// Starting data taken from docs/SPEC.md. Prices can be changed in the database afterwards.

export const seedLocation = {
  name: "尖沙咀",
  address: "18/F, One Humphrey's, 1-2A Humphrey's Avenue, Tsim Sha Tsui (TST MTR Exit A2)",
  timezone: "Asia/Hong_Kong",
  openMinute: 11 * 60,
  closeMinute: 20 * 60,
  slotMinutes: 30,
  bookingWindowDays: 14,
};

export const seedServices = [
  { durationMinutes: 30, area: "肩頸", firstPrice: 250, singlePrice: 280, pack5Price: 1225, pack10Price: 2150, sortOrder: 1 },
  { durationMinutes: 45, area: "肩頸", firstPrice: 350, singlePrice: 380, pack5Price: 1650, pack10Price: 2900, sortOrder: 2 },
  { durationMinutes: 60, area: "全身", firstPrice: 600, singlePrice: 650, pack5Price: 2825, pack10Price: 5000, sortOrder: 3 },
  { durationMinutes: 90, area: "全身", firstPrice: 800, singlePrice: 850, pack5Price: 3700, pack10Price: 6550, sortOrder: 4 },
];
