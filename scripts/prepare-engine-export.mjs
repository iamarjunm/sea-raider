import { cp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';

const sourceRoot = path.resolve(process.env.NEXT_DIST_DIR || 'out');
const outputRoot = path.resolve('out');
try {
  if (!(await stat(sourceRoot)).isDirectory()) throw new Error('static export output is not a directory');
} catch {
  throw new Error('Next.js did not create its static export directory.');
}
if (sourceRoot !== outputRoot) {
  if (outputRoot !== path.resolve('out')) throw new Error('Refusing to replace an unexpected export directory.');
  await rm(outputRoot, { recursive: true, force: true });
  await cp(sourceRoot, outputRoot, { recursive: true, force: true });
}

async function visit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const filePath = path.join(directory, entry.name);
    if (entry.isDirectory()) {
      await visit(filePath);
      continue;
    }
    if (!/\.(html|js|css)$/i.test(entry.name)) continue;
    let content = await readFile(filePath, 'utf8');
    if (/\.css$/i.test(entry.name)) {
      // Exported stylesheets live under out/_next/static/css, three levels below the game root.
      content = content.replace(/url\((['"]?)\/(assets|_next)\//g, 'url($1../../../$2/');
    } else {
      // Engine hosts each front version in a nested URL directory, so root-relative URLs would escape it.
      content = content.replace(/(["'`])\/(assets|_next)\//g, '$1./$2/');
    }
    await writeFile(filePath, content, 'utf8');
  }
}

await visit(outputRoot);

// Public assets are copied wholesale by Next.js. Keep the source art intact in public/,
// but automatically prune ANY asset in out/assets/ that is not referenced by the compiled
// bundle (HTML/JS/CSS/TXT/JSON) so the upload export stays lean and loads fast.
const assetsRoot = path.join(outputRoot, 'assets');
try {
  if ((await stat(assetsRoot)).isDirectory()) {
    const referenced = new Set();
    const assetReferencePattern = /assets\/([A-Za-z0-9._/-]+\.[A-Za-z0-9]{1,8})/g;

    async function collectReferences(directory) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const filePath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          if (filePath === assetsRoot) continue;
          await collectReferences(filePath);
          continue;
        }
        if (!/\.(html|js|css|txt|json)$/i.test(entry.name)) continue;
        const content = (await readFile(filePath, 'utf8')).replace(/\\\//g, '/');
        for (const match of content.matchAll(assetReferencePattern)) {
          referenced.add(match[1]);
        }
      }
    }

    await collectReferences(outputRoot);
    if (referenced.size < 10) {
      throw new Error(
        `Too few compiled asset references found (${referenced.size}); refusing to prune out/assets/.`
      );
    }

    let totalBefore = 0;
    let totalAfter = 0;
    let removedCount = 0;
    let keptCount = 0;

    async function pruneUnused(directory) {
      for (const entry of await readdir(directory, { withFileTypes: true })) {
        const filePath = path.join(directory, entry.name);
        if (entry.isDirectory()) {
          await pruneUnused(filePath);
          const remainingChildren = await readdir(filePath);
          if (remainingChildren.length === 0) {
            await rm(filePath, { recursive: true, force: true });
          }
          continue;
        }
        if (!entry.isFile()) continue;
        const fileStat = await stat(filePath);
        totalBefore += fileStat.size;
        const relPosix = path.relative(assetsRoot, filePath).replace(/\\/g, '/');
        if (!referenced.has(relPosix)) {
          await rm(filePath, { force: true });
          removedCount += 1;
        } else {
          totalAfter += fileStat.size;
          keptCount += 1;
        }
      }
    }

    await pruneUnused(assetsRoot);

    const beforeMb = (totalBefore / (1024 * 1024)).toFixed(2);
    const afterMb = (totalAfter / (1024 * 1024)).toFixed(2);
    const savedMb = ((totalBefore - totalAfter) / (1024 * 1024)).toFixed(2);
    console.log(
      `Pruned ${removedCount} unused asset files from out/assets/ (kept ${keptCount}, ${beforeMb} MB -> ${afterMb} MB, saved ${savedMb} MB).`
    );
  }
} catch (error) {
  throw new Error(`Could not safely prune unused exported assets: ${error instanceof Error ? error.message : String(error)}`);
}

console.log('Prepared static Engine export with version-relative asset URLs.');
