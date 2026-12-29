/**
 * Wipes ALL business data (customers, orders, payments, expenses, statements,
 * cook data, audit logs, sessions) and the Demo Staff account.
 * KEEPS the owner login. Run only on a database you intend to reset:
 *
 *   cd apps/api && pnpm tsx src/scripts/wipe-demo-data.ts --yes
 *
 * A full JSON backup should exist in .local/ before running this.
 */
import mongoose from 'mongoose';
import { env } from '../config/env';

async function main(): Promise<void> {
  if (!process.argv.includes('--yes')) {
    console.error('Refusing to run without --yes (this deletes ALL business data).');
    process.exit(1);
  }

  await mongoose.connect(env.MONGODB_URI);
  const db = mongoose.connection.db!;

  const wipe = [
    'auditlogs',
    'cookattendances',
    'cookentries',
    'customerpricehistories',
    'customers',
    'expensebudgets',
    'expenseitems',
    'expenses',
    'orders',
    'payments',
    'refreshtokens',
    'statementrecords',
  ];
  for (const name of wipe) {
    const r = await db.collection(name).deleteMany({});
    console.log(`${name.padEnd(26)} deleted ${r.deletedCount}`);
  }

  const s = await db.collection('users').deleteOne({ email: 'staff@tiffino.local' });
  console.log(`demo staff user             deleted ${s.deletedCount}`);

  console.log('— remaining users:');
  const users = await db.collection('users').find({}, { projection: { email: 1, role: 1 } }).toArray();
  for (const u of users) console.log(`  ${u.email} (${u.role})`);

  await mongoose.disconnect();
  console.log('Done — fresh database, owner login unchanged.');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
