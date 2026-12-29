import type { CreateProductInput } from '../../src/modules/products/schemas.js';

/**
 * A made-up catalogue. The brands are the ones the app has sections for; the
 * models, prices and specifications are invented and describe no real phone.
 */
export interface SamplePhone {
  product: CreateProductInput;
  hue: number;
  lenses: number;
}

type Tier = 'entry' | 'middle' | 'top';

const TIERS: Record<Tier, { lenses: number; specs: CreateProductInput['specs'] }> = {
  entry: {
    lenses: 1,
    specs: {
      screenSize: '6.5 inch',
      screenTechnology: 'IPS LCD',
      screenFeature: '90 Hz',
      rearCamera: '50 MP',
      rearVideo: '1080p 30 fps',
      frontCamera: '8 MP',
      frontVideo: '1080p 30 fps',
      ram: '4 GB',
      rom: '128 GB',
      battery: '5000 mAh',
      charger: '18 W',
      network: '4G',
      wifi: 'Wi-Fi 5',
      bluetooth: '5.1',
      gps: 'GPS, GLONASS',
      waterproof: 'IP52',
      audio: 'Mono speaker, 3.5 mm jack',
    },
  },
  middle: {
    lenses: 2,
    specs: {
      screenSize: '6.6 inch',
      screenTechnology: 'AMOLED',
      screenFeature: '120 Hz, HDR',
      rearCamera: '50 MP + 12 MP',
      rearVideo: '4K 30 fps',
      frontCamera: '16 MP',
      frontVideo: '1080p 60 fps',
      ram: '8 GB',
      rom: '256 GB',
      battery: '5000 mAh',
      charger: '45 W',
      network: '5G',
      wifi: 'Wi-Fi 6',
      bluetooth: '5.3',
      gps: 'GPS, GLONASS, Galileo',
      waterproof: 'IP67',
      audio: 'Stereo speakers',
    },
  },
  top: {
    lenses: 3,
    specs: {
      screenSize: '6.8 inch',
      screenTechnology: 'LTPO AMOLED',
      screenFeature: '1-120 Hz, always-on display',
      rearCamera: '50 MP + 48 MP + 12 MP',
      rearVideo: '4K 120 fps',
      frontCamera: '24 MP',
      frontVideo: '4K 60 fps',
      ram: '12 GB',
      rom: '512 GB',
      battery: '5200 mAh',
      charger: '80 W, wireless 25 W',
      network: '5G',
      wifi: 'Wi-Fi 7',
      bluetooth: '6.0',
      gps: 'GPS, GLONASS, Galileo, BeiDou',
      waterproof: 'IP68',
      audio: 'Stereo speakers, spatial audio',
    },
  },
};

function phone(
  name: string,
  brand: string,
  tier: Tier,
  price: number,
  stock: number,
  hue: number,
  originalPrice?: number,
): SamplePhone {
  const { lenses, specs } = TIERS[tier];
  const operatingSystem = brand === 'iPhone' ? 'iOS' : 'Android';
  return {
    product: {
      name,
      brand,
      price,
      originalPrice,
      stock,
      specs: { ...specs, chipset: `Demo Chip ${tier}`, operatingSystem },
    },
    hue,
    lenses,
  };
}

/** Another storage size of a phone in the catalogue. */
function version(of: SamplePhone, rom: string, price: number, stock: number): SamplePhone {
  const { product } = of;
  const name = `${product.name} ${rom}`;
  const specs = { ...product.specs, rom };
  return {
    ...of,
    product: { ...product, name, price, originalPrice: undefined, stock, versionName: rom, specs },
  };
}

function withVersions(
  first: SamplePhone,
  ...others: [rom: string, price: number, stock: number][]
) {
  const { product } = first;
  const versionName = product.specs?.rom;
  const main = { ...first, product: { ...product, model: product.name, versionName } };
  return [...others.map((other) => version(main, ...other)), main];
}

export const catalogue: SamplePhone[] = [
  phone('Nokia Demo Classic', 'Nokia', 'entry', 1_990_000, 40, 215),
  phone('Realme Demo Go', 'Realme', 'entry', 3_290_000, 35, 48),
  phone('Vivo Demo Air', 'Vivo', 'middle', 7_490_000, 18, 190),
  phone('OPPO Demo Lite', 'OPPO', 'entry', 3_990_000, 30, 150),
  phone('OPPO Demo Plus', 'OPPO', 'middle', 8_990_000, 22, 128),
  phone('OPPO Demo Fold', 'OPPO', 'top', 34_990_000, 4, 95),
  phone('Xiaomi Demo Lite', 'Xiaomi', 'entry', 3_490_000, 50, 28),
  phone('Xiaomi Demo Plus', 'Xiaomi', 'middle', 8_490_000, 26, 14, 9_490_000),
  phone('Xiaomi Demo Ultra', 'Xiaomi', 'top', 24_990_000, 0, 2),
  phone('Samsung Demo Lite', 'Samsung', 'entry', 4_290_000, 45, 240),
  phone('Samsung Demo Plus', 'Samsung', 'middle', 10_990_000, 20, 262),
  ...withVersions(phone('Samsung Demo Ultra', 'Samsung', 'top', 29_990_000, 9, 280, 33_990_000), [
    '1 TB',
    37_990_000,
    5,
  ]),
  phone('iPhone Demo Mini', 'iPhone', 'middle', 14_990_000, 15, 330, 16_990_000),
  ...withVersions(
    phone('iPhone Demo', 'iPhone', 'middle', 21_990_000, 17, 345),
    ['512 GB', 27_990_000, 6],
    ['1 TB', 32_990_000, 0],
  ),
  phone('iPhone Demo Max', 'iPhone', 'top', 35_990_000, 3, 305),
];
