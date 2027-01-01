import compression from './faith-compression.json';
import { createDecipheriv, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import designs from './drop20.json';

export async function getDropArtwork(n:number) {
  const design = n===compression.n ? compression : designs.find(row=>row.n===n);
  const key = process.env.STUDIO_DROP20_KEY?.trim();
  if (!design || !key || !/^[a-f0-9]{64}$/.test(key)) throw Error('Artwork unavailable');
  const data = await readFile(join(process.cwd(),'media','drop20',design.n+'.bin'));
  const decoder = createDecipheriv('aes-256-gcm',Buffer.from(key,'hex'),data.subarray(0,12));
  decoder.setAuthTag(data.subarray(12,28));
  const png=Buffer.concat([decoder.update(data.subarray(28)),decoder.final()]);
  if(createHash('sha256').update(png).digest('hex')!==design.sha256)throw Error('Artwork mismatch');
  return png;
}
