import { rawPrisma, type Prisma } from "@pubcommand/db";

/**
 * A platform transaction (RLS bypass, like platformTx) with room for big writes: saving a day or a history block
 * can take longer than Prisma's 5 second default.
 */
export function reportingTx<T>(fn: (tx: Prisma.TransactionClient) => Promise<T>, timeoutMs = 300_000): Promise<T> {
  return rawPrisma().$transaction(
    async (tx) => {
      await tx.$executeRaw`SELECT set_config('app.bypass_rls', 'on', true)`;
      return fn(tx);
    },
    { timeout: timeoutMs, maxWait: 20_000 },
  );
}
