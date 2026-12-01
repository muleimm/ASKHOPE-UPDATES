import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const filename = 'AskHopePrivateSetup-1.3.9.exe';
const source = 'https://github.com/muleimm/ASKHOPE-UPDATES/releases/download/v1.3.9/' + filename;
const expectedBytes = 4814225;
const expectedSha256 = '979101af807a674acb71a8d71e9cefd786a5ad98824e196e6d379c37637d77a8';

export async function build(fetchRelease = fetch, output = new URL('./dist/', import.meta.url)) {
 const response = await fetchRelease(source, { signal: AbortSignal.timeout(60000) });
 if (!response.ok) throw new Error('Installer download failed (' + response.status + ')');
 const bytes = Buffer.from(await response.arrayBuffer());
 const digest = createHash('sha256').update(bytes).digest('hex');
 if (bytes.length !== expectedBytes || digest !== expectedSha256) {
  throw new Error('Installer does not match the pinned release checksum.');
 }

 const downloads = new URL('downloads/', output);
 await mkdir(downloads, { recursive: true });
 await copyFile(new URL('./index.html', import.meta.url), new URL('index.html', output));
 await copyFile(new URL('./_headers', import.meta.url), new URL('_headers', output));
 const script = await readFile(new URL('./install.ps1.template', import.meta.url), 'utf8');
 await writeFile(new URL('install.ps1', output), script
  .replace('{{INSTALLER_FILENAME}}', filename)
  .replace('{{INSTALLER_SHA256}}', expectedSha256));
 await writeFile(new URL(filename, downloads), bytes);
 console.log('Packaged the verified Windows installer for Cloudflare Pages.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await build();
