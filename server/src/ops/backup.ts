// Copies of the studio's files in the person's own storage. Only they can say where, and with which keys.
import { z } from 'zod';

import { defineOp, type Op } from './registry.ts';

export const backupOps: Op[] = [
  defineOp({
    name: 'backup_status', title: 'See the backup', readOnly: true,
    description: 'Whether files are being copied to the person’s Cloudflare R2 bucket, how many are, how many are held only there, and any trouble. Never includes the keys.',
    input: z.object({}),
    run: (ctx) => ctx.backup.status(),
  }),
  defineOp({
    name: 'backup_save', title: 'Set up the backup', personOnly: true,
    description: 'Where files are copied to. The secret key may be left out to keep the one already saved for the same key id.',
    input: z.object({ account: z.string().min(1).max(200), bucket: z.string().min(1).max(63), accessKeyId: z.string().min(1).max(200), secretAccessKey: z.string().max(200).optional(), freeUp: z.boolean() }),
    run: (ctx, input) => ctx.backup.save(input),
  }),
  defineOp({
    name: 'backup_keep', title: 'Choose what stays on this computer', personOnly: true,
    description: 'Whether files only posted work uses are removed from this computer once their copy is checked.',
    input: z.object({ freeUp: z.boolean() }),
    run: (ctx, input) => ctx.backup.setFreeUp(input.freeUp),
  }),
  defineOp({
    name: 'backup_off', title: 'Stop backing up', personOnly: true,
    description: 'Brings back every file held only in the bucket, then forgets the keys. withoutLost gives up on files the bucket no longer has.',
    input: z.object({ withoutLost: z.boolean().optional() }),
    run: (ctx, input) => ctx.backup.off(input.withoutLost),
  }),
  defineOp({
    name: 'backup_run', title: 'Back up now',
    description: 'Copies anything not yet copied, and applies what has been posted since. It runs by itself; this is for not waiting.',
    input: z.object({}),
    run: async (ctx) => (await ctx.backup.run(), ctx.backup.status()),
  }),
];
