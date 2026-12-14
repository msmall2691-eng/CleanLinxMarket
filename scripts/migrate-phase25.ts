import {
  getAdminFirestore,
  getConfiguredFirestoreDatabaseId,
  getConfiguredProjectId,
} from '../server/firebaseAdmin.ts';
import { runPhase25Migration } from '../server/legacyMigration.ts';

async function main() {
  const args = new Set(process.argv.slice(2));
  const dryRun = !args.has('--apply');

  const projectId = getConfiguredProjectId();
  const databaseId = getConfiguredFirestoreDatabaseId();
  console.log(
    `[LINX Phase 2.5 Migration] Mode=${dryRun ? 'DRY_RUN' : 'APPLY'} project=${projectId} database=${databaseId}`
  );

  const db = getAdminFirestore();
  const summary = await runPhase25Migration(db, { dryRun });
  console.log(JSON.stringify(summary, null, 2));

  if (summary.errors.length > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('[LINX Phase 2.5 Migration] Fatal error:', err);
  process.exit(1);
});
