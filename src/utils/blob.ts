import { rm } from 'node:fs/promises';
import path from 'node:path';

/**
 * Very simple blob storage that can be read from and written to.
 */
export interface BlobStorage {
    read(path: string): Promise<ArrayBuffer | null>;
    write(path: string, data: ArrayBuffer | Uint8Array | File): Promise<void>;

    /**
     * Deletes a blob. Does nothing if it doesn't exist.
     */
    delete(path: string): Promise<void>;

    /**
     * Deletes all blobs whose paths are under the given path, i.e. start
     * with it and a slash.
     */
    deleteDir(path: string): Promise<void>;
}

/**
 * Checks whether an error from Bun's S3 client means that the object does
 * not exist. Other errors, e.g. denied access, must not be mistaken for that.
 */
function isMissingKey(e: unknown): boolean {
    return (
        e instanceof Error &&
        e.name === 'S3Error' &&
        (e as Error & { code?: unknown }).code === 'NoSuchKey'
    );
}

class S3BlobStorage implements BlobStorage {
    async read(path: string): Promise<ArrayBuffer | null> {
        // One GET, instead of checking existence with HEAD first
        try {
            return await Bun.s3.file(path).arrayBuffer();
        } catch (e) {
            if (isMissingKey(e)) {
                return null;
            }
            throw e;
        }
    }
    async write(
        path: string,
        data: ArrayBuffer | Uint8Array | File,
    ): Promise<void> {
        await Bun.s3.write(path, data);
    }
    async delete(path: string): Promise<void> {
        await Bun.s3.delete(path);
    }
    async deleteDir(path: string): Promise<void> {
        let continuationToken: string | undefined;
        do {
            const page = await Bun.s3.list({
                prefix: `${path}/`,
                continuationToken,
            });
            await Promise.all(
                (page.contents ?? []).map(({ key }) => Bun.s3.delete(key)),
            );
            continuationToken = page.isTruncated
                ? page.nextContinuationToken
                : undefined;
        } while (continuationToken);
    }
}

class LocalBlobStorage implements BlobStorage {
    directory: string;
    constructor(directory: string) {
        this.directory = path.resolve(directory);
    }

    #makePath(filePath: string) {
        if (path.isAbsolute(filePath)) {
            throw new Error(); // Indicates a bug in figments
        }
        const fullPath = path.resolve(this.directory, filePath);
        if (!fullPath.startsWith(this.directory)) {
            throw new Error(); // Guard against path traversal
        }
        return fullPath;
    }

    async read(path: string): Promise<ArrayBuffer | null> {
        const file = Bun.file(this.#makePath(path));
        if (await file.exists()) {
            return file.arrayBuffer();
        }
        return null;
    }
    async write(
        path: string,
        data: ArrayBuffer | Uint8Array | File,
    ): Promise<void> {
        await Bun.write(this.#makePath(path), data);
    }
    async delete(path: string): Promise<void> {
        await rm(this.#makePath(path), { force: true });
    }
    async deleteDir(path: string): Promise<void> {
        const dir = this.#makePath(path);
        if (dir === this.directory) {
            throw new Error(); // Indicates a bug in figments
        }
        await rm(dir, { recursive: true, force: true });
    }
}

/**
 * Blob storage that Figments can store data to.
 */
export const BLOBS: BlobStorage = process.env.FIGMENTS_DATA_DIR
    ? new LocalBlobStorage(process.env.FIGMENTS_DATA_DIR)
    : new S3BlobStorage();
