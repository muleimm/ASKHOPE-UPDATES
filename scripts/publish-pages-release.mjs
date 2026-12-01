import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export function selectInstaller(release) {
 const tag = release?.tag_name;
 if (typeof tag !== 'string' || !/^v\d+\.\d+\.\d+$/.test(tag) || release.draft || release.prerelease) {
  throw new Error('Latest release must be a published stable version tagged vX.Y.Z.');
 }
 const version = tag.slice(1);
 const filename = 'AskHopePrivateSetup-' + version + '.exe';
 const asset = release.assets.find(item => item.name === filename);
 if (!asset || !Number.isSafeInteger(asset.size) || asset.size <= 0 || asset.size > 25 * 1024 * 1024 ||
     typeof asset.digest !== 'string' || !/^sha256:[a-f0-9]{64}$/i.test(asset.digest)) {
  throw new Error('The latest release needs ' + filename + ' with a GitHub SHA-256 digest and a size within the Pages limit.');
 }
 return {version, filename, size:asset.size, sha256:asset.digest.slice(7).toLowerCase()};
}

function publish() {
 const repo = process.env.GITHUB_REPOSITORY;
 if (!repo || !/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error('Missing GitHub repository.');
 const git = (args,cwd=process.cwd()) => execFileSync('git',args,{cwd,stdio:'inherit'});
 const release = JSON.parse(execFileSync('gh',['api','repos/'+repo+'/releases/latest'],{encoding:'utf8'}));
 const manifest = selectInstaller(release);
 const temp = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(),'hope-private-release-'));
 const worktree = join(temp,'pages');
 const dir = join(temp,'download');

 git(['fetch','--no-tags','origin','refs/heads/cloudflare-download:refs/remotes/origin/cloudflare-download']);
 git(['worktree','add','--detach',worktree,'origin/cloudflare-download']);

 const root = join(worktree,'pages-download');
 const releasePath = join(root,'release.json');
 const installerPath = join(root,'release','installer.exe');
 if (existsSync(releasePath) && existsSync(installerPath) &&
     readFileSync(releasePath,'utf8') === JSON.stringify(manifest,null,2)+'\n' &&
     createHash('sha256').update(readFileSync(installerPath)).digest('hex') === manifest.sha256) {
  console.log('The Pages deployment branch already contains version ' + manifest.version);
  return;
 }

 mkdirSync(dir);
 execFileSync('gh',['release','download',release.tag_name,'--repo',repo,'--pattern',manifest.filename,'--dir',dir],{stdio:'inherit'});
 const installer = join(dir,manifest.filename);
 const bytes = readFileSync(installer);
 if (bytes.length !== manifest.size || createHash('sha256').update(bytes).digest('hex') !== manifest.sha256) {
  throw new Error('Downloaded installer does not match the release checksum.');
 }

 mkdirSync(join(root,'release'),{recursive:true});
 copyFileSync(installer,installerPath);
 writeFileSync(releasePath,JSON.stringify(manifest,null,2)+'\n');
 execFileSync('node',['pages-download/build.mjs'],{cwd:worktree,stdio:'inherit'});
 git(['add','pages-download/release.json','pages-download/release/installer.exe'],worktree);
 git(['-c','user.name=github-actions[bot]','-c','user.email=41898282+github-actions[bot]@users.noreply.github.com',
  'commit','-m','Publish Hope Private '+manifest.version],worktree);
 git(['push','origin','HEAD:refs/heads/cloudflare-download'],worktree);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) publish();
