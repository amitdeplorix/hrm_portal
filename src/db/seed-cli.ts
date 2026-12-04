import { ensureSeeded } from "./seed";

const res = ensureSeeded();
console.log(res.seededNow ? "Database seeded successfully." : "Database already seeded.");
