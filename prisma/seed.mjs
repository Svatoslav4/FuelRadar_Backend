// Seeds an admin user and demo data. Safe to run repeatedly (upserts).
// Run: pnpm db:seed   (needs ADMIN_EMAIL and ADMIN_PASSWORD in .env; SEED_DEMO=true adds demo stations)
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcrypt';

const prisma = new PrismaClient();

const networks = [
  { name: 'OKKO', slug: 'okko' },
  { name: 'WOG', slug: 'wog' },
  { name: 'SOCAR', slug: 'socar' },
  { name: 'UPG', slug: 'upg' },
  { name: 'KLO', slug: 'klo' },
];

// Demo stations around Kyiv. Names, addresses and prices are placeholders, not real data.
const demoStations = [
  { slug: 'okko', name: 'Демо АЗС 1', address: 'Демо-адреса 1', lat: 50.4501, lng: 30.5234 },
  { slug: 'wog', name: 'Демо АЗС 2', address: 'Демо-адреса 2', lat: 50.4547, lng: 30.5038 },
  { slug: 'socar', name: 'Демо АЗС 3', address: 'Демо-адреса 3', lat: 50.4386, lng: 30.5427 },
  { slug: 'upg', name: 'Демо АЗС 4', address: 'Демо-адреса 4', lat: 50.4651, lng: 30.6018 },
  { slug: 'klo', name: 'Демо АЗС 5', address: 'Демо-адреса 5', lat: 50.4012, lng: 30.4991 },
];

const basePrices = {
  GASOLINE_92: 52.5,
  GASOLINE_95: 55.9,
  GASOLINE_95_PLUS: 58.4,
  DIESEL: 54.3,
  LPG: 33.9,
};

async function seedAdmin() {
  const email = process.env.ADMIN_EMAIL?.toLowerCase().trim();
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) {
    console.log('ADMIN_EMAIL / ADMIN_PASSWORD not set — skipping admin user');
    return;
  }

  const passwordHash = await bcrypt.hash(password, 12);

  await prisma.user.upsert({
    where: { email },
    update: { role: 'ADMIN' },
    create: { email, passwordHash, role: 'ADMIN', firstname: 'Admin' },
  });

  console.log(`Admin user ready: ${email}`);
}

async function seedDemoData() {
  const networkIds = {};

  for (const network of networks) {
    const saved = await prisma.network.upsert({
      where: { slug: network.slug },
      update: {},
      create: network,
    });
    networkIds[network.slug] = saved.id;
  }

  for (const [index, demo] of demoStations.entries()) {
    const existing = await prisma.station.findFirst({ where: { name: demo.name } });
    if (existing) continue;

    const station = await prisma.station.create({
      data: {
        name: demo.name,
        address: demo.address,
        city: 'Київ',
        region: 'Київська',
        latitude: demo.lat,
        longitude: demo.lng,
        networkId: networkIds[demo.slug],
      },
    });

    const now = new Date();
    await prisma.fuelPrice.createMany({
      data: Object.entries(basePrices).map(([fuelType, price]) => ({
        stationId: station.id,
        fuelType,
        price: Math.round((price + index * 0.3) * 100) / 100,
        source: 'seed',
        observedAt: now,
      })),
    });

    await prisma.fuelAvailability.createMany({
      data: Object.keys(basePrices).map((fuelType) => ({
        stationId: station.id,
        fuelType,
        status: 'AVAILABLE',
        source: 'seed',
        observedAt: now,
      })),
    });
  }

  console.log(`Networks: ${networks.length}, demo stations: ${demoStations.length}`);
}

try {
  await seedAdmin();
  if (process.env.SEED_DEMO === 'true') {
    await seedDemoData();
  }
} finally {
  await prisma.$disconnect();
}
