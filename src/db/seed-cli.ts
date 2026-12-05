import { ensureSeeded } from "./seed";

async function main() {
  const res = await ensureSeeded();
  console.log(res.seededNow ? "Database seeded successfully." : "Database already seeded.");
}

void main();
