import { createLocalAdminClient } from "./local-admin.ts";

const stores = [
  {
    id: "00000000-0000-4000-8000-0000000000a1",
    name: "Loja de exemplo A",
    userId: "00000000-0000-4000-8000-0000000000a2",
  },
  {
    id: "00000000-0000-4000-8000-0000000000b1",
    name: "Loja de exemplo B",
    userId: "00000000-0000-4000-8000-0000000000b2",
  },
];

const admin = createLocalAdminClient();
try {
  for (const { id, name, userId } of stores) {
    await admin.store.upsert({
      where: { id },
      create: { id, name, isDemo: true, members: { create: { userId } } },
      update: { isDemo: true },
    });
  }
  console.log(`${stores.length} example stores ready`);
} finally {
  await admin.$disconnect();
}
