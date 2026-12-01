#!/usr/bin/env bun
/**
 * Builds the sandbox image and loads it into microsandbox's local image
 * cache, so that sandboxes can use it without pushing it to a registry.
 *
 * Usage: bun sandbox:build [tag]
 *
 * Uses podman if available, otherwise docker. Set CONTAINER_TOOL to choose.
 */
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { $ } from 'bun';
import { Image } from 'microsandbox';
import { DEFAULT_IMAGE } from '../src/sandbox/builtin-vm';

const tag = process.argv[2] ?? DEFAULT_IMAGE;
const tool =
    process.env.CONTAINER_TOOL ?? Bun.which('podman') ?? Bun.which('docker');
if (!tool) {
    console.error('podman or docker is needed to build the sandbox image');
    process.exit(1);
}

const context = import.meta.dir;
const guest = join(context, '..', 'sandbox-guest');
await $`${tool} build -t ${tag} -f ${join(context, 'Containerfile')} --build-context sandbox-guest=${guest} ${context}`;

// microsandbox can't read podman's or docker's image stores, but it can
// import an archive of the image
const tempDir = await mkdtemp(join(tmpdir(), 'figments-sandbox-image-'));
try {
    const archive = join(tempDir, 'image.tar');
    console.log(`Exporting ${tag}...`);
    await $`${tool} save -o ${archive} ${tag}`;
    console.log('Loading image into microsandbox...');
    const images = await Image.load(archive, { tag });
    for (const image of images) {
        console.log(`Loaded ${image.reference}`);
    }
} finally {
    await rm(tempDir, { recursive: true, force: true });
}
