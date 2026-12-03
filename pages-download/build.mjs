import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const firstRelease = {
 version: '1.3.9',
 filename: 'AskHopePrivateSetup-1.3.9.exe',
 size: 4814225,
 sha256: '979101af807a674acb71a8d71e9cefd786a5ad98824e196e6d379c37637d77a8',
};

// Public VPN network ranges from X4BNet/lists_vpn (MIT).
const vpnFeed = 'https://raw.githubusercontent.com/X4BNet/lists_vpn/main/output/vpn/ipv4.txt';

async function readVpnRanges() {
 try {
  const response = await fetch(vpnFeed, {signal: AbortSignal.timeout(8000)});
  if (!response.ok) throw new Error('HTTP ' + response.status);
  const ranges = [];
  for (const line of (await response.text()).split(/\r?\n/)) {
   if (!line.trim()) continue;
   const match = /^(\d{1,3}(?:\.\d{1,3}){3})\/(\d{1,2})$/.exec(line.trim());
   if (!match) throw new Error('Invalid VPN range');
   const octets = match[1].split('.').map(Number);
   const prefix = Number(match[2]);
   if (octets.some(octet => octet > 255) || prefix < 8 || prefix > 32) {
    throw new Error('Invalid VPN range');
   }
   const size = 2 ** (32 - prefix);
   const address = octets.reduce((number, octet) => number * 256 + octet, 0);
   const start = Math.floor(address / size) * size;
   ranges.push([start, start + size - 1]);
  }
  ranges.sort((a, b) => a[0] - b[0]);
  const merged = [];
  for (const [start, end] of ranges) {
   const previous = merged.at(-1);
   if (previous && start <= previous[1] + 1) previous[1] = Math.max(previous[1], end);
   else merged.push([start, end]);
  }
  console.log('Loaded ' + merged.length + ' VPN network ranges.');
  return merged;
 } catch (error) {
  console.warn('VPN feed unavailable. Tor and hosting-network signals remain active: ' + error.message);
  return [];
 }
}

export async function build(
 fetchRelease = fetch,
 output = new URL('./dist/', import.meta.url),
 root = new URL('./', import.meta.url),
) {
 const saved = await readFile(new URL('release.json',root),'utf8').catch(error=>{
  if (error.code === 'ENOENT') return null;
  throw error;
 });
 const release = saved === null ? firstRelease : JSON.parse(saved);
 const {version,filename,size,sha256} = release;
 if (typeof version !== 'string' || !/^\d+\.\d+\.\d+$/.test(version) ||
     filename !== 'AskHopePrivateSetup-'+version+'.exe' || !Number.isSafeInteger(size) ||
     size <= 0 || size > 25 * 1024 * 1024 || typeof sha256 !== 'string' || !/^[a-f0-9]{64}$/.test(sha256)) {
  throw new Error('Invalid installer release metadata');
 }

 let bytes;
 if (saved !== null) {
  bytes = await readFile(new URL('release/installer.exe',root));
 } else {
  const url = 'https://github.com/muleimm/ASKHOPE-UPDATES/releases/download/v'+version+'/'+filename;
  const response = await fetchRelease(url,{signal:AbortSignal.timeout(60000)});
  if (!response.ok) throw new Error('Installer download failed (' + response.status + ')');
  bytes = Buffer.from(await response.arrayBuffer());
 }
 const digest = createHash('sha256').update(bytes).digest('hex');
 if (bytes.length !== size || digest !== sha256) throw new Error('Installer does not match the release checksum.');

 const downloads = new URL('downloads/',output);
 await mkdir(downloads,{recursive:true});
 const templates = [
  ['index.html', 'index.html'],
  ['instructions.html', 'instructions.html'],
  ['_headers', '_headers'],
  ['install.ps1.template', 'install.ps1'],
 ];
 for (const [source,destination] of templates) {
  const template = await readFile(new URL(source,root),'utf8');
  const text = template.replaceAll('{{INSTALLER_FILENAME}}',filename)
   .replaceAll('{{INSTALLER_SHA256}}',sha256).replaceAll('{{VERSION}}',version)
   .replaceAll('{{SIZE_MB}}',(size/1e6).toFixed(1));
  await writeFile(new URL(destination,output),text);
 }
 await copyFile(new URL('hope-icon.svg',root),new URL('hope-icon.svg',output));
 const [policy, vpnRanges] = await Promise.all([
  readFile(new URL('traffic-policy.mjs',root),'utf8'),
  readVpnRanges(),
 ]);
 await writeFile(new URL('_worker.js',output),'const vpnRanges = '+JSON.stringify(vpnRanges)+';\n'+policy);
 await writeFile(new URL('_routes.json',output),JSON.stringify({version:1,include:['/*'],exclude:[]}));
 await writeFile(new URL(filename,downloads),bytes);
 console.log('Packaged Hope Private '+version+' and verified its SHA-256 checksum.');
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) await build();
